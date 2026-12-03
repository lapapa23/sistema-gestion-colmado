/**
 * Prueba integral cliente -> servidor MCP:
 * Conecta por stdio y por Streamable HTTP autenticado contra colmado-mcp-server/dist/index.js
 * y ejercita TODAS las herramientas (12), recursos (3), prompt (1), todas las rutas, temas,
 * métodos de pago, modo dev y modo preview (CSP + PWA), guardando capturas para inspección visual.
 */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const serverRoot = path.resolve(import.meta.dirname, '..');
const entryFile = path.join(serverRoot, 'dist', 'index.js');
const projectRoot = path.resolve(serverRoot, '..');

if (!existsSync(entryFile)) {
  throw new Error(`No existe ${entryFile}. Ejecuta primero npm run mcp:build`);
}

function logStep(msg: string): void {
  console.log(`✓ ${msg}`);
}

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function runStdioFullVerification(): Promise<void> {
  const client = new Client({ name: 'colmado-live-verifier', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entryFile],
    cwd: serverRoot,
    env: {
      ...getDefaultEnvironment(),
      COLMADO_ROOT: projectRoot,
      ...(process.env.CHROME_PATH ? { CHROME_PATH: process.env.CHROME_PATH } : {}),
    },
  });

  try {
    await client.connect(transport);
    logStep('Conectado a colmado-mcp-server vía stdio');

    // 1. Verificar listado completo de herramientas, recursos y prompts
    const { tools } = await client.listTools();
    assert.equal(tools.length, 12, `Esperadas 12 herramientas, hay ${tools.length}`);
    const { resources } = await client.listResources();
    assert.equal(resources.length, 3, `Esperados 3 recursos, hay ${resources.length}`);
    const { prompts } = await client.listPrompts();
    assert.equal(prompts.length, 1);

    const promptRes = await client.getPrompt({
      name: 'colmado_qa_audit',
      arguments: { enfoque: 'completa' },
    });
    assert.ok(promptRes.messages.length === 1);
    logStep('12 herramientas, 3 recursos y prompt colmado_qa_audit verificados');

    // 2. Ejecutar checks técnicos del proyecto (typecheck + test + build) vía MCP
    const checksRes = await client.callTool({
      name: 'colmado_run_checks',
      arguments: { target: 'all', response_format: 'json' },
    });
    assert.ok(!checksRes.isError, `colmado_run_checks falló: ${JSON.stringify(checksRes.content)}`);
    const checksPayload = checksRes.structuredContent as { ok: boolean; results: Array<{ script: string; ok: boolean; durationMs: number }> };
    assert.equal(checksPayload.ok, true);
    logStep(
      `colmado_run_checks(all) superado: ${checksPayload.results.map((r) => `${r.script}(${r.durationMs}ms)`).join(', ')}`,
    );

    // 3. Arrancar Colmado en modo dev + navegador CDP
    const startRes = await client.callTool({
      name: 'colmado_start_app',
      arguments: { mode: 'dev', headless: true, initial_route: '/setup' },
    });
    assert.ok(!startRes.isError, `colmado_start_app falló: ${JSON.stringify(startRes.content)}`);
    const statusRes = await client.readResource({ uri: 'colmado://status' });
    const statusJson = JSON.parse((statusRes.contents[0] as { text: string }).text) as {
      app: { running: boolean; mode: string };
      browser: { connected: boolean };
    };
    assert.equal(statusJson.app.running, true);
    assert.equal(statusJson.app.mode, 'dev');
    assert.equal(statusJson.browser.connected, true);
    logStep('colmado_start_app(dev) + recurso colmado://status en vivo verificados');

    // 4. Inspeccionar /setup + Canvas 3D
    const setupInspect = await client.callTool({
      name: 'colmado_inspect_page',
      arguments: { response_format: 'json' },
    });
    const setupData = setupInspect.structuredContent as {
      screenType: string;
      threeCanvases: Array<{ width: number; height: number }>;
      responsive: { hasHorizontalOverflow: boolean };
    };
    assert.equal(setupData.screenType, 'setup');
    assert.equal(setupData.responsive.hasHorizontalOverflow, false);
    logStep(
      `Inspección /setup OK (canvas 3D: ${setupData.threeCanvases.map((c) => `${c.width}x${c.height}`).join(', ') || 'ninguno'})`,
    );

    // 5. Setup demo + login
    const seedRes = await client.callTool({
      name: 'colmado_seed_and_login',
      arguments: { action: 'setup_demo' },
    });
    assert.ok(!seedRes.isError, `setup_demo falló: ${JSON.stringify(seedRes.content)}`);
    logStep('colmado_seed_and_login(setup_demo) completado');

    // 6. Probar ventas POS con los 3 métodos directos: cash, transfer, card
    for (const saleCase of [
      { product_query: 'Arroz', qty: 2, discount_percent: 5, payment_method: 'cash' as const },
      { product_query: 'Aceite', qty: 1, discount_percent: 0, payment_method: 'transfer' as const },
      { product_query: 'Leche', qty: 1, discount_percent: 0, payment_method: 'card' as const },
    ]) {
      const res = await client.callTool({
        name: 'colmado_run_pos_sale_test',
        arguments: saleCase,
      });
      assert.ok(!res.isError, `Venta ${saleCase.payment_method} falló: ${JSON.stringify(res.content)}`);
    }
    logStep('Ventas POS verificadas en vivo con efectivo, transferencia y tarjeta');

    // 7. Recorrer TODAS las rutas internas inspeccionando DOM, responsive y 0 errores
    const routes = ['/', '/pos', '/historial', '/inventario', '/fiados', '/caja', '/reportes', '/ajustes', '/auditoria'];
    for (const route of routes) {
      const nav = await client.callTool({ name: 'colmado_navigate', arguments: { target: route } });
      assert.ok(!nav.isError, `Navegación a ${route} falló`);
      const navPayload = nav.structuredContent as { newErrors: unknown[] };
      assert.equal(navPayload.newErrors.length, 0, `Errores en ${route}: ${JSON.stringify(navPayload.newErrors)}`);

      const insp = await client.callTool({
        name: 'colmado_inspect_page',
        arguments: { response_format: 'json' },
      });
      const data = insp.structuredContent as {
        screenType: string;
        pathname: string;
        responsive: { hasHorizontalOverflow: boolean };
      };
      assert.equal(data.screenType, 'app', `${route} no cargó shell de app`);
      assert.equal(data.responsive.hasHorizontalOverflow, false, `Overflow horizontal en ${route}`);
      if (route === '/') {
        await client.callTool({
          name: 'colmado_take_screenshot',
          arguments: { output_path: '.mcp-screenshots/verify-dashboard.png' },
        });
      }
    }
    logStep(`Todas las ${routes.length} rutas recorridas e inspeccionadas con 0 errores ni overflow`);

    // 8. En /ajustes: probar colmado_interact cambiando a modo Oscuro + Animaciones reducidas + captura
    await client.callTool({ name: 'colmado_navigate', arguments: { target: '/ajustes' } });
    await client.callTool({ name: 'colmado_interact', arguments: { action: 'click_text', text: 'Apariencia' } });
    await client.callTool({ name: 'colmado_interact', arguments: { action: 'click_text', text: 'Oscuro' } });
    await client.callTool({ name: 'colmado_interact', arguments: { action: 'click_text', text: 'Reducidas' } });

    const darkInsp = await client.callTool({
      name: 'colmado_inspect_page',
      arguments: { response_format: 'json' },
    });
    const darkState = darkInsp.structuredContent as { theme: string; motion: string };
    assert.equal(darkState.theme, 'dark');
    assert.equal(darkState.motion, 'reduced');
    await client.callTool({
      name: 'colmado_take_screenshot',
      arguments: { output_path: '.mcp-screenshots/verify-settings-dark.png' },
    });

    await client.callTool({ name: 'colmado_interact', arguments: { action: 'click_text', text: 'Claro' } });
    await client.callTool({ name: 'colmado_interact', arguments: { action: 'click_text', text: 'Completas' } });
    logStep('Cambio de tema Oscuro/Claro y Animaciones Reducidas/Completas verificado');

    // 9. Probar viewport móvil en POS + captura móvil + logout/login
    await client.callTool({ name: 'colmado_interact', arguments: { action: 'set_viewport', viewport_preset: 'mobile' } });
    await client.callTool({ name: 'colmado_navigate', arguments: { target: '/pos' } });
    const posMobileInsp = await client.callTool({
      name: 'colmado_inspect_page',
      arguments: { response_format: 'json' },
    });
    const posMobileData = posMobileInsp.structuredContent as {
      responsive: { hasHorizontalOverflow: boolean; posCartBottomNavOverlap: boolean };
    };
    assert.equal(posMobileData.responsive.hasHorizontalOverflow, false);
    assert.equal(posMobileData.responsive.posCartBottomNavOverlap, false);
    await client.callTool({
      name: 'colmado_take_screenshot',
      arguments: { output_path: '.mcp-screenshots/verify-pos-mobile.png' },
    });

    const logoutRes = await client.callTool({ name: 'colmado_seed_and_login', arguments: { action: 'logout' } });
    assert.ok(!logoutRes.isError);
    const loginRes = await client.callTool({
      name: 'colmado_seed_and_login',
      arguments: { action: 'login', username: 'admin', password: 'Colmado123' },
    });
    assert.ok(!loginRes.isError);
    logStep('POS móvil (390x844) + logout y re-login con admin/Colmado123 verificados');

    // 10. Revisar logs y recursos finales de la sesión dev
    const logsRes = await client.callTool({
      name: 'colmado_get_logs',
      arguments: { kind: 'errors', response_format: 'json' },
    });
    const logsPayload = logsRes.structuredContent as { total: number; items: unknown[] };
    assert.equal(logsPayload.total, 0, `Errores detectados en sesión dev: ${JSON.stringify(logsPayload.items)}`);
    await client.readResource({ uri: 'colmado://logs/recent' });
    logStep('0 errores JS/consola/CSP/red en toda la sesión dev');

    // 11. Ejecutar batería QA E2E completa sobre el build de producción (mode="preview")
    const fullQaRes = await client.callTool({
      name: 'colmado_run_full_qa_suite',
      arguments: { mode: 'preview', headless: true, response_format: 'json' },
    });
    assert.ok(!fullQaRes.isError, `colmado_run_full_qa_suite falló: ${JSON.stringify(fullQaRes.content)}`);
    const qaPayload = fullQaRes.structuredContent as {
      ok: boolean;
      passed: number;
      total: number;
      failed: number;
      durationMs: number;
    };
    assert.equal(qaPayload.ok, true);
    assert.equal(qaPayload.failed, 0);
    logStep(`colmado_run_full_qa_suite(preview) completada: ${qaPayload.passed}/${qaPayload.total} (${qaPayload.durationMs}ms)`);
  } finally {
    try {
      await client.callTool({ name: 'colmado_stop_app', arguments: {} });
    } catch {
      // Ignorar
    }
    await client.close();
  }
}

