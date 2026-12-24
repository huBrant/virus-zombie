'use strict';
process.env.BOT_MS = '0';
const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { server, rooms } = require('../server');
const bot = require('../bot');

test('4 位真人＋1 位電腦連線玩完一場，含斷線重連', { timeout: 90000 }, async () => {
  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  assert.equal(await (await fetch(url + '/health')).text(), 'ok');
  for (const f of ['/', '/app.js', '/data.js', '/rules.html', '/img/map.webp']) assert.equal((await fetch(url + f)).status, 200, f);
  for (const f of ['/server.js', '/game.js', '/../package.json']) assert.equal((await fetch(url + f)).status, 404, f);
  const make = () => { const s = io(url, { forceNew: true }); s.on('state', x => { s.state = x; }); return s; };
  const ask = (s, ev, d) => new Promise(r => s.emit(ev, d, r));
  const S = [make(), make(), make(), make()];
  assert.match((await ask(S[0], 'join', { code: 'ZZZZ', name: 'x' })).error, /找不到/);
  const code = (await ask(S[0], 'create', { name: '甲' })).ok.code, tok = [];
  assert.match((await ask(S[1], 'join', { code, name: '甲' })).error, /暱稱/);
  for (const i of [1, 2, 3]) tok[i] = (await ask(S[i], 'join', { code: code.toLowerCase(), name: '乙丙丁'[i - 1] })).ok.token;
  assert.match((await ask(S[1], 'start', {})).error, /房主/);
  await ask(S[0], 'bot', {});
  assert.equal((await ask(S[0], 'start', {})).ok, true);
  await new Promise(r => setTimeout(r, 50));
  assert.match((await ask(S.find(s => s.state.game.current !== s.state.you), 'act', { type: 'end' })).error, /輪到你|等待/);
  assert.ok((await ask(S[0], 'act', null)).error); assert.ok((await ask(S[0], 'respond', { id: 'x' })).error);
  const leak = JSON.stringify(S[1].state.game.players);
  assert.ok(!/"(zombie|mission|hand|know)"/.test(leak));
  assert.ok(!JSON.stringify(S[1].state).includes(rooms.get(code).members[0].token));

  S[2].disconnect(); S[2] = make();
  const r = await ask(S[2], 'resume', { code, token: tok[2] });
  assert.equal(r.ok.code, code);
  const end = Date.now() + 80000;
  while (!rooms.get(code).game.over && Date.now() < end) {
    let did = false;
    for (const s of S) {
      const g = s.state && s.state.game; if (!g || !g.me) continue;
      if (g.pending) { did = true; await ask(s, 'respond', { id: g.pending.id, r: bot.answer(g) }); } else if (g.me.legal) { did = true; await ask(s, 'act', bot.decide(g)); }
    }
    await new Promise(r => setTimeout(r, did ? 15 : 40));
  }
  assert.ok(rooms.get(code).game.over);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(S[0].state.game.over.rows.length, 5); assert.ok('mission' in S[0].state.game.players[0]);
  assert.equal((await ask(S[0], 'start', {})).ok, true, '可以再玩一場');
  S.forEach(s => s.disconnect()); server.closeAllConnections(); await new Promise(r => server.close(r));
});
