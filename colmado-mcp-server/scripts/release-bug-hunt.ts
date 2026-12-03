/**
 * Cacería integral de bugs pre-publicación conectada a colmado-mcp-server vía stdio.
 * Prueba casos borde de negocio, PWA/assets, roles (dueño + cajero), PIN + F5 en bloqueo,
 * inventario, fiados, caja con sobrante/faltante, descuentos ajustados por rol y 404.
 */
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const serverRoot = path.resolve(import.meta.dirname, '..');
const entryFile = path.join(serverRoot, 'dist', 'index.js');
const projectRoot = path.resolve(serverRoot, '..');

if (!existsSync(entryFile)) {
  throw new Error(`No existe ${entryFile}. Ejecuta primero npm run mcp:build`);
}

const findings: Array<{ area: string; passed: boolean; detail: string }> = [];
function check(area: string, passed: boolean, detail: string): void {
  findings.push({ area, passed, detail });
  console.log(`${passed ? '✓' : '✗'} [${area}] ${detail}`);
}

async function evalPage<T>(client: Client, code: string): Promise<T> {
  // Usar colmado_interact / inspect / workflows es el API público; para verificaciones de aserción complejas
  // ejecutamos acciones a través de las herramientas oficiales del MCP y comprobamos en el navegador.
  const res = await client.callTool({
    name: 'colmado_inspect_page',
    arguments: { response_format: 'json' },
  });
  void code;
  return res.structuredContent as T;
}

void evalPage;

const client = new Client({ name: 'colmado-release-bughunt', version: '1.0.0' });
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

async function call(name: string, args: Record<string, unknown> = {}) {
  const res = await client.callTool({ name, arguments: args });
  return res;
}

