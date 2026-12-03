import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { CHARACTER_LIMIT, ResponseFormat } from '../constants.js';
import { colmadoRuntime, type LiveLogEntry, type RuntimeStatus } from '../runtime.js';

function formatStatusMarkdown(status: RuntimeStatus): string {
  const lines = [
    '# Estado en tiempo real de Colmado',
    '',
    '## Servidor web',
    `- Estado: ${status.app.running ? 'Activo' : 'Detenido'}`,
    `- Modo: ${status.app.mode ?? '—'}${status.app.attached ? ' (externo adjunto)' : ''}`,
    `- URL local: ${status.app.baseUrl ?? '—'}`,
  ];
  if (status.app.lanUrls.length > 0) {
    lines.push(`- URLs LAN: ${status.app.lanUrls.join(', ')}`);
  }
  lines.push(
    '',
    '## Navegador (CDP)',
    `- Conectado: ${status.browser.connected ? 'Sí' : 'No'}`,
    `- Modo visual: ${status.browser.headless === null ? '—' : status.browser.headless ? 'Headless' : 'Ventana visible'}`,
    `- Ruta actual: ${status.browser.currentUrl ?? '—'}`,
    `- Título: ${status.browser.title ?? '—'}`,
    `- Viewport: ${status.browser.viewport.width}x${status.browser.viewport.height} (${status.browser.viewport.mobile ? 'móvil' : 'escritorio'})`,
    '',
    '## Contadores en tiempo real',
    `- Eventos totales: ${status.counters.totalLogs}`,
    `- Errores de consola: ${status.counters.consoleErrors}`,
    `- Excepciones JS: ${status.counters.jsExceptions}`,
    `- Violaciones CSP: ${status.counters.cspViolations}`,
    `- Fallos de red/HTTP: ${status.counters.networkErrors}`,
    `- Errores del servidor: ${status.counters.serverErrors}`,
  );
  return lines.join('\n');
}

