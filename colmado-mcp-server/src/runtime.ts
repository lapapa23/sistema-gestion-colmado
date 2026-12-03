import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import {
  DEFAULT_CDP_PORT,
  DEFAULT_DEV_PORT,
  DEFAULT_PREVIEW_PORT,
  PROJECT_ROOT,
  type AppMode,
} from './constants.js';

export type LiveLogKind =
  | 'console_error'
  | 'console_warning'
  | 'js_exception'
  | 'csp_violation'
  | 'network_error'
  | 'server_stdout'
  | 'server_stderr';

export interface LiveLogEntry {
  id: number;
  kind: LiveLogKind;
  timestamp: string;
  source: string;
  text: string;
  url?: string;
  status?: number;
}

export interface ViewportState {
  width: number;
  height: number;
  mobile: boolean;
}

export interface RuntimeStatus {
  app: {
    running: boolean;
    attached: boolean;
    mode: AppMode | 'external' | null;
    baseUrl: string | null;
    lanUrls: string[];
    port: number | null;
    pid: number | null;
  };
  browser: {
    connected: boolean;
    headless: boolean | null;
    cdpPort: number | null;
    executable: string | null;
    currentUrl: string | null;
    title: string | null;
    viewport: ViewportState;
  };
  counters: {
    totalLogs: number;
    consoleErrors: number;
    jsExceptions: number;
    cspViolations: number;
    networkErrors: number;
    serverErrors: number;
  };
}

interface CdpMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  error?: { code?: number; message?: string };
  result?: Record<string, unknown>;
}

const MAX_LOGS = 500;

function findBrowserExecutable(): string {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter((item): item is string => Boolean(item));

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new Error(
    'No se encontró Google Chrome ni Microsoft Edge instalado. Define CHROME_PATH con la ruta del ejecutable.',
  );
}

