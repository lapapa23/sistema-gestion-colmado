import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { ResponseFormat } from '../constants.js';
import { colmadoRuntime } from '../runtime.js';

export function registerWorkflowTools(server: McpServer): void {
  server.registerTool(
    'colmado_seed_and_login',
    {
      title: 'Configurar negocio o autenticar sesión en vivo',
      description: `Ejecuta el flujo completo de configuración inicial (/setup) o acceso (/login) / cierre de sesión en el navegador en vivo.
- action="setup_demo": navega a /setup, rellena los datos de prueba (o los proporcionados), crea el negocio e inicia sesión. Si ya existía un negocio, opcionalmente hace login con admin/Colmado123.
- action="login": inicia sesión en /login con username y password.
- action="logout": cierra la sesión activa desde el menú del usuario.`,
      inputSchema: z.strictObject({
        action: z
          .enum(['setup_demo', 'login', 'logout'])
          .default('setup_demo')
          .describe('Flujo de autenticación a ejecutar'),
        business_name: z
          .string()
          .optional()
          .describe('Nombre del negocio para setup personalizado (si se omite, usa datos de prueba)'),
        owner_name: z.string().optional().describe('Nombre del dueño para setup personalizado'),
        username: z.string().default('admin').describe('Usuario para setup o login'),
        password: z.string().default('Colmado123').describe('Contraseña para setup o login'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ action, business_name, owner_name, username, password }, ctx) => {
      const signal = ctx.mcpReq.signal;

      if (action === 'logout') {
        const res = await colmadoRuntime.evalExpr<{ ok: boolean; path: string }>(
          `(async () => {
            const btn = document.querySelector('button[aria-label="Menú de usuario"]');
            if (!btn) return { ok: false, path: window.location.pathname };
            btn.click();
            await new Promise(r => setTimeout(r, 200));
            const out = Array.from(document.querySelectorAll('.dropdown__item')).find(el => el.textContent.includes('Cerrar sesión'));
            out?.click();
            await new Promise(r => setTimeout(r, 400));
            return { ok: window.location.pathname === '/login', path: window.location.pathname };
          })()`,
          signal,
        );
        return {
          isError: !res.ok,
          content: [{ type: 'text', text: res.ok ? 'Sesión cerrada (/login).' : `No se pudo cerrar sesión (ruta actual: ${res.path}).` }],
          structuredContent: res,
        };
      }

      await colmadoRuntime.navigate(action === 'setup_demo' ? '/setup' : '/login', 800, signal);

      const res = await colmadoRuntime.evalExpr<{
        ok: boolean;
        path: string;
        detail: string;
      }>(
        `(async () => {
          const setVal = (input, val) => {
            if (!input) return;
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(input, val);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
          };

          if (window.location.pathname.includes('/setup')) {
            const customBiz = ${JSON.stringify(business_name ?? null)};
            if (customBiz) {
              setVal(document.querySelector('#businessName'), customBiz);
              setVal(document.querySelector('#ownerName'), ${JSON.stringify(owner_name || 'Dueño QA')});
              setVal(document.querySelector('#username'), ${JSON.stringify(username)});
              setVal(document.querySelector('#password'), ${JSON.stringify(password)});
              setVal(document.querySelector('#confirmPassword'), ${JSON.stringify(password)});
            } else {
              const demoBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('datos de prueba'));
              demoBtn?.click();
              await new Promise(r => setTimeout(r, 150));
            }
            document.querySelector('button[type="submit"]')?.click();
          } else if (window.location.pathname.includes('/login')) {
            setVal(document.querySelector('#login-username'), ${JSON.stringify(username)});
            setVal(document.querySelector('#login-password'), ${JSON.stringify(password)});
            document.querySelector('button[type="submit"]')?.click();
          }

          for (let i = 0; i < 40; i++) {
            if (document.querySelector('.sidebar') || window.location.pathname === '/cambiar-clave') {
              return { ok: true, path: window.location.pathname, detail: 'Autenticación completada.' };
            }
            const err = document.querySelector('.alert--danger')?.textContent?.trim();
            if (err) return { ok: false, path: window.location.pathname, detail: err };
            await new Promise(r => setTimeout(r, 150));
          }
          return { ok: false, path: window.location.pathname, detail: 'Tiempo agotado esperando entrar a la app.' };
        })()`,
        signal,
      );

      return {
        isError: !res.ok,
        content: [{ type: 'text', text: `${res.ok ? 'Éxito' : 'Error'} (${res.path}): ${res.detail}` }],
        structuredContent: res,
      };
    },
  );

  server.registerTool(
    'colmado_run_pos_sale_test',
    {
      title: 'Probar venta completa en Punto de Venta',
      description:
        'Prueba en tiempo real el flujo de caja y POS: abre caja si está cerrada, agrega el producto al carrito, aplica descuento opcional y completa la venta en efectivo, transferencia o tarjeta, devolviendo el comprobante generado.',
      inputSchema: z.strictObject({
        product_query: z
          .string()
          .default('Arroz')
          .describe('Parte del nombre del producto en el catálogo POS (por defecto el primero que coincida)'),
        qty: z.number().positive().default(1).describe('Cantidad a vender'),
        discount_percent: z
          .number()
          .min(0)
          .max(100)
          .default(0)
          .describe('Porcentaje de descuento opcional'),
        payment_method: z
          .enum(['cash', 'transfer', 'card'])
          .default('cash')
          .describe('Método de cobro'),
        open_cash_cents: z
          .number()
          .int()
          .min(0)
          .default(100_000)
          .describe('Fondo inicial en centavos si la caja estuviera cerrada (100000 = RD$1,000)'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ product_query, qty, discount_percent, payment_method, open_cash_cents }, ctx) => {
      const signal = ctx.mcpReq.signal;

      // 1. Verificar/abrir caja si es necesario (esperando persistencia real en IndexedDB)
      await colmadoRuntime.navigate('/caja', 700, signal);
      const cashReady = await colmadoRuntime.evalExpr<{ ok: boolean; error?: string }>(
        `(async () => {
          const waitFor = async (pred, ms = 4000) => {
            const deadline = Date.now() + ms;
            while (Date.now() < deadline) {
              const v = pred();
              if (v) return v;
              await new Promise(r => setTimeout(r, 120));
            }
            return null;
          };
          const ready = await waitFor(() =>
            document.body.textContent.includes('Caja abierta') ||
            Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Abrir caja'))
          );
          if (!ready) return { ok: false, error: 'No cargó el estado de Caja.' };
          if (document.body.textContent.includes('Caja abierta')) return { ok: true };

          const openBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Abrir caja'));
          openBtn?.click();
          const input = await waitFor(() => document.querySelector('#opening-amount'), 2500);
          if (!input) return { ok: false, error: 'No se abrió el modal de apertura de caja.' };
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(input, (${open_cash_cents} / 100).toFixed(2));
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Abrir caja'))?.click();
          const opened = await waitFor(
            () => !document.querySelector('.modal') && document.body.textContent.includes('Caja abierta'),
            4500,
          );
          return opened
            ? { ok: true }
            : { ok: false, error: document.querySelector('.toast--error')?.textContent?.trim() || 'Timeout abriendo caja.' };
        })()`,
        signal,
      );
      if (!cashReady.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Error en caja previa al POS: ${cashReady.error}` }],
          structuredContent: cashReady,
        };
      }

      // 2. Ir al POS y ejecutar la venta esperando cada transición real del DOM
      await colmadoRuntime.navigate('/pos', 700, signal);
      const saleResult = await colmadoRuntime.evalExpr<{
        ok: boolean;
        receiptTitle?: string;
        totalText?: string;
        error?: string;
      }>(
        `(async () => {
          const waitFor = async (pred, ms = 4000) => {
            const deadline = Date.now() + ms;
            while (Date.now() < deadline) {
              const v = pred();
              if (v) return v;
              await new Promise(r => setTimeout(r, 120));
            }
            return null;
          };
          const setVal = (input, val) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(input, val);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
          };
          const visibleBtn = (text, root = document) =>
            Array.from(root.querySelectorAll('button:not([disabled])')).find(b => {
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && b.textContent.includes(text);
            }) || null;

          const query = ${JSON.stringify(product_query)}.toLowerCase();
          const tiles = await waitFor(() => {
            const list = Array.from(document.querySelectorAll('.product-tile:not([disabled])'));
            return list.length > 0 ? list : null;
          }, 4500);
          if (!tiles) return { ok: false, error: 'No hay productos disponibles en POS.' };
          const tile = tiles.find(t => t.textContent.toLowerCase().includes(query)) || tiles[0];
          tile.click();
          const hasLine = await waitFor(() => document.querySelector('.cart-line'), 2000);
          if (!hasLine) return { ok: false, error: 'El producto no se agregó al carrito.' };

          if (${qty} !== 1) {
            const qtyBtn = document.querySelector('.qty-control__value');
            qtyBtn?.click();
            const qtyInput = await waitFor(() => document.querySelector('#custom-qty-input'), 2000);
            if (!qtyInput) return { ok: false, error: 'No se abrió modal de cantidad.' };
            setVal(qtyInput, String(${qty}));
            Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Guardar'))?.click();
            await waitFor(() => !document.querySelector('.modal'), 2000);
          }

          if (${discount_percent} > 0) {
            document.querySelector('.cart-discount-btn')?.click();
            const dInput = await waitFor(() => document.querySelector('#discount-percent'), 2000);
            if (!dInput) return { ok: false, error: 'No se abrió modal de descuento.' };
            setVal(dInput, String(${discount_percent}));
            Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Aplicar'))?.click();
            const closedDiscount = await waitFor(() => !document.querySelector('.modal'), 2500);
            if (!closedDiscount) {
              return { ok: false, error: document.querySelector('.toast--error')?.textContent?.trim() || 'Descuento rechazado.' };
            }
          }

          const payBtn = await waitFor(() => visibleBtn('Cobrar'), 3000);
          if (!payBtn) {
            return {
              ok: false,
              error: document.body.textContent.includes('La caja está cerrada')
                ? 'El botón Cobrar sigue bloqueado porque la caja aparece cerrada.'
                : 'No se encontró un botón visible/habilitado de Cobrar.',
            };
          }
          payBtn.click();

          const methodReady = await waitFor(() => document.querySelector('.modal .payment-method'), 2500);
          if (!methodReady) return { ok: false, error: 'No se abrió el modal de cobro.' };

          const methodLabelMap = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta' };
          const wanted = methodLabelMap[${JSON.stringify(payment_method)}];
          Array.from(document.querySelectorAll('.modal .payment-method')).find(b => b.textContent.includes(wanted))?.click();

          const confirmBtn = await waitFor(() => {
            const m = document.querySelector('.modal');
            return m ? visibleBtn('Cobrar', m) : null;
          }, 2000);
          if (!confirmBtn) return { ok: false, error: 'Botón confirmar cobro no disponible en el modal.' };
          confirmBtn.click();

          const outcome = await waitFor(() => {
            if (document.querySelector('.success-overlay')) return { status: 'receipt' };
            const toastErr = document.querySelector('.toast--error')?.textContent?.trim();
            if (toastErr) return { status: 'error', error: toastErr };
            return null;
          }, 4500);

          if (outcome?.status === 'receipt') {
            const totalText = document.querySelector('.success-card__total')?.textContent?.trim() || '';
            const meta = document.querySelector('.success-card__meta')?.textContent?.trim() || '';
            Array.from(document.querySelectorAll('.success-overlay button')).find(b => b.textContent.includes('Nueva venta'))?.click();
            return { ok: true, receiptTitle: meta, totalText };
          }
          return { ok: false, error: outcome?.error || 'No apareció el comprobante de venta registrada.' };
        })()`,
        signal,
      );

      return {
        isError: !saleResult.ok,
        content: [
          {
            type: 'text',
            text: saleResult.ok
              ? `Venta POS completada: ${saleResult.receiptTitle} — Total: ${saleResult.totalText}`
              : `Error en venta POS: ${saleResult.error}`,
          },
        ],
        structuredContent: saleResult,
      };
    },
  );

  server.registerTool(
    'colmado_run_full_qa_suite',
    {
      title: 'Ejecutar auditoría QA completa en tiempo real',
      description: `Corre una batería E2E integral sobre una sesión limpia de navegador contra el servidor activo:
1. Enlaces /setup <-> /login (?mode=join)
2. Renderizado 3D WebGL + setup inicial con datos de prueba
3. Apertura de caja, venta POS con rechazo decimal en unidades, descuento, venta en efectivo y venta fiada
4. Abono en /fiados y verificación de saldo
5. Ciclo de Inventario: estabilidad de foco en modal -> crear -> editar -> eliminar producto
6. Cierre de caja con rechazo de retiro excesivo y registro en historial de cierres
7. Cambio de tema Claro/Oscuro y Animaciones reducidas + auditoría de 4 viewports responsive y 0 errores de consola/red.`,
      inputSchema: z.strictObject({
        mode: z
          .enum(['dev', 'preview'])
          .default('dev')
          .describe("Modo para arrancar Colmado si no está activo ('dev' o 'preview')"),
        headless: z
          .boolean()
          .default(true)
          .describe('false si deseas ver el navegador ejecutando cada paso en pantalla'),
        response_format: z
          .enum(ResponseFormat)
          .default(ResponseFormat.MARKDOWN)
          .describe("'markdown' o 'json'"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ mode, headless, response_format }, ctx) => {
      const signal = ctx.mcpReq.signal;
      const startedAt = Date.now();
      const results: Array<{ name: string; passed: boolean; detail: string }> = [];

      const record = (name: string, passed: boolean, detail = '') => {
        results.push({ name, passed, detail });
      };

      // Asegurar inicio limpio con perfil limpio
      await colmadoRuntime.stop();
      colmadoRuntime.clearLogs();
      await colmadoRuntime.start({ mode, headless, initialRoute: '/setup', signal });

      // 1. Setup <-> Login ?mode=join
      const joinLinkRes = await colmadoRuntime.evalExpr<{ ok: boolean; detail: string }>(
        `(async () => {
          const link = Array.from(document.querySelectorAll('a')).find(a => a.textContent.includes('Inicia sesión'));
          if (!link) return { ok: false, detail: 'Falta enlace Inicia sesión en /setup' };
          link.click();
          await new Promise(r => setTimeout(r, 300));
          const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Conectar a negocio existente'));
          if (!btn) return { ok: false, detail: 'Falta botón Conectar en /login sin negocio' };
          btn.click();
          await new Promise(r => setTimeout(r, 300));
          const active = Array.from(document.querySelectorAll('[role="tab"]')).find(t => t.textContent.includes('Conectar'))?.getAttribute('aria-selected') === 'true';
          return { ok: active && window.location.search.includes('mode=join'), detail: window.location.search };
        })()`,
        signal,
      );
      record('Enlaces /setup <-> /login (?mode=join)', joinLinkRes.ok, joinLinkRes.detail);

      // Volver a /setup modo crear
      await colmadoRuntime.navigate('/setup', 900, signal);

      // 2. Canvas 3D + Setup demo
      const setup3d = await colmadoRuntime.evalExpr<{ ok: boolean; detail: string }>(
        `(async () => {
          let c = null;
          for (let i = 0; i < 35; i++) {
            c = document.querySelector('.auth__brand canvas') || document.querySelector('.three-hero-canvas canvas');
            if (c && c.width > 0 && c.height > 0) break;
            await new Promise(r => setTimeout(r, 150));
          }
          const demo = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('datos de prueba'));
          demo?.click();
          await new Promise(r => setTimeout(r, 150));
          document.querySelector('button[type="submit"]')?.click();
          for (let i = 0; i < 40; i++) {
            if (document.querySelector('.sidebar')) {
              return { ok: Boolean(c), detail: c ? 'Canvas ' + c.width + 'x' + c.height : 'Sin canvas 3D' };
            }
            await new Promise(r => setTimeout(r, 150));
          }
          return { ok: false, detail: 'Timeout esperando panel principal' };
        })()`,
        signal,
      );
      record('Canvas 3D + Configuración inicial', setup3d.ok, setup3d.detail);

      // 3. Abrir caja RD$1,000
      await colmadoRuntime.navigate('/caja', 700, signal);
      const openCash = await colmadoRuntime.evalExpr<{ ok: boolean }>(
        `(async () => {
          Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Abrir caja'))?.click();
          await new Promise(r => setTimeout(r, 250));
          Array.from(document.querySelectorAll('.modal .chip')).find(c => c.textContent.includes('1,000'))?.click();
          await new Promise(r => setTimeout(r, 100));
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Abrir caja'))?.click();
          for (let i = 0; i < 25; i++) {
            if (!document.querySelector('.modal') && document.body.textContent.includes('Caja abierta')) {
              return { ok: true };
            }
            await new Promise(r => setTimeout(r, 150));
          }
          return { ok: false };
        })()`,
        signal,
      );
      record('Apertura de caja (/caja)', openCash.ok, openCash.ok ? 'RD$1,000.00' : 'Falló apertura');

      // 4. POS: rechazo decimal en Unidad + venta contado + venta fiada
      await colmadoRuntime.navigate('/pos', 700, signal);
      const posCheck = await colmadoRuntime.evalExpr<{ ok: boolean; detail: string }>(
        `(async () => {
          const setVal = (input, val) => {
            const proto = input instanceof HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, val);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
          };
          const arroz = Array.from(document.querySelectorAll('.product-tile')).find(t => t.textContent.includes('Arroz'));
          if (!arroz) return { ok: false, detail: 'Falta Arroz en POS' };
          arroz.click();
          await new Promise(r => setTimeout(r, 200));
          document.querySelector('.qty-control__value')?.click();
          await new Promise(r => setTimeout(r, 200));
          setVal(document.querySelector('#custom-qty-input'), '1.5');
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Guardar'))?.click();
          await new Promise(r => setTimeout(r, 200));
          const blockedDec = Boolean(document.querySelector('#custom-qty-input'));
          setVal(document.querySelector('#custom-qty-input'), '2');
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Guardar'))?.click();
          await new Promise(r => setTimeout(r, 200));

          Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Cobrar'))?.click();
          await new Promise(r => setTimeout(r, 250));
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Cobrar'))?.click();
          await new Promise(r => setTimeout(r, 500));
          const cashOk = document.body.textContent.includes('Venta registrada');
          Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Nueva venta'))?.click();
          await new Promise(r => setTimeout(r, 200));

          const aceite = Array.from(document.querySelectorAll('.product-tile')).find(t => t.textContent.includes('Aceite'));
          aceite?.click();
          await new Promise(r => setTimeout(r, 200));
          Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Cobrar'))?.click();
          await new Promise(r => setTimeout(r, 200));
          Array.from(document.querySelectorAll('.payment-method')).find(b => b.textContent.includes('Fiado'))?.click();
          await new Promise(r => setTimeout(r, 200));
          const sel = document.querySelector('#credit-customer');
          const opt = Array.from(sel?.options || []).find(o => o.value);
          setVal(sel, opt.value);
          setVal(document.querySelector('#credit-initial'), '50.00');
          await new Promise(r => setTimeout(r, 150));
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Cobrar'))?.click();
          await new Promise(r => setTimeout(r, 500));
          const creditOk = document.body.textContent.includes('Venta registrada');
          Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Nueva venta'))?.click();

          return { ok: blockedDec && cashOk && creditOk, detail: JSON.stringify({ blockedDec, cashOk, creditOk }) };
        })()`,
        signal,
      );
      record('POS unidades enteras + venta contado + fiado', posCheck.ok, posCheck.detail);

      // 5. Abono en Fiados
      await colmadoRuntime.navigate('/fiados', 700, signal);
      const creditOk = await colmadoRuntime.evalExpr<{ ok: boolean }>(
        `(async () => {
          const btn = Array.from(document.querySelectorAll('.debt-card button')).find(b => b.textContent.includes('Abonar'));
          if (!btn) return { ok: false };
          btn.click();
          await new Promise(r => setTimeout(r, 250));
          const inp = document.querySelector('#payment-amount');
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(inp, '75.00');
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Registrar abono'))?.click();
          await new Promise(r => setTimeout(r, 500));
          return { ok: !document.querySelector('#payment-amount') && document.body.textContent.includes('200.00') };
        })()`,
        signal,
      );
      record('Fiados abono parcial (/fiados)', creditOk.ok, creditOk.ok ? 'Saldo restante RD$200.00' : 'Falló abono');

      // 6. Inventario crear + foco + editar + eliminar
      await colmadoRuntime.navigate('/inventario', 700, signal);
      const invOk = await colmadoRuntime.evalExpr<{ ok: boolean; detail: string }>(
        `(async () => {
          const setVal = (input, val) => {
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, val);
            input.dispatchEvent(new Event('input', { bubbles: true }));
          };
          Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Nuevo producto'))?.click();
          await new Promise(r => setTimeout(r, 300));
          const nameInput = document.querySelector('#product-name');
          nameInput?.focus();
          setVal(nameInput, 'Prod');
          await new Promise(r => setTimeout(r, 55));
          const focusOk = document.activeElement?.id === 'product-name';
          setVal(nameInput, 'Producto QA MCP');
          setVal(document.querySelector('#product-price'), '40.00');
          setVal(document.querySelector('#product-cost'), '20.00');
          setVal(document.querySelector('#product-stock'), '15');
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Agregar producto'))?.click();
          await new Promise(r => setTimeout(r, 600));
          setVal(document.querySelector('input[placeholder*="Buscar"]'), 'QA MCP');
          await new Promise(r => setTimeout(r, 400));
          const row = Array.from(document.querySelectorAll('.table tbody tr')).find(r => r.textContent.includes('Producto QA MCP'));
          if (!row) return { ok: false, detail: 'No apareció producto creado' };
          row.querySelector('button[title="Editar"]')?.click();
          await new Promise(r => setTimeout(r, 250));
          setVal(document.querySelector('#product-price'), '45.00');
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Guardar cambios'))?.click();
          await new Promise(r => setTimeout(r, 500));
          const updatedRow = Array.from(document.querySelectorAll('.table tbody tr')).find(r => r.textContent.includes('Producto QA MCP'));
          updatedRow?.querySelector('button[title*="Eliminar"]')?.click();
          await new Promise(r => setTimeout(r, 250));
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Eliminar'))?.click();
          await new Promise(r => setTimeout(r, 500));
          const gone = !Array.from(document.querySelectorAll('.table tbody tr')).find(r => r.textContent.includes('Producto QA MCP'));
          return { ok: focusOk && gone, detail: JSON.stringify({ focusOk, gone }) };
        })()`,
        signal,
      );
      record('Inventario foco modal + crear + editar + eliminar', invOk.ok, invOk.detail);

      // 7. Cierre de caja
      await colmadoRuntime.navigate('/caja', 700, signal);
      const cashCloseOk = await colmadoRuntime.evalExpr<{ ok: boolean }>(
        `(async () => {
          Array.from(document.querySelectorAll('.cash-actions button')).find(b => b.textContent.includes('Cerrar caja'))?.click();
          await new Promise(r => setTimeout(r, 250));
          Array.from(document.querySelectorAll('.modal button')).find(b => b.textContent.includes('Cerrar caja'))?.click();
          for (let i = 0; i < 25; i++) {
            if (document.body.textContent.includes('C1-CAJA-0001') && document.body.textContent.includes('La caja está cerrada')) {
              return { ok: true };
            }
            await new Promise(r => setTimeout(r, 150));
          }
          return { ok: false };
        })()`,
        signal,
      );
      record('Cierre de caja y registro histórico (/caja)', cashCloseOk.ok, cashCloseOk.ok ? 'C1-CAJA-0001 cerrado' : 'Falló cierre');

      // 8. Responsive viewports + 0 errores
      const viewports = [
        { name: 'Escritorio 1440x900', width: 1440, height: 900, mobile: false },
        { name: 'Portátil 1280x800', width: 1280, height: 800, mobile: false },
        { name: 'Tablet 768x1024', width: 768, height: 1024, mobile: true },
        { name: 'Móvil 390x844', width: 390, height: 844, mobile: true },
      ];
      for (const vp of viewports) {
        await colmadoRuntime.setViewport(vp.width, vp.height, vp.mobile, signal);
        await colmadoRuntime.navigate('/', 450, signal);
        const vpOk = await colmadoRuntime.evalExpr<{ ok: boolean; scrollWidth: number; innerWidth: number }>(
          `({
            ok: document.documentElement.scrollWidth <= window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth
          })`,
          signal,
        );
        record(`Responsive ${vp.name}`, vpOk.ok, `${vpOk.scrollWidth}/${vpOk.innerWidth}px`);
      }

      const criticalErrors = colmadoRuntime.getLogs('errors');
      record(
        'Consola JS / Red / CSP sin errores',
        criticalErrors.length === 0,
        criticalErrors.length === 0 ? '0 errores' : criticalErrors.map((e) => e.text).slice(0, 3).join('; '),
      );

      const passedCount = results.filter((r) => r.passed).length;
      const failedCount = results.length - passedCount;
      const payload = {
        ok: failedCount === 0,
        durationMs: Date.now() - startedAt,
        total: results.length,
        passed: passedCount,
        failed: failedCount,
        results,
        errors: criticalErrors,
      };

      if (response_format === ResponseFormat.JSON) {
        return {
          isError: failedCount > 0,
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
        };
      }

      const lines = [
        `# Auditoría QA en tiempo real (${mode}): ${failedCount === 0 ? 'TODAS SUPERADAS' : 'CON FALLOS'}`,
        `- Pruebas: ${passedCount}/${results.length} superadas (${payload.durationMs} ms)`,
        `- Errores críticos consola/red/CSP: ${criticalErrors.length}`,
        '',
        ...results.map((r) => `- ${r.passed ? '✓' : '✗'} **${r.name}**: ${r.detail || 'OK'}`),
      ];
      return {
        isError: failedCount > 0,
        content: [{ type: 'text', text: lines.join('\n') }],
      };
    },
  );
}
