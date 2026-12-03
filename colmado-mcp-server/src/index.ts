#!/usr/bin/env node
/**
 * Servidor MCP de Colmado para pruebas en tiempo real (stdio por defecto, Streamable HTTP con --http o TRANSPORT=http).
 */
import { createMcpExpressApp, requireBearerAuth, type OAuthTokenVerifier } from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { DEFAULT_HTTP_MCP_PORT } from './constants.js';
import { registerResourcesAndPrompts } from './resources.js';
import { registerShutdownHooks } from './runtime.js';
import { registerBrowserTools } from './tools/browser.js';
import { registerSessionTools } from './tools/session.js';
import { registerWorkflowTools } from './tools/workflows.js';

export function createServer(): McpServer {
  const server = new McpServer(
    { name: 'colmado-mcp-server', version: '1.0.0' },
    { capabilities: { tools: {}, resources: {}, prompts: {} } },
  );

  registerSessionTools(server);
  registerBrowserTools(server);
  registerWorkflowTools(server);
  registerResourcesAndPrompts(server);

  return server;
}

registerShutdownHooks();

const useHttp = process.env.TRANSPORT === 'http' || process.argv.includes('--http');

if (useHttp) {
  const port = Number(process.env.PORT ?? DEFAULT_HTTP_MCP_PORT);
  const host = process.env.MCP_HOST ?? '127.0.0.1';
  const authToken = process.env.MCP_AUTH_TOKEN;

  const handler = createMcpHandler(createServer, {
    onerror: (error) => {
      console.error('[colmado-mcp-server] error:', error.message);
    },
  });
  const app = createMcpExpressApp({ host });
  const nodeHandler = toNodeHandler(handler);

  if (authToken) {
    const serverUrl = new URL(`http://${host}:${port}/mcp`);
    const verifier: OAuthTokenVerifier = {
      async verifyAccessToken(token): Promise<AuthInfo> {
        if (token !== authToken) {
          throw new OAuthError(OAuthErrorCode.InvalidToken, 'Token MCP inválido.');
        }
        return {
          token,
          clientId: 'local-client',
          scopes: ['mcp'],
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
          resource: serverUrl,
        };
      },
    };
    const guard = requireBearerAuth({
      verifier,
      requiredScopes: ['mcp'],
      expectedResource: serverUrl,
    });
    app.all('/mcp', guard, (req, res) => void nodeHandler(req, res, req.body));
  } else {
    app.all('/mcp', (req, res) => void nodeHandler(req, res, req.body));
  }

  app.listen(port, host, () => {
    console.error(`colmado-mcp-server escuchando en http://${host}:${port}/mcp`);
  });
} else {
  serveStdio(createServer, {
    onerror: (error) => {
      console.error('[colmado-mcp-server] stdio error:', error.message);
    },
  });
  console.error('colmado-mcp-server ejecutándose sobre stdio');
}
