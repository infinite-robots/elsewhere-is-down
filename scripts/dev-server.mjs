#!/usr/bin/env node
// Local static server for the site: `npm run dev`. No dependencies.
//
// It serves the repo root the way Vercel does, and answers the Web Analytics script
// path with an empty file. That script only exists on Vercel deployments, so without
// this stand-in every local page load would log a 404 for it.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ANALYTICS_SCRIPT = '/_vercel/insights/script.js';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

async function handle(req, res) {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  if (path === ANALYTICS_SCRIPT) {
    res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
    return res.end('/* Vercel Web Analytics is only live on Vercel deployments. */\n');
  }

  let file = resolve(ROOT, '.' + path);
  const inside = file === ROOT || file.startsWith(ROOT + sep);
  const hidden = path.split('/').some((part) => part.startsWith('.') || part === 'node_modules');
  if (!inside || hidden) return send(res, 404, 'Not found');
  try {
    let info = await stat(file);
    if (info.isDirectory()) {
      file = resolve(file, 'index.html');
      info = await stat(file);
    }
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  } catch {
    send(res, 404, 'Not found');
  }
}

function send(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text + '\n');
}

export function startServer({ port = 8000, host = '127.0.0.1' } = {}) {
  return new Promise((done, fail) => {
    const server = createServer(handle);
    server.once('error', fail);
    server.listen(port, host, () => done(server));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8000;
  const host = process.env.HOST || '127.0.0.1';
  startServer({ port, host }).then(
    () => console.log(`Elsewhere Is Down: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}/`),
    (err) => {
      console.error(err.code === 'EADDRINUSE' ? `Port ${port} is in use. Try PORT=8001 npm run dev` : err.message);
      process.exit(1);
    },
  );
}