export function registerSessionTools(server: McpServer): void {
  server.registerTool(
    'colmado_start_app',
    {
      title: 'Iniciar Colmado y navegador en vivo',
      description: `Inicia el servidor de Colmado (Vite dev o preview de producción) y abre una sesión real de Chromium conectada por CDP para pruebas en tiempo real.

También puede conectarse a una URL que ya esté corriendo pasando 'attach_url' (ej. "http://localhost:5173").
Usa headless=false si quieres que el usuario vea el navegador interactuando en pantalla en vivo.`,
      inputSchema: z.strictObject({
        mode: z
          .enum(['dev', 'preview'])
          .default('dev')
          .describe("'dev' para servidor Vite HMR; 'preview' para probar el build real de producción (dist/) con CSP y PWA"),
        port: z
          .number()
          .int()
          .min(1024)
          .max(65535)
          .optional()
          .describe('Puerto TCP del servidor web (por defecto 5173 en dev, 4173 en preview)'),
        headless: z
          .boolean()
          .default(true)
          .describe('true ejecuta Chromium sin ventana; false abre una ventana visible en tiempo real'),
        attach_url: z
          .string()
          .url()
          .optional()
          .describe('URL externa ya activa a la que conectarse en lugar de iniciar Vite (ej. "http://localhost:5173")'),
        initial_route: z
          .string()
          .optional()
          .describe('Ruta inicial a abrir tras conectar (ej. "/setup", "/pos", "/"). Por defecto "/"'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ mode, port, headless, attach_url, initial_route }, ctx) => {
      const status = await colmadoRuntime.start({
        mode,
        port,
        headless,
        attachUrl: attach_url,
        initialRoute: initial_route ?? '/',
        signal: ctx.mcpReq.signal,
      });
      return {
        content: [{ type: 'text', text: formatStatusMarkdown(status) }],
        structuredContent: { ...status },
      };
    },
  );

  server.registerTool(
    'colmado_stop_app',
    {
      title: 'Detener navegador y servidor de Colmado',
      description:
        'Cierra el navegador Chromium controlado por el MCP y detiene el servidor Vite iniciado por colmado_start_app.',
      inputSchema: z.strictObject({}),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      await colmadoRuntime.stop();
      return {
        content: [
          {
            type: 'text',
            text: 'Sesión en tiempo real detenida: navegador y servidor liberados.',
          },
        ],
      };
    },
  );

  server.registerTool(
    'colmado_get_status',
    {
      title: 'Estado en tiempo real de Colmado',
      description:
        'Devuelve el estado actual del servidor web, navegador conectado, URL activa, viewport y contadores en vivo de errores de consola/red/CSP.',
      inputSchema: z.strictObject({
        response_format: z
          .enum(ResponseFormat)
          .default(ResponseFormat.MARKDOWN)
          .describe("'markdown' para texto legible o 'json' para estructura"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ response_format }, ctx) => {
      const status = await colmadoRuntime.getStatus(ctx.mcpReq.signal);
      if (response_format === ResponseFormat.JSON) {
        return {
          content: [{ type: 'text', text: JSON.stringify(status, null, 2) }],
          structuredContent: { ...status },
        };
      }
      return {
        content: [{ type: 'text', text: formatStatusMarkdown(status) }],
      };
    },
  );

  server.registerTool(
    'colmado_get_logs',
    {
      title: 'Leer logs y errores en tiempo real',
      description:
        'Consulta errores de consola, excepciones JavaScript, violaciones CSP, fallos HTTP y salida de Vite capturados en tiempo real, con paginación y limpieza opcional.',
      inputSchema: z.strictObject({
        kind: z
          .enum(['all', 'errors', 'console', 'network', 'server'])
          .default('errors')
          .describe("Filtro de eventos: 'errors' solo errores críticos, 'console', 'network', 'server' o 'all'"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(30)
          .describe('Cantidad máxima de eventos a devolver'),
        offset: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe('Desplazamiento para paginación'),
        clear: z
          .boolean()
          .default(false)
          .describe('Si es true, limpia el buffer de logs después de leerlos'),
        response_format: z
          .enum(ResponseFormat)
          .default(ResponseFormat.MARKDOWN)
          .describe("'markdown' o 'json'"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ kind, limit, offset, clear, response_format }) => {
      const all = colmadoRuntime.getLogs(kind);
      let slice = all.slice(offset, offset + limit);

      const render = (items: LiveLogEntry[]) => {
        const nextOffset = offset + items.length;
        const hasMore = all.length > nextOffset;
        const payload = {
          total: all.length,
          count: items.length,
          offset,
          has_more: hasMore,
          ...(hasMore ? { next_offset: nextOffset } : {}),
          items,
        };
        if (response_format === ResponseFormat.JSON) {
          return { payload, text: JSON.stringify(payload, null, 2) };
        }
        if (items.length === 0) {
          return {
            payload,
            text: `Sin eventos para el filtro '${kind}' (total histórico filtrado: ${all.length}).`,
          };
        }
        const lines = [
          `# Logs en tiempo real (${kind})`,
          `Mostrando ${items.length} de ${all.length} (offset=${offset}).`,
          '',
        ];
        for (const item of items) {
          const extra = [
            item.status ? `HTTP ${item.status}` : null,
            item.url ? item.url : null,
          ]
            .filter(Boolean)
            .join(' · ');
          lines.push(
            `- [${item.kind}] \`${item.timestamp}\` (${item.source}): ${item.text}${extra ? ` — ${extra}` : ''}`,
          );
        }
        if (hasMore) {
          lines.push('', `Más resultados disponibles: llama con offset=${nextOffset}.`);
        }
        return { payload, text: lines.join('\n') };
      };

      let result = render(slice);
      while (slice.length > 1 && result.text.length > CHARACTER_LIMIT) {
        slice = slice.slice(0, Math.ceil(slice.length / 2));
        result = render(slice);
      }

      if (clear) colmadoRuntime.clearLogs();

      if (response_format === ResponseFormat.JSON) {
        return {
          content: [{ type: 'text', text: result.text }],
          structuredContent: result.payload,
        };
      }
      return {
        content: [{ type: 'text', text: result.text }],
      };
    },
  );

  server.registerTool(
    'colmado_run_checks',
    {
      title: 'Ejecutar typecheck, tests unitarios y build',
      description:
        'Ejecuta las comprobaciones técnicas oficiales del repositorio Colmado (tsc --noEmit, Vitest y/o Vite build + PWA) y devuelve resultados reales y salidas.',
      inputSchema: z.strictObject({
        target: z
          .enum(['typecheck', 'test', 'build', 'all'])
          .default('all')
          .describe("'typecheck', 'test', 'build' o 'all' para ejecutarlos en cadena"),
        response_format: z
          .enum(ResponseFormat)
          .default(ResponseFormat.MARKDOWN)
          .describe("'markdown' o 'json'"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ target, response_format }, ctx) => {
      const scripts: Array<'typecheck' | 'test' | 'build'> =
        target === 'all' ? ['typecheck', 'test', 'build'] : [target];

      const results = [];
      let allOk = true;
      for (const script of scripts) {
        const res = await colmadoRuntime.runNpmScript(script, ctx.mcpReq.signal);
        results.push(res);
        if (!res.ok) {
          allOk = false;
          if (target === 'all') break;
        }
      }

      const payload = { ok: allOk, results };
      if (response_format === ResponseFormat.JSON) {
        return {
          isError: !allOk,
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
        };
      }

      const lines = [
        `# Verificación técnica (${target}): ${allOk ? 'SUPERADA' : 'FALLIDA'}`,
        '',
      ];
      for (const r of results) {
        lines.push(`## npm run ${r.script} — ${r.ok ? 'OK' : 'FALLÓ'} (${r.durationMs} ms)`);
        const trimmed =
          r.output.length > 6000 ? `${r.output.slice(0, 6000)}\n... [truncado]` : r.output;
        lines.push('```text', trimmed || '(sin salida)', '```', '');
      }

      return {
        isError: !allOk,
        content: [{ type: 'text', text: lines.join('\n') }],
      };
    },
  );
}
