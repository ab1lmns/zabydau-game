import { createServer } from 'node:http';
import { stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameApi } from './api.mjs';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png',
};
const api = createGameApi();

async function serve(req, res) {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let file = resolve(dist, '.' + pathname);
    if (!file.startsWith(dist + sep) && file !== dist) {
      res.writeHead(404).end();
      return;
    }
    if (/^\/(?:host|(?:join|screen)\/[a-z0-9]+)?\/?$/i.test(pathname)) file = resolve(dist, 'index.html');
    const info = await stat(file);
    if (!info.isFile()) throw new Error();
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Content-Length': info.size,
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404).end('Запусти сборку или проверь адрес');
  }
}

const port = Number(process.env.PORT ?? 4173);
const server = createServer((req, res) => api.handle(req, res, () => serve(req, res)));
server.once('close', api.close);
server.listen(port, '0.0.0.0', () => console.log('Битва рогов → http://localhost:' + port + '/host'));
