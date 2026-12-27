'use strict';
process.env.BOT_MS = '5'; process.env.WAIT_OFF_MS = '500';
const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { server, rooms } = require('../server');

test('觀戰：開放、上鎖、看不到秘密、不能操作、換座位、房主接手', { timeout: 60000 }, async () => {
  await new Promise(r => server.listen(0, r));
  const W = ms => new Promise(r => setTimeout(r, ms)), R = 'zombie1', room = rooms.get(R);
  const make = async n => {
    const s = io(`http://localhost:${server.address().port}`, { forceNew: true }); s.notes = [];
    s.on('state', x => { s.state = x; }); s.on('rooms', x => { s.rooms = x; }); s.on('notice', t => s.notes.push(t));
    s.ask = (e, d = {}) => new Promise(r => s.emit(e, d, r));
    assert.ok((await s.ask('login', { name: n, password: 'p' })).ok); return s;
  };
  const wait = async f => { const e = Date.now() + 8000; while (!f() && Date.now() < e) await W(15); assert.ok(f(), String(f)); };
  const [A, B, C, X] = await Promise.all(['甲', '乙', '丙', '丁'].map(make));
  await A.ask('create', { room: R, password: 'k' }); await A.ask('opts', { capacity: 4 }); await A.ask('bots', { count: 2 });
  assert.ok((await B.ask('join', { room: R, password: 'k' })).ok);
  // 座位已滿：成為觀戰者；座位滿時不能坐下
  assert.ok((await C.ask('join', { room: R, password: 'k' })).ok); await wait(() => C.state && C.state.spec);
  assert.match((await C.ask('spectate', { on: false })).error, /已滿/);
  assert.ok((await C.ask('chat', { text: '嗨' })).ok, '等待時可以聊天');
  assert.match((await A.ask('spectate', { on: true })).error, /房主/);
  assert.ok((await B.ask('spectate', { on: true })).ok); assert.ok((await C.ask('spectate', { on: false })).ok);
  assert.deepEqual([room.members.map(m => m.name).includes('丙'), room.specs.map(m => m.name)], [true, ['乙']]);
  // 沒開放觀戰：開始後觀戰者回到大廳，外面的人也進不來
  assert.match((await B.ask('watch', { on: true })).error, /房主/);
  assert.ok((await A.ask('start')).ok); await wait(() => B.state === null); assert.match(B.notes[0], /沒有開放觀戰/);
  assert.match((await B.ask('join', { room: R, password: 'k' })).error, /沒有開放/);
  assert.match((await A.ask('watch', { on: true })).error, /進行中/);
  // 開放觀戰
  room.game.over = { winner: 'human', reason: '', rows: [] }; room.push();
  assert.ok((await A.ask('watch', { on: true })).ok); assert.ok((await A.ask('start')).ok);
  await wait(() => X.rooms[0].watch && X.rooms[0].stage === 'game');
  assert.match((await X.ask('join', { room: R, password: 'no' })).error, /密碼/);
  assert.ok((await X.ask('join', { room: R, password: 'k' })).ok); await wait(() => X.state && X.state.game);
  assert.ok(A.notes.some(t => /丁 加入觀戰/.test(t)));
  await wait(() => X.state.game.logs.length > 3);
  const g = X.state.game;
  assert.ok(X.state.spec && !g.me && !g.pending); assert.ok(g.logs.every(l => l.kind !== 'private'));
  assert.ok(!/"(zombie|mission|hand|know|infectedBy)"/.test(JSON.stringify(g.players)));
  for (const [e, d] of [['act', { type: 'end' }], ['respond', { id: 1, r: {} }], ['proxy', { on: true }]]) assert.match((await X.ask(e, d)).error, /觀戰/);
  assert.match((await X.ask('chat', { text: '他是喪屍' })).error, /不能發言/);
  // 房間聊天和遊戲中的公開發言互不相通
  const has = (s, k, t) => s.state[k].some(x => x.text === t);
  assert.ok(has(A, 'chat', '嗨') && !has(A, 'talk', '嗨'), '等待房間的話不會帶進遊戲');
  await A.ask('chat', { text: '遊戲中' }); await wait(() => has(C, 'talk', '遊戲中')); assert.ok(!has(C, 'chat', '遊戲中'), '遊戲中的話不會回到房間聊天'); assert.match((await X.ask('spectate', { on: false })).error, /進行中/);
  assert.equal(room.members.length, 4);
  // 遊戲中房主只能移除觀戰者；觀戰者可以隨時離開、登出，斷線一陣子會移出
  const id = n => [...room.members, ...room.specs].find(m => m.name === n).id;
  assert.match((await A.ask('kick', { id: id('丙') })).error, /觀戰者/); assert.ok((await A.ask('kick', { id: id('丁') })).ok); await wait(() => X.state === null);
  await X.ask('join', { room: R, password: 'k' }); assert.ok((await X.ask('leave')).ok); assert.equal(room.specs.length, 0);
  await X.ask('join', { room: R, password: 'k' }); assert.ok((await X.ask('logout')).ok); assert.equal(room.specs.length, 0);
  await B.ask('join', { room: R, password: 'k' }); B.disconnect(); await wait(() => room.specs.length === 0);
  // 結束後：還在遊戲畫面說的話留在遊戲頻道，回到房間說的話在房間聊天；下一場的公開發言重新開始
  room.game.over = { winner: 'human', reason: '', rows: [] }; room.push();
  await A.ask('chat', { text: '結算', game: true }); await A.ask('chat', { text: '房間' }); await wait(() => has(C, 'talk', '結算') && has(C, 'chat', '房間'));
  assert.ok(!has(C, 'chat', '結算') && !has(C, 'talk', '房間'));
  assert.ok((await A.ask('start')).ok); await wait(() => !C.state.game.over); assert.ok(!has(C, 'talk', '遊戲中') && !has(C, 'talk', '結算') && has(C, 'chat', '房間'));
  // 結束後：座位滿時把房主轉移給觀戰者會互換座位；玩家都走了由觀戰者接手
  room.game.over = { winner: 'human', reason: '', rows: [] }; room.push();
  const Y = await make('戊'); assert.ok((await Y.ask('join', { room: R, password: 'k' })).ok);
  assert.ok((await A.ask('transfer', { id: id('戊') })).ok); assert.deepEqual([room.host === id('戊'), room.specs.map(m => m.name)], [true, ['甲']]);
  await C.ask('leave'); await Y.ask('leave'); await wait(() => room.host === id('甲') && !room.specs.length);
  await A.ask('leave'); assert.equal(room.stage, 'empty'); assert.equal(room.watchOpen, false);
  for (const s of [A, C, X, Y]) s.disconnect(); server.closeAllConnections(); await new Promise(r => server.close(r));
});
