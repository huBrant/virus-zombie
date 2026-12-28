'use strict';
// AI 玩家：狗便便、電梯磁扣、順手牽羊、鐵鍊封門的用法
const test = require('node:test');
const assert = require('node:assert');
const { Game } = require('../game');
const M = require('../map');
const bot = require('../bot');

// a 是要測的人；c 預設是現身的喪屍王，b、d 是人類，先放在很遠的地方。地上沒有標誌，AI 不會分心
function setup(round, mission = 3) {
  const g = new Game(['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase() })));
  g.first = 0; g.turnIdx = 0; g.round = round; g.pending = null; g.over = null; g.traps.clear(); g.markers.clear();
  const ms = [mission, 8, 2, 10], far = [M.at(2, 2, 2), M.at(4, 11, 0), M.at(4, 11, 8), M.at(4, 6, 0)];
  g.players.forEach((p, i) => Object.assign(p, { role: 'guard', mission: ms[i], king: i === 2, zombie: i === 2, revealed: i === 2, hp: 7, poison: null, know: {}, hand: [], pos: far[i], moved: false, acted: false, steps: 0, halt: '', now: { bonus: 0, slow: 0 }, next: { bonus: 0, slow: 0 } }));
  g.P = Object.fromEntries(g.players.map(p => [p.id, p]));
  let id = 900; g.give = (p, ...ks) => ks.forEach(k => g.P[p].hand.push({ id: id++, k, got: 1 }));
  return g;
}
// 讓 a 走完這個回合，回傳他做的事
function play(g) {
  const did = [];
  while (!g.over && !g.pending && g.cur.id === 'a') {
    assert.ok(did.length < 40, 'AI 停不下來');
    const a = bot.decide(g.view('a')); did.push({ ...a, k: a.card && (g.P.a.hand.find(c => c.id === a.card) || {}).k });
    if (a.type === 'end') break;
    g.act('a', a);
  }
  return did;
}
const used = (did, k) => did.find(a => a.type === 'use' && a.k === k);
const door = name => M.doors.find(d => name.split('、').every(n => d.name.includes(n)));

test('鐵鍊：被喪屍追時走過門再封住，也不會自己拆掉', () => {
  const g = setup(4); g.give('a', 'chain'); g.P.a.pos = M.at(1, 1, 1); g.P.c.pos = M.at(1, 6, 2); // 書房只有 1 扇門通往管道間
  const did = play(g); assert.ok(used(did, 'chain'), JSON.stringify(did)); assert.ok(!did.some(a => a.type === 'unrope'));
  assert.ok(M.distances([g.P.a.pos], g.roped).get(g.P.c.pos) >= 9 || !M.distances([g.P.a.pos], g.roped).has(g.P.c.pos), '封住後追不上');
});
test('鐵鍊：已經封了 1 扇還能再封第 2 扇；封了 2 扇就不再封', () => {
  for (const n of [1, 2]) {
    const g = setup(4); g.give('a', 'chain'); g.P.a.pos = M.at(1, 1, 1); g.P.c.pos = M.at(1, 6, 2);
    const far = M.doors.filter(d => M.cells[d.edges[0][0]].f >= 3).slice(0, n); g.roped = far.map(d => d.id); g.ropeCards = far.map((d, i) => ({ id: 800 + i, k: 'chain', got: 1 }));
    assert.equal(!!used(play(g), 'chain'), n === 1);
  }
});
test('鐵鍊：沒有喪屍追就不封；繩索不會拿來封門', () => {
  let g = setup(4, 1); g.give('a', 'rope'); g.P.a.pos = M.at(1, 1, 1); g.P.c.pos = M.at(1, 6, 2); assert.ok(!used(play(g), 'rope'));
  g = setup(4); g.give('a', 'chain'); g.P.a.pos = M.at(1, 1, 1); assert.ok(!used(play(g), 'chain'));
});
test('鐵鍊：路被封死時會走到門邊拆掉', () => {
  const g = setup(5, 8); g.give('a', 'gloves', 'hammer'); g.P.a.pos = M.at(2, 3, 2); // 要去玄關的大門，玄關只有 1 扇門
  g.roped = [door('大廳、玄關').id]; g.ropeCards = [{ id: 800, k: 'chain', got: 1 }];
  assert.ok(play(g).some(a => a.type === 'unrope')); assert.deepEqual(g.roped, []);
});
test('狗便便：喪屍從唯一的門追來時，擋在門口', () => {
  const g = setup(4, 1); g.give('a', 'trap'); g.P.a.now.stun = true; // 這回合走不了，只能擋
  const e = door('浴室、管道間').edges[0], bath = e.find(c => M.cells[c].room === '浴室'), pipe = e.find(c => c !== bath);
  g.P.a.pos = bath; g.P.c.pos = M.at(1, 5, 2);
  const t = used(play(g), 'trap'); assert.ok(t); assert.equal(t.cell, pipe); assert.ok(g.traps.has(pipe));
});
test('狗便便：沒有喪屍追就不浪費；AI 平常會繞開', () => {
  const g = setup(4, 1); g.give('a', 'trap'); assert.ok(!used(play(g), 'trap'));
  const h = setup(5, 8); h.give('a', 'gloves', 'hammer'); h.P.a.pos = M.at(2, 2, 2); h.traps.add(M.at(2, 2, 3));
  play(h); assert.equal(h.traps.size, 1, '沒有踩進去');
});
test('電梯磁扣：東西找齊、出口很遠時搭電梯；走得到就不用', () => {
  let g = setup(5, 7); g.give('a', 'rope', 'hook', 'scroll'); g.P.b.pos = M.at(0, 11, 0); g.P.c.pos = M.at(0, 11, 8); g.P.d.pos = M.at(0, 5, 8); // 下水道出口
  const exit = M.exits.sewer.cells, D = M.distances(exit), before = D.get(g.P.a.pos), t = used(play(g), 'scroll');
  assert.ok(t && M.isLift(t.cell)); assert.equal(M.cells[t.cell].room, '實驗室'); assert.ok(D.get(g.P.a.pos) < before - 6);
  g = setup(5, 8); g.give('a', 'gloves', 'hammer', 'scroll'); assert.ok(!used(play(g), 'scroll'));
});
test('電梯磁扣：快被咬死時搭電梯離開', () => {
  const g = setup(4, 1); g.give('a', 'scroll'); g.P.a.hp = 3; g.P.a.now.stun = true; g.P.a.pos = M.at(2, 1, 2); g.P.c.pos = M.at(2, 4, 2);
  assert.ok(used(play(g), 'scroll')); assert.ok(M.distances([g.P.c.pos]).get(g.P.a.pos) >= 8);
});
test('順手牽羊：人類先抽現身的喪屍，不亂抽不確定的人', () => {
  let g = setup(3, 1); g.give('a', 'steal'); g.give('b', 'knife'); g.give('c', 'medkit'); g.P.b.pos = M.at(2, 2, 1); g.P.c.pos = M.at(2, 2, 3);
  assert.equal(used([bot.decide(g.view('a'))].map(a => ({ ...a, k: 'steal' })), 'steal').target, 'c');
  g = setup(3, 1); g.give('a', 'steal'); g.give('b', 'knife'); g.P.b.pos = M.at(2, 2, 1); assert.ok(!used([bot.decide(g.view('a'))].map(a => ({ ...a, k: 'steal' })), 'steal'));
});
// a 改成躲著的喪屍，喪屍王 c 已現身、放在很遠的地方
function hidden(round, ...cards) { const g = setup(round, 1); Object.assign(g.P.a, { zombie: true, know: { c: 'king' } }); g.d6 = () => 1; g.give('a', ...cards); return g; }
const order = did => did.map(a => a.k || a.type);
test('躲著的喪屍 AI：手上有牌也不會用，照樣咬人', () => {
  const g = hidden(5, 'steal', 'trap', 'scroll', 'chain', 'energy', 'pistol', 'inspect'); g.give('b', 'knife', 'medkit'); g.P.a.pos = M.at(2, 5, 4); g.P.b.pos = M.at(2, 5, 5);
  const o = order(play(g)); assert.ok(o.includes('bite'), o.join()); assert.ok(!o.some(k => ['steal', 'trap', 'scroll', 'chain', 'energy', 'attack', 'pistol', 'inspect'].includes(k)), o.join()); assert.equal(g.P.a.hand.length, 7);
});
test('任務 11：拿著捕獸夾去困喪屍，困滿 2 次的不再追，困住 1 次後就去大門逃出', () => {
  let g = setup(5, 11); g.give('a', 'circle'); g.P.a.pos = M.at(2, 2, 2); g.P.c.pos = M.at(2, 6, 2);
  assert.ok(used(play(g), 'circle')); assert.equal(g.P.a.cages, 1);
  g = setup(5, 11); g.P.a.cages = 1; g.checkTasks(); g.P.a.pos = M.at(2, 2, 6); play(g); assert.equal(g.P.a.escaped, 1, '走到大門逃出');
  g = setup(5, 11); g.give('a', 'circle'); g.P.c.trapped = 2; g.P.a.pos = M.at(2, 2, 2); g.P.c.pos = M.at(2, 6, 2); assert.ok(!used(play(g), 'circle'));
  g = setup(5, 11); g.P.a.role = 'priest'; g.P.a.hUses = 1; g.P.a.pos = M.at(2, 2, 2); g.P.c.pos = M.at(2, 3, 2); assert.ok(!play(g).some(a => a.type === 'ability'));
});
test('任務 12：帶著病毒血清走進實驗室待著，撐得住就不拿去解除感染', () => {
  const g = setup(5, 12); g.give('a', 'antidote'); g.P.a.pos = M.at(4, 8, 4); play(g); assert.equal(M.cells[g.P.a.pos].room, '實驗室');
  const at = g.P.a.pos; Object.assign(g.P.a, { moved: false, acted: false, steps: 0, halt: '', lab: 3, poison: { by: 'c' } }); assert.ok(!used(play(g), 'antidote')); assert.equal(g.P.a.pos, at);
  g.P.a.hp = 3; g.P.a.lab = 2; assert.ok(used(play(g), 'antidote'), '快死了還是要解除感染');
});
test('AI 交易：知道對方是喪屍才拒絕；對方先放牌才給；有病毒就放；對方收回時也收回', () => {
  const g = setup(4, 7), say = (p, r) => g.respond(p, g.pending.id, r), ai = p => bot.answer(g.view(p)); g.P.a.pos = M.at(2, 2, 2); g.P.b.pos = M.at(2, 3, 2); g.P.a.zombie = g.P.b.zombie = false;
  g.give('a', 'web'); g.give('b', 'knife'); const web = g.P.a.hand[0].id, rnd = Math.random; g.act('a', { type: 'trade', target: 'b' });
  assert.deepEqual(ai('b'), { agree: true }); g.P.b.know.a = 'zombie'; assert.deepEqual(ai('b'), { agree: false }); g.P.b.know = {};
  say('b', { agree: true }); assert.equal(ai('b'), null, '等對方先放'); say('a', { put: web });
  try { Math.random = () => 0; assert.deepEqual(ai('b'), { put: g.P.b.hand[0].id }); } finally { Math.random = rnd; }
  say('b', { put: g.P.b.hand[0].id }); assert.equal(ai('b').ok, true);
  say('a', { back: web }); assert.deepEqual(ai('b'), { back: g.P.b.hand[0].id }); say('b', ai('b'));
  g.P.b.zombie = true; g.give('b', 'virus'); assert.deepEqual(ai('b'), { put: g.P.b.hand[1].id }, '有病毒就馬上放');
});
test('自己用不到的任務物品拿去交易，要用的留著', () => {
  const g = setup(4, 7); g.give('a', 'rope', 'gloves'); g.P.a.pos = M.at(2, 2, 2); g.P.b.pos = M.at(2, 3, 2);
  const a = bot.decide(g.view('a')); assert.equal(a.type, 'trade');
  g.act('a', a); g.respond('b', g.pending.id, { agree: true }); assert.deepEqual(bot.answer(g.view('a')), { put: g.P.a.hand[1].id }); g.pending = null; g.P.a.acted = false;
  g.P.a.hand.pop(); assert.notEqual(bot.decide(g.view('a')).type, 'trade');
});
test('缺任務物品就去找得到的房間拿；已經有了就不專程去', () => {
  const g = setup(5, 8), shed = M.spots.find(c => M.cells[c].room === '車庫'), far = M.spots.find(c => M.cells[c].room === '停機坪'); g.give('a', 'gloves');
  g.players[2].pos = M.at(0, 0, 4); g.markers.set(shed, 'card'); g.markers.set(far, 'card'); g.P.a.pos = M.at(3, 2, 6);
  const D = M.distances([shed], []), from = D.get(g.P.a.pos); play(g); assert.ok(g.markers.size < 2 || D.get(g.P.a.pos) < from, '往車庫或酒窖靠近');
});
// ---------- 商量、宣稱、交易風險 ----------
const near = g => { g.P.a.pos = M.at(2, 2, 2); g.P.b.pos = M.at(2, 3, 2); };
test('商量：回合開頭說缺什麼、有什麼，同樣的話不重複；有人缺自己多的牌就去交易', () => {
  const g = setup(3, 8); g.give('a', 'gloves', 'rope'); near(g);
  const t = bot.talk(g.view('a')); assert.deepEqual([t.want, t.hold, t.have], [['hammer'], ['gloves'], ['rope']]); assert.match(t.text, /我有手套，還缺鐵鎚。我有多的繩索，可以換/);
  g.speak('a', t); g.turnNo++; assert.equal(bot.talk(g.view('a')), null);
  g.speak('b', { want: ['rope'] }); assert.match(bot.talk(g.view('a')).text, /^B，我有你要的繩索/);
  assert.deepEqual(bot.decide(g.view('a')), { type: 'trade', target: 'b' }); g.act('a', { type: 'trade', target: 'b' }); g.respond('b', g.pending.id, bot.answer(g.view('b')));
  assert.deepEqual(bot.answer(g.view('a')), { put: g.P.a.hand[1].id });
});
test('商量：來換自己缺的牌，對方不給就收回取消；對方給了才成交', () => {
  for (const ok of [true, false]) {
    const g = setup(3, 8); g.give('a', 'gloves', 'knife'); g.give('b', 'hammer', 'web'); g.P.b.mission = 3; near(g); g.speak('b', { have: ['hammer'] });
    assert.deepEqual(bot.decide(g.view('a')), { type: 'trade', target: 'b' }); g.act('a', { type: 'trade', target: 'b' }); g.respond('b', g.pending.id, { agree: true });
    const say = (p, r) => g.respond(p, g.pending.id, r), ai = () => bot.answer(g.view('a')); say('a', ai()); assert.equal(ai(), null, '等對方放牌');
    if (ok) say('b', { put: g.P.b.hand[0].id });
    say('b', { ok: true, v: g.pending.v }); while (g.pending) say('a', ai());
    assert.equal(g.P.a.hand.some(c => c.k === 'hammer'), ok); assert.equal(g.P.a.hand.some(c => c.k === 'knife'), !ok);
  }
});
test('商量：2 個人都要用、又找不到第 2 張時，讓對方先逃', () => {
  const g = setup(5, 1); g.give('a', 'rope'); g.give('b', 'hook'); g.P.b.mission = 7; near(g); g.speak('b', { want: ['rope'], hold: ['hook'] });
  assert.match(bot.talk(g.view('a')).text, /繩索先給你，你先逃/); assert.deepEqual(bot.decide(g.view('a')), { type: 'trade', target: 'b' });
});
test('聽懂真人說的話：缺什麼、有什麼、誰是喪屍', () => {
  const ps = [{ id: 'x', name: '小明' }, { id: 'y', name: '阿瀾(AI)' }], h = (t, old) => { const r = bot.hear(t, old, ps); return r && [r.want.join(), r.have.join(), r.claims.map(c => c.id + c.as).join()]; };
  for (const [t, want, have, claims] of [
    ['我缺繩索、安全扣', 'hook,rope', '', ''], ['誰有手套？', 'gloves', '', ''], ['有沒有鐵鎚', 'hammer', '', ''], ['我有多的手套，可以給人', '', 'gloves', ''], ['繩索我用不到', '', 'rope', ''],
    ['用手套換鐵鎚', 'hammer', 'gloves', ''], ['我有汽車鑰匙，還缺直升機鑰匙', 'gold', 'silver', ''], ['我缺地圖殘頁 2', 'map2', '', ''], ['有人要捕獸夾嗎', '', 'circle', ''],
    ['小明是喪屍', '', '', 'xzombie'], ['我查過阿瀾，是人類', '', '', 'yhuman'], ['小明不是人類', '', '', 'xzombie'], ['小明不是喪屍', '', '', 'xhuman'],
  ]) assert.deepEqual(h(t), [want, have, claims], t);
  for (const t of ['大家好', '小明是喪屍嗎？', '小明是不是喪屍', '我是人類', '去停機坪集合', '我沒有繩索']) { const r = h(t); assert.ok(!r || r.every(x => !x), t + JSON.stringify(r)); }
  assert.deepEqual(h('繩索找到了', { want: ['rope', 'hook'], have: [], hold: [] }), ['hook', '', '']); assert.deepEqual(h('都有了', { want: ['rope'], have: [], hold: [] }), ['', '', '']);
});
test('宣稱：人類公布查驗結果，只說 1 次；被冤枉會反駁', () => {
  const g = setup(3, 1); g.P.b.zombie = true; g.turnNo = 5; g.peek(g.P.a, g.P.b); g.peek(g.P.a, g.P.d);
  const t = bot.talk(g.view('a')); assert.deepEqual(t.claims.map(c => c.id + c.as).sort(), ['bzombie', 'dhuman']); assert.match(t.text, /我看過B的身分，是喪屍/);
  g.speak('a', t); assert.equal(g.claims.a.b.seen, true); g.turnNo++; assert.equal(bot.talk(g.view('a')), null);
  g.checked(g.P.d, g.P.a); g.speak('d', { claims: [{ id: 'a', as: 'zombie' }] }); assert.match(bot.talk(g.view('a')).text, /我是人類，D在說謊/);
});
test('宣稱：躲著的喪屍不會說出隊友，會反咬指控他的人，也不承認有多的任務物品', () => {
  const g = setup(3, 1), rnd = Math.random; Object.assign(g.P.a, { zombie: true, know: { b: 'zombie' } }); g.P.b.zombie = true; g.give('a', 'gloves');
  try { Math.random = () => 0.1; for (let i = 0; i < 6; i++) { g.turnNo++; const t = bot.talk(g.view('a')); if (!t) continue; assert.deepEqual(t.have, []); assert.ok(!t.claims.some(c => c.id === 'b' && c.as === 'zombie')); g.speak('a', t); } } finally { Math.random = rnd; }
  assert.ok(g.claims.a, '說過謊'); g.claims = {}; g.speak('d', { claims: [{ id: 'a', as: 'zombie' }] }); g.turnNo++;
  const t = bot.talk(g.view('a')); assert.deepEqual(t.claims, [{ id: 'd', as: 'zombie' }]);
});
// 5 人局（有病毒）：a 是人類，喪屍王還沒現身
function five(cardUsers) {
  const g = new Game(['a', 'b', 'c', 'd', 'e'].map(id => ({ id, name: id.toUpperCase() }))); g.P = Object.fromEntries(g.players.map(p => [p.id, p]));
  g.players.forEach((p, i) => Object.assign(p, { role: 'guard', mission: [1, 3, 2, 6, 8][i], king: i === 2, zombie: i === 2, hand: [], know: {} })); g.markers.clear(); g.pending = null;
  g.first = 0; g.turnIdx = 0; g.round = 4; for (const id of cardUsers) g.proof[id] = 4; let n = 900; g.give = (p, ...ks) => ks.forEach(k => g.P[p].hand.push({ id: n++, k, got: 1 })); return g;
}
const agrees = (g, by) => { g.pending = { id: 1, kind: 'tradeAsk', pid: 'a', data: { from: by, by } }; const r = bot.answer(g.view('a')).agree; g.pending = null; return r; };
test('交易風險：可疑的人來就拒絕，用過牌的人就答應；急需的牌或有病毒血清時願意多冒險', () => {
  let g = five(['b', 'd', 'e']); assert.equal(agrees(g, 'c'), false, '只剩他沒用過牌'); assert.equal(agrees(g, 'b'), true);
  g = five(['b', 'd']); assert.equal(agrees(g, 'c'), false, '2 個人裡有 1 個是喪屍王'); g.speak('c', { have: ['rope'] }); assert.equal(agrees(g, 'c'), true, '他有自己缺的繩索');
  g = five(['b', 'd']); g.give('a', 'antidote'); assert.equal(agrees(g, 'c'), true, '有病毒血清');
  g = five(['b']); assert.equal(agrees(g, 'c'), true); g.checked(g.P.b, g.P.c); g.speak('b', { claims: [{ id: 'c', as: 'zombie' }] }); assert.equal(agrees(g, 'c'), false, '有人查過說他是喪屍');
});
test('邀請逃出：電腦只帶信得過的人；喪屍一定同意，人類覺得自己逃得掉才拒絕', () => {
  const g = setup(6), v = () => g.view('a'), P = g.P; g.mode = 'normal'; g.give('a', 'silver'); P.a.pos = M.at(3, 6, 8); P.c.revealed = false; for (const [i, p] of ['b', 'c', 'd'].entries()) P[p].pos = M.neighbors(P.a.pos, [])[i] ?? M.at(3, 5, 6);
  const L = v().me.legal; assert.ok(L.mission && L.invite.length === 3); assert.deepEqual(bot.decide(v()), { type: 'mission' }, '不知道誰是喪屍王，就自己逃');
  P.a.know.c = 'king'; const to = bot.decide(v()).invite; assert.deepEqual([...to].sort(), ['b', 'd'], '知道喪屍王是誰，就帶另外 2 個');
  const ask = id => { g.pending = { id: 1, kind: 'invite', pid: id, left: [id], yes: [], data: { from: 'A', by: 'a', all: [id] } }; const r = bot.answer(g.view(id)).agree; g.pending = null; return r; };
  assert.equal(ask('c'), true, '喪屍同意'); assert.equal(ask('b'), false, '還早，自己逃分數比較高'); g.round = 11; assert.equal(ask('b'), true, '快來不及了'); P.b.done = true; assert.equal(ask('b'), false, '任務做到了，自己逃');
});
// a 帶著汽車鑰匙；喪屍王 c 躲在很遠的地方
const ready = (round, hand = ['silver']) => { const g = setup(round); g.give('a', ...hand); g.P.a.pos = M.at(3, 5, 4); Object.assign(g.P.c, { revealed: false, pos: M.at(0, 11, 0) }); return g; };
test('完成任務時號召大家去出口：說 1 次就好，走到一半才完成也會馬上說；又做不到時請大家先別去', () => {
  const g = ready(6), t = bot.talk(g.view('a')); assert.match(t.text, /我的任務完成了！大家跟我去車庫出口，一起逃出/); assert.ok(!/我要的東西都有了/.test(t.text)); assert.equal(t.rally.at, 'garage');
  g.speak('a', t); assert.equal(bot.talk(g.view('a')), null); g.turnNo++; assert.equal(bot.talk(g.view('a')), null, '下一回合也不重複');
  g.P.a.hand = []; const no = bot.talk(g.view('a')); assert.match(no.text, /先別去車庫出口/); assert.equal(no.rally, null);
  const e = ready(2); assert.match(bot.talk(e.view('a')).text, /大家到車庫出口集合，第 5 輪起一起逃出/); assert.equal(bot.talk(e.view('a')).rally.by, 5);
  const m = ready(6, []); m.speak('a', bot.talk(m.view('a'))); m.P.a.acted = true; assert.equal(bot.talk(m.view('a')), null); m.give('a', 'silver'); assert.match(bot.talk(m.view('a')).text, /^我的任務完成了/);
  const z = ready(6); z.P.a.zombie = true; assert.ok(!/任務完成/.test((bot.talk(z.view('a')) || { text: '' }).text), '喪屍不號召');
  const l = ready(6, ['antidote']); l.P.a.mission = 12; l.P.a.pos = M.at(4, 3, 4); assert.ok(!/逃出/.test((bot.talk(l.view('a')) || { text: '' }).text)); l.P.a.lab = 2; assert.match(bot.talk(l.view('a')).text, /再停留 3 回合就能逃出/);
});
test('聽到號召：快來不及的人會答應，走到邀請得到的地方、不擋住出口；還有機會自己逃的人不去；躲著的喪屍也會假裝答應', () => {
  const call = (g, by = g.round) => { g.speak('d', { rally: { at: 'garage', by } }); g.P.d.pos = M.exits.garage.cells[0]; g.P.d.mission = 3; g.proof.d = g.round; };
  let g = ready(12, []); g.P.a.pos = M.at(3, 3, 2); call(g); const t = bot.talk(g.view('a')); assert.match(t.text, /D，我跟你去車庫出口/); assert.equal(t.join, 'd');
  g.speak('a', t); play(g); assert.ok(M.aimDist(g.P.a.pos, g.P.d.pos, []) <= 4); assert.ok(!M.exits.garage.cells.includes(g.P.a.pos));
  g = ready(5, []); call(g); assert.ok(!/我跟你去/.test((bot.talk(g.view('a')) || { text: '' }).text), '第 5 輪還有機會自己逃');
  g = ready(12, []); call(g); g.P.a.know.d = 'zombie'; assert.ok(!/我跟你去/.test((bot.talk(g.view('a')) || { text: '' }).text), '知道是喪屍就不去');
  g = ready(12, []); g.P.a.pos = M.at(0, 11, 8); call(g, 10); assert.ok(!/我跟你去/.test((bot.talk(g.view('a')) || { text: '' }).text), '趕不上就不去');
  const old = Math.random, z = rnd => { g = ready(5, []); g.P.a.zombie = true; call(g); try { Math.random = () => rnd; return bot.talk(g.view('a')) || { text: '', join: null }; } finally { Math.random = old; } };
  assert.match(z(0.39).text, /我跟你去/); assert.equal(z(0.9).join, null, '不是每次都假裝要跟'); g.P.a.revealed = true; assert.equal(bot.talk(g.view('a')), null);
  g = ready(12, []); g.P.a.pos = M.at(3, 3, 2); call(g); g.speak('a', { claims: [{ id: 'd', as: 'zombie' }] }); g.turnNo++; assert.ok(!/我跟你去/.test((bot.talk(g.view('a')) || { text: '' }).text), '自己說過他是喪屍就不跟');
  g = ready(6); g.speak('a', bot.talk(g.view('a'))); g.turnNo++; g.P.a.zombie = true; g.P.a.hand = []; assert.ok(!/先別去/.test((bot.talk(g.view('a')) || { text: '' }).text), '變成喪屍後不改口');
});
test('號召的人站在出口上：信得過的人快到了就等，最多等 2 輪；沒人答應、不可信或喪屍靠近就自己逃出', () => {
  const at = (round, f = () => {}) => { const g = ready(round); g.P.a.pos = M.exits.garage.cells[0]; g.P.b.pos = M.at(3, 2, 3); g.speak('a', { rally: { at: 'garage', by: 8 } }); g.speak('b', { join: 'a' }); g.proof.b = round; f(g); return bot.decide(g.view('a')); };
  assert.deepEqual(at(8), { type: 'end' }); assert.deepEqual(at(9), { type: 'end' }); const go = { type: 'mission' };
  assert.deepEqual(at(10), go, '最多等 2 輪'); assert.deepEqual(at(8, g => g.speak('b', {})), go); assert.deepEqual(at(8, g => { g.P.b.pos = M.at(0, 11, 8); }), go, '太遠'); assert.deepEqual(at(8, g => { g.P.a.know.b = 'zombie'; }), go);
  assert.deepEqual(at(8, g => Object.assign(g.P.c, { revealed: true, pos: M.at(3, 5, 4) })), go, '喪屍靠近');
  assert.deepEqual(at(8, g => { g.P.b.pos = M.at(3, 6, 6); }), { type: 'mission', invite: ['b'] }, '到了就一起走');
});
test('聽懂真人說的「我都缺」＝有多的任務物品可以給我；「繩索和安全扣，我都缺」只算說到的', () => {
  const all = 'hook,rope,gold,silver,map1,map2,map3,circle,hammer,gloves', w = (s, old) => { const r = bot.hear(s, old); return r && r.want.join(); };
  for (const s of ['我都缺', '我全部都缺', '任務物品我都要！', '有多的任務用品可以給我', '有多的任務物品都可以給我', '大家有多的可以給我嗎？', '我缺任務物品']) assert.equal(w(s), all, s);
  assert.equal(w('繩索和安全扣，我都缺'), 'hook,rope'); assert.equal(w('繩索，安全扣，我都缺'), 'rope,hook'); assert.equal(w('有多的繩索可以給我'), 'rope');
  const h = bot.hear('我有繩索，其他都缺', null); assert.deepEqual(h.have, ['rope']); assert.equal(h.want.join(), all.replace('rope,', ''));
  for (const s of ['你們都缺嗎？', '他都缺', '大家都要小心', '我都不要', '我去找']) assert.equal(w(s), null, s);
  assert.equal(w('我都不缺了', { want: ['rope'], hold: [], have: [] }), '');
  const g = setup(3, 8); g.give('a', 'rope'); g.P.b.pos = M.at(2, 2, 3); g.speak('b', bot.hear('我都缺', null)); assert.match(bot.talk(g.view('a')).text, /^B，我有你要的繩索/); assert.deepEqual(bot.decide(g.view('a')), { type: 'trade', target: 'b' });
});
test('聽懂真人說的「我跟你去」：號召的人會等他；說不去就不等', () => {
  const ps = [{ id: 'x', name: '小明(AI)' }, { id: 'y', name: '阿瀾(AI)' }], asks = { x: { rally: { at: 'gate', by: 6 }, no: 1 }, y: { rally: { at: 'duct', by: 6 }, no: 2 } }, j = (s, old, a = asks) => { const r = bot.hear(s, old, ps, a); return r && r.join; };
  assert.equal(j('我跟你去'), 'y', '最近號召的人'); assert.equal(j('小明，等我一下'), 'x'); assert.equal(j('我跟你換繩索'), null); assert.equal(j('我跟你去嗎？'), null); assert.equal(j('我跟你去', null, {}), null);
  assert.equal(j('我缺繩索', { want: [], hold: [], have: [], join: 'x' }), 'x', '說別的不影響'); assert.equal(j('我不去了，你先走', { want: [], hold: [], have: [], join: 'x' }), null);
});
test('人類被說是喪屍：不管對方是查過還是用猜的，都反咬對方才是喪屍', () => {
  const g = setup(4); g.speak('b', { claims: [{ id: 'a', as: 'zombie' }] }); const t = bot.talk(g.view('a'));
  assert.match(t.text, /我是人類，B在說謊，B才是喪屍/); assert.ok(!/猜錯/.test(t.text)); assert.deepEqual(t.claims, [{ id: 'b', as: 'zombie' }]);
  g.speak('a', t); g.turnNo++; assert.equal(bot.talk(g.view('a')), null, '反咬 1 次就好');
});
test('回答「你有什麼東西可以跟我換」：有叫名字就那一位，沒叫名字最多 2 位；喪屍不承認有多的任務物品', () => {
  const g = setup(4, 8); g.give('a', 'rope', 'hook'); const P = () => g.view('d').players.filter(p => p.id !== 'd' && !p.out), who = s => { const r = bot.asked(s, P(), g.view('d').players.find(p => p.id === 'd')); return r && r.who.map(p => p.id).join(); };
  for (const s of ['A，你有什麼東西可以跟我換', 'A 你有什麼可以換？', 'A有什麼多的嗎', 'A有東西可以跟我換嗎', 'A想換什麼']) assert.equal(who(s), 'a', s);
  assert.equal(who('你有什麼東西可以跟我換').length, 3); g.speak('b', { have: ['gold'] }); assert.match(who('你們有什麼可以跟我換'), /^b,a$/);
  for (const s of ['A，我缺繩索', 'A是喪屍', '我們去換氣口', '有繩索可以換嗎']) assert.equal(who(s), null, s);
  const t = bot.reply(g.view('a'), 'd'); assert.match(t.text, /^D，我有多的(繩索、安全扣|安全扣、繩索)可以換，我缺(手套 或 鐵鎚|鐵鎚 或 手套|手套、鐵鎚|鐵鎚、手套)$/); assert.deepEqual([t.want.length, t.have.length], [2, 2]);
  g.P.a.know.d = 'zombie'; assert.match(bot.reply(g.view('a'), 'd').text, /我不跟喪屍換/); g.P.a.know = {};
  g.P.a.zombie = true; const z = bot.reply(g.view('a'), 'd'); assert.deepEqual(z.have, []); assert.match(z.text, /我沒有多的任務物品可以換/); g.P.a.revealed = true; assert.match(bot.reply(g.view('a'), 'd').text, /我是喪屍，不能交易/);
});
// b 是真人，a 是電腦，兩個人在一樓大廳的兩端
const pals = (gap = 5) => { const g = setup(3, 8); g.give('a', 'rope'); g.P.a.pos = M.at(2, 0, 2); g.P.b.pos = M.at(2, gap, 2); return g; };
const say = (g, s) => { const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')); if (!q) return null; const t = bot.reply(g.view('a'), 'b', q.kind); g.speak('a', t); return { ...t, kind: q.kind }; };
const next = (g, id) => { g.turnNo++; g.turnIdx = (g.P[id].seat - g.first + g.n) % g.n; Object.assign(g.P[id], { moved: false, acted: false, steps: 0 }); };
test('聽得出「在哪裡交易」「你能來找我嗎」「我去找你嗎」', () => {
  const k = s => { const r = bot.asked(s, [{ id: 'a', name: 'A', pos: 0 }], { id: 'b', pos: 1 }); return r && r.kind; };
  for (const s of ['我們要在哪裡交易?', '在哪換？', '要去哪個房間碰面', 'A，交易要在哪裡']) assert.equal(k(s), 'where', s);
  for (const s of ['你能來找我嗎?', 'A 你可以過來嗎', '來我這裡']) assert.equal(k(s), 'come', s);
  for (const s of ['我去找你嗎?', '要我過去找你嗎', '我過去嗎？']) assert.equal(k(s), 'go', s);
  for (const s of ['喪屍過來了', '你不用來找我', '他去找我', '我去找繩索', '汽車鑰匙在哪裡']) assert.equal(k(s), null, s);
});
test('「你能來找我嗎」：答應了就真的走過去，提出交易', () => {
  const g = pals(); const t = say(g, '你能來找我嗎?'); assert.match(t.text, /^B，好，我去別墅一樓的大廳找你，大約 1 回合/);
  play(g); assert.equal(g.pending && g.pending.kind, 'tradeAsk'); assert.equal(g.pending.pid, 'b'); assert.equal(g.asks.a.meet, null, '碰到面就算完成');
  const far = pals(); far.P.b.pos = M.at(4, 11, 8); assert.match(say(far, '你能來找我嗎?').text, /太遠了/); assert.equal(far.asks.a.meet, null);
  const done = pals(); done.round = 5; done.give('a', 'gloves', 'hammer'); assert.match(say(done, '你能來找我嗎?').text, /我要去大門逃出了/);
  const bad = pals(); bad.P.a.know.b = 'zombie'; assert.match(bot.reply(bad.view('a'), 'b', 'come').text, /不跟喪屍換/);
  const none = pals(); none.speak('b', { want: ['gold'] }); assert.match(say(none, '你能來找我嗎?').text, /沒有可以換的東西/);
});
test('「我去找你嗎」：說自己在哪裡，留在原地等，等 2 輪沒來就不等', () => {
  const g = pals(); g.P.b.pos = M.at(1, 11, 0); assert.match(say(g, '我去找你嗎?').text, /好，我在別墅一樓的大廳等你/); const at = g.P.a.pos;
  play(g); assert.equal(g.P.a.pos, at); g.turnNo += g.n * 2 + 1; next(g, 'a'); play(g); assert.notEqual(g.P.a.pos, at);
});
test('「我們要在哪裡交易」：約在兩個人中間，自己先走過去等', () => {
  const g = pals(); g.P.b.pos = M.at(1, 6, 2); const t = say(g, '我們要在哪裡交易?'); assert.match(t.text, /^B，在.+的.+碰面，我會在那裡等你$/);
  const from = d => M.distances([t.meet.at]).get(d), was = from(g.P.a.pos); assert.ok(Math.abs(was - from(g.P.b.pos)) <= 3); play(g);
  assert.ok(g.pending || from(g.P.a.pos) < was);
});
// a 被咬：剩 hp 滴血，每回合扣 2 滴
const bitten = (hp = 3) => { const g = pals(); g.P.a.hp = hp; g.P.a.poison = { by: 'c', toxic: false }; return g; };
test('被感染就求救：不等輪到自己，也不重複；解除感染後就不再缺病毒血清', () => {
  const g = bitten(), t = bot.cry(g.view('a')); assert.match(t.text, /^我被感染了，再 2 回合就會變成喪屍！誰有病毒血清或急救箱/); assert.deepEqual(t.want.slice(0, 2), ['antidote', 'medkit']);
  g.speak('a', t); assert.equal(bot.cry(g.view('a')), null); assert.ok(!/我被感染了/.test((bot.talk(g.view('a')) || { text: '' }).text)); 
  const h = bitten(); assert.match(bot.talk(h.view('a')).text, /^我被感染了/); h.give('a', 'antidote'); assert.equal(bot.cry(h.view('a')), null); assert.ok(play(h).some(x => x.type === 'use' && x.k === 'antidote')); assert.equal(h.P.a.poison, null);
  h.P.a.hand = []; h.turnNo++; const c = bot.talk(h.view('a')); assert.ok(!c || !c.want.includes('antidote'));
});
test('有多的病毒血清：去救求救的人；求救的人也會去找說自己有的人', () => {
  const g = pals(); g.P.a.hand = []; g.give('a', 'antidote'); g.P.b.hp = 3; g.P.b.poison = { by: 'c', toxic: false }; g.speak('b', bot.cry(g.view('b'))); g.markers.add ? g.markers.add(M.at(2, 0, 3)) : g.markers.set(M.at(2, 0, 3), { k: '' });
  play(g); assert.equal(g.pending && g.pending.kind, 'tradeAsk', '先救人，不先拿東西'); assert.equal(g.pending.pid, 'b');
  const h = bitten(); h.speak('b', { have: ['antidote'] }); play(h); assert.equal(h.pending && h.pending.pid, 'b');
});
test('確定會變成喪屍就改幫喪屍：不給任務物品、說謊、拖住人類；還有救就不變心', () => {
  const lost = (f = () => {}) => { const g = bitten(1); g.P.b.mission = 3; g.speak('b', { want: ['rope'] }); f(g); return g; }, old = Math.random, talk = g => { try { Math.random = () => 0.1; return bot.talk(g.view('a')) || { have: [], claims: [], text: '' }; } finally { Math.random = old; } };
  const t = talk(lost()); assert.deepEqual(t.have, []); assert.ok(t.claims.some(c => c.as === 'zombie' && c.id !== 'c'), JSON.stringify(t)); assert.ok(!/我被感染了/.test(t.text));
  const w = lost(g => g.give('a', 'web')); assert.equal(used(play(w), 'web').target, 'b');
  const near = lost(); near.P.b.pos = M.at(2, 9, 2); const d = () => M.distances([near.P.b.pos]).get(near.P.a.pos), was = d(); play(near); assert.ok(d() < was, '靠近人類'); assert.equal(near.pending, null, '不交易任務物品');
  for (const f of [g => g.give('a', 'antidote'), g => g.speak('b', { want: ['rope'], have: ['antidote'] }), g => { g.P.a.hp = 5; }]) assert.ok(!talk(lost(f)).claims.some(c => c.id === 'b'), '還有救');
  const out = lost(g => { g.round = 6; g.give('a', 'gloves', 'hammer'); g.P.a.pos = M.neighbors(M.exits.gate.cells[0], [])[0]; }); assert.ok(play(out).some(x => x.type === 'mission'), '逃得掉就逃');
});
test('回答「我被感染了」「我被喪屍咬了」「誰有病毒血清」「誰可以給我血清」', () => {
  const ps = [{ id: 'a', name: 'A', pos: 0 }], k = s => { const r = bot.asked(s, ps, { id: 'b', pos: 1 }); return r && r.kind; };
  for (const s of ['我被感染了', '我被喪屍咬了', '誰有病毒血清?', '誰可以給我血清?', 'A，你有血清嗎', '我需要病毒血清']) { assert.equal(k(s), 'serum', s); const h = bot.hear(s, null, ps); assert.deepEqual([h.want.filter(k => k !== 'medkit'), h.claims], [['antidote'], []], s); }
  for (const s of ['誰要血清', '我有血清可以給你', 'C被感染了', '我被感染了嗎？', '我沒被咬']) assert.notEqual(k(s), 'serum', s);
  const ask = g => { g.P.b.poison = { by: 'c', toxic: false }; g.P.b.hp = 3; g.speak('b', bot.hear('我被感染了', null)); const t = bot.reply(g.view('a'), 'b', 'serum'); g.speak('a', t); return t; };
  let g = pals(); assert.match(ask(g).text, /我沒有病毒血清/);
  g = pals(); g.give('a', 'antidote'); assert.match(ask(g).text, /我有病毒血清可以給你，我去別墅一樓的大廳找你/); play(g); assert.equal(g.pending && g.pending.pid, 'b', '真的拿去給他');
  g = pals(); g.P.a.mission = 12; g.give('a', 'antidote'); assert.match(ask(g).text, /自己要用/);
  const old = Math.random; try { g = pals(); g.P.a.zombie = true; Math.random = () => 0.1; assert.match(ask(g).text, /我有病毒血清可以給你/, '喪屍有時會騙人'); Math.random = () => 0.9; assert.match(bot.reply(g.view('a'), 'b', 'serum').text, /我沒有病毒血清/); } finally { Math.random = old; }
});
test('通報喪屍：說樓層和房間，1 輪只有 1 個人說；有槍就號召大家一起打，幫得上的人跟著去', () => {
  const g = pals(); g.P.c.pos = M.at(2, 7, 3); const t = bot.talk(g.view('a')); assert.match(t.text, /別墅一樓的大廳有喪屍C，大家小心/); g.speak('a', t);
  next(g, 'b'); assert.ok(!/有喪屍C/.test((bot.talk(g.view('b')) || { text: '' }).text), '別人剛說過'); g.turnNo += g.n; next(g, 'b'); assert.match(bot.talk(g.view('b')).text, /有喪屍C/);
  const h = pals(); h.P.c.pos = M.at(2, 7, 3); h.give('a', 'pistol'); h.give('b', 'web'); const call = bot.talk(h.view('a')); assert.match(call.text, /有喪屍C，我有槍，誰要跟我一起去打/); h.speak('a', call);
  next(h, 'b'); const go = bot.talk(h.view('b')); assert.match(go.text, /A，我跟你一起去打C/); next(h, 'a');
  const d = () => M.distances([h.P.c.pos]).get(h.P.a.pos), was = d(), did = play(h); assert.ok(d() < was || did.some(x => x.type === 'attack') || h.pending, '真的去打');
  const weak = pals(); weak.P.c.pos = M.at(2, 7, 3); weak.give('a', 'pistol'); weak.P.a.hp = 4; assert.match(bot.talk(weak.view('a')).text, /大家小心/, '血太少就不號召');
});
test('聽得出「2樓有喪屍」「儲藏室有喪屍」「哪裡有喪屍」「誰能幫忙打喪屍」「誰可以來救我」', () => {
  const ps = [{ id: 'a', name: 'A', pos: 0 }], k = (s, poison = 0) => { const r = bot.asked(s, ps, { id: 'b', pos: 1, poison }); return r && r.kind + (r.place ? ':' + r.place.name : ''); };
  for (const [s, x] of [['2樓有喪屍', 'report:別墅二樓'], ['儲藏室有喪屍', 'report:儲藏室'], ['小心！喪屍在地下一樓', 'report:地下車庫'], ['B2出現喪屍了', 'report:地下實驗室'], ['車庫有喪屍', 'report:車庫'], ['哪裡有喪屍？', 'scan'], ['二樓有喪屍嗎？', 'scan:別墅二樓'], ['誰能幫忙打喪屍?', 'fight'], ['一起去打喪屍吧', 'fight'], ['誰可以來救我?', 'aid']]) assert.equal(k(s), x, s);
  assert.equal(k('誰可以來救我?', 2), 'serum', '感染了就是要血清'); for (const s of ['A是喪屍', '儲藏室沒有喪屍', '喪屍好可怕', '我在儲藏室']) assert.equal(k(s), null, s);
});
test('回答喪屍在哪裡、要不要去打：說了要去就真的去；幫不上會說原因', () => {
  const say2 = (g, s) => { const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')), t = bot.reply(g.view('a'), 'b', q.kind, q.place); if (q.kind === 'report') g.report('b', q.place.cells); g.speak('a', t); return t.text; };
  const at = (...ks) => { const g = pals(); g.P.c.pos = M.at(2, 9, 6); g.give('a', ...ks); return g; };
  let g = at(); assert.match(say2(g, '1樓有喪屍'), /對，C在別墅一樓的中控室，我會小心/); assert.equal(g.spotted.c, g.turnNo); assert.match(say2(g, '哪裡有喪屍？'), /有，C在別墅一樓的中控室/); assert.match(say2(g, '2樓有喪屍嗎？'), /現在沒有現身的喪屍/);
  g.P.d.pos = M.at(1, 9, 0); assert.match(say2(g, '儲藏室有喪屍'), /你是說D是喪屍嗎/); assert.equal(g.claims.b.d.as, 'zombie');
  assert.match(say2(g, '誰能幫忙打喪屍?'), /沒有能打喪屍的武器/);
  g = at('pistol'); assert.match(say2(g, '誰能幫忙打喪屍?'), /好，我去別墅一樓的中控室打C/); const d = () => M.distances([g.P.c.pos]).get(g.P.a.pos), was = d(), did = play(g); assert.ok(d() < was || did.some(x => x.type === 'attack') || g.pending);
  g = at('pistol'); assert.match(say2(g, '誰可以來救我?'), /好，我去/); g = at('pistol'); g.P.a.hp = 2; assert.match(say2(g, '誰可以來救我?'), /血量太少/);
  g = at('pistol'); g.P.c.revealed = false; assert.match(say2(g, '誰能幫忙打喪屍?'), /現在沒有現身的喪屍/);
  g = at('pistol'); g.P.a.know.b = 'zombie'; assert.match(say2(g, '誰可以來救我?'), /你是喪屍，我不幫你/);
});
test('急救箱：感染的人先補血多撐 1 回合，不急著改幫喪屍；別人有多的會拿來給他，感染的人不會把自己的給出去', () => {
  const lies = g => { const old = Math.random; try { Math.random = () => 0.1; return (bot.talk(g.view('a')) || { claims: [] }).claims.some(c => c.id === 'b' || c.id === 'd'); } finally { Math.random = old; } };
  let g = bitten(1); assert.ok(lies(g), '沒有急救箱就換陣營'); g = bitten(1); g.give('a', 'medkit'); assert.ok(!lies(g)); assert.ok(used(play(g), 'medkit')); assert.equal(g.P.a.hp, 3);
  g = bitten(1); g.speak('b', { have: ['medkit'] }); assert.ok(!lies(g), '有人說有急救箱'); play(g); assert.equal(g.pending && g.pending.pid, 'b', '先去找他');
  g = pals(); g.P.a.hand = []; g.give('a', 'medkit'); g.P.b.hp = 3; g.P.b.poison = { by: 'c', toxic: false }; g.speak('b', bot.cry(g.view('b'))); play(g); assert.equal(g.pending && g.pending.pid, 'b', '拿急救箱去救人');
  g = pals(); g.P.a.hand = []; g.give('a', 'medkit'); g.P.b.hp = 3; g.P.b.poison = { by: 'c', toxic: false }; g.speak('b', bot.hear('我被感染了', null)); assert.match(bot.reply(g.view('a'), 'b', 'serum').text, /我沒有病毒血清，但有急救箱可以給你/);
  g = bitten(3); g.give('a', 'medkit'); assert.ok(!bot.talk(g.view('a')).have.includes('medkit')); assert.ok(!bot.talk(g.view('a')).want.includes('medkit'));
});
test('任務 12 只有 1 張病毒血清：先算划不划算，快逃出就留著，來不及逃或有喪屍追就送去救人', () => {
  const g12 = (round, f = () => {}) => { const g = pals(); g.round = round; g.P.a.mission = 12; g.P.a.hand = []; g.give('a', 'antidote'); g.P.b.hp = 3; g.P.b.poison = { by: 'c', toxic: false }; g.speak('b', bot.hear('我被感染了', null)); f(g); return g; };
  const gives = g => /有你要的病毒血清/.test((bot.talk(g.view('a')) || { text: '' }).text), says = g => bot.reply(g.view('a'), 'b', 'serum').text;
  let g = g12(5); assert.ok(!gives(g), '還來得及自己逃'); assert.match(says(g), /自己要用/); play(g); assert.equal(g.pending, null);
  g = g12(12); assert.ok(gives(g), '第 15 輪前來不及待滿'); assert.match(says(g), /我有病毒血清可以給你/); play(g); assert.equal(g.pending && g.pending.pid, 'b', '真的送去');
  g = g12(12, g => { g.P.a.pos = M.at(4, 3, 4); g.P.a.lab = 4; g.P.b.pos = M.at(4, 4, 6); }); assert.ok(!gives(g), '再 1 回合就逃出');
  g = g12(12, g => { g.P.a.know.b = 'zombie'; }); assert.ok(!gives(g)); g = g12(12, g => { g.P.b.pos = M.at(0, 11, 0); g.P.b.hp = 1; }); assert.ok(!gives(g), '趕不上救他');
  g = g12(7); assert.ok(!gives(g)); g = g12(7, g => { g.P.c.pos = M.at(2, 0, 4); g.speak('b', { want: ['antidote'], rally: { at: 'gate', by: 7 } }); }); assert.ok(gives(g), '自己被追、他又能逃出');
});
