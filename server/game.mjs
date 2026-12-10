import { randomBytes, randomInt, randomUUID } from 'node:crypto';

const COLORS = ['blue', 'red'];
const LIMITS = { small: 650, medium: 1000, large: 1350 };
const STEP_MS = 100;
const FORCE_TTL_MS = 650;
const CONNECTION_TTL_MS = 1800;
const IDLE_ROOM_MS = 6 * 60 * 60 * 1000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class GameError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireGame(condition, status, message) {
  if (!condition) throw new GameError(status, message);
}

function validateSettings({ duration = 20, arena = 'medium' }) {
  requireGame(Number.isInteger(duration) && duration >= 5 && duration <= 60 && Object.hasOwn(LIMITS, arena), 400, 'Проверь длительность и размер арены');
  return { duration, arena };
}

function finish(room, at, winner, reason) {
  room.phase = 'finished';
  room.round.result = { winner, reason, at };
}

function intensity(player, at) {
  if (!player || !player.ready || !player.sample || player.sample.at > at) return 0;
  const freshness = Math.max(0, 1 - Math.max(0, at - player.sample.at - 250) / (FORCE_TTL_MS - 250));
  return player.sample.value * freshness;
}

export function advance(room, now) {
  const round = room.round;
  if (!round || !['countdown', 'playing'].includes(room.phase)) return;
  if (now < round.startsAt) return;
  room.phase = 'playing';

  const boundary = LIMITS[round.arena];
  const through = Math.min(now, round.endsAt);
  while (round.stepAt + STEP_MS <= through) {
    round.stepAt += STEP_MS;
    const difference = intensity(room.players.blue, round.stepAt) - intensity(room.players.red, round.stepAt);
    const pressure = Math.sign(difference) * Math.max(0, Math.abs(difference) - 0.09);
    round.velocity = Math.max(-325, Math.min(325, round.velocity * 0.65 + pressure * 125));
    round.position += round.velocity * STEP_MS / 1000;

    if (Math.abs(round.position) >= boundary) {
      round.position = Math.sign(round.position) * boundary;
      finish(room, round.stepAt, round.position > 0 ? 'blue' : 'red', 'ring');
      return;
    }
  }

  if (now >= round.endsAt) {
    const winner = Math.abs(round.position) <= boundary * 0.08 ? null : round.position > 0 ? 'blue' : 'red';
    finish(room, round.endsAt, winner, winner ? 'time' : 'draw');
  }
}

function online(player, now) {
  return Boolean(player && now - player.seenAt < CONNECTION_TTL_MS);
}

function snapshot(room, token, now) {
  const players = Object.fromEntries(COLORS.map(color => {
    const player = room.players[color];
    return [color, player && {
      name: player.name,
      connected: online(player, now),
      ready: online(player, now) && player.ready,
      power: room.phase === 'playing' ? intensity(player, now) : 0,
    }];
  }));
  return {
    code: room.code,
    phase: room.phase,
    settings: room.settings,
    players,
    you: COLORS.find(color => room.players[color]?.token === token) ?? null,
    host: room.hostToken === token,
    now,
    round: room.round && {
      id: room.round.id,
      startsAt: room.round.startsAt,
      endsAt: room.round.endsAt,
      position: room.round.position / LIMITS[room.round.arena],
      result: room.round.result,
    },
  };
}

export function createGameService(clock = Date.now) {
  const rooms = new Map();

  function tick() {
    const now = clock();
    for (const [code, room] of rooms) {
      if (now - room.touchedAt > IDLE_ROOM_MS) rooms.delete(code);
      else advance(room, now);
    }
  }

  function create(input = {}) {
    const settings = validateSettings(input);
    let code;
    do {
      code = Array.from({ length: 5 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
    } while (rooms.has(code));
    const now = clock();
    const hostToken = randomBytes(24).toString('hex');
    rooms.set(code, {
      code, hostToken, phase: 'lobby', touchedAt: now,
      settings,
      players: { blue: null, red: null }, round: null,
    });
    return { code, token: hostToken };
  }

  function access(code, token = '', action = 'view', body = {}) {
    const room = rooms.get(code);
    requireGame(room, 404, 'Комната не найдена');
    const now = clock();
    advance(room, now);
    room.touchedAt = now;

    if (action === 'view') return snapshot(room, token, now);

    const seat = COLORS.find(color => room.players[color]?.token === token);
    if (action === 'join') {
      const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
      requireGame(typeof token === 'string' && /^[0-9a-f-]{24,64}$/i.test(token), 400, 'Обнови страницу для входа');
      if (seat) return snapshot(room, token, now);
      requireGame(name.length > 0 && name.length <= 24, 400, 'Введи имя до 24 символов');
      const free = COLORS.find(color => !room.players[color]);
      requireGame(free, 409, 'Оба места заняты');
      requireGame(room.phase === 'lobby', 409, 'Дождись новой пары');
      room.players[free] = { name, token, seenAt: now, ready: false, sample: null, seq: -1 };
      return snapshot(room, token, now);
    }

    if (action === 'signal') {
      requireGame(seat, 403, 'Твоё место освобождено');
      const player = room.players[seat];
      const roundId = room.round?.id ?? null;
      if (body.roundId !== roundId || !Number.isSafeInteger(body.seq) || body.seq <= player.seq) {
        return snapshot(room, token, now);
      }

      player.seq = body.seq;
      player.seenAt = now;
      player.ready = body.ready === true;
      const value = typeof body.power === 'number' && Number.isFinite(body.power) ? body.power : 0;
      player.sample = room.phase === 'playing' && player.ready
        ? { value: Math.max(0, Math.min(1, value)), at: now }
        : null;
      return snapshot(room, token, now);
    }

    requireGame(token === room.hostToken, 403, 'Это действие доступно ведущему');
    switch (action) {
      case 'settings': {
        requireGame(['lobby', 'finished'].includes(room.phase), 409, 'Настройки зафиксированы до конца раунда');
        room.settings = validateSettings(body);
        break;
      }
      case 'release':
        requireGame(room.phase === 'lobby', 409, 'Освободи место до старта');
        requireGame(COLORS.includes(body.color), 400, 'Выбери место игрока');
        room.players[body.color] = null;
        break;
      case 'start': {
        requireGame(['lobby', 'finished'].includes(room.phase), 409, 'Раунд уже идёт');
        requireGame(COLORS.every(color => online(room.players[color], now) && room.players[color].ready), 409, 'Оба игрока должны пройти проверку движения');
        const startsAt = now + 3000;
        room.round = {
          id: randomUUID(), startsAt, endsAt: startsAt + room.settings.duration * 1000,
          stepAt: startsAt, position: 0, velocity: 0, arena: room.settings.arena, result: null,
        };
        for (const player of Object.values(room.players)) player.sample = null;
        room.phase = 'countdown';
        break;
      }
      case 'abort':
        requireGame(['countdown', 'playing'].includes(room.phase), 409, 'Раунд уже завершён');
        room.round = null;
        room.phase = 'lobby';
        break;
      case 'reset':
        requireGame(room.phase === 'finished', 409, 'Смена пары доступна после результата');
        room.players = { blue: null, red: null };
        room.round = null;
        room.phase = 'lobby';
        break;
      default:
        throw new GameError(404, 'Действие не найдено');
    }
    return snapshot(room, token, now);
  }

  return { create, access, tick };
}
