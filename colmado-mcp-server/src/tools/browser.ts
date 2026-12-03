import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { ResponseFormat, VIEWPORT_PRESETS } from '../constants.js';
import { colmadoRuntime } from '../runtime.js';

interface PageInspection {
  url: string;
  pathname: string;
  title: string;
  screenType: 'setup' | 'login' | 'lockscreen' | 'change-password' | 'app' | 'other';
  theme: string | null;
  motion: string | null;
  heading: string | null;
  cashStatusText: string | null;
  cartCount: number;
  alerts: string[];
  toasts: string[];
  activeModalTitle: string | null;
  successReceipt: {
    title: string;
    meta: string;
    totalText: string;
    changeText: string | null;
  } | null;
  activeElementId: string | null;
  threeCanvases: Array<{ selector: string; width: number; height: number }>;
  responsive: {
    scrollWidth: number;
    innerWidth: number;
    hasHorizontalOverflow: boolean;
    posCartBottomNavOverlap: boolean;
  };
  interactiveElements: Array<{ tag: string; text: string; selectorHint: string }>;
  recentErrorCount: number;
}

const INSPECT_SCRIPT = `(() => {
  const pathname = window.location.pathname;
  const bodyText = document.body?.innerText || '';
  let screenType = 'other';
  if (document.querySelector('.lock-screen')) screenType = 'lockscreen';
  else if (pathname.startsWith('/cambiar-clave')) screenType = 'change-password';
  else if (pathname.startsWith('/setup')) screenType = 'setup';
  else if (pathname.startsWith('/login')) screenType = 'login';
  else if (document.querySelector('.app-shell') || document.querySelector('.topbar')) screenType = 'app';

  const h1 = document.querySelector('h1');
  const modals = document.querySelectorAll('.modal');
  const topModal = modals.length > 0 ? modals[modals.length - 1] : null;
  const modalTitle = topModal?.querySelector('.modal__header h2, .modal__title')?.textContent?.trim() || null;
  const successOverlay = document.querySelector('.success-overlay');
  const successReceipt = successOverlay
    ? {
        title: successOverlay.querySelector('h2')?.textContent?.trim() || '',
        meta: successOverlay.querySelector('.success-card__meta')?.textContent?.trim() || '',
        totalText: successOverlay.querySelector('.success-card__total')?.textContent?.trim() || '',
        changeText: successOverlay.querySelector('.success-card__change')?.textContent?.trim() || null,
      }
    : null;
  const alerts = Array.from(document.querySelectorAll('.alert')).map((el) => el.textContent.trim().replace(/\\s+/g, ' ')).slice(0, 6);
  const toasts = Array.from(document.querySelectorAll('.toast')).map((el) => el.textContent.trim().replace(/\\s+/g, ' ')).slice(0, 6);

  const threeCanvases = Array.from(document.querySelectorAll('canvas')).map((c) => {
    const parentCls = c.parentElement?.className || '';
    return { selector: parentCls ? '.' + String(parentCls).split(' ')[0] + ' canvas' : 'canvas', width: c.width, height: c.height };
  });

  const cartPanel = document.querySelector('.pos-cart-desktop') || document.querySelector('.cart-panel');
  const bottomNav = document.querySelector('.bottom-nav');
  let posCartBottomNavOverlap = false;
  if (cartPanel && bottomNav) {
    const cr = cartPanel.getBoundingClientRect();
    const nr = bottomNav.getBoundingClientRect();
    if (cr.height > 0 && nr.height > 0 && cr.bottom > nr.top + 1) {
      posCartBottomNavOverlap = true;
    }
  }

  const cartCountText = document.querySelector('.cart-panel__count')?.textContent?.trim();
  const cartCount = cartCountText ? Number(cartCountText.replace(',', '.')) || 0 : document.querySelectorAll('.cart-line').length;

  const cashTextMatch = bodyText.match(/(Caja abierta[^\\n]*|Caja cerrada|La caja está cerrada)/);

  const allInteractive = Array.from(
    document.querySelectorAll('button:not([disabled]), a[href], [role="tab"], input:not([type="hidden"]), select')
  ).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });

  // Priorizar controles dentro de modales u overlays activos para nunca perderlos por límite de lista
  allInteractive.sort((a, b) => {
    const aOverlay = a.closest('.modal, .success-overlay') ? 0 : 1;
    const bOverlay = b.closest('.modal, .success-overlay') ? 0 : 1;
    return aOverlay - bOverlay;
  });

  const interactiveElements = allInteractive
    .slice(0, 60)
    .map((el) => {
      const tag = el.tagName.toLowerCase();
      const text = (el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().replace(/\\s+/g, ' ').slice(0, 60);
      const id = el.id ? '#' + el.id : '';
      const cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/)[0] : '';
      return { tag, text, selectorHint: id || cls || tag };
    });

  return {
    url: window.location.href,
    pathname,
    title: document.title || '',
    screenType,
    theme: document.documentElement.dataset.theme || null,
    motion: document.documentElement.dataset.motion || 'full',
    heading: h1 ? h1.textContent.trim() : null,
    cashStatusText: cashTextMatch ? cashTextMatch[0] : null,
    cartCount,
    alerts,
    toasts,
    activeModalTitle: modalTitle,
    successReceipt,
    activeElementId: document.activeElement?.id || null,
    threeCanvases,
    responsive: {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      posCartBottomNavOverlap,
    },
    interactiveElements,
  };
})()`;

