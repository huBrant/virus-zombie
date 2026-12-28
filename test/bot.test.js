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
