import { createGameService, GameError } from './game.mjs';

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4096) throw new GameError(413, 'Запрос слишком большой');
  }
  if (!raw) return {};
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new GameError(400, 'Некорректный запрос');
  }
}

export function createGameApi() {
  const game = createGameService();
  const timer = setInterval(game.tick, 50);
  timer.unref();

  async function handle(req, res, next) {
    const path = req.url?.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return next();
    try {
      if (path === '/api/rooms' && req.method === 'POST') return json(res, 201, game.create(await readBody(req)));
      const match = /^\/api\/rooms\/([A-Z2-9]{5})(?:\/([a-z]+))?$/.exec(path);
      if (!match) throw new GameError(404, 'Маршрут не найден');
      const [, code, action] = match;
      if (req.method !== (action ? 'POST' : 'GET')) throw new GameError(405, 'Метод не поддерживается');
      const token = req.headers.authorization?.match(/^Bearer ([0-9a-f-]+)$/i)?.[1];
      return json(res, 200, game.access(code, token, action, action ? await readBody(req) : {}));
    } catch (error) {
      if (!(error instanceof GameError)) console.error(error);
      return json(res, error.status ?? 500, error.status ? error.message : 'Ошибка сервера');
    }
  }

  return { handle, close: () => clearInterval(timer) };
}