function getLocalLanIpv4s(): string[] {
  const nets = networkInterfaces();
  const ips: string[] = [];
  for (const list of Object.values(nets)) {
    for (const info of list ?? []) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function pickAvailablePort(preferred: number, maxTries = 15): Promise<number> {
  for (let offset = 0; offset < maxTries; offset += 1) {
    const candidate = preferred + offset;
    if (await isPortFree(candidate)) return candidate;
  }
  throw new Error(`No hay puertos libres cerca del ${preferred}.`);
}

function killProcessTree(proc: ChildProcess | null): void {
  if (!proc || proc.pid === undefined) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // Proceso ya cerrado
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class ColmadoLiveRuntime {
  private serverProc: ChildProcess | null = null;
  private browserProc: ChildProcess | null = null;
  private browserTempDir: string | null = null;
  private browserExecutable: string | null = null;
  private ws: WebSocket | null = null;

  private appMode: AppMode | 'external' | null = null;
  private appPort: number | null = null;
  private baseUrl: string | null = null;
  private cdpPort: number | null = null;
  private headless: boolean | null = null;
  private viewport: ViewportState = { width: 1440, height: 900, mobile: false };

  private logs: LiveLogEntry[] = [];
  private nextLogId = 1;
  private cdpMsgId = 1;
  private cdpCallbacks = new Map<
    number,
    { resolve: (value: CdpMessage) => void; reject: (err: Error) => void }
  >();

  private addLog(entry: Omit<LiveLogEntry, 'id' | 'timestamp'>): void {
    this.logs.push({
      id: this.nextLogId++,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    if (this.logs.length > MAX_LOGS) {
      this.logs.splice(0, this.logs.length - MAX_LOGS);
    }
  }

  getLogs(filterKind?: 'all' | 'errors' | 'console' | 'network' | 'server'): LiveLogEntry[] {
    if (!filterKind || filterKind === 'all') return [...this.logs];
    return this.logs.filter((entry) => {
      switch (filterKind) {
        case 'errors':
          return (
            entry.kind === 'console_error' ||
            entry.kind === 'js_exception' ||
            entry.kind === 'csp_violation' ||
            entry.kind === 'network_error' ||
            entry.kind === 'server_stderr'
          );
        case 'console':
          return (
            entry.kind === 'console_error' ||
            entry.kind === 'console_warning' ||
            entry.kind === 'js_exception' ||
            entry.kind === 'csp_violation'
          );
        case 'network':
          return entry.kind === 'network_error';
        case 'server':
          return entry.kind === 'server_stdout' || entry.kind === 'server_stderr';
      }
    });
  }

  clearLogs(): number {
    const count = this.logs.length;
    this.logs = [];
    return count;
  }

  getBaseUrl(): string | null {
    return this.baseUrl;
  }

  isBrowserConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  async start(options: {
    mode?: AppMode;
    port?: number;
    cdpPort?: number;
    headless?: boolean;
    attachUrl?: string;
    initialRoute?: string;
    signal?: AbortSignal;
  }): Promise<RuntimeStatus> {
    const requestedMode = options.mode ?? 'dev';
    const requestedHeadless = options.headless ?? true;

    // Si se pide cambiar de modo, puerto o headless, reiniciar limpiamente
    if (
      this.baseUrl &&
      (options.attachUrl
        ? options.attachUrl.replace(/\/+$/, '') !== this.baseUrl
        : this.appMode !== requestedMode ||
          (options.port && options.port !== this.appPort) ||
          this.headless !== requestedHeadless)
    ) {
      await this.stop();
    }

    // 1. Iniciar o conectar al servidor web Colmado
    if (!this.baseUrl) {
      if (options.attachUrl) {
        const cleanUrl = options.attachUrl.replace(/\/+$/, '');
        await this.waitForHttpReady(cleanUrl, 8_000, options.signal);
        const parsed = new URL(cleanUrl);
        this.baseUrl = cleanUrl;
        this.appMode = 'external';
        this.appPort = parsed.port ? Number(parsed.port) : null;
      } else {
        if (requestedMode === 'preview' && !existsSync(path.join(PROJECT_ROOT, 'dist', 'index.html'))) {
          throw new Error(
            'No existe dist/index.html para el modo preview. Ejecuta colmado_run_checks con script="build" primero o usa mode="dev".',
          );
        }

        const preferredPort =
          options.port ?? (requestedMode === 'preview' ? DEFAULT_PREVIEW_PORT : DEFAULT_DEV_PORT);
        const port = options.port
          ? (await isPortFree(options.port))
            ? options.port
            : (() => {
                throw new Error(
                  `El puerto ${options.port} ya está en uso. Usa otro puerto, deja port vacío para auto-seleccionar, o pasa attach_url="http://localhost:${options.port}".`,
                );
              })()
          : await pickAvailablePort(preferredPort);

        const viteBin = path.join(PROJECT_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
        if (!existsSync(viteBin)) {
          throw new Error(
            `No se encontró Vite en ${viteBin}. Ejecuta npm install en la raíz de Colmado.`,
          );
        }

        const args =
          requestedMode === 'preview'
            ? [viteBin, 'preview', '--port', String(port), '--strictPort', '--host']
            : [viteBin, '--port', String(port), '--strictPort', '--host'];

        const child = spawn(process.execPath, args, {
          cwd: PROJECT_ROOT,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });

        child.stdout?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8').trim();
          if (text) {
            this.addLog({ kind: 'server_stdout', source: `vite:${requestedMode}`, text });
          }
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8').trim();
          if (text) {
            this.addLog({ kind: 'server_stderr', source: `vite:${requestedMode}`, text });
          }
        });
        child.once('exit', (code) => {
          if (this.serverProc === child) {
            this.addLog({
              kind: 'server_stderr',
              source: `vite:${requestedMode}`,
              text: `Servidor Vite finalizado (código ${code ?? 'null'}).`,
            });
            this.serverProc = null;
            this.baseUrl = null;
          }
        });

        this.serverProc = child;
        this.appMode = requestedMode;
        this.appPort = port;
        this.baseUrl = `http://localhost:${port}`;

        try {
          await this.waitForHttpReady(this.baseUrl, 20_000, options.signal);
        } catch (err) {
          await this.stop();
          throw err;
        }
      }
    }

    // 2. Lanzar navegador Chromium y conectar CDP si no está conectado
    if (!this.isBrowserConnected()) {
      await this.launchAndConnectBrowser({
        cdpPort: options.cdpPort,
        headless: requestedHeadless,
        signal: options.signal,
      });
    }

    // 3. Navegar a la ruta inicial
    if (options.initialRoute) {
      await this.navigate(options.initialRoute, 800, options.signal);
    } else if (options.initialRoute !== '') {
      const current = await this.getCurrentLocation();
      if (!current.url || current.url === 'about:blank') {
        await this.navigate('/', 800, options.signal);
      }
    }

    return this.getStatus();
  }

  private async waitForHttpReady(
    url: string,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (signal?.aborted) throw new Error('Operación cancelada.');
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
        if (res.ok || res.status < 500) return;
      } catch {
        // Todavía arrancando
      }
      await sleep(250);
    }
    throw new Error(`El servidor en ${url} no respondió en ${Math.round(timeoutMs / 1000)}s.`);
  }

  private async launchAndConnectBrowser(options: {
    cdpPort?: number;
    headless: boolean;
    signal?: AbortSignal;
  }): Promise<void> {
    const exe = findBrowserExecutable();
    const cdpPort = options.cdpPort ?? (await pickAvailablePort(DEFAULT_CDP_PORT));
    const userDataDir = mkdtempSync(path.join(tmpdir(), 'colmado-mcp-chrome-'));

    const chromeArgs = [
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-default-apps',
      '--disable-extensions',
      '--disable-sync',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      `--window-size=${this.viewport.width},${this.viewport.height}`,
      ...(options.headless ? ['--headless=new'] : []),
      'about:blank',
    ];

    const proc = spawn(exe, chromeArgs, {
      stdio: 'ignore',
      windowsHide: options.headless,
    });

    this.browserProc = proc;
    this.browserTempDir = userDataDir;
    this.browserExecutable = exe;
    this.cdpPort = cdpPort;
    this.headless = options.headless;

    proc.once('exit', () => {
      if (this.browserProc === proc) {
        this.browserProc = null;
        this.ws = null;
      }
    });

    const deadline = Date.now() + 15_000;
    let wsUrl: string | null = null;
    while (Date.now() < deadline) {
      if (options.signal?.aborted) throw new Error('Operación cancelada.');
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, {
          signal: AbortSignal.timeout(1500),
        });
        if (res.ok) {
          const list = (await res.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>;
          const page = list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
          if (page?.webSocketDebuggerUrl) {
            wsUrl = page.webSocketDebuggerUrl;
            break;
          }
        }
      } catch {
        // Reintentando conexión CDP
      }
      await sleep(200);
    }

    if (!wsUrl) {
      await this.stopBrowser();
      throw new Error(`No se pudo conectar al puerto CDP ${cdpPort} del navegador.`);
    }

    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout conectando WebSocket CDP.')), 8_000);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Error abriendo conexión WebSocket CDP.'));
      };
    });

    ws.onmessage = (event) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data);
      let msg: CdpMessage;
      try {
        msg = JSON.parse(raw) as CdpMessage;
      } catch {
        return;
      }
      if (msg.id !== undefined && this.cdpCallbacks.has(msg.id)) {
        const pending = this.cdpCallbacks.get(msg.id)!;
        this.cdpCallbacks.delete(msg.id);
        if (msg.error?.message) {
          pending.reject(new Error(`CDP error: ${msg.error.message}`));
        } else {
          pending.resolve(msg);
        }
        return;
      }
      this.handleCdpEvent(msg);
    };

    ws.onclose = () => {
      for (const pending of this.cdpCallbacks.values()) {
        pending.reject(new Error('La conexión WebSocket CDP se cerró.'));
      }
      this.cdpCallbacks.clear();
      if (this.ws === ws) this.ws = null;
    };

    this.ws = ws;

    await Promise.all([
      this.sendCdp('Console.enable', {}, options.signal),
      this.sendCdp('Log.enable', {}, options.signal),
      this.sendCdp('Runtime.enable', {}, options.signal),
      this.sendCdp('Network.enable', {}, options.signal),
      this.sendCdp('Page.enable', {}, options.signal),
      this.sendCdp('Emulation.setDeviceMetricsOverride', {
        width: this.viewport.width,
        height: this.viewport.height,
        deviceScaleFactor: 1,
        mobile: this.viewport.mobile,
      }),
    ]);
  }

  private handleCdpEvent(msg: CdpMessage): void {
    const params = msg.params ?? {};
    if (msg.method === 'Console.messageAdded') {
      const message = (params.message ?? {}) as {
        level?: string;
        source?: string;
        text?: string;
        url?: string;
      };
      const text = message.text ?? '';
      if (message.level === 'error') {
        const isCsp = /content security policy|csp/i.test(text) || message.source === 'security';
        this.addLog({
          kind: isCsp ? 'csp_violation' : 'console_error',
          source: message.source ?? 'console',
          text,
          url: message.url,
        });
      } else if (message.level === 'warning') {
        this.addLog({
          kind: 'console_warning',
          source: message.source ?? 'console',
          text,
          url: message.url,
        });
      }
    } else if (msg.method === 'Log.entryAdded') {
      const entry = (params.entry ?? {}) as {
        level?: string;
        source?: string;
        text?: string;
        url?: string;
      };
      const text = entry.text ?? '';
      if (entry.level === 'error') {
        const isCsp = /content security policy|csp/i.test(text) || entry.source === 'security';
        this.addLog({
          kind: isCsp ? 'csp_violation' : entry.source === 'network' ? 'network_error' : 'console_error',
          source: entry.source ?? 'log',
          text,
          url: entry.url,
        });
      }
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const details = (params.exceptionDetails ?? {}) as {
        text?: string;
        exception?: { description?: string };
        url?: string;
      };
      this.addLog({
        kind: 'js_exception',
        source: 'runtime',
        text: details.exception?.description || details.text || 'Excepción JavaScript',
        url: details.url,
      });
    } else if (msg.method === 'Network.responseReceived') {
      const response = (params.response ?? {}) as {
        status?: number;
        statusText?: string;
        url?: string;
      };
      const status = response.status ?? 0;
      const url = response.url ?? '';
      if (status >= 400 && !url.endsWith('/favicon.ico')) {
        this.addLog({
          kind: 'network_error',
          source: 'network',
          text: `HTTP ${status} ${response.statusText ?? ''}`.trim(),
          url,
          status,
        });
      }
    } else if (msg.method === 'Network.loadingFailed') {
      if (!params.canceled) {
        this.addLog({
          kind: 'network_error',
          source: 'network',
          text: String(params.errorText || 'Error de carga de red'),
        });
      }
    }
  }

  async sendCdp(
    method: string,
    params: Record<string, unknown> = {},
    signal?: AbortSignal,
    timeoutMs = 30_000,
  ): Promise<Record<string, unknown>> {
    if (!this.isBrowserConnected() || !this.ws) {
      throw new Error(
        'El navegador no está conectado. Llama primero a colmado_start_app.',
      );
    }
    const id = this.cdpMsgId++;
    const ws = this.ws;

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        this.cdpCallbacks.delete(id);
        reject(new Error('Llamada CDP cancelada por el cliente.'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        this.cdpCallbacks.delete(id);
        reject(new Error(`Timeout ejecutando ${method} (${timeoutMs}ms).`));
      }, timeoutMs);

      this.cdpCallbacks.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          resolve(msg.result ?? {});
        },
        reject: (err) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      });

      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalExpr<T = unknown>(
    expression: string,
    signal?: AbortSignal,
    timeoutMs = 30_000,
  ): Promise<T> {
    const res = await this.sendCdp(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
      },
      signal,
      timeoutMs,
    );
    const exceptionDetails = res.exceptionDetails as
      | { text?: string; exception?: { description?: string } }
      | undefined;
    if (exceptionDetails) {
      throw new Error(
        `Error en página: ${exceptionDetails.exception?.description || exceptionDetails.text || 'desconocido'}`,
      );
    }
    const result = res.result as { value?: T } | undefined;
    return result?.value as T;
  }

  async navigate(
    routeOrUrl: string,
    waitMs = 700,
    signal?: AbortSignal,
  ): Promise<{ url: string; title: string; newErrors: LiveLogEntry[] }> {
    if (!this.baseUrl) {
      throw new Error('La aplicación no ha sido iniciada. Llama primero a colmado_start_app.');
    }
    const targetUrl = /^https?:\/\//i.test(routeOrUrl)
      ? routeOrUrl
      : `${this.baseUrl}${routeOrUrl.startsWith('/') ? '' : '/'}${routeOrUrl}`;

    const beforeLogId = this.nextLogId;
    await this.sendCdp('Page.navigate', { url: targetUrl }, signal);
    await sleep(waitMs);

    // Esperar a que React monte más allá de "loading-screen" si es posible (máx 4s)
    await this.evalExpr(
      `(async () => {
        for (let i = 0; i < 20; i++) {
          if (document.readyState === 'complete' && !document.querySelector('.loading-screen')) return true;
          await new Promise(r => setTimeout(r, 150));
        }
        return true;
      })()`,
      signal,
    );

    const loc = await this.getCurrentLocation(signal);
    const newErrors = this.logs.filter(
      (entry) =>
        entry.id >= beforeLogId &&
        (entry.kind === 'console_error' ||
          entry.kind === 'js_exception' ||
          entry.kind === 'csp_violation' ||
          entry.kind === 'network_error'),
    );
    return { ...loc, newErrors };
  }

  async getCurrentLocation(signal?: AbortSignal): Promise<{ url: string; title: string }> {
    if (!this.isBrowserConnected()) return { url: '', title: '' };
    return this.evalExpr<{ url: string; title: string }>(
      `({ url: window.location.href, title: document.title || '' })`,
      signal,
    ).catch(() => ({ url: '', title: '' }));
  }

  async setViewport(
    width: number,
    height: number,
    mobile: boolean,
    signal?: AbortSignal,
  ): Promise<ViewportState> {
    this.viewport = { width, height, mobile };
    if (this.isBrowserConnected()) {
      await this.sendCdp(
        'Emulation.setDeviceMetricsOverride',
        {
          width,
          height,
          deviceScaleFactor: 1,
          mobile,
        },
        signal,
      );
      await sleep(180);
    }
    return { ...this.viewport };
  }

  async captureScreenshot(
    outputPath?: string,
    signal?: AbortSignal,
  ): Promise<{ filePath: string; bytes: number; base64: string }> {
    const res = await this.sendCdp('Page.captureScreenshot', { format: 'png' }, signal);
    const base64 = String(res.data ?? '');
    if (!base64) {
      throw new Error('Chromium no devolvió datos de captura.');
    }

    const defaultDir = path.join(PROJECT_ROOT, '.mcp-screenshots');
    mkdirSync(defaultDir, { recursive: true });

    let resolvedPath: string;
    if (outputPath) {
      const candidate = path.isAbsolute(outputPath)
        ? path.resolve(outputPath)
        : path.resolve(PROJECT_ROOT, outputPath);
      const rootReal = realpathSync(PROJECT_ROOT);
      const parentDir = path.dirname(candidate);
      mkdirSync(parentDir, { recursive: true });
      const parentReal = realpathSync(parentDir);
      if (
        parentReal !== rootReal &&
        !parentReal.startsWith(`${rootReal}${path.sep}`)
      ) {
        throw new Error(
          `Ruta de captura fuera del proyecto no permitida: ${outputPath}. Usa una ruta relativa dentro de Colmado.`,
        );
      }
      resolvedPath = path.join(parentReal, path.basename(candidate));
    } else {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      resolvedPath = path.join(defaultDir, `colmado-${stamp}.png`);
    }

    const buffer = Buffer.from(base64, 'base64');
    writeFileSync(resolvedPath, buffer);
    return { filePath: resolvedPath, bytes: buffer.length, base64 };
  }

  async runNpmScript(
    script: 'typecheck' | 'test' | 'build',
    signal?: AbortSignal,
  ): Promise<{ script: string; ok: boolean; exitCode: number; durationMs: number; output: string }> {
    const start = Date.now();
    const isWin = process.platform === 'win32';
    const cmd = isWin ? 'cmd.exe' : 'npm';
    const args = isWin ? ['/d', '/s', '/c', `npm run ${script}`] : ['run', script];

    return new Promise((resolve, reject) => {
      const proc = spawn(cmd, args, {
        cwd: PROJECT_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      const chunks: string[] = [];
      proc.stdout?.on('data', (d: Buffer) => chunks.push(d.toString('utf8')));
      proc.stderr?.on('data', (d: Buffer) => chunks.push(d.toString('utf8')));

      const onAbort = () => {
        killProcessTree(proc);
        reject(new Error(`Ejecución de npm run ${script} cancelada.`));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      proc.once('error', (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      });
      proc.once('exit', (code) => {
        signal?.removeEventListener('abort', onAbort);
        const exitCode = code ?? 1;
        resolve({
          script,
          ok: exitCode === 0,
          exitCode,
          durationMs: Date.now() - start,
          output: chunks.join('').trim(),
        });
      });
    });
  }

  async getStatus(signal?: AbortSignal): Promise<RuntimeStatus> {
    const loc = await this.getCurrentLocation(signal);
    const consoleErrors = this.logs.filter((l) => l.kind === 'console_error').length;
    const jsExceptions = this.logs.filter((l) => l.kind === 'js_exception').length;
    const cspViolations = this.logs.filter((l) => l.kind === 'csp_violation').length;
    const networkErrors = this.logs.filter((l) => l.kind === 'network_error').length;
    const serverErrors = this.logs.filter((l) => l.kind === 'server_stderr').length;

    const lanUrls =
      this.appPort !== null
        ? getLocalLanIpv4s().map((ip) => `http://${ip}:${this.appPort}`)
        : [];

    return {
      app: {
        running: this.baseUrl !== null,
        attached: this.appMode === 'external',
        mode: this.appMode,
        baseUrl: this.baseUrl,
        lanUrls,
        port: this.appPort,
        pid: this.serverProc?.pid ?? null,
      },
      browser: {
        connected: this.isBrowserConnected(),
        headless: this.headless,
        cdpPort: this.cdpPort,
        executable: this.browserExecutable,
        currentUrl: loc.url || null,
        title: loc.title || null,
        viewport: { ...this.viewport },
      },
      counters: {
        totalLogs: this.logs.length,
        consoleErrors,
        jsExceptions,
        cspViolations,
        networkErrors,
        serverErrors,
      },
    };
  }

  private async stopBrowser(): Promise<void> {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignorar
      }
      this.ws = null;
    }
    if (this.browserProc) {
      killProcessTree(this.browserProc);
      this.browserProc = null;
    }
    if (this.browserTempDir) {
      try {
        rmSync(this.browserTempDir, { recursive: true, force: true });
      } catch {
        // Ignorar archivos bloqueados brevemente
      }
      this.browserTempDir = null;
    }
    this.cdpPort = null;
    this.headless = null;
  }

  async stop(): Promise<void> {
    await this.stopBrowser();
    if (this.serverProc) {
      killProcessTree(this.serverProc);
      this.serverProc = null;
    }
    this.appMode = null;
    this.appPort = null;
    this.baseUrl = null;
  }
}

export const colmadoRuntime = new ColmadoLiveRuntime();

let shutdownRegistered = false;
export function registerShutdownHooks(): void {
  if (shutdownRegistered) return;
  shutdownRegistered = true;

  const cleanup = () => {
    void colmadoRuntime.stop();
  };
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
  process.on('exit', cleanup);
}