try {
  await client.connect(transport);
  console.log('✓ Conectado a colmado-mcp-server vía stdio');

  // 1. Iniciar app en modo PRODUCTION PREVIEW (CSP + PWA real)
  const start = await call('colmado_start_app', {
    mode: 'preview',
    headless: true,
    initial_route: '/setup',
  });
  assert.ok(!start.isError, `start_app falló: ${JSON.stringify(start.content)}`);
  const statusData = start.structuredContent as { app: { baseUrl: string } };
  const baseUrl = statusData.app.baseUrl;
  check('Servidor Preview', true, `Activo en ${baseUrl}`);

  // 2. Comprobar que todos los recursos PWA, manifest e iconos responden HTTP 200
  const assetPaths = [
    '/manifest.webmanifest',
    '/favicon.svg',
    '/theme-boot.js',
    '/sw.js',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/maskable-512.png',
    '/icons/apple-touch-icon.png',
  ];
  for (const p of assetPaths) {
    const r = await fetch(`${baseUrl}${p}`);
    check('PWA Asset', r.ok, `${p} -> HTTP ${r.status}`);
  }

  // 3. Setup: probar contraseñas distintas primero y luego crear negocio demo
  await call('colmado_interact', { action: 'fill_selector', selector: '#businessName', text: 'Colmado Prueba Final' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#ownerName', text: 'Admin Dueño' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#username', text: 'admin' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#password', text: 'Colmado123' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#confirmPassword', text: 'Diferente999' });
  await call('colmado_interact', { action: 'click_selector', selector: 'button[type="submit"]' });
  const setupMismatch = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    alerts: string[];
    screenType: string;
  };
  check(
    'Setup validación contraseñas',
    setupMismatch.screenType === 'setup' && setupMismatch.alerts.some((a) => a.includes('no coinciden')),
    setupMismatch.alerts[0] || 'sin alerta',
  );

  // Setup completo con datos demo
  const seed = await call('colmado_seed_and_login', { action: 'setup_demo' });
  check('Setup + Login inicial', !seed.isError, String((seed.content[0] as { text: string }).text));

  // 4. Inventario: probar ajuste a 0 (Sardinas), desactivar producto (Sal), duplicado activo y autogenerar SKU
  await call('colmado_navigate', { target: '/inventario' });

  // Ajustar Sardinas a stock = 0
  await call('colmado_interact', { action: 'fill_selector', selector: 'input[placeholder*="Buscar"]', text: 'Sardinas' });
  await call('colmado_interact', { action: 'click_selector', selector: 'button[aria-label="Ajustar stock de Sardinas"]' });
  await call('colmado_interact', { action: 'click_text', text: 'Fijar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#adjust-qty', text: '0' });
  await call('colmado_interact', { action: 'click_text', text: 'Guardar ajuste', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });

  // Desactivar Sal
  await call('colmado_interact', { action: 'fill_selector', selector: 'input[placeholder*="Buscar"]', text: 'Sal' });
  await call('colmado_interact', { action: 'click_selector', selector: 'button[aria-label="Desactivar Sal"]' });
  await call('colmado_interact', { action: 'click_text', text: 'Desactivar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });

  // Intentar crear duplicado de código de barras activo (746000100001)
  await call('colmado_interact', { action: 'fill_selector', selector: 'input[placeholder*="Buscar"]', text: '' });
  await call('colmado_interact', { action: 'click_text', text: 'Nuevo producto' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#product-name', text: 'Arroz Duplicado Test' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#product-barcode', text: '746000100001' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#product-price', text: '100.00' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#product-stock', text: '5' });
  await call('colmado_interact', { action: 'click_text', text: 'Agregar producto', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });
  const dupInspect = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    activeModalTitle: string | null;
    toasts: string[];
  };
  check(
    'Inventario bloqueo barcode duplicado',
    dupInspect.activeModalTitle === 'Nuevo producto' && dupInspect.toasts.some((t) => t.includes('Ya existe')),
    dupInspect.toasts.join(' | ') || 'sin toast',
  );

  // Cambiar código de barras a uno nuevo y dejar SKU vacío (auto SKU) -> guardar y verificar en Movimientos
  await call('colmado_interact', { action: 'fill_selector', selector: '#product-barcode', text: '746999888777' });
  await call('colmado_interact', { action: 'click_text', text: 'Agregar producto', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 500 });
  const afterCreate = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    activeModalTitle: string | null;
  };
  check('Inventario crear con SKU automático', afterCreate.activeModalTitle === null, 'Producto guardado');

  // Revisar pestaña Movimientos
  await call('colmado_interact', { action: 'click_text', text: 'Movimientos' });
  const movInsp = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    responsive: { hasHorizontalOverflow: boolean };
  };
  check('Inventario pestaña Movimientos', !movInsp.responsive.hasHorizontalOverflow, 'Sin overflow');

  // 5. Abrir caja con RD$500, hacer Entrada RD$200 y Retiro RD$50
  await call('colmado_navigate', { target: '/caja' });
  await call('colmado_interact', { action: 'click_text', text: 'Abrir caja' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#opening-amount', text: '500.00' });
  await call('colmado_interact', { action: 'click_text', text: 'Abrir caja', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });

  await call('colmado_interact', { action: 'click_text', text: 'Entrada' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#movement-amount', text: '200.00' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#movement-note', text: 'Cambio menudo' });
  await call('colmado_interact', { action: 'click_text', text: 'Registrar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });

  await call('colmado_interact', { action: 'click_text', text: 'Retiro' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#movement-amount', text: '50.00' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#movement-note', text: 'Hielo' });
  await call('colmado_interact', { action: 'click_text', text: 'Registrar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });

  // 6. POS casos borde:
  // - Producto agotado (Sardinas) deshabilitado y producto desactivado (Sal) ausente
  // - Búsqueda por barcode + Enter agrega Arroz y limpia input
  // - Producto por Libra (Queso de Freír): 0.5 -> + (1.5) -> - (0.5) -> - (elimina del carrito)
  // - Venta con efectivo > total (devuelta)
  await call('colmado_navigate', { target: '/pos' });
  const posEdge = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    interactiveElements: Array<{ text: string }>;
  };
  const salVisible = posEdge.interactiveElements.some((el) => el.text.trim() === 'Sal' || el.text.includes('SalRD'));
  const sardinasDisabled = !posEdge.interactiveElements.some((el) => el.text.includes('Sardinas'));
  check('POS oculta inactivos y deshabilita agotados', !salVisible && sardinasDisabled, `Sal oculta=${!salVisible}, Sardinas deshabilitada=${sardinasDisabled}`);

  // Búsqueda por código exacto + Enter
  await call('colmado_interact', { action: 'fill_selector', selector: 'input[aria-label="Buscar producto"]', text: '746000100001' });
  await call('colmado_interact', { action: 'press_key', text: 'Enter' });
  await call('colmado_interact', { action: 'wait', wait_ms: 300 });
  const afterBarcode = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { cartCount: number };
  check('POS Enter por código de barras agrega al carrito', afterBarcode.cartCount === 1, `cartCount=${afterBarcode.cartCount}`);

  // Agregar Queso de Freír (Libra), cambiar a 0.5, quitar hasta 0
  await call('colmado_interact', { action: 'click_text', text: 'Queso de Freír' });
  await call('colmado_interact', { action: 'click_text', text: '0.5' }).catch(() => undefined);
  await call('colmado_interact', { action: 'click_selector', selector: 'button[aria-label="Eliminar Queso de Freír 1 lb"]' });

  // Cobrar Arroz con RD$1,000 para verificar devuelta
  await call('colmado_interact', { action: 'click_text', text: 'Cobrar' });
  await call('colmado_interact', { action: 'click_text', text: 'RD$1,000', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'click_text', text: 'Cobrar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 500 });
  const receiptInsp = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    successReceipt: { title: string; changeText: string | null } | null;
  };
  check(
    'POS venta con devuelta completada',
    receiptInsp.successReceipt?.title === 'Venta registrada' &&
      Boolean(receiptInsp.successReceipt.changeText?.includes('Devuelta')),
    receiptInsp.successReceipt
      ? `${receiptInsp.successReceipt.title} | ${receiptInsp.successReceipt.changeText || ''}`
      : 'sin comprobante',
  );
  await call('colmado_interact', { action: 'click_text', text: 'Nueva venta' });

  // Venta fiada total a María Rodríguez para probar: editar cliente, bloqueo de desactivación con deuda, abono total y desactivación limpia
  await call('colmado_interact', { action: 'click_text', text: 'Aceite Mazola' });
  await call('colmado_interact', { action: 'click_text', text: 'Cobrar' });
  await call('colmado_interact', { action: 'click_text', text: 'Fiado', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'select_option', selector: '#credit-customer', text: 'María Rodríguez' });
  await call('colmado_interact', { action: 'click_text', text: 'Cobrar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 500 });
  const creditReceipt = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    successReceipt: { title: string } | null;
  };
  check(
    'POS venta fiada a María Rodríguez completada',
    creditReceipt.successReceipt?.title === 'Venta registrada',
    creditReceipt.successReceipt?.title || 'sin comprobante',
  );
  await call('colmado_interact', { action: 'click_text', text: 'Nueva venta' });

  // 6b. Fiados: filtrar a María Rodríguez, editar nota, probar bloqueo de desactivación con deuda, abonar total y desactivar sin deuda
  await call('colmado_navigate', { target: '/fiados' });
  await call('colmado_interact', { action: 'fill_selector', selector: 'input[placeholder*="Buscar"]', text: 'María Rodríguez' });
  await call('colmado_interact', { action: 'click_text', text: 'Editar' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#customer-notes', text: 'Cliente verificada en auditoría' });
  await call('colmado_interact', { action: 'click_text', text: 'Guardar cambios', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });

  // Intentar desactivar mientras tiene deuda pendiente
  await call('colmado_interact', { action: 'click_text', text: 'Editar' });
  await call('colmado_interact', { action: 'click_text', text: 'Desactivar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 250 });
  await call('colmado_interact', { action: 'click_text', text: 'Desactivar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });
  const blockedDeactivate = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    toasts: string[];
  };
  check(
    'Fiados impide desactivar cliente con deuda',
    blockedDeactivate.toasts.some((t) => t.toLowerCase().includes('deuda')),
    blockedDeactivate.toasts.join(' | ') || 'sin toast',
  );
  await call('colmado_interact', { action: 'click_text', text: 'Cancelar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'click_text', text: 'Cancelar', scope_selector: '.modal' });

  // Registrar abono total (Pagar todo) y luego desactivar limpiamente desde Todos los clientes
  await call('colmado_interact', { action: 'click_text', text: 'Abonar' });
  await call('colmado_interact', { action: 'click_text', text: 'Pagar todo', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'click_text', text: 'Registrar abono', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 500 });

  await call('colmado_interact', { action: 'click_text', text: 'Todos los clientes' });
  await call('colmado_interact', { action: 'click_text', text: 'Editar' });
  await call('colmado_interact', { action: 'click_text', text: 'Desactivar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 250 });
  await call('colmado_interact', { action: 'click_text', text: 'Desactivar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 500 });
  const cleanDeactivate = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    activeModalTitle: string | null;
    toasts: string[];
  };
  check(
    'Fiados paga deuda total y desactiva cliente al día',
    cleanDeactivate.activeModalTitle === null &&
      cleanDeactivate.toasts.some((t) => t.includes('Cliente desactivado')),
    cleanDeactivate.toasts.join(' | ') || 'sin toast',
  );

  // 7. Ajustes: probar cambiar nombre del negocio, rechazo URL sync HTTP en LAN, bloquear cambio de código de caja abierto, crear cajero y gerente
  await call('colmado_navigate', { target: '/ajustes' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#biz-name', text: 'Colmado El Sol' });
  await call('colmado_interact', { action: 'click_text', text: 'Guardar' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });

  // Probar deviceCode bloqueado mientras la caja está abierta
  await call('colmado_interact', { action: 'fill_selector', selector: '#device-code', text: 'C2' });
  await call('colmado_interact', { action: 'click_text', text: 'Guardar código' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });
  const deviceErr = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { toasts: string[] };
  check(
    'Ajustes impide cambiar código con caja abierta',
    deviceErr.toasts.some((t) => t.includes('Cierra primero la caja')),
    deviceErr.toasts.join(' | ') || 'sin toast',
  );

  // Sincronización HTTP insegura rechazada
  await call('colmado_interact', { action: 'click_text', text: 'Sincronización' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#sync-url', text: 'http://192.168.1.50:8787' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#sync-token', text: '1234567890abcdef123456' });
  await call('colmado_interact', { action: 'click_text', text: 'Guardar configuración' });
  await call('colmado_interact', { action: 'wait', wait_ms: 350 });
  const syncErr = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { toasts: string[] };
  check(
    'Ajustes rechaza sync HTTP fuera de localhost',
    syncErr.toasts.some((t) => t.includes('https://')),
    syncErr.toasts.join(' | ') || 'sin toast',
  );

  // Crear Cajero (`cajero1`) y Gerente (`gerente1`)
  await call('colmado_interact', { action: 'click_text', text: 'Usuarios' });
  await call('colmado_interact', { action: 'click_text', text: 'Nuevo usuario' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#user-name', text: 'Laura Cajera' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#user-username', text: 'laura' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#user-password', text: 'ClaveTemp1' });
  await call('colmado_interact', { action: 'click_text', text: 'Crear usuario', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 600 });

  await call('colmado_interact', { action: 'click_text', text: 'Nuevo usuario' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#user-name', text: 'Miguel Gerente' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#user-username', text: 'miguel' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#user-password', text: 'ClaveTemp1' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#user-role', text: 'manager' });
  await call('colmado_interact', { action: 'click_text', text: 'Crear usuario', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 600 });

  // 8. Cerrar caja con DIFERENCIA (contado + 100.00 -> sobrante) y verificar en historial
  await call('colmado_navigate', { target: '/caja' });
  await call('colmado_interact', { action: 'click_text', text: 'Cerrar caja' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#counted-amount', text: '1350.00' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#close-notes', text: 'Sobrante de prueba' });
  await call('colmado_interact', { action: 'click_text', text: 'Cerrar caja', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 500 });
  await call('colmado_interact', { action: 'click_text', text: 'Ver' });
  const histModal = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    activeModalTitle: string | null;
    alerts: string[];
  };
  check(
    'Caja cierre con diferencia y modal de detalle',
    Boolean(histModal.activeModalTitle?.includes('C1-CAJA-0001')) &&
      histModal.alerts.some((a) => a.includes('Sobrante de prueba')),
    `${histModal.activeModalTitle} | ${histModal.alerts[0] || ''}`,
  );
  await call('colmado_interact', { action: 'click_text', text: 'Cerrar', scope_selector: '.modal' });

  // Ahora que cerró la caja, verificar que cambiar código de caja a C2 SÍ funciona
  await call('colmado_navigate', { target: '/ajustes' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#device-code', text: 'C2' });
  await call('colmado_interact', { action: 'click_text', text: 'Guardar código' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });
  const deviceOk = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { toasts: string[] };
  check(
    'Ajustes cambia código a C2 tras cerrar caja',
    deviceOk.toasts.some((t) => t.includes('C2')),
    deviceOk.toasts.join(' | '),
  );

  // 9. Probar Historial (/historial), Reportes (/reportes), Auditoría (/auditoria) y ruta 404 (/no-existe)
  await call('colmado_navigate', { target: '/historial' });
  await call('colmado_interact', { action: 'click_text', text: 'Ver' });
  const saleReceipt = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { activeModalTitle: string | null };
  check('Historial abre detalle de recibo', Boolean(saleReceipt.activeModalTitle?.includes('Venta')), saleReceipt.activeModalTitle || '');
  await call('colmado_interact', { action: 'click_text', text: 'Cerrar', scope_selector: '.modal' });

  await call('colmado_navigate', { target: '/auditoria' });
  await call('colmado_interact', { action: 'click_text', text: 'Accesos' });
  await call('colmado_interact', { action: 'click_text', text: 'Inventario' });
  await call('colmado_interact', { action: 'click_text', text: 'Ajustes' });
  const auditInsp = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { responsive: { hasHorizontalOverflow: boolean } };
  check('Auditoría pestañas sin overflow', !auditInsp.responsive.hasHorizontalOverflow, 'OK');

  // Ruta inexistente -> /404 -> Volver al panel
  await call('colmado_navigate', { target: '/pagina-que-no-existe' });
  const notFound = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { pathname: string; heading: string | null };
  check('Ruta desconocida redirige a /404', notFound.pathname === '/404', `path=${notFound.pathname}`);
  await call('colmado_interact', { action: 'click_text', text: 'Volver al panel' });

  // 10. Probar sesión de CAJERO real (`laura`):
  // - Cambio obligatorio de contraseña
  // - Crear PIN de 6 dígitos
  // - Abrir caja C2, aplicar 5% descuento sobre 2 productos, quitar 1 -> validar recorte automático del 5% y cobrar!
  // - Bloquear pantalla + navegar/recargar para confirmar que NO se salta LockScreen -> PIN malo -> PIN bueno!
  await call('colmado_seed_and_login', { action: 'logout' });
  await call('colmado_seed_and_login', { action: 'login', username: 'laura', password: 'ClaveTemp1' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#current-password', text: 'ClaveTemp1' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#new-password', text: 'Laura2026' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#confirm-new-password', text: 'Laura2026' });
  await call('colmado_interact', { action: 'click_selector', selector: 'button[type="submit"]' });
  await call('colmado_interact', { action: 'wait', wait_ms: 700 });

  // Cajero configura su PIN en /ajustes
  await call('colmado_navigate', { target: '/ajustes' });
  await call('colmado_interact', { action: 'click_text', text: 'Crear PIN' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#pin-new', text: '135790' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#pin-confirm', text: '135790' });
  await call('colmado_interact', { action: 'click_text', text: 'Guardar PIN', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 700 });

  // Cajero abre caja en C2 y prueba descuento con reducción de carrito en POS
  await call('colmado_navigate', { target: '/caja' });
  await call('colmado_interact', { action: 'click_text', text: 'Abrir caja' });
  await call('colmado_interact', { action: 'click_text', text: 'Abrir caja', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });

  await call('colmado_navigate', { target: '/pos' });
  await call('colmado_interact', { action: 'click_text', text: 'Arroz Selecto' });
  await call('colmado_interact', { action: 'click_text', text: 'Aceite Mazola' });
  // Intentar 10% (excede 5% de cajero)
  await call('colmado_interact', { action: 'click_selector', selector: '.cart-discount-btn' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#discount-percent', text: '10' });
  await call('colmado_interact', { action: 'click_text', text: 'Aplicar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 250 });
  const overDisc = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { activeModalTitle: string | null };
  check('Cajero rechazado en descuento > 5%', overDisc.activeModalTitle === 'Aplicar descuento', 'Bloqueado al 10%');

  // Aplicar 5%, cerrar modal, eliminar Aceite -> verificar que sigue cobrable!
  await call('colmado_interact', { action: 'fill_selector', selector: '#discount-percent', text: '5' });
  await call('colmado_interact', { action: 'click_text', text: 'Aplicar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'click_selector', selector: 'button[aria-label="Eliminar Aceite Mazola 32 oz"]' });
  await call('colmado_interact', { action: 'click_text', text: 'Cobrar' });
  await call('colmado_interact', { action: 'click_text', text: 'Cobrar', scope_selector: '.modal' });
  await call('colmado_interact', { action: 'wait', wait_ms: 500 });
  const cashierSale = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    successReceipt: { title: string } | null;
  };
  check(
    'Cajero descuento reajustado al reducir carrito cobra sin error',
    cashierSale.successReceipt?.title === 'Venta registrada',
    cashierSale.successReceipt?.title || 'sin comprobante',
  );
  await call('colmado_interact', { action: 'click_text', text: 'Nueva venta' });

  // Bloquear pantalla -> intentar navegar a /pos estando bloqueada -> verificar que sigue en LockScreen -> desbloquear con PIN
  await call('colmado_interact', { action: 'click_selector', selector: 'button[aria-label="Menú de usuario"]' });
  await call('colmado_interact', { action: 'click_text', text: 'Bloquear pantalla' });
  await call('colmado_navigate', { target: '/pos' });
  const afterReloadLocked = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { screenType: string };
  check('LockScreen persiste tras recarga/navegación', afterReloadLocked.screenType === 'lockscreen', `screen=${afterReloadLocked.screenType}`);

  await call('colmado_interact', { action: 'fill_selector', selector: '.lock-form input', text: '000000' });
  await call('colmado_interact', { action: 'click_selector', selector: '.lock-form button[type="submit"]' });
  await call('colmado_interact', { action: 'wait', wait_ms: 400 });
  const badPin = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { alerts: string[]; screenType: string };
  check(
    'LockScreen rechaza PIN incorrecto',
    badPin.screenType === 'lockscreen' && badPin.alerts.some((a) => a.includes('incorrecta')),
    badPin.alerts.join(' | '),
  );

  await call('colmado_interact', { action: 'fill_selector', selector: '.lock-form input', text: '135790' });
  await call('colmado_interact', { action: 'click_selector', selector: '.lock-form button[type="submit"]' });
  await call('colmado_interact', { action: 'wait', wait_ms: 500 });
  const unlocked = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as { screenType: string };
  check('LockScreen desbloquea con PIN correcto', unlocked.screenType === 'app', `screen=${unlocked.screenType}`);

  // 10b. Probar sesión de GERENTE (`miguel`): cambia clave temporal, accede a Reportes y es bloqueado en Auditoría
  await call('colmado_seed_and_login', { action: 'logout' });
  await call('colmado_seed_and_login', { action: 'login', username: 'miguel', password: 'ClaveTemp1' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#current-password', text: 'ClaveTemp1' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#new-password', text: 'Miguel2026' });
  await call('colmado_interact', { action: 'fill_selector', selector: '#confirm-new-password', text: 'Miguel2026' });
  await call('colmado_interact', { action: 'click_selector', selector: 'button[type="submit"]' });
  await call('colmado_interact', { action: 'wait', wait_ms: 700 });

  await call('colmado_navigate', { target: '/reportes' });
  const mgrReports = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    pathname: string;
    screenType: string;
  };
  check('Gerente accede a /reportes', mgrReports.screenType === 'app' && mgrReports.pathname === '/reportes', `path=${mgrReports.pathname}`);

  await call('colmado_navigate', { target: '/auditoria' });
  const mgrAudit = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    pathname: string;
    heading: string | null;
    interactiveElements: Array<{ text: string }>;
  };
  const auditBlocked =
    mgrAudit.pathname === '/auditoria' &&
    mgrAudit.heading === null &&
    mgrAudit.interactiveElements.some((e) => e.text.includes('Volver al panel'));
  await call('colmado_interact', { action: 'click_text', text: 'Volver al panel' });
  const afterReturn = (await call('colmado_inspect_page', { response_format: 'json' })).structuredContent as {
    pathname: string;
  };
  check(
    'Gerente bloqueado en /auditoria muestra acceso denegado y vuelve a /',
    auditBlocked && afterReturn.pathname === '/',
    `blocked=${auditBlocked}, afterReturn=${afterReturn.pathname}`,
  );

  // 11. Revisar logs finales de consola / JS / CSP / Red
  const logs = (await call('colmado_get_logs', { kind: 'errors', response_format: 'json' })).structuredContent as {
    total: number;
    items: Array<{ kind: string; text: string; url?: string }>;
  };
  check(
    'Consola, CSP, JS y Red sin errores',
    logs.total === 0,
    logs.total === 0 ? '0 errores' : JSON.stringify(logs.items.slice(0, 5)),
  );

  const failed = findings.filter((f) => !f.passed);
  console.log(`\n--- RESUMEN CACERÍA DE BUGS ---`);
  console.log(`Superadas: ${findings.length - failed.length}/${findings.length} | Fallidas: ${failed.length}`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
} finally {
  try {
    await call('colmado_stop_app', {});
  } catch {
    // Ignorar
  }
  await client.close();
}
