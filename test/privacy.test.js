'use strict';
process.env.BOT_MS = '999999';
const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { server, rooms } = require('../server');

test('抽到病毒時，別人看到的倒數和牌數跟抽到普通牌一樣；改房間名稱不會解除密碼', { timeout: 30000 }, async () => {
  await new Promise(r => server.listen(0, r));
  const W = ms => new Promise(r => setTimeout(r, ms)), R = 'zombie1', room = rooms.get(R), S = [];
  for (const n of ['甲', '乙', '丙', '丁']) {
    const s = io(`http://localhost:${server.address().port}`, { forceNew: true });
    s.on('state', x => { s.state = x; }); s.ask = (e, d = {}) => new Promise(r => s.emit(e, d, r));
    assert.ok((await s.ask('login', { name: n, password: 'p' })).ok); S.push(s);
  }
  await S[0].ask('create', { room: R, name: '舊名', password: 'k' });
  await S[0].ask('opts', { name: '新名' }); await W(30);
  assert.deepEqual([S[0].state.name, S[0].state.locked], ['新名', true]);
  await S[0].ask('opts', { password: '' }); await W(30); assert.equal(S[0].state.locked, false);
  for (const s of S.slice(1)) assert.ok((await s.ask('join', { room: R })).ok);
  await S[0].ask('start'); await W(50);
  const g = room.game, seen = {};
  for (const kind of ['medkit', 'virus']) {
    const p = g.cur, cell = [...g.markers].find(x => x[1] === 'item')[0];
    Object.assign(p, { pos: cell, zombie: false, king: false }); p.hand = [{ id: 9000 + g.turnNo, k: 'antidote' }];
    g.itemDeck.push({ id: 8000 + g.turnNo, k: kind });
    const me = S.find(s => s.state.you === p.id), other = S.find(s => s !== me);
    assert.ok((await me.ask('act', { type: 'take', cell })).ok); await W(50);
    const v = other.state; seen[kind] = [v.left > 170000, v.game.players.find(x => x.id === p.id).cards, v.game.waiting === p.id, v.game.pending];
    if (kind === 'medkit') { assert.ok((await me.ask('act', { type: 'end' })).ok); await W(50); } else {
      assert.equal(me.state.game.pending.kind, 'antidote');
      assert.ok((await me.ask('respond', { id: me.state.game.pending.id, r: { use: false } })).ok); await W(50);
      assert.ok(other.state.left > 170000 && other.state.game.players.find(x => x.id === p.id).cards === 2);
    }
  }
  assert.deepEqual(seen.virus, seen.medkit); assert.deepEqual(seen.virus, [true, 2, true, null]);
  S.forEach(s => s.disconnect()); server.closeAllConnections(); await new Promise(r => server.close(r));
});
