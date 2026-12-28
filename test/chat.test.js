'use strict';
// 真人在遊戲聊天說話，電腦玩家回答（經過真正的伺服器）
process.env.BOT_MS = '5';
const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { server, rooms } = require('../server');
const M = require('../map');

test('問「你有什麼東西可以跟我換」，叫到名字的電腦馬上回答，不必等輪到自己；「我都缺」會記下來', { timeout: 30000 }, async () => {
  await new Promise(r => server.listen(0, r));
  const room = rooms.get('zombie1'), s = io(`http://localhost:${server.address().port}`, { forceNew: true });
  s.ask = (e, d = {}) => new Promise(r => s.emit(e, d, r));
  const wait = async f => { const e = Date.now() + 6000; while (!f() && Date.now() < e) await new Promise(r => setTimeout(r, 10)); assert.ok(f(), String(f)); };
  try {
    assert.ok((await s.ask('login', { name: '甲', password: 'p' })).ok);
    await s.ask('create', { room: 'zombie1', password: 'k' }); await s.ask('opts', { capacity: 4 }); await s.ask('bots', { count: 3 }); assert.ok((await s.ask('start')).ok);
    const g = room.game, me = room.members.find(m => !m.bot), b = room.members.find(m => m.bot), n = b.name.replace(/\(AI\)$/, '');
    await wait(() => { if (g.pending && (g.pending.left || g.pending.pids || [g.pending.pid]).includes(me.id)) g.timeout(); return g.cur.id === me.id && !g.pending; }); // 輪到真人，電腦都在等
    const from = room.talk.length, turn = g.turnNo, said = () => room.talk.slice(from).filter(m => m.name === b.name).map(m => m.text);
    assert.ok((await s.ask('chat', { text: n + '，你有什麼東西可以跟我換' })).ok); await wait(() => said().length === 1);
    assert.match(said()[0], /^回覆甲，/); assert.equal(g.turnNo, turn, '還是真人的回合');
    assert.ok((await s.ask('chat', { text: '我都缺' })).ok); assert.equal(g.asks[me.id].want.length, 10);
    // 找病毒血清：有的那一位回答；電腦剛被咬，不等輪到自己就求救
    for (const p of g.players) Object.assign(p, { know: {}, zombie: false, king: false, revealed: false, mission: 8, poison: null, hand: p.hand.filter(c => c.k !== 'antidote') });
    g.claims = {}; g.players.find(p => p.id === b.id).hand.push({ id: 990, k: 'antidote', got: 1 });
    const k = room.talk.length, all = () => room.talk.slice(k).filter(m => !m.sys && m.name !== '甲').map(m => m.name + '：' + m.text);
    assert.ok((await s.ask('chat', { text: '誰有病毒血清?' })).ok); await wait(() => all().length === 1); assert.ok(all()[0].startsWith(b.name + '：回覆甲，我有病毒血清') || /不確定|自己要用/.test(all()[0]), all()[0]);
    const c = g.players.find(p => p.id !== b.id && p.id !== me.id); c.hp = 3; c.hUses = 0; if (g.asks[c.id]) g.asks[c.id].help = null; /* 醫師、法師能自己治療，就不會求救 */ c.poison = { by: b.id, toxic: false }; await wait(() => all().some(x => x.startsWith(c.name + '：我被感染了'))); assert.equal(g.turnNo, turn);
    let n0b; const n0 = all().length; for (const x of ['哪裡有喪屍？', '誰能幫忙打喪屍?', '誰可以來救我?']) { const k0 = all().length; assert.ok((await s.ask('chat', { text: x })).ok); await wait(() => all().length > k0); }
    // 要武器：有多的那一位回答
    for (const p of g.players) p.hand = p.hand.filter(c => !['knife', 'pistol', 'shotgun', 'sniper'].includes(c.k)); g.players.find(p => p.id === b.id).hand.push({ id: 991, k: 'pistol', got: 1 }, { id: 992, k: 'sniper', got: 1 });
    const k2 = all().length; for (const x of ['我需要武器', '我想要槍']) { const k3 = all().length; assert.ok((await s.ask('chat', { text: x })).ok); await wait(() => all().length > k3); }
    assert.ok(all().slice(k2).every(x => /^.+：回覆甲，(我有多的手槍|我還不確定)/.test(x)), all().slice(k2).join()); n0b = k2;
    // 說有地圖殘頁但沒說幾號：1 位電腦反問，回答號碼後記住
    const kM = all().length; assert.ok((await s.ask('chat', { text: '我有地圖' })).ok); await wait(() => all().slice(kM).some(x => /^.+：回覆甲，你的地圖殘頁是幾號？$/.test(x))); assert.ok((await s.ask('chat', { text: '2號' })).ok); assert.ok(g.asks[me.id].have.includes('map2') && !g.asks[me.id].have.includes('map1'));
    // 要換鐵鎚、要功能卡、說不用了：幫得上的電腦回答；稱呼電腦都加 (AI)
    for (const p of g.players) p.hand = p.hand.filter(c => !['hammer', 'viewer', 'inspect', 'steal', 'shield'].includes(c.k)); const B0 = g.players.find(p => p.id === b.id); B0.hand.push({ id: 994, k: 'viewer', got: 1 });
    for (const [x, re] of [['我有多的鐵鎚，你要用什麼跟我換?', /：回覆甲，(我缺鐵鎚，|我還不確定)/], ['有人有多的功能卡/功能牌嗎?', /：回覆甲，(我有身分查驗，可以跟你換|我還不確定)/], ['我想要身分查驗', /：回覆甲，(我有身分查驗，可以跟你換|我還不確定)/], [n + '，我不用身分查驗了', /：回覆甲，好，/]]) {
      const k5 = all().length; room.replies = []; assert.ok((await s.ask('chat', { text: x })).ok); await wait(() => all().length > k5); assert.match(all()[k5], re, x); if (!/鐵鎚/.test(x)) assert.ok(all()[k5].startsWith(b.name + '：'), all()[k5]);
    }
    // 電腦換到繩索：馬上說不缺了，正要拿來的電腦取消碰面；真人說換到了也一樣
    { const A = g.players.find(p => p.id === b.id), C = g.players.find(p => p.id !== b.id && p.id !== me.id), ah = A.hand, am = A.mission, ch = C.hand; room.replies = []; Object.assign(A, { mission: 1, poison: null, hand: [{ id: 981, k: 'hook', got: 1 }, { id: 982, k: 'rope', got: 1 }], got: { ks: ['rope'], turn: g.turnNo } }); Object.assign(C, { poison: null, hand: [{ id: 983, k: 'rope', got: 1 }] });
      const k6 = all().length; g.speak(C.id, { have: ['rope'], meet: { id: A.id, at: null } }); g.speak(A.id, { want: ['rope'], meet: null }); await wait(() => all().length >= k6 + 2); assert.equal(all()[k6], b.name + '：我換到繩索了，不缺了'); assert.equal(all()[k6 + 1], `${C.name}：回覆${b.name}，好，繩索我先留著，先不去找你了`); assert.equal(g.asks[C.id].meet, null);
      const k7 = all().length; g.asks[me.id] = undefined; await s.ask('chat', { text: '我缺繩索' }); g.speak(C.id, { have: ['rope'], meet: { id: me.id, at: null } }); room.replies = []; await s.ask('chat', { text: '我換到繩索了' }); assert.equal(g.asks[C.id].meet, null, '馬上取消'); await wait(() => all().slice(k7).includes(C.name + '：回覆甲，好，繩索我先留著，先不去找你了')); A.hand = ah; A.mission = am; C.hand = ch; }
    // 有多的牌要給人、問誰是人類：電腦馬上回答
    for (const [x, re] of [['我有多的運動鞋', /：回覆甲，(我想要運動鞋|我還不確定)/], ['誰要情報交流', /：回覆甲，(我想要情報交流|我還不確定)/], ['誰是人類', /：回覆甲，/], [n + '你是人類嗎', /：回覆甲，我是人類/]]) { const k5 = all().length; room.replies = []; assert.ok((await s.ask('chat', { text: x })).ok); await wait(() => all().length > k5); assert.match(all()[k5], re, x); }
    // 「誰要運動鞋」：都不需要就沒有人回答；叫到名字的還是會回答
    { const hs = g.players.map(p => [p, p.hand]); for (const p of g.players) p.hand = [{ id: 970 + p.seat, k: 'shoes', got: 1 }]; room.replies = []; const k9 = all().length; for (const x of ['誰要運動鞋?', '我有多的運動鞋，誰要？']) assert.ok((await s.ask('chat', { text: x })).ok); assert.deepEqual(room.replies, []); await new Promise(r => setTimeout(r, 100)); assert.ok(!all().slice(k9).some(x => /不缺運動鞋/.test(x)), all().slice(k9).join());
      assert.ok((await s.ask('chat', { text: n + '，你要運動鞋嗎?' })).ok); await wait(() => all().slice(k9).includes(b.name + '：回覆甲，我不缺運動鞋')); for (const [p, h] of hs) p.hand = h; }
    // 「我的地圖給誰了」：本來要去找他換的電腦馬上取消，叫到的電腦回答
    { const [A, C] = [b.id, c.id].map(id => g.players.find(p => p.id === id)), ah = A.hand, am = A.mission, x = `${n}，我的地圖給${C.name.replace(/\(AI\)$/, '')}了`; Object.assign(A, { mission: 4, hand: [{ id: 995, k: 'map1', got: 1 }] }); g.asks[C.id] = undefined; g.asks[me.id] = undefined;
      assert.ok((await s.ask('chat', { text: '我的地圖是3號' })).ok); assert.deepEqual(g.asks[me.id].have, ['map3']); g.speak(C.id, { meet: { id: me.id, at: null } }); room.replies = []; const k8 = all().length; assert.ok((await s.ask('chat', { text: x })).ok); assert.deepEqual(g.asks[me.id].have, []); assert.equal(g.asks[C.id].meet, null, '馬上取消'); assert.deepEqual(g.asks[C.id].have, ['map3']);
      await wait(() => all().slice(k8).some(y => y.startsWith(b.name + '：回覆甲，好，我知道了，地圖殘頁 3 在' + C.name + '那裡'))); room.replies = []; Object.assign(A, { hand: ah, mission: am }); g.asks[C.id] = undefined; }
    // 改口：上一則說錯了，這一則才更正
    g.asks[me.id] = undefined; await s.ask('chat', { text: '我缺繩索' }); assert.deepEqual(g.asks[me.id].want, ['rope']); await s.ask('chat', { text: '搞錯了，我是缺安全扣' }); assert.deepEqual(g.asks[me.id].want, ['hook']);
    // 要急救箱
    for (const p of g.players) { p.hp = p.id === me.id ? 3 : 7; p.hand = p.hand.filter(c => c.k !== 'medkit'); } g.players.find(p => p.id === b.id).hand.push({ id: 993, k: 'medkit', got: 1 });
    const k4 = all().length; for (const x of ['我需要急救箱', '我想要補血的', '我需要藥箱']) { const k5 = all().length; assert.ok((await s.ask('chat', { text: x })).ok); await wait(() => all().length > k5); }
    assert.ok(all().slice(k4).every(x => /^.+：回覆甲，(我有急救箱|我還不確定)/.test(x)), all().slice(k4).join());
    room.replies = []; room.hearAsk(b, '甲你在哪裡？'); assert.equal(room.replies.length, 0, '問的是真人，電腦不搶答'); // 電腦互相問，被問的那一位會回答
    const k1 = all().length, cn = c.name.replace(/\(AI\)$/, ''); room.hearAsk(b, cn + '你在哪裡？'); await wait(() => all().slice(k1).some(x => x.startsWith(`${c.name}：回覆${b.name}，我`)));
    assert.ok(all().slice(n0, n0b).every(x => /現在沒有現身的喪屍/.test(x)), all().slice(n0, n0b).join());
    // 擋住出口：站在出口上的那一位回答，輪到他就真的走開
    const at = M.exits.duct.cells[0], B = g.players.find(p => p.id === b.id); for (const p of g.players) Object.assign(p, { know: {}, hand: [], poison: null, pos: M.at(2, 3 + p.seat, 1) }); B.pos = at; g.players.find(p => p.id === me.id).pos = M.at(1, 10, 3); room.replies = [];
    for (const x of ['不要擋住出口', '請離開出口一下', '你擋住我了']) { const k6 = all().length; assert.ok((await s.ask('chat', { text: x })).ok); await wait(() => all().length > k6); assert.equal(all()[k6], b.name + '：回覆甲，好，輪到我就讓開', x); }
    // 真人號召去出口：每一位電腦都回答要不要跟，答應的記下來；說先別來就取消
    const r0 = g.round, bs = g.players.filter(p => p.id !== me.id), M0 = g.players.find(p => p.id === me.id); g.round = 12; g.claims = {}; g.proof = Object.fromEntries(g.players.map(p => [p.id, 12])); room.replies = []; for (const p of bs) if (g.asks[p.id]) g.asks[p.id].join = null; M0.pos = M.exits.gate.cells[0];
    const k7 = all().length; assert.ok((await s.ask('chat', { text: '我任務好了，要去大門的一起來' })).ok); await wait(() => all().length >= k7 + bs.length); assert.ok(all().slice(k7).every(x => /^.+：回覆甲，(我跟你去大門|我想靠自己逃出|我的任務也完成了|我離太遠了|我還不確定)/.test(x)), all().slice(k7).join());
    const joined = bs.filter(p => g.asks[p.id] && g.asks[p.id].join === me.id); assert.equal(joined.length, all().slice(k7).filter(x => x.includes('我跟你去大門')).length); assert.ok(joined.length, all().slice(k7).join());
    const kC = all().length; assert.ok((await s.ask('chat', { text: n + '你要來大門嗎?' })).ok); await wait(() => all().length > kC); assert.match(all()[kC], /：回覆甲，(我跟你去大門|我想靠自己逃出|我的任務也完成了|我離太遠了|我還不確定)/); assert.ok(all()[kC].startsWith(b.name + '：')); await new Promise(r => setTimeout(r, 60)); assert.equal(all().length, kC + 1, '只有叫到名字的那一位回答');
    joined.splice(0, joined.length, ...bs.filter(p => g.asks[p.id] && g.asks[p.id].join === me.id)); const k8 = all().length; assert.ok((await s.ask('chat', { text: '先別來了' })).ok); await wait(() => all().length >= k8 + joined.length); assert.ok(all().slice(k8).every(x => x.endsWith('好，我先不去了'))); assert.ok(bs.every(p => !g.asks[p.id] || g.asks[p.id].join !== me.id)); g.round = r0; g.speak(B.id, { ...g.asks[B.id], clear: { id: me.id, at: 'duct', cell: at } });
    // 請能逃出的電腦帶自己走：只有叫到的那一位回答，伺服器記下真人要跟他去
    { const kT = all().length, was = M0.pos; B.hand = [{ id: 995, k: 'gloves', got: 1 }, { id: 996, k: 'hammer', got: 1 }]; M0.pos = M.at(2, 2, 6); room.replies = []; assert.ok((await s.ask('chat', { text: n + '，可以帶我走嗎？' })).ok); await wait(() => all().length > kT); assert.match(all()[kT], /：回覆甲，好，.*大門/); assert.ok(all()[kT].startsWith(b.name + '：')); assert.equal(g.asks[me.id].join, b.id); B.hand = []; M0.pos = was; g.asks[me.id].join = null; }
    assert.equal(g.turnNo, turn); g.act(me.id, { type: 'end' }); await wait(() => { if (g.pending && (g.pending.left || g.pending.pids || [g.pending.pid]).includes(me.id)) g.timeout(); return B.pos !== at; });
  } finally { s.close(); server.close(); }
});
