/**
 * Self-check del servidor colmado-mcp-server:
 * Levanta dist/index.js por stdio, valida herramientas, recursos, prompts y realiza
 * una sesión real en vivo contra Colmado (preview de producción), cerrando al finalizar.
 */
import { strict as assert } from 'node:assert';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const serverRoot = path.resolve(import.meta.dirname, '..');
const entryFile = path.join(serverRoot, 'dist', 'index.js');
const projectRoot = path.resolve(serverRoot, '..');

if (!existsSync(entryFile)) {
  throw new Error(`No existe ${entryFile}. Ejecuta primero: npm run build`);
}

const client = new Client({ name: 'colmado-mcp-smoke', version: '1.0.0' });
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

let shotPathToClean: string | null = null;

try {
  await client.connect(transport);

  // 1. Validar herramientas registradas
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    'colmado_get_logs',
    'colmado_get_status',
    'colmado_inspect_page',
    'colmado_interact',
    'colmado_navigate',
    'colmado_run_checks',
    'colmado_run_full_qa_suite',
    'colmado_run_pos_sale_test',
    'colmado_seed_and_login',
    'colmado_start_app',
    'colmado_stop_app',
    'colmado_take_screenshot',
  ]);
  console.error(`✓ ${names.length} herramientas MCP registradas`);

  // 2. Validar recursos y prompts
  const { resources } = await client.listResources();
  assert.ok(resources.some((r) => r.uri === 'colmado://status'));
  assert.ok(resources.some((r) => r.uri === 'colmado://routes'));
  assert.ok(resources.some((r) => r.uri === 'colmado://logs/recent'));

  const routesRes = await client.readResource({ uri: 'colmado://routes' });
  assert.ok(routesRes.contents.length === 1);

  const { prompts } = await client.listPrompts();
  assert.ok(prompts.some((p) => p.name === 'colmado_qa_audit'));
  console.error('✓ Recursos y prompts verificados');

  // 3. Rechazar argumento inválido como tool error (isError: true)
  const invalidCall = await client.callTool({
    name: 'colmado_get_logs',
    arguments: { kind: 'errors', limit: 999 },
  });
  assert.equal(invalidCall.isError, true, 'limit=999 debe ser rechazado por validación Zod');
  console.error('✓ Validación Zod de parámetros inválidos verificada');

  // 4. Iniciar app + Chrome en modo real (dev) sobre ruta /setup
  const startRes = await client.callTool({
    name: 'colmado_start_app',
    arguments: { mode: 'dev', headless: true, initial_route: '/setup' },
  });
  assert.ok(!startRes.isError, `colmado_start_app falló: ${JSON.stringify(startRes.content)}`);
  console.error('✓ colmado_start_app conectado a Vite + Chrome CDP');

  // 5. Configurar datos de prueba e iniciar sesión automáticamente
  const seedRes = await client.callTool({
    name: 'colmado_seed_and_login',
    arguments: { action: 'setup_demo' },
  });
  assert.ok(!seedRes.isError, `colmado_seed_and_login falló: ${JSON.stringify(seedRes.content)}`);
  console.error('✓ colmado_seed_and_login completó setup e ingresó a /');

  // 6. Probar venta real en POS (abre caja, agrega producto, aplica 5% descuento y cobra)
  const posRes = await client.callTool({
    name: 'colmado_run_pos_sale_test',
    arguments: { product_query: 'Arroz', qty: 1, discount_percent: 5, payment_method: 'cash' },
  });
  assert.ok(!posRes.isError, `colmado_run_pos_sale_test falló: ${JSON.stringify(posRes.content)}`);
  console.error('✓ colmado_run_pos_sale_test completó venta en vivo');

  // 7. Inspeccionar estado responsive y captura PNG real
  const inspectRes = await client.callTool({
    name: 'colmado_inspect_page',
    arguments: { response_format: 'json' },
  });
  assert.ok(!inspectRes.isError);
  const inspected = inspectRes.structuredContent as {
    screenType: string;
    responsive: { hasHorizontalOverflow: boolean };
  };
  assert.equal(inspected.screenType, 'app');
  assert.equal(inspected.responsive.hasHorizontalOverflow, false);
  console.error('✓ colmado_inspect_page verificó DOM y responsive sin overflow');

  const shotRes = await client.callTool({
    name: 'colmado_take_screenshot',
    arguments: { output_path: '.mcp-screenshots/smoke-test.png' },
  });
  assert.ok(!shotRes.isError);
  const shotData = shotRes.structuredContent as { filePath: string; bytes: number };
  assert.ok(shotData.bytes > 1000 && existsSync(shotData.filePath));
  shotPathToClean = shotData.filePath;
  console.error(`✓ colmado_take_screenshot capturó ${shotData.bytes} bytes`);

  // 8. Verificar 0 errores en consola / CSP / red
  const logsRes = await client.callTool({
    name: 'colmado_get_logs',
    arguments: { kind: 'errors', response_format: 'json' },
  });
  assert.ok(!logsRes.isError);
  const logsData = logsRes.structuredContent as { total: number; items: unknown[] };
  assert.equal(logsData.total, 0, `Se encontraron errores en vivo: ${JSON.stringify(logsData.items)}`);
  console.error('✓ colmado_get_logs reportó 0 errores críticos en tiempo real');

  // 9. Probar navegación e interacción (cambio de viewport móvil y desktop)
  const navRes = await client.callTool({
    name: 'colmado_navigate',
    arguments: { target: '/reportes' },
  });
  assert.ok(!navRes.isError, `colmado_navigate falló: ${JSON.stringify(navRes.content)}`);
  const vpRes = await client.callTool({
    name: 'colmado_interact',
    arguments: { action: 'set_viewport', viewport_preset: 'mobile' },
  });
  assert.ok(!vpRes.isError, `colmado_interact set_viewport falló`);
  console.error('✓ colmado_navigate + colmado_interact (viewport móvil) verificados');

  // 10. Probar auditoría QA completa en tiempo real (sobre preview de producción si dist/ existe, o dev)
  const qaMode = existsSync(path.join(projectRoot, 'dist', 'index.html')) ? 'preview' : 'dev';
  const fullQaRes = await client.callTool({
    name: 'colmado_run_full_qa_suite',
    arguments: { mode: qaMode, headless: true, response_format: 'json' },
  });
  assert.ok(!fullQaRes.isError, `colmado_run_full_qa_suite (${qaMode}) falló: ${JSON.stringify(fullQaRes.content)}`);
  const qaPayload = fullQaRes.structuredContent as { passed: number; total: number; failed: number };
  assert.equal(qaPayload.failed, 0);
  console.error(`✓ colmado_run_full_qa_suite (${qaMode}) superado: ${qaPayload.passed}/${qaPayload.total}`);
} finally {
  try {
    await client.callTool({ name: 'colmado_stop_app', arguments: {} });
  } catch {
    // Ignorar si ya estaba detenido
  }
  await client.close();
  if (shotPathToClean && existsSync(shotPathToClean)) {
    rmSync(shotPathToClean, { force: true });
  }
}

console.error('Smoke test de colmado-mcp-server superado.');
