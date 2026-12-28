'use strict';
// 真人在遊戲聊天說話，電腦玩家回答（經過真正的伺服器）
process.env.BOT_MS = '5';
const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { server, rooms } = require('../server');

test('問「你有什麼東西可以跟我換」，叫到名字的電腦馬上回答，不必等輪到自己；「我都缺」會記下來', { timeout: 30000 }, async () => {
  await new Promise(r => server.listen(0, r));
  const room = rooms.get('zombie1'), s = io(`http://localhost:${server.address().port}`, { forceNew: true });
  s.ask = (e, d = {}) => new Promise(r => s.emit(e, d, r));
  const wait = async f => { const e = Date.now() + 6000; while (!f() && Date.now() < e) await new Promise(r => setTimeout(r, 10)); assert.ok(f(), String(f)); };
  try {
    assert.ok((await s.ask('login', { name: '甲', password: 'p' })).ok);
    await s.ask('create', { room: 'zombie1', password: 'k' }); await s.ask('opts', { capacity: 4 }); await s.ask('bots', { count: 3 }); assert.ok((await s.ask('start')).ok);
    const g = room.game, me = room.members.find(m => !m.bot), b = room.members.find(m => m.bot), n = b.name.replace(/\(AI\)$/, '');
    await wait(() => g.cur.id === me.id && !g.pending); // 輪到真人，電腦都在等
    const from = room.talk.length, turn = g.turnNo, said = () => room.talk.slice(from).filter(m => m.name === b.name).map(m => m.text);
    assert.ok((await s.ask('chat', { text: n + '，你有什麼東西可以跟我換' })).ok); await wait(() => said().length === 1);
    assert.match(said()[0], /^甲，/); assert.equal(g.turnNo, turn, '還是真人的回合');
    assert.ok((await s.ask('chat', { text: '我都缺' })).ok); assert.equal(g.asks[me.id].want.length, 10);
    // 找病毒血清：有的那一位回答；電腦剛被咬，不等輪到自己就求救
    for (const p of g.players) Object.assign(p, { know: {}, zombie: false, king: false, revealed: false, mission: 8, poison: null, hand: p.hand.filter(c => c.k !== 'antidote') });
    g.claims = {}; g.players.find(p => p.id === b.id).hand.push({ id: 990, k: 'antidote', got: 1 });
    const k = room.talk.length, all = () => room.talk.slice(k).filter(m => !m.sys && m.name !== '甲').map(m => m.name + '：' + m.text);
    assert.ok((await s.ask('chat', { text: '誰有病毒血清?' })).ok); await wait(() => all().length === 1); assert.ok(all()[0].startsWith(b.name + '：甲，我有病毒血清') || /不確定|自己要用/.test(all()[0]), all()[0]);
    const c = g.players.find(p => p.id !== b.id && p.id !== me.id); c.hp = 3; c.poison = { by: b.id, toxic: false }; await wait(() => all().some(x => x.startsWith(c.name + '：我被感染了'))); assert.equal(g.turnNo, turn);
    const n0 = all().length; for (const x of ['哪裡有喪屍？', '誰能幫忙打喪屍?', '誰可以來救我?']) { const k0 = all().length; assert.ok((await s.ask('chat', { text: x })).ok); await wait(() => all().length > k0); }
    assert.ok(all().slice(n0).every(x => /現在沒有現身的喪屍/.test(x)), all().slice(n0).join());
  } finally { s.close(); server.close(); }
});
