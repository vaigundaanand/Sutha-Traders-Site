// Runs the online version on this computer, to try it before deploying: npm run preview
// Records go in .preview-data/ (not the shop's real records). Unless STAFF_ACCOUNTS is set, the accounts are
// sutha, naz and sat, each with the password "preview-password".
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.mjs';
import { createPgliteStore } from './pglite-store.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT || 8790);
const accounts = process.env.STAFF_ACCOUNTS || JSON.stringify([
  { username: 'sutha', name: 'Sutha', shop: 'Sutha Traders', location: 'Udangudi', theme: 'navy', password: 'preview-password' },
  { username: 'naz', name: 'NAZ', shop: 'KOLOR N SHINE', location: 'Nazareth', theme: 'teal', password: 'preview-password' },
  { username: 'sat', name: 'SAT', shop: 'KOLOR N SHINE', location: 'Sathankulam', theme: 'plum', password: 'preview-password' },
]);
const store = createPgliteStore(join(root, '.preview-data'));
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};
const served = new Set(['.html', '.css', '.mjs', '.png', '.jpg', '.webp', '.svg']);

async function body(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

createServer(async (request, response) => {
  const url = new URL(request.url, `http://localhost:${port}`);
  let result;
  if (url.pathname.startsWith('/api/')) {
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) if (typeof value === 'string') headers.set(name, value);
    result = await handleApi(new Request(url, { method: request.method, headers, body: await body(request) }), { store, accounts, ip: request.socket.remoteAddress });
  } else {
    const file = normalize(join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    const allowed = file.startsWith(root) && !file.slice(root.length).split(sep).some((part) => part.startsWith('.') || part === 'node_modules' || part === 'server');
    try {
      if (!allowed || !served.has(extname(file))) throw new Error('not served');
      result = new Response(await readFile(file), { headers: { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-cache' } });
    } catch {
      result = new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
    }
  }
  response.writeHead(result.status, Object.fromEntries(result.headers));
  response.end(Buffer.from(await result.arrayBuffer()));
}).listen(port, 'localhost', () => {
  console.log(`Preview of the online portal: http://localhost:${port}  (accounts: ${process.env.STAFF_ACCOUNTS ? 'from STAFF_ACCOUNTS' : 'sutha, naz, sat / preview-password'})`);
});
