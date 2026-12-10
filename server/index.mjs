import { createServer } from 'node:http';
import { stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameApi } from './api.mjs';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4',
};
const api = createGameApi();

function videoRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return Number.isSafeInteger(start) && start <= end ? { start, end } : null;
}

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
    const extension = extname(file);
    const headers = { 'Content-Type': types[extension] ?? 'application/octet-stream', 'Content-Length': info.size };
    let range;
    if (extension === '.mp4') {
      headers['Accept-Ranges'] = 'bytes';
      if (req.headers.range) {
        range = videoRange(req.headers.range, info.size);
        if (!range) return res.writeHead(416, { 'Content-Range': 'bytes */' + info.size }).end();
        headers['Content-Range'] = `bytes ${range.start}-${range.end}/${info.size}`;
        headers['Content-Length'] = range.end - range.start + 1;
      }
    }
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') return res.end();
    createReadStream(file, range ?? undefined).pipe(res);
  } catch {
    res.writeHead(404).end('Запусти сборку или проверь адрес');
  }
}

const port = Number(process.env.PORT ?? 4173);
const server = createServer((req, res) => api.handle(req, res, () => serve(req, res)));
server.once('close', api.close);
server.listen(port, '0.0.0.0', () => console.log('Новогодняя битва → http://localhost:' + port + '/'));