export function registerBrowserTools(server: McpServer): void {
  server.registerTool(
    'colmado_navigate',
    {
      title: 'Navegar a una ruta de Colmado',
      description:
        'Navega en el navegador vivo a una ruta de Colmado (ej. "/pos", "/inventario", "/fiados", "/caja", "/reportes", "/ajustes", "/auditoria", "/setup", "/login") o URL completa, y reporta errores nuevos.',
      inputSchema: z.strictObject({
        target: z
          .string()
          .min(1)
          .describe('Ruta relativa de Colmado (ej. "/pos") o URL completa (ej. "http://localhost:5173/setup")'),
        wait_ms: z
          .number()
          .int()
          .min(100)
          .max(10_000)
          .default(700)
          .describe('Milisegundos de espera tras navegar'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ target, wait_ms }, ctx) => {
      const result = await colmadoRuntime.navigate(target, wait_ms, ctx.mcpReq.signal);
      return {
        content: [
          {
            type: 'text',
            text: [
              `Navegado a: ${result.url}`,
              `Título: ${result.title || '—'}`,
              `Errores nuevos tras navegación: ${result.newErrors.length}`,
              ...result.newErrors.map((e) => `- [${e.kind}] ${e.text}`),
            ].join('\n'),
          },
        ],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    'colmado_inspect_page',
    {
      title: 'Inspeccionar estado vivo de la pantalla',
      description:
        'Analiza en tiempo real la vista actual de Colmado: tipo de pantalla, tema, animaciones, alertas, modal abierto, canvas 3D, métricas responsive (overflow/solapamientos) y controles interactivos disponibles.',
      inputSchema: z.strictObject({
        response_format: z
          .enum(ResponseFormat)
          .default(ResponseFormat.MARKDOWN)
          .describe("'markdown' o 'json'"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ response_format }, ctx) => {
      const raw = await colmadoRuntime.evalExpr<Omit<PageInspection, 'recentErrorCount'>>(
        INSPECT_SCRIPT,
        ctx.mcpReq.signal,
      );
      const recentErrorCount = colmadoRuntime.getLogs('errors').length;
      const data: PageInspection = { ...raw, recentErrorCount };

      if (response_format === ResponseFormat.JSON) {
        return {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: { ...data },
        };
      }

      const lines = [
        `# Inspección en vivo: ${data.pathname} (${data.screenType})`,
        `- URL: ${data.url}`,
        `- Título: ${data.title}`,
        `- Encabezado H1: ${data.heading ?? '—'}`,
        `- Tema: ${data.theme ?? '—'} | Animación: ${data.motion ?? '—'}`,
        `- Modal activo: ${data.activeModalTitle ?? 'Ninguno'}`,
        ...(data.successReceipt
          ? [`- Comprobante activo: ${data.successReceipt.title} (${data.successReceipt.meta}) — ${data.successReceipt.totalText}${data.successReceipt.changeText ? ` · ${data.successReceipt.changeText}` : ''}`]
          : []),
        `- Caja: ${data.cashStatusText ?? 'No aplica / sin texto visible'} | Carrito: ${data.cartCount}`,
        `- Canvas 3D: ${data.threeCanvases.length > 0 ? data.threeCanvases.map((c) => `${c.selector} (${c.width}x${c.height})`).join(', ') : 'Ninguno en esta vista'}`,
        `- Responsive: scrollWidth=${data.responsive.scrollWidth}px / innerWidth=${data.responsive.innerWidth}px | Overflow=${data.responsive.hasHorizontalOverflow ? 'SÍ (ERROR)' : 'No'} | Solape POS/Nav=${data.responsive.posCartBottomNavOverlap ? 'SÍ (ERROR)' : 'No'}`,
        `- Errores acumulados en sesión: ${data.recentErrorCount}`,
      ];
      if (data.alerts.length > 0) {
        lines.push('', '## Alertas visibles', ...data.alerts.map((a) => `- ${a}`));
      }
      if (data.toasts.length > 0) {
        lines.push('', '## Notificaciones (toast)', ...data.toasts.map((t) => `- ${t}`));
      }
      lines.push(
        '',
        '## Controles interactivos visibles (primeros 60)',
        ...data.interactiveElements.map((el) => `- <${el.tag}> \`${el.selectorHint}\`: ${el.text || '(sin texto)'}`),
      );

      return { content: [{ type: 'text', text: lines.join('\n') }] };
    },
  );

  server.registerTool(
    'colmado_interact',
    {
      title: 'Interactuar con la interfaz de Colmado en tiempo real',
      description: `Ejecuta acciones reales de usuario sobre la aplicación viva:
- 'click_text': hace clic en botón/enlace/producto/tab que contenga el texto indicado.
- 'click_selector': hace clic en el primer elemento coincidente con un selector CSS.
- 'fill_selector': escribe en un input/textarea/select disparando eventos reales de React.
- 'select_option': selecciona una opción en un <select> por texto parcial ('text') o por índice ('option_index').
- 'press_key': envía una tecla ('Enter', 'Escape', 'Tab', etc.) al elemento enfocado o al documento.
- 'set_viewport': cambia tamaño de pantalla a un preset ('desktop', 'laptop', 'tablet_landscape', 'tablet', 'mobile') o width/height personalizados.
- 'wait': espera unos milisegundos.`,
      inputSchema: z.strictObject({
        action: z
          .enum(['click_text', 'click_selector', 'fill_selector', 'select_option', 'press_key', 'set_viewport', 'wait'])
          .describe('Acción a ejecutar'),
        selector: z
          .string()
          .optional()
          .describe('Selector CSS (para click_selector, fill_selector o select_option, ej. "#product-name")'),
        text: z
          .string()
          .optional()
          .describe('Texto visible a buscar (para click_text o select_option) o valor a escribir (para fill_selector) o tecla (para press_key)'),
        option_index: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Índice de <option> para select_option (alternativo a text)'),
        scope_selector: z
          .string()
          .optional()
          .describe('Selector contenedor opcional para click_text (ej. ".modal" para pulsar botones dentro del modal activo)'),
        viewport_preset: z
          .enum(['desktop', 'laptop', 'tablet_landscape', 'tablet', 'mobile'])
          .optional()
          .describe('Preset de pantalla para set_viewport'),
        width: z.number().int().min(280).max(3840).optional().describe('Ancho personalizado para set_viewport'),
        height: z.number().int().min(320).max(2160).optional().describe('Alto personalizado para set_viewport'),
        mobile: z.boolean().optional().describe('Simular dispositivo táctil para set_viewport personalizado'),
        wait_ms: z.number().int().min(50).max(10_000).default(250).describe('Espera posterior en ms'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args, ctx) => {
      const signal = ctx.mcpReq.signal;

      if (args.action === 'set_viewport') {
        const preset = args.viewport_preset ? VIEWPORT_PRESETS[args.viewport_preset] : null;
        const width = args.width ?? preset?.width ?? 1440;
        const height = args.height ?? preset?.height ?? 900;
        const mobile = args.mobile ?? preset?.mobile ?? width <= 1040;
        const vp = await colmadoRuntime.setViewport(width, height, mobile, signal);
        return {
          content: [
            {
              type: 'text',
              text: `Viewport actualizado a ${vp.width}x${vp.height} (mobile=${vp.mobile}).`,
            },
          ],
          structuredContent: { ...vp },
        };
      }

      if (args.action === 'wait') {
        await new Promise((r) => setTimeout(r, args.wait_ms));
        return { content: [{ type: 'text', text: `Espera de ${args.wait_ms} ms completada.` }] };
      }

      if (args.action === 'press_key') {
        const key = args.text || 'Enter';
        const res = await colmadoRuntime.evalExpr<{ key: string; target: string }>(
          `(() => {
            const el = document.activeElement || document.body;
            el.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }));
            el.dispatchEvent(new KeyboardEvent('keyup', { key: ${JSON.stringify(key)}, bubbles: true }));
            return { key: ${JSON.stringify(key)}, target: el.tagName + (el.id ? '#' + el.id : '') };
          })()`,
          signal,
        );
        await new Promise((r) => setTimeout(r, args.wait_ms));
        return {
          content: [{ type: 'text', text: `Tecla '${res.key}' enviada a ${res.target}.` }],
        };
      }

      if (args.action === 'click_text') {
        if (!args.text) {
          throw new Error("El parámetro 'text' es obligatorio para action='click_text'.");
        }
        const scope = args.scope_selector ? JSON.stringify(args.scope_selector) : 'null';
        const res = await colmadoRuntime.evalExpr<{ ok: boolean; clickedText?: string; error?: string }>(
          `(() => {
            const scopedNodes = ${scope} ? document.querySelectorAll(${scope}) : [];
            const root = ${scope} ? (scopedNodes.length > 0 ? scopedNodes[scopedNodes.length - 1] : null) : document;
            if (!root) return { ok: false, error: 'Contenedor scope_selector no encontrado.' };
            const target = ${JSON.stringify(args.text)}.toLowerCase();
            const candidates = Array.from(root.querySelectorAll('button:not([disabled]), a[href], [role="tab"], .product-tile:not([disabled]), .chip, .tab, .theme-option'));
            const match = candidates.find((el) => {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) return false;
              const label = (el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().toLowerCase();
              return label.includes(target);
            });
            if (!match) return { ok: false, error: 'No se encontró un elemento visible con texto: ' + ${JSON.stringify(args.text)} };
            match.click();
            return { ok: true, clickedText: (match.textContent || match.getAttribute('aria-label') || '').trim().slice(0, 80) };
          })()`,
          signal,
        );
        await new Promise((r) => setTimeout(r, args.wait_ms));
        if (!res.ok) throw new Error(res.error || 'No se pudo hacer clic.');
        return { content: [{ type: 'text', text: `Clic realizado en: "${res.clickedText}".` }] };
      }

      if (args.action === 'click_selector') {
        if (!args.selector) {
          throw new Error("El parámetro 'selector' es obligatorio para action='click_selector'.");
        }
        const res = await colmadoRuntime.evalExpr<{ ok: boolean; error?: string }>(
          `(() => {
            const el = document.querySelector(${JSON.stringify(args.selector)});
            if (!el) return { ok: false, error: 'Selector no encontrado: ' + ${JSON.stringify(args.selector)} };
            el.click();
            return { ok: true };
          })()`,
          signal,
        );
        await new Promise((r) => setTimeout(r, args.wait_ms));
        if (!res.ok) throw new Error(res.error || 'Fallo al hacer clic.');
        return { content: [{ type: 'text', text: `Clic ejecutado en '${args.selector}'.` }] };
      }

      if (args.action === 'select_option') {
        if (!args.selector) {
          throw new Error("El parámetro 'selector' es obligatorio para action='select_option'.");
        }
        const res = await colmadoRuntime.evalExpr<{ ok: boolean; label?: string; error?: string }>(
          `(() => {
            const sel = document.querySelector(${JSON.stringify(args.selector)});
            if (!(sel instanceof HTMLSelectElement)) {
              return { ok: false, error: 'Selector no es un <select>: ' + ${JSON.stringify(args.selector)} };
            }
            const opts = Array.from(sel.options);
            const wantedText = ${JSON.stringify(args.text ?? null)};
            const wantedIndex = ${JSON.stringify(args.option_index ?? null)};
            let target = null;
            if (wantedText) {
              const lower = wantedText.toLowerCase();
              target = opts.find((o) => o.text.toLowerCase().includes(lower) || o.value.toLowerCase() === lower) || null;
            } else if (typeof wantedIndex === 'number') {
              target = opts[wantedIndex] || null;
            } else {
              target = opts.find((o) => o.value !== '') || opts[0] || null;
            }
            if (!target) return { ok: false, error: 'Opción no encontrada en ' + ${JSON.stringify(args.selector)} };
            const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
            setter?.call(sel, target.value);
            sel.dispatchEvent(new Event('input', { bubbles: true }));
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true, label: target.text };
          })()`,
          signal,
        );
        await new Promise((r) => setTimeout(r, args.wait_ms));
        if (!res.ok) throw new Error(res.error || 'No se pudo seleccionar la opción.');
        return { content: [{ type: 'text', text: `Opción seleccionada en '${args.selector}': "${res.label}".` }] };
      }

      // fill_selector
      if (!args.selector || args.text === undefined) {
        throw new Error("Para 'fill_selector' se requieren 'selector' y 'text'.");
      }
      const res = await colmadoRuntime.evalExpr<{ ok: boolean; error?: string; activeElementId?: string }>(
        `(() => {
          const el = document.querySelector(${JSON.stringify(args.selector)});
          if (!el) return { ok: false, error: 'Selector no encontrado: ' + ${JSON.stringify(args.selector)} };
          el.focus();
          const proto = el instanceof HTMLTextAreaElement
            ? window.HTMLTextAreaElement.prototype
            : el instanceof HTMLSelectElement
              ? window.HTMLSelectElement.prototype
              : window.HTMLInputElement.prototype;
          const desc = Object.getOwnPropertyDescriptor(proto, 'value');
          if (!desc || !desc.set) return { ok: false, error: 'El elemento no soporta asignación de value.' };
          desc.set.call(el, ${JSON.stringify(args.text)});
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true, activeElementId: document.activeElement?.id || '' };
        })()`,
        signal,
      );
      await new Promise((r) => setTimeout(r, args.wait_ms));
      if (!res.ok) throw new Error(res.error || 'Error rellenando el campo.');
      return {
        content: [
          {
            type: 'text',
            text: `Campo '${args.selector}' actualizado. Foco actual: ${res.activeElementId || '(sin id)'}.`,
          },
        ],
      };
    },
  );

  server.registerTool(
    'colmado_take_screenshot',
    {
      title: 'Capturar pantalla en vivo',
      description:
        'Toma una captura PNG del navegador vivo y la guarda en .mcp-screenshots/ dentro del proyecto (o en la ruta relativa indicada). Opcionalmente incluye la imagen en base64.',
      inputSchema: z.strictObject({
        output_path: z
          .string()
          .optional()
          .describe('Ruta relativa dentro del proyecto para guardar el PNG (opcional)'),
        include_image: z
          .boolean()
          .default(false)
          .describe('Si es true, adjunta además el bloque de imagen MCP PNG'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ output_path, include_image }, ctx) => {
      const shot = await colmadoRuntime.captureScreenshot(output_path, ctx.mcpReq.signal);
      if (include_image) {
        return {
          content: [
            {
              type: 'text',
              text: `Captura guardada en: ${shot.filePath} (${shot.bytes} bytes).`,
            },
            {
              type: 'image',
              data: shot.base64,
              mimeType: 'image/png',
            },
          ],
        };
      }
      return {
        content: [
          {
            type: 'text',
            text: `Captura PNG guardada en: ${shot.filePath} (${shot.bytes} bytes).`,
          },
        ],
        structuredContent: { filePath: shot.filePath, bytes: shot.bytes },
      };
    },
  );
}