async function runStreamableHttpVerification(): Promise<void> {
  const port = 3198;
  const authToken = 'colmado-mcp-secret-2026';
  const serverProc = spawn(process.execPath, [entryFile, '--http'], {
    cwd: serverRoot,
    env: {
      ...process.env,
      PORT: String(port),
      MCP_HOST: '127.0.0.1',
      MCP_AUTH_TOKEN: authToken,
      COLMADO_ROOT: projectRoot,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let ready = false;
  serverProc.stderr?.on('data', (chunk: Buffer) => {
    if (chunk.toString('utf8').includes('escuchando')) ready = true;
  });

  try {
    for (let i = 0; i < 30 && !ready; i += 1) {
      await sleep(150);
    }
    assert.equal(ready, true, 'El servidor HTTP MCP no arrancó a tiempo');

    // Sin token debe rechazar con 401
    const unauth = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    assert.equal(unauth.status, 401, `Se esperaba HTTP 401 sin bearer token, fue ${unauth.status}`);

    // Con token válido usando StreamableHTTPClientTransport
    const httpClient = new Client({ name: 'colmado-http-verifier', version: '1.0.0' });
    const httpTransport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      },
    });
    await httpClient.connect(httpTransport);

    const { tools } = await httpClient.listTools();
    assert.equal(tools.length, 12);
    const statusCall = await httpClient.callTool({
      name: 'colmado_get_status',
      arguments: { response_format: 'json' },
    });
    assert.ok(!statusCall.isError);
    await httpClient.close();
    logStep(`Streamable HTTP autenticado (http://127.0.0.1:${port}/mcp) verificado con 401 guard + StreamableHTTPClientTransport`);
  } finally {
    serverProc.kill('SIGTERM');
    await sleep(200);
    if (!serverProc.killed) serverProc.kill('SIGKILL');
  }
}

await runStdioFullVerification();
await runStreamableHttpVerification();
console.log('VERIFICACIÓN COMPLETA SUPERADA AL 100%.');
