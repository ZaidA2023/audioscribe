import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve('dist');
const types = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.wav':'audio/wav' };
const server = http.createServer(async (request,response) => {
  const url = new URL(request.url,'http://localhost');
  let filename;
  try { filename = path.resolve(root,'.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)); } catch { response.writeHead(400).end(); return; }
  if (!filename.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
  try { const body = await readFile(filename); response.writeHead(200,{'Content-Type':types[path.extname(filename)] || 'application/octet-stream','Cache-Control':'no-cache'}).end(body); }
  catch { response.writeHead(404).end('Not found'); }
});
server.listen(4173,'127.0.0.1',() => console.log('Local: http://127.0.0.1:4173'));
