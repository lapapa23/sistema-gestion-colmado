import { completable, type McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { COLMADO_ROUTES } from './constants.js';
import { colmadoRuntime } from './runtime.js';

export function registerResourcesAndPrompts(server: McpServer): void {
  server.registerResource(
    'colmado-status',
    'colmado://status',
    {
      title: 'Estado en vivo de Colmado',
      description: 'JSON en tiempo real del servidor web, navegador CDP y contadores de errores.',
      mimeType: 'application/json',
    },
    async (uri, ctx) => {
      const status = await colmadoRuntime.getStatus(ctx.mcpReq.signal);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(status, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    'colmado-routes',
    'colmado://routes',
    {
      title: 'Mapa de rutas de Colmado',
      description: 'Lista de rutas disponibles en la aplicación web Colmado.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(COLMADO_ROUTES, null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    'colmado-recent-logs',
    'colmado://logs/recent',
    {
      title: 'Logs y errores recientes',
      description: 'Últimos 100 eventos de consola, excepciones JS, CSP y red capturados en vivo.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const recent = colmadoRuntime.getLogs('all').slice(-100);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(recent, null, 2),
          },
        ],
      };
    },
  );

  const FOCUS_MODES = ['completa', 'rapida', 'responsive', 'seguridad'] as const;

  server.registerPrompt(
    'colmado_qa_audit',
    {
      title: 'Auditoría QA en tiempo real de Colmado',
      description: 'Guía paso a paso para ejecutar pruebas en vivo sobre la app Colmado usando las herramientas MCP.',
      argsSchema: {
        enfoque: completable(
          z.string().default('completa').describe('Tipo de auditoría: completa, rapida, responsive o seguridad'),
          (val = '') => FOCUS_MODES.filter((mode) => mode.startsWith(val)),
        ),
      },
    },
    async ({ enfoque }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Realiza una inspección QA en tiempo real sobre Colmado con enfoque "${enfoque}":`,
              '1. Llama a colmado_run_checks (target="all") para comprobar TypeScript, Vitest y Vite build.',
              '2. Llama a colmado_start_app (mode="preview", headless=false si deseas observarlo en pantalla, o true).',
              '3. Ejecuta colmado_run_full_qa_suite o prueba rutas clave con colmado_navigate + colmado_inspect_page + colmado_interact.',
              '4. Revisa colmado_get_logs (kind="errors") para confirmar 0 errores de consola, CSP y red.',
              '5. Llama a colmado_stop_app al concluir y presenta el informe con hallazgos exactos.',
            ].join('\n'),
          },
        },
      ],
    }),
  );
}
