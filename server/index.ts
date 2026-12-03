import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { findBusinessByToken, readStore, storePath, withStore } from './store.js';
import {
  mergeOperations,
  parseOperations,
  pullChanges,
  snapshotBusiness,
  SyncValidationError,
} from './merge.js';

const PORT = Number(process.env.SYNC_PORT ?? process.env.PORT ?? 8787);
const rawCorsOrigin = process.env.CORS_ORIGIN?.trim() || '*';
if (process.env.NODE_ENV === 'production' && rawCorsOrigin === '*' && process.env.ALLOW_WILDCARD_CORS !== '1') {
  console.error(
    '[sync] ERROR: En producción (NODE_ENV=production) debes definir CORS_ORIGIN con el dominio exacto de la app (no "*").',
  );
  process.exit(1);
}
if (rawCorsOrigin === '*') {
  console.warn('[sync] ADVERTENCIA: CORS_ORIGIN está abierto ("*"). Define un dominio exacto antes de exponer a internet.');
}
const CORS_ORIGIN = rawCorsOrigin;

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.use(cors({ origin: CORS_ORIGIN, methods: ['GET', 'POST'], allowedHeaders: ['Authorization', 'Content-Type'] }));
// El limite se aplica antes de parsear el body y tambien a peticiones sin
// token: un 401/400 repetido no debe ser gratis.
app.use((req, res, next) => {
  if (throttled(req, res)) return;
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

function readToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !/^Bearer\s+/i.test(header)) return null;
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (token.length < 16 || token.length > 256) return null;
  return token;
}

function unauthorized(res: Response): void {
  res.status(401).json({ error: 'Token de sincronización inválido.' });
}

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 120;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(key: string): boolean {
  const now = Date.now();
  if (rateBuckets.size > 5_000) {
    for (const [bucketKey, bucket] of rateBuckets) {
      if (bucket.resetAt <= now) rateBuckets.delete(bucketKey);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX_REQUESTS;
}

function throttled(req: Request, res: Response): boolean {
  if (!isRateLimited(req.ip ?? 'desconocido')) return false;
  res.setHeader('Retry-After', '60');
  res.status(429).json({ error: 'Demasiadas peticiones. Espera un minuto.' });
  return true;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'colmado-sync', time: new Date().toISOString() });
});

app.post('/api/sync/push', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) {
      unauthorized(res);
      return;
    }

    let operations;
    try {
      operations = parseOperations(req.body);
    } catch (error) {
      if (error instanceof SyncValidationError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }

    if (operations.length === 0) {
      res.json({ accepted: [], applied: 0 });
      return;
    }

    const result = await withStore((store) => {
      const business = findBusinessByToken(store, token);
      if (!business) return null;
      return mergeOperations(business, operations);
    });

    if (!result) {
      unauthorized(res);
      return;
    }
    res.json(result);
  } catch (error) {
    next(error);
  }
});

app.get('/api/sync/snapshot', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) {
      unauthorized(res);
      return;
    }
    const offset = Number.parseInt(String(req.query.offset ?? '0'), 10);
    const limit = Number.parseInt(String(req.query.limit ?? '500'), 10);

    const result = await readStore((store) => {
      const business = findBusinessByToken(store, token);
      if (!business) return null;
      return snapshotBusiness(
        business,
        Number.isFinite(offset) ? offset : 0,
        Number.isFinite(limit) ? limit : 500,
      );
    });

    if (!result) {
      unauthorized(res);
      return;
    }
    res.json(result);
  } catch (error) {
    next(error);
  }
});

app.get('/api/sync/pull', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) {
      unauthorized(res);
      return;
    }
    const since = Number.parseInt(String(req.query.since ?? '0'), 10);
    const limit = Number.parseInt(String(req.query.limit ?? '500'), 10);

    const result = await readStore((store) => {
      const business = findBusinessByToken(store, token);
      if (!business) return null;
      return pullChanges(business, Number.isFinite(since) ? since : 0, Number.isFinite(limit) ? limit : 500);
    });

    if (!result) {
      unauthorized(res);
      return;
    }
    res.json(result);
  } catch (error) {
    next(error);
  }
});

app.use((_req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada.' });
});

app.use((error: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : 'Error desconocido.';
  console.error('[sync] error:', message);
  res.status(500).json({ error: 'Error interno del servidor de sincronización.' });
});

const server = app.listen(PORT, () => {
  console.log(`Colmado Sync escuchando en http://localhost:${PORT}`);
  console.log(`Datos: ${storePath()}`);
  console.log(`CORS: ${CORS_ORIGIN}`);
});

function shutdown(signal: string): void {
  console.log(`\n[${signal}] cerrando servidor...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
