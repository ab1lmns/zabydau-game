import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGameService } from '../server/game.mjs';

function setup(arena = 'medium', duration = 5) {
  let now = 10000;
  let seq = 0;
  const service = createGameService(() => now);
  const { code, token: host } = service.create({ arena, duration });
  const blue = 'a'.repeat(24);
  const red = 'b'.repeat(24);
  const other = 'c'.repeat(24);
  const access = (token = '', action, body) => service.access(code, token, action, body);
  const view = () => access();
  const jump = ms => { now += ms; service.tick(); };
  const signal = (player, power = 0, roundId = view().round?.id ?? null, sequence = ++seq) =>
    access(player, 'signal', { power, ready: true, roundId, seq: sequence });
  const join = () => {
    access(blue, 'join', { name: 'Аян' });
    access(red, 'join', { name: 'Алма' });
  };
  const start = () => {
    signal(blue);
    signal(red);
    return access(host, 'start');
  };
  function play(ms, bluePower, redPower) {
    for (let elapsed = 0; elapsed < ms; elapsed += 200) {
      signal(blue, bluePower);
      signal(red, redPower);
      jump(200);
    }
    return view();
  }
  return { access, view, jump, signal, join, start, play, code, host, blue, red, other };
}

test('two seats, refresh, host access control and seat release', () => {
  const game = setup();
  game.join();
  assert.equal(game.access(game.blue).you, 'blue');
  assert.equal(game.access(game.red, 'join', { name: 'Новое имя' }).players.red.name, 'Алма');
  assert.throws(() => game.access(game.other, 'join', { name: 'Третий' }), /Оба места заняты/);
  assert.throws(() => game.access(game.blue, 'release', { color: 'red' }), /ведущему/);
  assert.throws(() => game.access(game.host, 'start'), /проверку движения/);
  assert.equal(game.access().host, false);
  assert.equal(JSON.stringify(game.view()).includes(game.blue), false);
  game.access(game.host, 'release', { color: 'red' });
  assert.equal(game.access(game.other, 'join', { name: 'Третий' }).you, 'red');
});

test('countdown, opposing movement and ring-out', () => {
  const game = setup('small', 20);
  game.join();
  const first = game.start();
  assert.equal(first.phase, 'countdown');
  assert.equal(first.round.startsAt - first.now, 3000);
  assert.throws(() => game.access(game.host, 'settings', { duration: 60, arena: 'large' }), /зафиксированы/);
  game.jump(2999);
  assert.equal(game.view().round.position, 0);
  game.jump(1);
  assert.equal(game.view().phase, 'playing');
  assert.ok(game.play(1000, 1, 0).round.position > 0);
  assert.ok(game.play(2000, 0, 1).round.position < 0);
  const result = game.play(3000, 0, 1).round.result;
  assert.deepEqual({ winner: result.winner, reason: result.reason }, { winner: 'red', reason: 'ring' });
  assert.equal(game.view().round.position, -1);
  game.jump(20000);
  assert.deepEqual(game.view().round.result, result);
});

test('timeout winner, rematch, stale signals, draw and new pair', () => {
  const game = setup('large');
  game.join();
  const first = game.start();
  game.jump(3000);
  game.play(1600, 1, 0);
  const final = game.play(3400, 0, 0);
  assert.equal(final.round.result.reason, 'time');
  assert.equal(final.round.result.winner, 'blue');
  const rematch = game.start();
  assert.notEqual(rematch.round.id, first.round.id);
  assert.equal(rematch.players.blue.name, 'Аян');
  game.jump(3000);
  game.signal(game.blue, 1, first.round.id, 9000);
  assert.equal(game.view().players.blue.power, 0);
  game.signal(game.red, 0, rematch.round.id, 9001);
  game.signal(game.red, 1, rematch.round.id, 9001);
  assert.equal(game.view().players.red.power, 0);
  game.jump(5000);
  assert.equal(game.view().round.result.reason, 'draw');
  const reset = game.access(game.host, 'reset');
  assert.equal(reset.phase, 'lobby');
  assert.equal(reset.code, game.code);
  assert.deepEqual(reset.players, { blue: null, red: null });
});

test('signal expiry, offline status, abort and reconnect', () => {
  const game = setup();
  game.join();
  game.start();
  game.jump(3000);
  game.signal(game.blue, 1);
  assert.equal(game.view().players.blue.power, 1);
  game.jump(700);
  assert.equal(game.view().players.blue.power, 0);
  game.jump(1200);
  assert.equal(game.view().players.blue.connected, false);
  assert.equal(game.access(game.host, 'abort').phase, 'lobby');
  game.signal(game.blue);
  assert.equal(game.access(game.blue).you, 'blue');
  assert.equal(game.view().players.blue.ready, true);
});
