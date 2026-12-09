#!/usr/bin/env node
/**
 * Servidor HTTP estático mínimo (Node.js puro, sem dependências).
 * Uso: npm start   (ou PORT=3000 npm start)
 */
import { createServer } from 'node:http';
import { stat, readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const BLOCKED = new Set(['node_modules', '.git']);

async function resolveFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const target = normalize(join(ROOT, decoded));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null; // path traversal
  const parts = target.slice(ROOT.length).split(sep).filter(Boolean);
  if (parts.some((p) => BLOCKED.has(p) || (p.startsWith('.') && p !== '.well-known'))) return null;

  try {
    const info = await stat(target);
    if (info.isDirectory()) {
      const index = join(target, 'index.html');
      await stat(index);
      return index;
    }
    return target;
  } catch {
    return null;
  }
}

export function createStaticServer() {
  return createServer(async (req, res) => {
    const headers = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...headers, Allow: 'GET, HEAD' }).end('Método não permitido');
      return;
    }
    const file = await resolveFile(req.url || '/');
    if (!file) {
      res.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        ...headers,
        'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': body.length,
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(500, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end('Erro interno');
    }
  });
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const server = createStaticServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`❌ A porta ${PORT} já está em uso. Tente: PORT=3000 npm start`);
    } else {
      console.error('❌ Erro ao iniciar o servidor:', err.message);
    }
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    console.log('🎄 Amigo Secreto de Natal rodando!');
    console.log(`   Neste computador:  http://localhost:${PORT}`);
    for (const ip of lanAddresses()) console.log(`   Na mesma rede Wi-Fi: http://${ip}:${PORT}`);
    console.log('   (Ctrl+C para parar)');
  });
}
