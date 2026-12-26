'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { server, rooms } = require('../server');
const { fixWords } = require('../public/words');

test('語音轉文字的錯字修正：只改遊戲用語', () => {
  for (const [a, b] of [['我是喪失', '我是喪屍'], ['他變成桑師了', '他變成喪屍了'], ['喪失王在大廳', '喪屍王在大廳'], ['我有病毒雪輕和散蛋槍', '我有病毒血清和散彈槍'], ['名星跟上般足', '明星跟上班族'], ['富傷找舞術家', '富商找武術家'], ['田鏡選手在大廳', '田徑選手在大廳'], ['他負傷了', '他負傷了'], ['用粉絲硬援', '用粉絲應援'], ['被瘋殺了', '被封殺了'], ['從停機平到管道監', '從停機坪到管道間'], ['在酒教等', '在酒窖等'],
    ['你會喪失行動能力', '你會喪失行動能力'], ['他喪失了機會', '他喪失了機會'], ['我們去主墓室', '我們去主墓室'], ['他受傷是真的', '他受傷是真的'], ['我打出豪髮無傷', '我打出毫髮無傷'], ['豪髮無商', '毫髮無傷'], ['順手千羊', '順手牽羊'], ['鐵鏈和防彈依', '鐵鍊和防彈衣'], ['電擊搶', '電擊槍'], ['麻最搶', '麻醉槍'], ['踩到狗變變', '踩到狗便便']]) assert.equal(fixWords(a), b);
});

test('房間語音：開關、只轉送給說話與收聽的人、開局與斷線自動結束', { timeout: 30000 }, async () => {
  await new Promise(r => server.listen(0, r));
  const W = ms => new Promise(r => setTimeout(r, ms)), room = rooms.get('zombie1');
  const make = async n => {
    const s = io(`http://localhost:${server.address().port}`, { forceNew: true }); s.rtc = [];
    s.on('state', x => { s.state = x; }); s.on('rtc', x => s.rtc.push(x));
    s.ask = (e, d = {}) => new Promise(r => s.emit(e, d, r));
    assert.ok((await s.ask('login', { name: n, password: 'p' })).ok); return s;
  };
  const wait = async f => { const e = Date.now() + 5000; while (!f() && Date.now() < e) await W(15); assert.ok(f(), String(f)); };
  const [A, B, C, X] = await Promise.all(['甲', '乙', '丙', '外人'].map(make));
  assert.match((await A.ask('voice', { on: true })).error, /不在房間/);
  await A.ask('create', { room: 'zombie1' }); await B.ask('join', { room: 'zombie1' }); await C.ask('join', { room: 'zombie1' });
  await C.ask('spectate', { on: true }); await A.ask('bots', { count: 2 });
  assert.ok((await A.ask('voice', { on: true })).ok); await wait(() => B.state.voice.speakers.length === 1);
  const a = A.state.you, b = B.state.you, c = C.state.you, sp = B.state.voice.speakers[0];
  assert.deepEqual([sp.id, sp.name, B.state.voice.ice.length > 0], [a, '甲', true]);
  // 收聽者（含觀戰者）和說話的人可以互送；兩個沒說話的人、房間外的人不行
  B.emit('rtc', { to: a, data: { toSpk: true, n: 1 } }); C.emit('rtc', { to: a, data: { toSpk: true, n: 2 } });
  await wait(() => A.rtc.length === 2); assert.deepEqual(A.rtc.map(x => x.from).sort(), [b, c].sort());
  A.emit('rtc', { to: b, data: { n: 1 } }); await wait(() => B.rtc.length === 1); assert.equal(B.rtc[0].vid, sp.vid);
  B.emit('rtc', { to: c, data: { toSpk: true } }); B.emit('rtc', { to: c, data: {} }); X.emit('rtc', { to: a, data: { toSpk: true } }); B.emit('rtc', null); B.emit('rtc', { to: a });
  await W(150); assert.deepEqual([A.rtc.length, B.rtc.length, C.rtc.length], [2, 1, 0]);
  // 多人同時說話；關麥克風、斷線就結束
  assert.ok((await B.ask('voice', { on: true })).ok); assert.ok((await C.ask('voice', { on: true })).ok); await wait(() => A.state.voice.speakers.length === 3);
  assert.ok((await B.ask('voice', { on: false })).ok); C.disconnect(); await wait(() => A.state.voice.speakers.length === 1);
  // 開局先結束；遊戲中玩家可以再開，觀戰者只能聽，電腦代打中不能說；結束後大家都能說
  const D2 = await make('丁'); await A.ask('watch', { on: true });
  await A.ask('bots', { count: 3 }); assert.ok((await A.ask('start')).ok); await wait(() => A.state.game && !A.state.voice.speakers.length);
  B.emit('rtc', { to: a, data: { toSpk: true } }); await W(100); assert.equal(A.rtc.length, 2, '沒在說話：不轉送');
  await D2.ask('join', { room: 'zombie1' }); await wait(() => D2.state && D2.state.spec); assert.match((await D2.ask('voice', { on: true })).error, /只能收聽/);
  assert.ok((await A.ask('voice', { on: true })).ok); await wait(() => D2.state.voice.speakers.length === 1);
  D2.emit('rtc', { to: a, data: { toSpk: true } }); await wait(() => A.rtc.length === 3);
  await A.ask('proxy', { on: true }); await wait(() => !D2.state.voice.speakers.length); assert.match((await A.ask('voice', { on: true })).error, /代打/); await A.ask('proxy', { on: false });
  assert.ok((await A.ask('voice', { on: true })).ok);
  room.game.over = { winner: 'human', reason: '', rows: [] }; room.push(); assert.equal(room.voice.size, 1, '遊戲結束：通話不中斷'); assert.ok((await D2.ask('voice', { on: true })).ok); await D2.ask('leave');
  await A.ask('leave'); await B.ask('leave'); assert.equal(room.voice.size, 0);
  assert.match((await X.ask('logout')).ok ? (await X.ask('login', { name: '小光(AI)', password: 'p' })).error : '', /AI/);
  for (const s of [A, B, X, D2]) s.disconnect(); server.closeAllConnections(); await new Promise(r => server.close(r));
});
