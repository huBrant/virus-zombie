'use strict';
process.env.BOT_MS = '0'; process.env.WAIT_OFF_MS = '700'; process.env.AWAY_MS = '600';
const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { server, rooms, users } = require('../server');
const bot = require('../bot');

test('4 位真人＋1 位電腦連線玩完一場，含斷線重連', { timeout: 90000 }, async () => {
  // 系統給的連接埠剛好是 fetch 禁用的（例如 6000）就換一個
  for (;;) { await new Promise(r => server.listen(0, r)); if (await fetch(`http://localhost:${server.address().port}/health`).catch(() => 0)) break; await new Promise(r => server.close(r)); }
  const url = `http://localhost:${server.address().port}`;
  assert.equal(await (await fetch(url + '/health')).text(), 'ok');
  assert.ok(server.keepAliveTimeout >= 60000 && server.headersTimeout > server.keepAliveTimeout, '閒置連線不能太快關閉，否則主機商會回 502');
  for (const f of ['/', '/app.js', '/data.js', '/rules.html', '/map-art.js', '/img/card-trap.webp']) assert.equal((await fetch(url + f)).status, 200, f);
  for (const f of ['/server.js', '/game.js', '/../package.json']) assert.equal((await fetch(url + f)).status, 404, f);
  const make = () => { const s = io(url, { forceNew: true }); s.on('state', x => { s.state = x; }); return s; };
  const ask = (s, ev, d) => new Promise(r => s.emit(ev, d, r));
  const until = async (f, t = 3000) => { const e = Date.now() + t; while (!f() && Date.now() < e) await new Promise(r => setTimeout(r, 10)); }; // 等畫面更新到，不固定等幾毫秒，電腦忙的時候才不會誤判
  // 連按太快會被擋，但被擋的不扣額度，停一下就能再操作
  const Z = make(), burst = await Promise.all(Array.from({ length: 60 }, () => ask(Z, 'act', {})));
  assert.ok(burst.some(x => /太快/.test(x.error))); await new Promise(r => setTimeout(r, 400));
  assert.match((await ask(Z, 'act', {})).error, /登入/); Z.disconnect();
  // 更新資料有壓縮；網路短暫不穩不會馬上算斷線；還沒登入也能確認連線還在
  const W = io(url, { forceNew: true, transports: ['websocket'] }); await until(() => W.connected);
  assert.match(W.io.engine.transport.ws.extensions, /permessage-deflate/); assert.ok(W.io.engine._pingTimeout >= 40000 || W.io.engine.pingTimeout >= 40000);
  assert.equal(await new Promise(r => W.timeout(2000).emit('hi', {}, r)), null); W.emit('hi'); W.emit('hi', null); assert.equal(await new Promise(r => W.timeout(2000).emit('hi', {}, r)), null); W.disconnect();
  const S = [make(), make(), make(), make()];
  for (const s of S) s.on('rooms', x => { s.rooms = x; });
  const R = 'zombie1', N = ['甲', '乙', '丙', '丁'], tok = [];
  // 登入
  assert.match((await ask(S[0], 'create', { room: R })).error, /登入/);
  assert.match((await ask(S[0], 'login', { name: '甲 乙', password: 'x' })).error, /空白/);
  assert.match((await ask(S[0], 'login', { name: '電腦甲', password: 'x' })).error, /電腦/);
  assert.match((await ask(S[0], 'login', { name: '甲', password: '' })).error, /密碼/);
  for (const i of [0, 1, 2, 3]) tok[i] = (await ask(S[i], 'login', { name: N[i], password: 'pw' + i })).ok.token;
  const X = make();
  assert.match((await ask(X, 'login', { name: '甲', password: 'bad' })).error, /密碼錯誤/);
  assert.match((await ask(X, 'auto', { name: '甲', token: 'bad' })).error, /登入/);
  assert.equal((await ask(X, 'auto', { name: '甲', token: tok[0], soft: true })).error, 'busy', '新分頁不搶走原本的分頁');
  // 大廳與房間
  assert.equal(S[0].rooms.length, 3);
  assert.match((await ask(S[1], 'join', { room: R })).error, /尚未建立/);
  await ask(S[0], 'create', { room: R, password: 'key', name: '測試房' });
  assert.match((await ask(S[1], 'create', { room: R })).error, /已經有人/);
  assert.match((await ask(S[1], 'join', { room: R, password: 'no' })).error, /密碼/);
  await ask(S[1], 'join', { room: R, password: 'key' });
  assert.match((await ask(S[1], 'create', { room: 'zombie2' })).error, /另一個房間/);
  assert.match((await ask(S[1], 'opts', { password: '' })).error, /房主/);
  await ask(S[0], 'opts', { password: '' });
  for (const i of [2, 3]) assert.ok((await ask(S[i], 'join', { room: R })).ok);
  await until(() => S[0].rooms[0].count === 4);
  const sum = S[0].rooms[0];
  assert.deepEqual([sum.name, sum.stage, sum.count, sum.locked, sum.host], ['測試房', 'waiting', 4, false, '甲']);
  assert.ok(!JSON.stringify(S[0].rooms).includes(tok[0]));
  assert.match((await ask(S[0], 'opts', { capacity: 3 })).error, /上限/);
  assert.equal(rooms.get(R).mode, 'normal'); assert.match((await ask(S[1], 'opts', { mode: 'crazy' })).error, /房主/); await ask(S[0], 'opts', { mode: 'xx' }); await ask(S[0], 'opts', { mode: 'constructor' }); assert.equal(rooms.get(R).mode, 'normal');
  await ask(S[0], 'opts', { mode: 'crazy' }); assert.equal(rooms.get(R).view(rooms.get(R).members[1]).mode, 'crazy');
  // 踢人、轉移房主
  await until(() => S[3].state); await ask(S[0], 'kick', { id: S[3].state.you }); await until(() => !S[3].state); assert.equal(S[3].state, null);
  await ask(S[3], 'join', { room: R }); await until(() => S[3].state);
  await ask(S[0], 'transfer', { id: S[1].state.you }); assert.match((await ask(S[0], 'start', {})).error, /房主/);
  await ask(S[1], 'transfer', { id: rooms.get(R).members[0].id });
  assert.match((await ask(S[1], 'start', {})).error, /房主/);
  assert.match((await ask(S[1], 'bots', { count: 1 })).error, /房主/);
  assert.match((await ask(S[0], 'bots', { count: 4 })).error, /已滿/); assert.ok((await ask(S[0], 'bots', { count: 1.5 })).error); assert.ok((await ask(S[0], 'bots', { count: -1 })).error);
  await ask(S[0], 'bots', { count: 3 }); assert.equal(rooms.get(R).members.length, 7);
  await ask(S[0], 'bots', { count: 1 }); assert.deepEqual(rooms.get(R).members.map(m => m.bot), [false, false, false, false, true]);
  assert.match((await ask(S[0], 'proxy', { on: true })).error, /進行中/);
  assert.equal((await ask(S[0], 'start', {})).ok, true);
  await until(() => S.every(s => s.state && s.state.game));
  assert.match((await ask(S.find(s => s.state.game.current !== s.state.you), 'act', { type: 'end' })).error, /輪到你|等待/);
  assert.ok((await ask(S[0], 'act', null)).error); assert.ok((await ask(S[0], 'respond', { id: 'x' })).error);
  const leak = JSON.stringify(S[1].state.game.players);
  assert.ok(!/"(zombie|mission|hand|know)"/.test(leak));
  assert.ok(!JSON.stringify(S[1].state).includes(tok[0]));

  S[2].disconnect(); S[2] = make();
  assert.equal((await ask(S[2], 'auto', { name: '丙', token: tok[2] })).ok.room, R, '斷線重連回到原座位');
  S[3].disconnect(); S[3] = make();
  assert.equal((await ask(S[3], 'login', { name: '丁', password: 'pw3' })).ok.room, R, '用密碼在別的裝置接回');
  // 遊戲中離開回大廳，再重新加入；進行中不能登出
  assert.ok((await ask(S[1], 'leave', {})).ok); assert.equal(rooms.get(R).members.length, 5);
  assert.match((await ask(S[1], 'logout', {})).error, /進行/);
  assert.match((await ask(S[1], 'act', { type: 'end' })).error, /不在房間/);
  assert.match((await ask(X, 'join', { room: R })).error, /登入/);
  assert.ok((await ask(S[1], 'join', { room: R })).ok);
  const end = Date.now() + 80000;
  while (!rooms.get(R).game.over && Date.now() < end) {
    let did = false;
    for (const s of S) {
      const g = s.state && s.state.game; if (!g || !g.me) continue;
      if (g.pending) { did = true; await ask(s, 'respond', { id: g.pending.id, r: bot.answer(g) }); } else if (g.me.legal) { did = true; await ask(s, 'act', bot.decide(g)); }
    }
    await new Promise(r => setTimeout(r, did ? 15 : 40));
  }
  assert.ok(rooms.get(R).game.over);
  await new Promise(r => setTimeout(r, 1000)); // 上面連續操作，可能剛好用完「操作太快了」的額度，等它補回來
  await until(() => S[0].state.game.over);
  assert.equal(S[0].state.game.over.rows.length, 5); assert.ok('mission' in S[0].state.game.players[0]);
  assert.equal((await ask(S[0], 'start', {})).ok, true, '可以再玩一場');
  // 電腦代打：開啟後不能自己操作，別人看得到；離線或離開也會代打；回來就接回
  const g2 = rooms.get(R), wait = async (f, t = 5000) => { const e = Date.now() + t; while (!f() && Date.now() < e) await new Promise(r => setTimeout(r, 20)); assert.ok(f()); };
  const tag = i => S[0].state.members.find(m => m.name === N[i]).ai;
  assert.ok((await ask(S[1], 'proxy', { on: true })).ok); await wait(() => tag(1) && S[1].state.proxy);
  assert.equal(S[1].state.game.me.legal, null); assert.match((await ask(S[1], 'act', { type: 'end' })).error, /代打/);
  await ask(S[2], 'leave', {}); await wait(() => tag(2));
  S[3].disconnect(); assert.ok(!tag(3)); await wait(() => tag(3));
  await ask(S[0], 'proxy', { on: true });
  const t0 = g2.game.turnNo; await wait(() => g2.game.over || g2.game.turnNo > t0 + 6, 15000);
  assert.ok((await ask(S[2], 'join', { room: R })).ok); await wait(() => !tag(2));
  // 真人全部離線：整局暫停
  if (g2.playing) {
    await ask(S[1], 'proxy', { on: false }); await wait(() => !tag(1));
    for (const s of S) s.disconnect(); await new Promise(r => setTimeout(r, 400));
    const n = JSON.stringify([g2.game.turnNo, g2.game.logs.length]); await new Promise(r => setTimeout(r, 1200)); assert.equal(JSON.stringify([g2.game.turnNo, g2.game.logs.length]), n);
  }
  // 上一場剛開始就全員離開：房間照規則保留；等待房間離線則移出並清空
  assert.ok((await ask(X, 'login', { name: '戊', password: 'z' })).ok); await ask(X, 'create', { room: 'zombie2' }); await ask(X, 'bots', { count: 3 });
  X.disconnect(); await new Promise(r => setTimeout(r, 1300)); assert.equal(rooms.get('zombie2').members.length, 0);
  const Y = make(); await ask(Y, 'login', { name: '戊', password: 'z' }); assert.ok((await ask(Y, 'logout', {})).ok); assert.ok(!users.has('戊')); Y.disconnect();
  S.forEach(s => s.disconnect()); server.closeAllConnections(); await new Promise(r => server.close(r));
});
