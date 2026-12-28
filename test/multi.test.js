'use strict';
process.env.BOT_MS = '600000'; process.env.WAIT_OFF_MS = '400';
const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { server, rooms } = require('../server');

test('離開或斷線的玩家可以建立、加入別的房間；原本那局的結果留在對戰紀錄', { timeout: 60000 }, async () => {
  await new Promise(r => server.listen(0, r));
  const W = ms => new Promise(r => setTimeout(r, ms)), [R1, R2, R3] = ['zombie1', 'zombie2', 'zombie3'].map(k => rooms.get(k));
  const make = async (n, ev = 'login', d = { name: n, password: 'p' }) => {
    const s = io(`http://localhost:${server.address().port}`, { forceNew: true }); s.res = [];
    s.on('state', x => { s.state = x; }); s.on('results', x => { s.res = x; });
    s.ask = (e, d = {}) => new Promise(r => s.emit(e, d, r));
    const x = await s.ask(ev, d); assert.ok(x.ok, x.error); s.at = x.ok.room; s.token = x.ok.token; return s;
  };
  const wait = async f => { const e = Date.now() + 8000; while (!f() && Date.now() < e) await W(15); assert.ok(f(), String(f)); };
  const seat = (r, n) => r.members.find(m => m.name === n), finish = r => { r.game.finish('human', '測試'); r.push(); };
  let [A, B, C] = await Promise.all(['甲', '乙', '丙'].map(n => make(n)));
  const open = async (host, id, ...more) => { assert.ok((await host.ask('create', { room: id })).ok); for (const s of more) assert.ok((await s.ask('join', { room: id })).ok); await host.ask('bots', { count: 4 - 1 - more.length }); };
  await open(A, 'zombie1', B); assert.ok((await A.ask('start')).ok); await wait(() => B.state && B.state.game);
  assert.match((await B.ask('create', { room: 'zombie2' })).error, /先離開那個房間/, '還在遊戲裡就不能去別的房間');
  // 離開後：座位留著給電腦代打，自己可以建立房間、開始另一局
  assert.ok((await B.ask('leave')).ok); await open(B, 'zombie2', C); assert.ok(seat(R1, '乙') && R1.auto(seat(R1, '乙'))); assert.ok(seat(R2, '乙').sock && !seat(R1, '乙').sock);
  assert.equal(R2.host, seat(R2, '乙').id); assert.ok((await B.ask('start')).ok); await wait(() => B.state.id === 'zombie2' && B.state.game);
  assert.match((await B.ask('join', { room: 'zombie1' })).error, /先離開那個房間/); assert.match((await B.ask('logout')).error, /進行/);
  // 斷線重連：回到斷線前待的房間，不會被拉回舊的那局
  B.disconnect(); await wait(() => !seat(R2, '乙').sock); B = await make('乙', 'auto', { name: '乙', token: B.token }); assert.equal(B.at, 'zombie2'); assert.ok(!seat(R1, '乙').sock);
  // 在大廳斷線重連：回到最後加入、還在進行的那一局
  await B.ask('leave'); B.disconnect(); await W(50); B = await make('乙'); assert.equal(B.at, 'zombie2');
  await B.ask('leave'); assert.ok((await B.ask('join', { room: 'zombie1' })).ok); assert.ok(seat(R1, '乙').sock && !R1.auto(seat(R1, '乙')), '回到自己的座位，自己操作'); assert.ok(R1.talk.some(x => x.text === '乙 重新加入遊戲'));
  await B.ask('leave'); B.disconnect(); await W(50); B = await make('乙'); assert.equal(B.at, 'zombie1');
  // 去加入別人的等待房間；原本那局結束時收到結果，不影響現在的房間
  await B.ask('leave'); assert.ok((await C.ask('leave')).ok); assert.ok((await C.ask('create', { room: 'zombie3' })).ok); assert.ok((await B.ask('join', { room: 'zombie3' })).ok); assert.deepEqual(B.res, []);
  finish(R1); await wait(() => B.res.length === 1 && A.res.length === 1); assert.equal(B.state.id, 'zombie3'); assert.ok(seat(R3, '乙').sock); assert.deepEqual(C.res, [], '沒有參加的人不會收到');
  const x = B.res[0]; assert.equal(x.room, 'zombie1'); assert.equal(x.players.find(p => p.id === x.you).name, '乙'); assert.equal(x.over.rows.length, 4); assert.ok(x.players.every(p => p.mission && !('hand' in p)));
  // 等一下就從舊房間移出，現在的房間不受影響
  await wait(() => !seat(R1, '乙')); assert.equal(B.state.id, 'zombie3'); assert.ok(seat(R3, '乙').sock);
  finish(R2); assert.ok(R2.members.length); await wait(() => B.res.length === 2 && C.res.length === 1); assert.equal(B.res[0].room, 'zombie2', '新的在前面');
  assert.ok((await C.ask('kick', { id: seat(R3, '乙').id })).ok); await wait(() => B.state === null); assert.ok((await B.ask('logout')).ok, '沒有進行中的遊戲就能登出');
  const B2 = await make('乙'); assert.deepEqual(B2.res, [], '登出後清除');
  for (const s of [A, B, B2, C]) s.disconnect(); server.closeAllConnections(); await new Promise(r => server.close(r));
});

test('下一場開始時，按了離開沒回來的人不算在內', () => {
  const r = rooms.get('zombie3'); r.reset(); const m = ['子', '丑'].map(n => r.add(n)); r.setBots(3); m[0].sock = { emit() {} }; m[1].left = true;
  r.dropGone(); assert.deepEqual(r.members.filter(x => !x.bot).map(x => x.name), ['子']); assert.equal(r.members.length, 4); m[0].sock = null; r.reset();
});

test('真人叫「星野」時，房間裡的電腦就不叫「星野(AI)」', () => {
  const r = rooms.get('zombie3'); r.reset(); { const n = r.chat.length; r.say('甲', ''); r.say('甲', ' '); assert.equal(r.chat.length, n, '沒有字就不送出'); r.say('甲', '好'); assert.equal(r.chat.length, n + 1); r.reset(); } r.opts && (r.capacity = 7); r.add('主'); r.setBots(4); const b = r.members[1], n = b.name.replace('(AI)', ''); r.add(n);
  assert.notEqual(b.name, n + '(AI)'); assert.match(b.name, /\(AI\)$/); assert.equal(new Set(r.members.map(m => m.name)).size, r.members.length); r.setBots(5); assert.ok(!r.members.some(m => m.name === n + '(AI)')); r.reset();
});
