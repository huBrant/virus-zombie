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
test('人類隊獲勝多 2 分：信得過的人都帶；第 8 輪覺得跟著逃比較好', () => {
  // a 要逃出，b 在旁邊，喪屍王是別人
  const mk = alone => { const g = setup(6), P = g.P; g.mode = 'normal'; g.give('a', 'silver'); P.a.pos = M.at(3, 6, 8); P.b.pos = M.at(3, 5, 8); P.d.pos = M.at(0, 11, 8); P.a.know.c = 'king'; if (alone) P.d.out = true; return bot.decide(g.view('a')); };
  assert.deepEqual(mk(true).invite, ['b']); assert.deepEqual(mk(false).invite, ['b']);
  const ask = round => { const g = setup(round), P = g.P; g.mode = 'normal'; P.c.revealed = false; g.pending = { id: 1, kind: 'invite', pid: 'b', left: ['b'], yes: [], data: { from: 'A', by: 'a', all: ['b'] } }; return bot.answer(g.view('b')).agree; };
  assert.equal(ask(5), false, '還早，自己逃'); assert.equal(ask(8), true, '跟著逃');
});
// a 帶著汽車鑰匙；喪屍王 c 躲在很遠的地方
const ready = (round, hand = ['silver']) => { const g = setup(round); g.give('a', ...hand); g.P.a.pos = M.at(3, 5, 4); Object.assign(g.P.c, { revealed: false, pos: M.at(0, 11, 0) }); return g; };
test('完成任務時號召大家去出口：說 1 次就好，走到一半才完成也會馬上說；又做不到時請大家先別去', () => {
  const g = ready(6), t = bot.talk(g.view('a')); assert.match(t.text, /我的任務完成了！大家跟我去車庫出口，一起逃出/); assert.ok(!/我東西蒐集好了/.test(t.text)); assert.equal(t.rally.at, 'garage');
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
test('號召的人站在出口上：信得過的人快到了就等，最多等 2 輪；不可信或喪屍靠近就自己逃出', () => {
  const at = (round, f = () => {}) => { const g = ready(round); g.P.a.pos = M.exits.garage.cells[0]; g.P.b.pos = M.at(3, 2, 3); g.speak('a', { rally: { at: 'garage', by: 8 } }); g.speak('b', { join: 'a' }); g.proof.b = round; f(g); return bot.decide(g.view('a')); };
  assert.deepEqual(at(8), { type: 'end' }); assert.deepEqual(at(9), { type: 'end' }); const go = { type: 'mission' };
  assert.deepEqual(at(10), go, '最多等 2 輪'); assert.deepEqual(at(8, g => { g.P.b.pos = M.at(0, 11, 8); }), go, '太遠'); assert.deepEqual(at(8, g => { g.P.a.know.b = 'zombie'; }), go);
  assert.deepEqual(at(8, g => Object.assign(g.P.c, { revealed: true, pos: M.at(3, 5, 4) })), go, '喪屍靠近');
  assert.deepEqual(at(8, g => { g.P.b.pos = M.at(3, 6, 6); }), { type: 'mission', invite: ['b'] }, '到了就一起走');
});
test('停下來等人要看划不划算：還沒回答的真人只等 1 輪，會說自己在等；答應的人遠一點也等；沒有其他活著的人類就直接逃出', () => {
  const mk = (round, f = () => {}) => { const g = ready(round); g.P.a.pos = M.exits.garage.cells[0]; g.P.b.pos = M.at(3, 2, 3); g.P.d.pos = M.at(0, 0, 0); g.speak('a', { rally: { at: 'garage', by: 8 } }); g.speak('b', {}); g.proof.b = round; f(g); return g; }, at = (...x) => bot.decide(mk(...x).view('a')), end = { type: 'end' }, go = { type: 'mission' };
  assert.deepEqual(at(8), end, '還沒回答的真人就在附近'); assert.deepEqual(at(9), go, '等過 1 輪還沒說要來'); assert.deepEqual(at(8, g => { g.P.b.name = 'B(AI)'; }), go, '電腦沒答應就是不來');
  const far = M.cells.findIndex((c, i) => { const d = Math.min(...M.exits.garage.cells.map(e => M.distances([e]).get(i) ?? 99)); return c.f === 3 && d >= 12 && d <= 14; });
  if (far >= 0) { const join = g => { g.P.b.pos = far; g.speak('b', { join: 'a' }); }; assert.deepEqual(at(8, join), end, '答應了，2 回合到得了'); assert.deepEqual(at(9, join), go, '來不及了'); }
  assert.deepEqual(at(8, g => { g.proof = {}; g.P.b.pos = M.at(3, 2, 3); }), go, '可能是喪屍王，不值得等');
  assert.deepEqual(at(8, g => { for (const k of 'bcd') g.P[k].out = true; }), go); assert.deepEqual(at(8, g => { g.P.b.revealed = g.P.b.zombie = g.P.d.revealed = g.P.d.zombie = g.P.c.revealed = true; g.P.b.pos = M.at(0, 11, 8); }), go, '剩下的都是喪屍');
  assert.deepEqual(at(8, g => g.speak('a', { rally: { at: 'garage', by: 8 }, clear: { id: 'd', at: 'garage', cell: 0 } })), go, '有人請他讓開');
  const g = mk(8); g.turnNo++; assert.match(bot.talk(g.view('a')).text, /我在車庫出口再等 1 輪，要一起逃出的人快過來/);
  { const h = mk(8); Object.assign(h.P.a, { moved: true, steps: 3 }); const t = bot.talk(h.view('a')); assert.equal(t.text, '我在車庫出口再等 1 輪，要一起逃出的人快過來', '剛走到也會說'); h.speak('a', t); assert.equal(bot.talk(h.view('a')), null, '1 個回合說 1 次'); } g.round = 9; assert.doesNotMatch((bot.talk(g.view('a')) || { text: '' }).text, /再等 1 輪/);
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
  assert.match(t.text, /我是人類，B在說謊，他才是喪屍/); assert.ok(!/猜錯/.test(t.text)); assert.deepEqual(t.claims, [{ id: 'b', as: 'zombie' }]);
  g.speak('a', t); g.turnNo++; assert.equal(bot.talk(g.view('a')), null, '反咬 1 次就好');
});
test('回答「你有什麼東西可以跟我換」：有叫名字就那一位，沒叫名字最多 2 位；喪屍不承認有多的任務物品', () => {
  const g = setup(4, 8); g.give('a', 'rope', 'hook'); const P = () => g.view('d').players.filter(p => p.id !== 'd' && !p.out), who = s => { const r = bot.asked(s, P(), g.view('d').players.find(p => p.id === 'd')); return r && r.who.map(p => p.id).join(); };
  for (const s of ['A，你有什麼東西可以跟我換', 'A 你有什麼可以換？', 'A有什麼多的嗎', 'A有東西可以跟我換嗎', 'A想換什麼']) assert.equal(who(s), 'a', s);
  assert.equal(who('你有什麼東西可以跟我換').length, 3); g.speak('b', { have: ['gold'] }); assert.match(who('你們有什麼可以跟我換'), /^b,a$/);
  for (const s of ['A，我缺繩索', 'A是喪屍', '我們去換氣口', '有繩索可以換嗎']) assert.equal(who(s), null, s);
  const t = bot.reply(g.view('a'), 'd'); assert.match(t.text, /^回覆D，我有多的(繩索、安全扣|安全扣、繩索)可以換，我缺(手套 或 鐵鎚|鐵鎚 或 手套|手套、鐵鎚|鐵鎚、手套)$/); assert.deepEqual([t.want.length, t.have.length], [2, 2]);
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
  const g = pals(); const t = say(g, '你能來找我嗎?'); assert.match(t.text, /^回覆B，好，我去1F的大廳找你，大約 1 回合/);
  play(g); assert.equal(g.pending && g.pending.kind, 'tradeAsk'); assert.equal(g.pending.pid, 'b'); assert.equal(g.asks.a.meet, null, '碰到面就算完成');
  const far = pals(); far.P.b.pos = M.at(4, 11, 8); assert.match(say(far, '你能來找我嗎?').text, /太遠了/); assert.equal(far.asks.a.meet, null);
  const done = pals(); done.round = 5; done.give('a', 'gloves', 'hammer'); assert.match(say(done, '你能來找我嗎?').text, /我要去大門逃出了/);
  const bad = pals(); bad.P.a.know.b = 'zombie'; assert.match(bot.reply(bad.view('a'), 'b', 'come').text, /不跟喪屍換/);
  const none = pals(); none.speak('b', { want: ['gold'] }); assert.match(say(none, '你能來找我嗎?').text, /沒有可以換的東西/);
});
test('「我去找你嗎」：說自己在哪裡，留在原地等，等 2 輪沒來就不等', () => {
  const g = pals(); g.P.b.pos = M.at(1, 11, 0); assert.match(say(g, '我去找你嗎?').text, /好，我在1F的大廳等你/); const at = g.P.a.pos;
  play(g); assert.equal(g.P.a.pos, at); g.turnNo += g.n * 2 + 1; next(g, 'a'); play(g); assert.notEqual(g.P.a.pos, at);
});
test('「我們要在哪裡交易」：約在兩個人中間，自己先走過去等', () => {
  const g = pals(); g.P.b.pos = M.at(1, 6, 2); const t = say(g, '我們要在哪裡交易?'); assert.match(t.text, /^回覆B，在.+的.+碰面，我會在那裡等你$/);
  const from = d => M.distances([t.meet.at]).get(d), was = from(g.P.a.pos); assert.ok(Math.abs(was - from(g.P.b.pos)) <= 3); play(g);
  assert.ok(g.pending || from(g.P.a.pos) < was);
});
test('等人時會問「你在哪裡」「你快到了嗎」「快過來」；別人這樣問也會回答自己在哪裡、還要幾回合', () => {
  const g = pals(); say(g, '我去找你嗎?'); const nag = pos => { g.P.b.pos = pos; const t = bot.talk(g.view('a')); return t && t.nag && t.text.split('。')[0]; };
  assert.equal(nag(M.at(1, 11, 0)), null, '剛說好，不馬上催'); next(g, 'b'); next(g, 'a');
  assert.match(nag(M.at(1, 11, 0)), /^B你在哪裡？/); assert.match(nag(M.at(2, 9, 2)), /^B你快到了嗎？/); assert.equal(nag(M.at(2, 4, 2)), 'B快過來'); assert.equal(nag(M.at(2, 1, 2)), null, '到了');
  const k = s => { const r = bot.asked(s, [{ id: 'a', name: '星野(AI)', pos: 0 }], { id: 'b', pos: 1 }); return r && r.kind; };
  for (const s of ['星野你快到了嗎?', '星野你在哪裡?', '你到了沒', '你還要多久才到']) assert.equal(k(s), 'eta', s); for (const s of ['星野快過來', '快來！']) assert.equal(k(s), 'come', s);
  for (const s of ['他到了嗎', '你在哪裡找到繩索', '第 5 輪到了嗎', '回覆星野，我跟你去大門', '喪屍快過來了']) assert.equal(k(s), null, s); assert.equal(k('我們在哪裡交易'), 'where');
  const h = pals(); assert.equal(say(h, 'A你在哪裡?').text, '回覆B，我在1F的大廳'); h.P.b.pos = M.at(2, 9, 2); say(h, '你能來找我嗎?'); const m = h.asks.a.meet, t = say(h, 'A你快到了嗎?'); assert.match(t.text, /^回覆B，我在1F的大廳，大約 2 回合到$/); assert.deepEqual(h.asks.a.meet, m, '約定不變');
  const r = ready(12, []); r.P.a.pos = M.at(3, 3, 2); r.P.d.pos = M.exits.garage.cells[0]; r.P.d.mission = 3; r.proof.d = 12; r.speak('d', { rally: { at: 'garage', by: 12 } }); r.speak('a', bot.talk(r.view('a'))); assert.equal(r.asks.a.join, 'd'); assert.match(bot.reply(r.view('a'), 'd', 'come').text, /^回覆D，我(到了，我)?在/);
});
test('號召的人在出口等：答應要來的人還沒到就催；不等人、直接逃出時不催', () => {
  const g = ready(8); g.P.a.pos = M.exits.garage.cells[0]; g.P.b.pos = M.at(3, 2, 3); g.proof.b = 8; g.speak('a', bot.talk(g.view('a'))); g.speak('b', { join: 'a' }); g.turnNo++; const t = bot.talk(g.view('a')); assert.match(t.text, /^B快過來/); assert.equal(t.nag.id, 'b');
  g.round = 14; assert.ok(!(bot.talk(g.view('a')) || {}).nag, '快結束了，直接逃出');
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
  g = pals(); g.give('a', 'antidote'); assert.match(ask(g).text, /我有病毒血清可以給你，我去1F的大廳找你/); play(g); assert.equal(g.pending && g.pending.pid, 'b', '真的拿去給他');
  g = pals(); g.P.a.mission = 12; g.give('a', 'antidote'); assert.match(ask(g).text, /自己要用/);
  const old = Math.random; try { g = pals(); g.P.a.zombie = true; Math.random = () => 0.1; assert.match(ask(g).text, /我有病毒血清可以給你/, '喪屍有時會騙人'); Math.random = () => 0.9; assert.match(bot.reply(g.view('a'), 'b', 'serum').text, /我沒有病毒血清/); } finally { Math.random = old; }
});
test('通報喪屍：說樓層和房間，1 輪只有 1 個人說；有槍就號召大家一起打，幫得上的人跟著去', () => {
  const g = pals(); g.P.c.pos = M.at(2, 7, 3); const t = bot.talk(g.view('a')); assert.match(t.text, /^1F的大廳有喪屍C，大家小心/); g.speak('a', t);
  next(g, 'b'); assert.ok(!/有喪屍C/.test((bot.talk(g.view('b')) || { text: '' }).text), '別人剛說過'); g.turnNo += g.n; next(g, 'b'); assert.match(bot.talk(g.view('b')).text, /有喪屍C/);
  const h = pals(); h.P.c.pos = M.at(2, 7, 3); h.give('a', 'pistol'); h.give('b', 'web'); const call = bot.talk(h.view('a')); assert.match(call.text, /有喪屍C，我有槍，誰要跟我一起去打/); h.speak('a', call);
  next(h, 'b'); const go = bot.talk(h.view('b')); assert.match(go.text, /A，我跟你一起去打C/); next(h, 'a');
  const d = () => M.distances([h.P.c.pos]).get(h.P.a.pos), was = d(), did = play(h); assert.ok(d() < was || did.some(x => x.type === 'attack') || h.pending, '真的去打');
  const weak = pals(); weak.P.c.pos = M.at(2, 7, 3); weak.give('a', 'pistol'); weak.P.a.hp = 3; assert.match(bot.talk(weak.view('a')).text, /大家小心/, '血太少就不號召');
});
test('聽得出「2樓有喪屍」「儲藏室有喪屍」「哪裡有喪屍」「誰能幫忙打喪屍」「誰可以來救我」', () => {
  const ps = [{ id: 'a', name: 'A', pos: 0 }], k = (s, poison = 0) => { const r = bot.asked(s, ps, { id: 'b', pos: 1, poison }); return r && r.kind + (r.place ? ':' + r.place.name : ''); };
  for (const [s, x] of [['2樓有喪屍', 'report:2F'], ['儲藏室有喪屍', 'report:儲藏室'], ['小心！喪屍在地下一樓', 'report:B1'], ['B2出現喪屍了', 'report:B2'], ['車庫有喪屍', 'report:車庫'], ['哪裡有喪屍？', 'scan'], ['二樓有喪屍嗎？', 'scan:2F'], ['誰能幫忙打喪屍?', 'fight'], ['一起去打喪屍吧', 'fight'], ['誰可以來救我?', 'aid']]) assert.equal(k(s), x, s);
  assert.equal(k('誰可以來救我?', 2), 'serum', '感染了就是要血清'); for (const s of ['A是喪屍', '儲藏室沒有喪屍', '喪屍好可怕', '我在儲藏室']) assert.equal(k(s), null, s);
});
test('回答喪屍在哪裡、要不要去打：說了要去就真的去；幫不上會說原因', () => {
  const say2 = (g, s) => { const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')), t = bot.reply(g.view('a'), 'b', q.kind, q.place); if (q.kind === 'report') g.report('b', q.place.cells); g.speak('a', t); return t.text; };
  const at = (...ks) => { const g = pals(); g.P.c.pos = M.at(2, 9, 6); g.give('a', ...ks); return g; };
  let g = at(); assert.match(say2(g, '1樓有喪屍'), /對，C在1F的中控室，我會小心/); assert.equal(g.spotted.c, g.turnNo); assert.match(say2(g, '哪裡有喪屍？'), /有，C在1F的中控室/); assert.match(say2(g, '2樓有喪屍嗎？'), /現在沒有現身的喪屍/);
  g.P.d.pos = M.at(1, 9, 0); assert.match(say2(g, '儲藏室有喪屍'), /你是說D是喪屍嗎/); assert.equal(g.claims.b.d.as, 'zombie');
  assert.match(say2(g, '誰能幫忙打喪屍?'), /抱歉，我沒有能打喪屍的武器/);
  g = at('pistol'); assert.match(say2(g, '誰能幫忙打喪屍?'), /好，我去1F的中控室打C/); const d = () => M.distances([g.P.c.pos]).get(g.P.a.pos), was = d(), did = play(g); assert.ok(d() < was || did.some(x => x.type === 'attack') || g.pending);
  g = at('pistol'); assert.match(say2(g, '誰可以來救我?'), /好，我去/); g = at('pistol'); g.P.a.hp = 2; assert.match(say2(g, '誰可以來救我?'), /回覆B，抱歉，我只剩 2 滴血，過去會有危險$/);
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
test('沒有武器就開口要：說 1 次；要打喪屍的任務沒有槍也會要；有鐵鎚算有武器；快逃出就不要', () => {
  const t = (f, m = 3, r = 3) => { const g = setup(r, m); f(g); return [g, bot.talk(g.view('a')) || { text: '', arm: null }]; };
  const [g, a] = t(g => {}); assert.match(a.text, /。我沒有武器，誰有多的可以給我$/); assert.equal(a.arm, 'weapon'); g.speak('a', a); g.turnNo++; assert.equal(bot.talk(g.view('a')), null, '不重複');
  g.give('a', 'pistol'); assert.equal(bot.talk(g.view('a')).text, '我有武器了');
  for (const k of ['knife', 'pistol', 'hammer']) assert.ok(!/武器/.test(t(g => g.give('a', k))[1].text), k);
  assert.match(t(g => g.give('a', 'knife'), 10)[1].text, /我需要槍，誰有多的可以給我/); assert.equal(t(g => g.give('a', 'sniper'), 10)[1].arm, null);
  assert.ok(!/武器/.test(t(g => g.give('a', 'silver'), 3, 6)[1].text)); assert.match(t(g => { g.P.a.zombie = true; })[1].text, /我沒有武器/, '躲著的喪屍也照樣說');
});
test('有多的武器就拿給缺的人，最好的 1 把留著；拿到後就不再缺', () => {
  const g = setup(3, 8); near(g); g.give('a', 'gloves', 'hammer', 'knife', 'pistol'); g.speak('a', bot.talk(g.view('a'))); assert.deepEqual(g.asks.a.have, [], '沒人要就不說');
  g.turnNo++; g.speak('b', { arm: 'weapon' }); const t = bot.talk(g.view('a')); assert.match(t.text, /^B，我有你要的刀子，等等拿給你/); assert.deepEqual(bot.decide(g.view('a')), { type: 'trade', target: 'b' });
  g.act('a', { type: 'trade', target: 'b' }); g.respond('b', g.pending.id, { agree: true }); const knife = g.P.a.hand.find(c => c.k === 'knife').id; assert.deepEqual(bot.answer(g.view('a')), { put: knife });
  g.respond('a', g.pending.id, { put: knife }); g.respond('b', g.pending.id, { ok: true, v: g.pending.v }); g.respond('a', g.pending.id, { ok: true, v: g.pending.v }); assert.equal(g.pending, null); assert.equal(g.asks.b.arm, null); assert.ok(g.P.a.hand.some(c => c.k === 'pistol'));
  const h = setup(3, 8); near(h); h.give('a', 'gloves', 'hammer', 'knife', 'pistol'); h.speak('b', { arm: 'gun' }); assert.ok(!/你要的/.test((bot.talk(h.view('a')) || { text: '' }).text), '只剩 1 把槍，自己留著');
  const k = setup(3, 8); near(k); k.speak('b', { have: ['pistol'] }); assert.match(bot.talk(k.view('a')).text, /B，我需要你多的手槍，等等找你換/);
});
test('聽懂真人說的「我需要武器」「我想要槍」，有多的電腦會回答並拿過來', () => {
  const w = (s, old = null) => { const r = bot.hear(s, old); return r && r.arm; }, had = s => { const r = bot.hear(s, null); return r && r.have.join(); };
  for (const s of ['我需要武器', '我沒有武器', '我缺武器', '誰有多的武器?', '有武器可以給我嗎', '有多的武器可以給我', '武器，我需要', '我想要一把刀', '給我武器']) assert.equal(w(s), 'weapon', s);
  for (const s of ['我想要槍', '我需要槍', '我要手槍', '誰有槍?', '有槍可以換嗎', '手套換槍', '你有槍嗎', '可以給我一把槍嗎', '我沒有槍']) assert.equal(w(s), 'gun', s);
  for (const s of ['我有槍，誰要跟我一起去打', '我在槍械室', '他需要武器', '要開槍嗎', '他有槍', '我去槍械室找東西', '小心喪屍']) assert.ok(!w(s), s);
  assert.equal(bot.hear('有多的武器可以給我', null).want.length, 0, '不是要任務物品'); assert.equal(w('我不需要武器了', { want: [], hold: [], have: [], arm: 'gun' }), null); assert.equal(w('我拿到槍了', { want: [], hold: [], have: [], arm: 'gun' }), null);
  assert.equal(had('我有多的手槍'), 'pistol'); assert.equal(had('誰要刀子'), 'knife'); assert.deepEqual(bot.hear('我缺繩索和武器', null).want, ['rope']);
  const ask = (g, s) => { g.speak('b', bot.hear(s, null)); const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')); assert.equal(q.kind, 'arm', s); const t = bot.reply(g.view('a'), 'b', q.kind); g.speak('a', t); return t; };
  let g = pals(); g.give('a', 'sniper', 'pistol'); let t = ask(g, '我想要槍'); assert.match(t.text, /^回覆B，我有多的手槍可以給你，我去1F的大廳找你，大約 1 回合/); assert.ok(t.yes); play(g); assert.equal(g.pending && g.pending.pid, 'b', '真的拿過來');
  g.respond('b', g.pending.id, { agree: true }); assert.deepEqual(bot.answer(g.view('a')), { put: g.P.a.hand.find(c => c.k === 'pistol').id });
  g = pals(); assert.equal(ask(g, '我需要武器').text, '回覆B，我沒有多的武器'); g = pals(); g.give('a', 'pistol'); t = ask(g, '我想要槍'); assert.equal(t.text, '回覆B，我只有 1 把槍，自己要用'); assert.ok(!t.yes);
});
test('受傷就開口要急救箱：說 1 次；有急救箱、醫師能自己補血就不要；補好了會說', () => {
  const t = (hp, f = () => {}) => { const g = setup(3); g.give('a', 'knife'); g.P.a.hp = hp; f(g); return [g, bot.talk(g.view('a')) || { text: '', want: [] }]; };
  const [g, a] = t(3); assert.match(a.text, /。我受傷了，剩 3 滴血，誰有急救箱可以給我$/); assert.ok(!/找.*急救箱。/.test(a.text)); assert.ok(a.want.includes('medkit')); g.speak('a', a); g.turnNo++; assert.equal(bot.talk(g.view('a')), null, '不重複');
  g.give('a', 'medkit'); assert.equal(bot.talk(g.view('a')).text, '我有急救箱了'); g.P.a.hand.pop(); g.P.a.hp = 7; assert.equal(bot.talk(g.view('a')).text, '我不用急救箱了');
  for (const f of [g => { g.P.a.hp = 6; }, g => g.give('a', 'medkit'), g => { g.P.a.role = 'doctor'; g.P.a.hUses = 1; }]) assert.ok(!/急救箱/.test(t(3, f)[1].text));
  assert.match(t(3, g => { g.P.a.zombie = true; })[1].text, /我受傷了/, '躲著的喪屍也照樣說'); assert.match(t(3, g => { g.P.a.poison = { by: 'c', toxic: false }; })[1].text, /^我被感染了/);
  const k = t(3, g => { Object.assign(g.P.a, { king: true, zombie: true }); })[0]; k.speak('a', bot.talk(k.view('a'))); k.P.a.hp = 7; k.turnNo++; const n = bot.talk(k.view('a')); assert.ok(!n.want.includes('medkit'), '喪屍王補好血就不再要');
});
test('有急救箱的電腦拿去給受傷的人；自己受傷就留著', () => {
  const g = setup(3, 8); near(g); g.give('a', 'knife', 'medkit'); g.P.b.hp = 3; g.speak('b', { want: ['medkit'] }); assert.match(bot.talk(g.view('a')).text, /^B，我有你要的急救箱，等等拿給你/);
  assert.deepEqual(bot.decide(g.view('a')), { type: 'trade', target: 'b' }); g.act('a', { type: 'trade', target: 'b' }); g.respond('b', g.pending.id, { agree: true }); const kit = g.P.a.hand[1].id; assert.deepEqual(bot.answer(g.view('a')), { put: kit });
  g.respond('a', g.pending.id, { put: kit }); g.respond('b', g.pending.id, { ok: true, v: g.pending.v }); g.respond('a', g.pending.id, { ok: true, v: g.pending.v }); assert.deepEqual(g.asks.b.want, []); assert.ok(g.P.b.hand.some(c => c.k === 'medkit'));
  const h = setup(3, 8); near(h); h.give('a', 'medkit'); h.P.a.hp = 4; h.speak('b', { want: ['medkit'] }); assert.ok(!/你要的/.test((bot.talk(h.view('a')) || { text: '' }).text));
});
test('聽懂真人說的「我需要急救箱」「我想要補血的」「我需要藥箱」，有的電腦會回答並拿過來', () => {
  const ps = [{ id: 'a', name: 'A', pos: 0 }], k = s => { const r = bot.asked(s, ps, { id: 'b', pos: 1 }); return r && r.kind; }, w = (s, old = null) => { const r = bot.hear(s, old, ps); return r && r.want.join(); };
  for (const s of ['我需要急救箱', '我想要補血的', '我需要藥箱', '我要補血', '誰有急救箱?', '有急救箱可以給我嗎', '誰可以幫我補血', '幫我補血', '我受傷了', '我快死了', '我的血不夠', '我缺醫藥箱']) { assert.equal(w(s), 'medkit', s); assert.equal(k(s), 'heal', s); }
  for (const s of ['我有多的急救箱', '誰要急救箱', '我沒受傷', 'A受傷了', '我不需要急救箱']) assert.notEqual(k(s), 'heal', s); assert.equal(k('我被感染了'), 'serum'); assert.equal(w('我不需要急救箱了', { want: ['medkit'], hold: [], have: [] }), '');
  const ask = (g, s) => { g.P.b.hp = 3; g.speak('b', bot.hear(s, null)); const t = bot.reply(g.view('a'), 'b', k(s)); g.speak('a', t); return t; };
  let g = pals(); g.give('a', 'medkit'); assert.match(ask(g, '我想要補血的').text, /^回覆B，我有急救箱可以給你，我去1F的大廳找你，大約 1 回合/); play(g); assert.equal(g.pending && g.pending.pid, 'b', '真的拿過來');
  g.respond('b', g.pending.id, { agree: true }); assert.deepEqual(bot.answer(g.view('a')), { put: g.P.a.hand.find(c => c.k === 'medkit').id });
  g = pals(); assert.equal(ask(g, '我需要藥箱').text, '回覆B，我沒有急救箱'); g = pals(); g.give('a', 'medkit'); g.P.a.hp = 4; assert.equal(ask(g, '我需要急救箱').text, '回覆B，我的急救箱自己要用');
});
test('聽懂真人說的樓層：「一樓」「1樓」「2F」「地下一樓」「B1」，放在不同句子裡都一樣', () => {
  const L = { '1F': ['一樓', '1樓', '1F', '１樓', '1 樓', '別墅一樓'], '2F': ['二樓', '2樓', '2F'], '3F': ['三樓', '3樓', '3F', '頂樓'], B1: ['地下一樓', '地下1樓', 'B1', 'b1', '地下 1 樓', '負一樓'], B2: ['地下二樓', '地下2樓', 'B2'] };
  const T = { 'X有喪屍': 'report', '喪屍在X': 'report', 'X有喪屍嗎？': 'scan', '誰能去X打喪屍': 'fight', '你可以來X找我嗎': 'come', '來X找我': 'come', '快來X': 'come', '我去X找你嗎': 'go', '你在X嗎': 'eta', '我們去X交易': 'where', '在X碰面好嗎': 'where', 'X見': 'where' };
  const ask = s => { const r = bot.asked(s, [{ id: 'a', name: 'A', pos: 0 }], { id: 'b', pos: 1 }); return r && r.kind + ':' + (r.place && r.place.name); };
  for (const [s, k] of Object.entries(T)) for (const f in L) for (const x of L[f]) assert.equal(ask(s.replace('X', x)), k + ':' + f, s.replace('X', x));
  for (const s of ['我在2F', '我去1樓找繩索', '2樓沒有喪屍', '大家去1樓集合']) assert.equal(ask(s), null, s); assert.equal(bot.hear('2樓有繩索', null), null); assert.deepEqual(bot.hear('我在2樓，有繩索', null).have, ['rope']);
  const say3 = (g, s) => { const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')), t = bot.reply(g.view('a'), 'b', q.kind, q.place); g.speak('a', t); return t; };
  let g = pals(), t = say3(g, '我們去2樓交易'); assert.match(t.text, /^回覆B，好，在2F的.+碰面，我會在那裡等你$/); assert.equal(M.FLOORS[M.cells[t.meet.at].f].short, '2F'); const d = () => M.distances([t.meet.at]).get(g.P.a.pos), was = d(); play(g); assert.ok(d() < was, '真的過去');
  g = pals(); assert.match(say3(g, '來一樓找我').text, /^回覆B，好，我去1F的大廳找你/); assert.match(say3(g, '來地下一樓找我').text, /在B1的.+碰面/, '他還沒到：約在那裡'); assert.match(say3(g, '你在2F嗎').text, /我在1F的大廳/);
});
test('出口被佔住：可以逃出又快到出口的電腦會請對方讓開；還有空格、還很遠、還不能逃、站的是現身的喪屍就不說', () => {
  const at = M.exits.gate.cells, go = (round = 6) => { const g = setup(round, 8); g.give('a', 'gloves', 'hammer'); g.P.a.pos = M.at(2, 2, 3); g.P.b.pos = at[0]; g.P.d.pos = at[1]; return g; }, t = g => (bot.talk(g.view('a')) || { text: '' }).text;
  assert.match(t(go()), /^[BD]，請離開大門一下，我要從那裡逃出。/); assert.match(t(go(4)), /請離開大門一下/, '第 4 輪就先請他讓');
  let g = go(); g.P.d.pos = M.at(4, 6, 0); assert.doesNotMatch(t(g), /請離開/, '還有 1 格空著'); g = go(); g.P.a.pos = M.at(0, 2, 2); assert.doesNotMatch(t(g), /請離開/, '還很遠'); assert.doesNotMatch(t(go(3)), /請離開/);
  g = go(); g.P.a.hand = []; assert.doesNotMatch(t(g), /請離開/, '任務還沒完成'); g = go(); g.P.b.revealed = g.P.b.zombie = g.P.d.revealed = g.P.d.zombie = true; assert.doesNotMatch(t(g), /請離開/);
  g = go(); g.speak('b', { rally: { at: 'gate', by: 6 } }); assert.match(t(g), /^D，請離開/, '自己也要逃出的人最後才請'); g = go(); g.speak('d', { clear: { id: 'b', at: 'gate', cell: at[1] } }); assert.doesNotMatch(t(g), /請離開/, '已經有人答應要讓');
});
test('請對方讓開：被請的電腦答應後真的走開、不再站回去，出口空出來就逃得出去', () => {
  const at = M.exits.duct.cells[0], g = setup(6, 9); g.give('b', 'rope', 'hook', 'gloves'); Object.assign(g.P.b, { mission: 9 }); g.P.a.mission = 8; g.P.a.pos = at; g.P.b.pos = M.at(1, 10, 3); g.P.c.pos = M.at(4, 11, 8); g.proof = { a: 6, b: 6, d: 6 };
  next(g, 'b'); const t = bot.talk(g.view('b')); assert.match(t.text, /^A，請離開管道間出口一下，我要從那裡逃出/); g.speak('b', t);
  const ps = g.view('b').players, q = bot.asked(t.nag.text, ps.filter(p => p.id !== 'b'), ps.find(p => p.id === 'b')); assert.equal(q.kind, 'clear'); assert.deepEqual(q.who.map(p => p.id), ['a']);
  const r = bot.reply(g.view('a'), 'b', q.kind, q.place); assert.equal(r.text, '回覆B，好，輪到我就讓開'); g.speak('a', r); assert.equal(g.asks.a.clear.at, 'duct');
  next(g, 'a'); play(g); assert.notEqual(g.P.a.pos, at, '真的走開'); g.pending = null;
  g.speak('a', bot.reply(g.view('a'), 'b', 'eta')); assert.equal(g.asks.a.clear.turn, g.turnNo - 1, '回答別的話不會延長'); next(g, 'a'); play(g); assert.notEqual(g.P.a.pos, at, '不再站回去'); g.pending = null;
  next(g, 'b'); g.act('b', bot.decide(g.view('b'))); assert.equal(g.P.b.pos, at); assert.equal(bot.decide(g.view('b')).type, 'mission');
});
test('聽得懂真人說的「不要擋住出口」「請離開出口一下」「你擋住我了」：站在出口上的電腦回答並走開', () => {
  const ps = [{ id: 'a', name: 'A', pos: M.exits.gate.cells[0] }, { id: 'd', name: '小明', pos: M.at(4, 3, 3) }], me = { id: 'b', name: 'B', pos: M.at(2, 2, 6) }, ask = s => bot.asked(s, ps, me), k = s => { const r = ask(s); return r && r.kind; };
  for (const s of ['不要擋住出口', '請離開出口一下', '你擋住我了', '別擋路', '讓一下', '借過', '請讓開', '可以讓我過嗎', '不要站在大門', '你佔住出口了', '離開大門一下', '出口空出來', '請離開出口一下，我要逃出', '你擋到我了，我要離開']) { assert.equal(k(s), 'clear', s); assert.deepEqual(ask(s).who.map(p => p.id), ['a'], s); assert.equal(bot.hear(s, null, ps), null, s); }
  for (const s of ['喪屍擋住我了', '誰能擋住喪屍', '他擋住我了', '我會讓開', '我擋住出口了嗎', '不用讓開', '我在大門等你', '出口在哪裡', '讓我想一下', '你先逃']) assert.notEqual(k(s), 'clear', s);
  assert.deepEqual(ask('小明，你擋住我了').who.map(p => p.id), ['d']); assert.equal(k('不要擋住下水道'), null, '那裡沒有人');
  const re = (f, s = '你擋住我了') => { const g = setup(6, 3); g.P.a.pos = M.exits.gate.cells[0]; g.P.b.pos = M.at(2, 2, 6); if (f) f(g); const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')) || { kind: 'clear', place: { exit: true } }; return bot.reply(g.view('a'), 'b', q.kind, q.place); };
  assert.equal(re().text, '回覆B，好，輪到我就讓開'); assert.equal(re(g => { g.P.a.mission = 8; g.give('a', 'gloves', 'hammer'); }).text, '回覆B，我也要從這裡逃出，輪到我就走，馬上空出來'); assert.equal(re(g => { g.P.a.skipNext = true; }).text, '回覆B，我下一回合不能移動，之後就讓開');
  assert.equal(re(g => { g.P.a.pos = M.at(2, 5, 1); }, 'A，不要擋住出口').text, '回覆B，我沒有擋住出口，我在1F的大廳'); assert.equal(re(g => { g.P.a.zombie = g.P.a.revealed = true; }).text, '回覆B，我就是喪屍，不會讓開'); assert.equal(re(g => { g.P.b.zombie = g.P.b.revealed = true; }).text, '回覆B，你是喪屍，我不幫你');
  const g = setup(6, 3), c = M.stairTo.get(M.at(2, 7, 0)) === undefined ? M.starts[0] : M.at(2, 7, 0); g.P.a.pos = c; g.P.b.pos = M.at(2, 5, 1); const vs = g.view('b').players, q = bot.asked('你擋住我了', vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')); assert.deepEqual(q.who.map(p => p.id), ['a'], '不在出口上，擋在旁邊也算'); g.speak('a', bot.reply(g.view('a'), 'b', q.kind, q.place)); play(g); assert.notEqual(g.P.a.pos, c);
});
test('請了還不讓開：懷疑是喪屍，公開質疑並考慮攻擊；讓開就不再懷疑，走不開、第 5 輪前、已經證明是人類的不算', () => {
  // a 要從管道間逃出，b 站在出口上；喪屍王還沒現身
  const go = (round = 6, arm = 'knife') => { const g = setup(round, 9); g.P.c.revealed = false; g.give('a', 'rope', 'hook', 'gloves', arm); g.P.a.pos = M.at(1, 10, 3); g.P.b.pos = M.exits.duct.cells[0]; return g; };
  const ask = g => { next(g, 'a'); const t = bot.talk(g.view('a')); if (t) g.speak('a', t); return t || { text: '', claims: [] }; }, stay = g => { next(g, 'b'); g.act('b', { type: 'end' }); }, hits = g => { next(g, 'a'); const a = bot.decide(g.view('a')); return a.type === 'attack' && a.target; };
  let g = go(); assert.match(ask(g).text, /^B，請離開管道間出口一下/); assert.notEqual(hits(g), 'b', '剛請他，還沒輪到他，不打'); stay(g); assert.equal(g.stuck.b.n, 1);
  let t = ask(g); assert.match(t.text, /^B，請馬上離開管道間出口，我已經請過你了。/); assert.match(t.text, /B一直擋住管道間出口不讓開，我懷疑他是喪屍/); assert.ok(t.claims.some(c => c.id === 'b' && c.as === 'zombie')); assert.equal(t.text.match(/是喪屍/g).length, 1, '不重複說');
  const ps = g.view('a').players; assert.equal(bot.asked(t.nag.text, ps.filter(p => p.id === 'b'), ps.find(p => p.id === 'a')).kind, 'clear', '被請的電腦聽得懂'); assert.equal(hits(g), 'b', '懷疑夠深就打');
  g = go(); ask(g); stay(g); stay(g); assert.equal(g.stuck.b.n, 1, '請 1 次只算 1 次');
  g = go(); g.P.b.hp = 4; ask(g); stay(g); assert.notEqual(hits(g), 'b', '可能會打死，還不夠確定就先不打'); ask(g); stay(g); assert.equal(hits(g), 'b');
  g = go(); ask(g); stay(g); g.P.b.pos = M.at(1, 9, 3); stay(g); assert.equal(g.stuck.b, undefined); assert.notEqual(hits(g), 'b', '讓開就算了');
  g = go(4); ask(g); assert.ok(g.stuck.b); stay(g); assert.equal(g.stuck.b.n, 0, '第 5 輪前可能在等出口開啟');
  for (const k of ['stun', 'lock']) { g = go(); ask(g); next(g, 'b'); g.P.b.now = { bonus: 0, slow: 0, [k]: true }; g.act('b', { type: 'end' }); assert.equal(g.stuck.b.n, 0, k); }
  g = go(); g.P.c.revealed = true; ask(g); stay(g); t = ask(g); assert.doesNotMatch(t.text, /懷疑B/, '喪屍王已經現身，B 不可能是喪屍'); assert.match(t.text, /我已經請過你了/); assert.notEqual(hits(g), 'b');
});
test('聽懂真人說的「我覺得他是壞人」「是狼人」「很可疑」「我懷疑他」「我相信他」「我少繩子」「我少了夾子」；意思不同的話不會聽錯', () => {
  const ps = [{ id: 'a', name: '星野(AI)', pos: 0 }, { id: 'd', name: '小楓(AI)', pos: 3 }], said = s => { const h = bot.hear(s, null, ps); return h ? [...h.claims.map(c => c.id + (c.as === 'zombie' ? '壞' : '好')), h.want.length ? '缺' + h.want : '', h.have.length ? '有' + h.have : '', h.arm ? '要' + h.arm : ''].filter(Boolean).join(' ') : ''; };
  const all = {
    'a壞': '我覺得星野是壞人|我覺得星野是狼人|星野是狼|星野是壞的|星野不是好人|星野很可疑|我懷疑星野|我不相信星野|我不信星野|我不相信星野是好人|星野是喪屍|星野怪怪的|星野有問題|我覺得星野不是人類|我懷疑星野是喪屍|星野，我覺得你是壞人|星野一定是狼人|我也懷疑星野|懷疑星野|我不覺得星野是好人|我覺得星野像壞人|星野最可疑',
    'a好': '我覺得星野是好人|星野不是壞人|我相信星野|我信任星野|星野不是喪屍|星野不可疑|我不覺得星野是壞人|我相信星野是好人|我不懷疑星野|我相信星野不是喪屍|星野是好的|我查過星野，是人類|星野沒有可疑',
    '': '誰是壞人|星野，誰是壞人|我是好人|我不是壞人|星野，相信我|星野，我不是壞人|星野懷疑小楓|你懷疑星野|星野是壞人嗎|我懷疑星野嗎？|我相信星野會來|至少拿到繩子|要多少|少來了|你少拿繩子|大家別懷疑星野|星野是不是狼人|來玩狼人殺|我們人數很少|我少了3滴血|我踩到夾子了',
    '缺rope': '我少繩子|我少繩索|我還少繩子|我缺少繩子|我少一條繩子|只少繩子', '缺circle': '我少了夾子|我少了捕獸夾|我需要夾子|我缺夾子|誰有夾子', '有circle': '我有多的夾子|誰少夾子', '缺hammer,gloves': '我少了手套和鐵鎚', '缺map1,map2,map3': '我少一張地圖', '缺medkit': '我少急救箱', '缺antidote': '我少血清', '要weapon': '我少武器', '要gun': '我少一把槍', 'a壞 缺rope': '我懷疑星野，我少繩子',
  };
  for (const [want, list] of Object.entries(all)) for (const s of list.split('|')) assert.equal(said(s), want, s);
  const k = s => (bot.asked(s, ps, { id: 'b', pos: 1 }) || {}).kind; assert.equal(k('我少血清'), 'serum'); assert.equal(k('我少武器'), 'arm'); assert.equal(k('我少急救箱'), 'heal');
});
test('一句話說好幾個人：「星野和小楓都是壞人」每個人都算；「星野跟我說小楓是壞人」「其中一個是壞人」不會算錯', () => {
  const ps = [{ id: 'a', name: '星野(AI)' }, { id: 'd', name: '小楓(AI)' }, { id: 'e', name: '阿岩(AI)' }, { id: 'f', name: '小明' }], said = s => { const h = bot.hear(s, null, ps); return h ? h.claims.map(c => c.id + (c.as === 'zombie' ? '壞' : '好')).sort().join('') : ''; };
  const all = {
    'a壞d壞': '星野和小楓都是壞人|星野跟小楓是狼人|我覺得星野、小楓都是喪屍|星野與小楓都很可疑|星野還有小楓都不是好人|我懷疑星野和小楓|我不相信星野跟小楓|星野和小楓，都是壞人|星野，小楓都是壞人|星野，小楓，都是壞人|星野(AI)和小楓(AI)都是壞人|星野 和 小楓 都是壞人|星野是壞人，小楓也是壞人',
    'a好d好': '星野和小楓都是好人|星野和小楓都不是壞人|我相信星野和小楓|我查過星野和小楓，都是人類', 'a壞d壞e壞': '星野、小楓和阿岩都是壞人|星野，小楓，阿岩都是壞人|我懷疑星野、小楓、阿岩', 'a壞f壞': '星野和小明都是壞人',
    'd壞': '星野跟我說小楓是壞人|星野，小楓是壞人|星野說小楓是壞人', 'd壞e壞': '星野，小楓和阿岩都是壞人', 'd好': '星野，我和小楓都是好人', 'a壞d好': '星野是壞人，小楓是好人',
    '': '星野和小楓都是壞人嗎|星野說有一個是壞人|星野，有一個是壞人|星野和小楓其中一個是壞人嗎|星野和小楓是不是壞人|星野和小楓都來大廳',
  };
  for (const [want, list] of Object.entries(all)) for (const s of list.split('|')) assert.equal(said(s), want, s);
});
test('聽懂真人說的「好像是僵屍」「我差扣子」「我還差車鑰匙」「我缺鑰匙」；「差點」「差不多」不會聽錯', () => {
  const ps = [{ id: 'a', name: '星野(AI)', pos: 0 }, { id: 'd', name: '小楓(AI)', pos: 3 }], old = { want: ['rope'], hold: [], have: [] };
  const said = s => { const h = bot.hear(s, null, ps); return h ? [...h.claims.map(c => c.id + (c.as === 'zombie' ? '壞' : '好')), h.want.length ? '缺' + [...h.want].sort() : '', h.have.length ? '有' + h.have : '', h.arm ? '要' + h.arm : ''].filter(Boolean).join(' ') : ''; };
  const all = {
    'a壞': '星野好像是殭屍|星野好像是僵屍|星野好像是僵尸|星野是喪尸|我覺得星野是活屍|星野好像僵屍|我懷疑星野是僵屍', 'a好': '星野不是僵屍|星野好像不是殭屍', 'a壞 d壞': '星野和小楓都是僵屍',
    '缺hook': '我差扣子|我缺扣子|我差安全扣|我還差一個扣子|我少扣子|我差安全鉤', '缺silver': '我還差車鑰匙|我差汽車鑰匙|我缺車子的鑰匙', '缺gold': '我差直升機鑰匙|我只差飛機鑰匙', '缺gold,silver': '我缺鑰匙|我還差鑰匙|誰有鑰匙',
    '缺rope': '我差繩子|我就差繩子|我也差繩子', '缺gloves': '我只差手套', '缺hammer': '我差榔頭|我還差一個鐵鎚|我缺榔頭', '缺circle': '我差夾子', '缺antidote': '我差血清', '缺medkit': '我差急救箱', '要weapon': '我差武器', '要gun': '我還差一把槍', '缺hook,rope': '我差繩子和扣子',
    '有hook': '我有多的扣子|誰差扣子', '有silver': '我有多的車鑰匙', '有gloves': '我差不多有手套了',
    '': '星野好像是僵屍嗎|星野是不是僵屍|我差點拿到繩子|差一點就找到扣子|我差3步到繩索那裡|我差不多了|運氣很差|我有多的鑰匙',
  };
  for (const [want, list] of Object.entries(all)) for (const s of list.split('|')) assert.equal(said(s), want, s);
  assert.equal(bot.hear('我差點拿到繩子', old, ps), null, '沒拿到，缺的不變'); assert.deepEqual(bot.hear('我找到繩子了', old, ps).want, []);
  const k = s => (bot.asked(s, ps, { id: 'b', pos: 1 }) || {}).kind;
  for (const z of ['僵屍', '殭屍', '喪屍', '僵尸']) { assert.equal(k('2樓有' + z), 'report', z); assert.equal(k('哪裡有' + z), 'scan', z); assert.equal(k('誰能幫忙打' + z), 'fight', z); assert.notEqual(k(z + '擋住我了'), 'clear', z); assert.equal(k('我被' + z + '咬了'), 'serum', z); }
  assert.equal(k('我差血清'), 'serum'); assert.equal(k('我差武器'), 'arm'); assert.equal(k('我差急救箱'), 'heal'); assert.notEqual(k('差點拿到血清'), 'serum');
});
test('「星野和小楓其中一個是壞人」：兩個都算，懷疑只加直接說的一半；不會蓋掉說得更確定的話，被說的電腦也不反咬', () => {
  const ps = [{ id: 'a', name: '星野(AI)' }, { id: 'd', name: '小楓(AI)' }, { id: 'e', name: '阿岩(AI)' }], said = s => { const h = bot.hear(s, null, ps); return h ? h.claims.map(c => c.id + (c.as === 'zombie' ? '壞' : '好') + (c.half ? '半' : '')).sort().join(' ') : ''; };
  const all = { 'a壞半 d壞半': '星野和小楓其中一個是壞人|星野或小楓是壞人|星野或者小楓是喪屍|星野、小楓有一個是僵屍|星野和小楓，其中一個是壞人|星野，小楓，其中一個是壞人|星野，小楓其中一個是壞人|我懷疑星野或小楓|我懷疑星野和小楓其中一個|我覺得星野和小楓至少一個是狼人|星野和小楓之一是壞人', 'a壞半 d壞半 e壞半': '星野、小楓和阿岩其中一個是壞人', 'a壞': '星野是其中一個壞人|星野是壞人之一', 'a好半 d好半': '星野和小楓其中一個是好人' };
  for (const [want, list] of Object.entries(all)) for (const s of list.split('|')) assert.equal(said(s), want, s);
  // a 聽 d 說 b 或 c：懷疑增加的量是直接說的一半
  const mk = cs => { const g = setup(4); g.P.c.revealed = false; g.proof.d = 4; g.speak('d', { claims: cs }); return g; }, G = cs => bot.guess(mk(cs).view('a')), z = id => ({ id, as: 'zombie' }), h = id => ({ id, as: 'zombie', half: true });
  const base = G([]), full = G([z('b')]), half = G([h('b')]), both = G([h('b'), h('c')]);
  assert.ok(full.b > base.b + 0.05); assert.ok(Math.abs((half.b - base.b) / (full.b - base.b) - 0.5) < 0.02, [base.b, half.b, full.b].join()); assert.ok(both.b > base.b && Math.abs(both.b - both.c) < 1e-9, '兩個都算、一樣多');
  const g = mk([z('b')]); g.speak('d', { claims: [h('b'), h('c')] }); assert.equal(g.claims.d.b.half, undefined, '直接說過的不會變成一半'); assert.equal(g.claims.d.c.half, true); g.speak('d', { claims: [z('c')] }); assert.equal(g.claims.d.c.half, undefined, '後來說確定了就算全部');
  const t = cs => (bot.talk(mk(cs).view('a')) || { text: '' }).text; assert.match(t([z('a')]), /我是人類，D在說謊/); assert.doesNotMatch(t([h('a'), h('b')]), /在說謊/);
});
test('聽懂真人號召去出口：「要去停機坪的一起來」「要走的人到閣樓密道等我」；別的話不會聽錯；沒說去哪會問，也能取消', () => {
  const ps = [{ id: 'a', name: '星野(AI)', pos: 0 }, { id: 'd', name: '小楓(AI)', pos: 3 }], said = s => { const h = bot.hear(s, null, ps); return h && h.called ? (h.rally ? h.rally.at : h.called.kind) : ''; };
  const all = {
    heli: '我任務好了，要去停機坪的一起來|大家到停機坪集合|星野，跟我去停機坪|要一起逃的人來停機坪|我要去停機坪逃出，要跟的來|大家到頂樓集合|誰要跟我去停機坪？|大家快來停機坪|我在大廳，要走的人到停機坪等我|要不要一起去停機坪逃出|大家到三樓集合，一起逃出|誰要去停機坪',
    attic: '我完成了，要走的人到閣樓密道等我|想逃的去閣樓',
    gate: '跟我去大門一起逃出|你們先去大門等我|我拿到手套了，要走的到大門|別墅一樓大門集合|我任務完成了，大家到1樓集合',
    garage: '要一起逃的來車庫|我有車鑰匙，要走的人到車庫集合',
    sewer: '我要去下水道逃出，要跟的來',
    cellar: '我好了，酒窖密道集合',
    duct: '大家到管道間出口集合',
    lab: '我在實驗室，要一起走的人來找我',
    where: '我可以逃出了，誰要跟我走|我任務好了，要走的跟我來|一起逃吧|我完成了，要一起走的人跟上|要走的人去密道等我',
    '': '我任務完成了|我跟你去停機坪|等我，我也去大門|帶我去停機坪|大家一起去打喪屍|誰要跟我去車庫打喪屍|要換的來車庫找我|來停機坪找我|我們要在哪裡交易|停機坪有喪屍，大家不要去停機坪|不要去停機坪集合|大家到大廳集合|他們要一起去停機坪|我去停機坪找繩索|你要去停機坪嗎|停機坪有繩索|大家小心|我在大門等你|我先走了|要去車庫找車鑰匙的說一聲|我需要手套|你能來找我嗎',
  };
  for (const [want, list] of Object.entries(all)) for (const s of list.split('|')) assert.equal(said(s), want, s);
  const h1 = bot.hear('我可以逃出了，誰要跟我走', null, ps); assert.equal(h1.rally, null); const h2 = bot.hear('停機坪', h1, ps); assert.equal(h2.rally.at, 'heli', '回答要去哪裡'); assert.equal(bot.hear('停機坪有繩索嗎', h1, ps).rally, null, '在問繩索，不是回答'); assert.equal(bot.hear('停機坪', null, ps), null, '沒在問就不算');
  assert.equal(bot.hear('我少繩子', h2, ps).rally.at, 'heli', '說別的話，號召還在'); for (const s of ['先別來了', '我不能逃了', '取消']) assert.equal(bot.hear(s, h2, ps).rally, null, s); assert.equal(bot.hear('取消', null, ps), null);
  const j = bot.hear('一起去大門', null, ps, { a: { no: 1, rally: { at: 'gate', by: 5 } } }); assert.equal(j.join, 'a', '別人在號召時，是要跟他'); assert.equal(j.rally, null);
});
test('地圖殘頁：只說「殘頁」也聽得懂；說有地圖但沒說幾號，不當成 3 種都有，電腦反問，回答號碼後記住', () => {
  const f = (s, old) => { const r = bot.hear(s, old || null); return r && [r.want.join(), r.have.join(), r.called ? r.called.kind : ''].join('|'); }, all = 'map1,map2,map3';
  for (const [s, w] of [['我缺殘頁', all + '||'], ['我缺地圖', all + '||'], ['誰有殘頁', all + '||'], ['我缺2號地圖', 'map2||'], ['我缺一號和三號殘頁', 'map1,map3||'], ['我有地圖', '||map'], ['我有多的殘頁可以換', '||map'], ['我有2張地圖', '||map'], ['我有地圖，缺手套', 'gloves||map'], ['地圖換手套', 'gloves||map'], ['我有地圖殘頁1和3', '|map1,map3|'], ['3種地圖我都有', '|' + all + '|'], ['我不缺殘頁', '||']]) assert.equal(f(s), w, s);
  const h = bot.hear('我有地圖', null); for (const [s, w] of [['1號', '|map1|'], ['是2和3', '|map2,map3|'], ['二號', '|map2|'], ['3種都有', '|' + all + '|'], ['我缺繩索', 'rope||']]) assert.equal(f(s, h), w, s);
  for (const s of ['我有2張', '2樓', '好']) assert.equal(f(s, h), null, s); assert.equal(f('1號'), null, '沒在問就不算'); assert.equal(f('我有地圖', bot.hear('我有地圖1', null)), '|map1|', '說過幾號就不再問');
  const g = pals(), vs = () => g.view('b').players, q = s => { g.speak('b', bot.hear(s, g.asks.b)); return bot.asked(s, vs().filter(p => ['a', 'd'].includes(p.id)), vs().find(p => p.id === 'b')); };
  g.speak('d', { want: ['map2'] }); let r = q('我有地圖'); assert.equal(r.kind, 'map'); assert.deepEqual(r.who.map(p => p.id), ['d'], '缺地圖殘頁的人來問'); assert.equal(bot.reply(g.view('d'), 'b', 'map').text, '回覆B，你的地圖殘頁是幾號？');
  assert.deepEqual(q('A，我有地圖').who.map(p => p.id), ['a'], '叫到名字的人來問'); assert.equal(q('我有地圖，誰有血清').kind, 'serum', '問了別的就先回答那一句'); g.P.b.revealed = true; assert.match(bot.reply(g.view('a'), 'b', 'map').text, /不跟喪屍換/);
});
test('跟人要東西：「我能跟你拿刀嗎」「跟星野借槍」「拿你的刀」都當成想要；自己去拿、別人在拿、不要了都不算', () => {
  const ps = [{ id: 'a', name: '星野(AI)', pos: 0 }, { id: 'd', name: '小楓(AI)', pos: 3 }], f = s => { const h = bot.hear(s, null, ps), q = bot.asked(s, ps, { id: 'b', name: 'B', pos: 1, ask: h && { ...h, no: 1 } }); return (h ? h.want.join() + '/' + h.have.join() + '/' + (h.arm || '') : '') + '|' + (q ? q.kind + ':' + q.who.map(p => p.id).join() : ''); };
  const all = {
    '//weapon|arm:a,d': '我能跟你拿刀嗎?|我可以跟你拿刀嗎|我能跟你借刀嗎|能跟你要刀嗎|我可以拿你的刀嗎|能不能跟你拿刀|我想跟你要武器', '//weapon|arm:a': '星野，我能跟你拿刀嗎?|星野我能跟你拿刀嗎|我能跟星野拿刀嗎', '//gun|arm:a,d': '我能跟你拿手槍嗎|能借你的槍嗎', '//gun|arm:d': '我想跟小楓借手槍',
    'rope//|': '我能跟你拿繩索嗎|能跟你要繩索嗎', 'medkit//|heal:a,d': '我能跟你拿急救箱嗎', 'antidote//|serum:a,d': '能跟你要血清嗎|我能跟你拿血清嗎', 'map2//|': '我能跟你拿2號地圖嗎',
    '/knife/|swap:a,d': '你要刀嗎|誰要刀', '/rope/|swap:a,d': '你要的繩索我有', '|': '我去拿刀|我拿刀打他|我跟你去拿刀|星野跟小楓拿刀|我用刀打星野|他要跟你拿刀|我不想跟你拿繩索', '//|': '不用跟你拿刀了|我跟你拿到刀了',
  };
  for (const [w, list] of Object.entries(all)) for (const s of list.split('|')) assert.equal(f(s), w, s);
});
test('真人號召後：電腦衡量再回答，答應了就走到出口 4 格以內、不擋住出口；不跟會說原因；取消就不去了', () => {
  // b 是真人，站在大門外不遠；a 是電腦
  const mk = (round = 12, f = () => {}) => { const g = setup(round, 3); g.P.b.pos = M.at(2, 3, 6); g.P.a.pos = M.at(2, 9, 2); g.proof = { b: round }; f(g); return g; };
  const say4 = (g, s) => { const h = bot.hear(s, g.asks.b, g.players.filter(p => p.id !== 'b'), g.asks, false, { round: g.round, pos: g.P.b.pos, roped: g.roped }); if (h) g.speak('b', h); const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')); if (!q || !q.who.length) return null; const r = bot.reply(g.view('a'), 'b', q.kind, q.place); if (r && r.want) g.speak('a', r); return r && r.text; };
  let g = mk(); assert.match(say4(g, '我任務好了，要去大門的一起來'), /^回覆B，我跟你去大門，大約 \d 回合到$/); assert.equal(g.asks.a.join, 'b'); assert.equal(g.asks.b.rally.by, 12);
  const cells = M.exits.gate.cells, dist = () => Math.min(...cells.map(c => M.aimDist(c, g.P.a.pos, []))); for (let i = 0; i < 3; i++) { next(g, 'a'); play(g); g.pending = null; } assert.ok(dist() <= 4, '走到邀請得到的地方'); assert.ok(!cells.includes(g.P.a.pos), '不擋住出口');
  assert.equal(say4(g, '先別來了'), '回覆B，好，我先不去了'); assert.equal(g.asks.a.join, null);
  assert.equal(say4(mk(), '我可以逃出了，誰要跟我走'), '回覆B，你要去哪個出口？'); assert.match(say4(mk(5), 'A，跟我去大門'), /^回覆B，我想靠自己逃出/);
  assert.match(say4(mk(12, g => { g.P.a.mission = 8; g.give('a', 'gloves', 'hammer'); }), 'A，跟我去停機坪'), /我的任務也完成了，我要去大門逃出/); assert.match(say4(mk(12, g => { g.P.b.zombie = g.P.b.revealed = true; }), 'A，跟我去大門'), /你是喪屍，我不跟你走/);
  assert.match(say4(mk(12, g => { g.proof = {}; g.P.c.revealed = false; g.claims = { d: { b: { as: 'zombie', seen: true, no: 1 } } }; g.proof.d = 12; }), 'A，跟我去大門'), /不確定你是不是人類/); assert.match(say4(mk(12, g => { g.P.a.zombie = g.P.a.revealed = true; }), 'A，跟我去大門'), /我就是喪屍/);
  assert.match(say4(mk(14, g => { g.P.a.pos = M.at(4, 11, 8); g.P.b.pos = M.exits.gate.cells[0]; }), 'A，跟我去大門'), /跟你去大門|太遠了，趕不上/);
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

// ---------- 喪屍分工圍堵：a 和 c 都是現身的喪屍，b、d 是人類 ----------
const horde = (pos, round = 6, more = () => {}) => { const g = setup(round); g.mode = 'normal'; Object.assign(g.P.a, { zombie: true, revealed: true, mission: 3, role: 'guard', hp: 9, maxHp: 9 }); for (const [k, c] of Object.entries(pos)) g.P[k].pos = c; more(g); return g; };
const dist = (g, from, to) => M.distances([to], g.roped).get(from) ?? 99;
const APART = { a: M.at(3, 0, 6), b: M.at(3, 4, 1), c: M.at(3, 7, 4), d: M.at(4, 4, 6) }; // b 離 2 隻喪屍都比較近，離 c 更近，所以 a 要去追 d
test('喪屍分工：2 個人類時分頭追，不會都去追比較近的那個', () => {
  const pos = APART, g = horde(pos), was = dist(g, pos.a, pos.d); assert.ok(dist(g, pos.a, pos.b) < was); assert.ok(dist(g, pos.c, pos.b) < dist(g, pos.a, pos.b));
  play(g); assert.ok(dist(g, g.P.a.pos, pos.d) < was, '往 d 走');
  const one = horde(pos, 6, g => { g.P.c.out = true; }); play(one); assert.ok(dist(one, one.P.a.pos, pos.b) < dist(one, pos.a, pos.b), '只有 1 隻時照舊追最近的人');
});
test('喪屍分工：有人號召去出口，離出口近的喪屍先去站住出口', () => {
  const pos = { a: M.at(1, 11, 0), b: M.at(3, 2, 6), c: M.at(3, 7, 0), d: M.at(4, 11, 8) };
  const g = horde(pos, 6, g => g.speak('b', { rally: { at: 'duct', by: 8 } })); let n = 0;
  while (g.P.a.pos !== M.exits.duct.cells[0] && n++ < 3) { g.turnIdx = 0; Object.assign(g.P.a, { moved: false, acted: false, steps: 0, halt: '' }); g.pending = null; play(g); }
  assert.equal(g.P.a.pos, M.exits.duct.cells[0], '站在管道間的出口格上'); play(g); assert.equal(g.P.a.pos, M.exits.duct.cells[0], '到了就守著');
});
test('喪屍分工：只剩 1 個人類時，1 隻去追，另 1 隻去守房間的其他出入口', () => {
  const pos = { a: M.at(2, 0, 1), b: M.at(1, 5, 8), c: M.at(1, 3, 3), d: M.at(4, 11, 8) }, g = horde(pos, 6, g => { g.P.d.out = true; }), room = M.cells[pos.b].room;
  const v = g.view('a'), goals = bot.squad(v); assert.equal(goals.length, 1); assert.notEqual(M.cells[goals[0]].room, room); assert.ok(M.neighbors(goals[0], []).some(c => M.cells[c].room === room), '在主臥室的門外');
  assert.ok(dist(g, pos.c, goals[0]) > Math.min(...M.cells.flatMap((c, i) => (c.room !== room && M.neighbors(i, []).some(x => M.cells[x].room === room) ? [dist(g, pos.c, i)] : []))), '不是追的人要走的那個門');
});
test('喪屍分工：不偷看人類的手牌和任務，也不把還不知道的喪屍當隊友', () => {
  const go = more => bot.squad(horde(APART, 6, more).view('a')); const base = go();
  assert.deepEqual(go(g => { g.give('b', 'silver', 'gold'); g.P.b.mission = 3; g.P.d.mission = 7; }), base);
  assert.equal(go(g => { g.P.c.revealed = false; }), null, '沒現身又不認識，就當作只有自己'); assert.deepEqual(go(g => { g.P.c.revealed = false; g.P.a.know.c = 'king'; }), base, '認識的喪屍王還沒現身也算隊友');
});
const CREW = [{ id: 'a', name: '星野(AI)', pos: 0, ask: null }, { id: 'd', name: '小楓(AI)', pos: 3, ask: null }];
const got = (s, old = null) => { const h = bot.hear(s, old, CREW); return h ? [h.want.length ? '缺' + h.want : '', h.have.length ? '有' + h.have : '', h.arm ? '要' + h.arm : '', ...h.claims.map(c => c.id + (c.as === 'zombie' ? '壞' : '好'))].filter(Boolean).join(' ') : null; };
const who = (s, old = null) => { const me = { id: 'b', name: '甲', pos: 1, poison: 0 }; me.ask = bot.hear(s, old, CREW) || old; const q = bot.asked(s, CREW, me); return q ? q.kind + ' ' + q.who.map(p => p.id).join('') + (q.place && q.place.cards ? ' ' + q.place.cards : '') : null; };
const O = (...want) => ({ want, hold: [], have: [], arm: null });
test('聽懂改口：「搞錯了」退回說錯之前，再聽後面的；說別人搞錯、「沒說錯」不算', () => {
  for (const s of ['我缺繩索...搞錯了，我是缺安全扣', '我缺繩索…說錯了，是安全扣', '我缺繩索 打錯 我缺安全扣', '我缺繩索，不對，是安全扣', '我缺安全扣才對，不是繩索', '我缺的不是繩索，是安全扣', '不是繩索是安全扣，我缺安全扣']) assert.equal(got(s), '缺hook', s);
  assert.equal(got('我有手套，搞錯了，是鐵鎚'), '有hammer'); assert.equal(got('星野是喪屍，說錯了，小楓是喪屍'), 'd壞'); assert.equal(got('不是繩索，是安全扣', O('rope')), '缺hook');
  const was = { want: ['gloves'], have: [], arm: null }; assert.equal(got('搞錯了，是安全扣', { ...O('gloves', 'rope'), was }), '缺gloves,hook', '改上一則，更早說的還在'); assert.equal(got('說錯了', { ...O('rope'), was: { want: [], have: [], arm: null } }), '');
  for (const s of ['星野你搞錯了，我缺繩索', '星野(AI)搞錯了，我缺繩索', '我沒說錯，我缺繩索', '我缺繩索，不對嗎']) assert.equal(got(s), '缺rope', s); assert.equal(got('這裡不對勁'), null);
});
test('聽懂要功能卡和道具：說名稱、只說「功能卡」都可以；在說用牌不算', () => {
  for (const [s, k] of [['我想要身分查驗', 'viewer'], ['我缺情報交流', 'inspect'], ['誰有毫髮無傷', 'shield'], ['我想要順手牽羊', 'steal'], ['我想要能量飲料', 'energy'], ['我要防彈衣', 'vest'], ['誰有鐵鍊', 'chain'], ['我想要電擊槍', 'needle'], ['我需要麻醉槍', 'web']]) { assert.equal(got(s), '缺' + k, s); assert.equal(who(s), 'card ad ' + k, s); }
  for (const s of ['有人有多的功能卡/功能牌嗎?', '誰有功能卡', '有功能卡可以給我嗎']) assert.equal(who(s), 'card ad viewer,inspect,shield,steal', s); assert.equal(who('星野，我想要身分查驗'), 'card a viewer'); assert.equal(got('我有多的功能卡'), null, '不知道是哪張');
  for (const s of ['小心狗便便', '我要拆鐵鍊', '我被電擊槍打到了', '我對星野用身分查驗', '我要用身分查驗']) { assert.equal(got(s), null, s); assert.equal(who(s), null, s); } assert.equal(got('我用身分查驗查過星野，他是好人'), 'a好'); assert.equal(got('我想要槍'), '要gun');
});
test('聽懂「你要用什麼跟我換」和「我不用了」，叫名字就是那一位回答', () => {
  for (const s of ['我有多的鐵鎚，你要用什麼跟我換?', '我有多的鐵鎚，誰要換', '你要用什麼換我的鐵鎚']) { assert.equal(got(s), '有hammer', s); assert.equal(who(s), 'swap ad hammer', s); } assert.equal(who('小楓(AI)，我有多的鐵鎚，你要用什麼跟我換?'), 'swap d hammer'); assert.equal(who('我有多的鐵鎚'), 'swap ad hammer'); assert.equal(who('我有鐵鎚'), null, '只說有，不是要給人');
  for (const s of ['星野，我不用繩索了', '星野(AI)，我不缺繩索了', '星野，不用給我繩索']) { assert.equal(got(s, O('rope')), '', s); assert.equal(who(s, O('rope')), 'drop a rope', s); } assert.equal(who('我不用繩索了', O('rope')), null, '沒有人正要拿給他，就不用回答'); assert.equal(got('要不要給我繩索'), '缺rope');
});
// b 對 a 說話，a 回答並記住
const chat = (g, s) => { g.speak('b', bot.hear(s, g.asks.b, [{ id: 'a', name: 'A' }]) || g.asks.b); const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')), t = bot.reply(g.view('a'), 'b', q.kind, q.place); g.speak('a', t); return t.text; };
// b 找 a 交易，放上 k，回傳 a 放了什麼
const barter = (g, k) => { g.turnIdx = 1; g.P.a.pos = M.at(2, 3, 2); g.P.b.pos = M.at(2, 4, 2); g.act('b', { type: 'trade', target: 'a' }); assert.equal(bot.answer(g.view('a')).agree, true); g.respond('a', g.pending.id, { agree: true }); g.respond('b', g.pending.id, { put: g.P.b.hand.find(c => c.k === k).id }); for (let i = 0; i < 6; i++) { const r = bot.answer(g.view('a')); if (!r) break; g.respond('a', g.pending.id, r); if (r.ok) break; } const ks = g.pending.sides.a.cards.map(id => g.P.a.hand.find(c => c.id === id).k); g.respond('b', g.pending.id, { ok: true, v: g.pending.v }); return ks; };
test('「你要用什麼跟我換」：缺的人說出要拿哪張牌換，交易時真的拿那張；不缺就說不缺', () => {
  let g = setup(3, 8); g.P.a.hand = []; g.give('a', 'gloves', 'energy', 'rope'); g.give('b', 'hammer'); assert.match(chat(g, '我有多的鐵鎚，你要用什麼跟我換?'), /^回覆B，我缺鐵鎚，可以用繩索跟你換，/); assert.deepEqual(barter(g, 'hammer'), ['rope']); assert.ok(g.P.a.hand.some(c => c.k === 'hammer')); assert.equal(g.asks.a.deal, null, '換完就忘記');
  g = setup(3, 8); g.give('a', 'gloves', 'trap'); g.give('b', 'hammer'); assert.match(chat(g, '我有多的鐵鎚，你要用什麼跟我換?'), /可以用狗便便跟你換/); assert.deepEqual(barter(g, 'hammer'), ['trap']);
  g = setup(3, 8); g.give('a', 'gloves', 'hammer'); assert.equal(chat(g, '我有多的鐵鎚，你要用什麼跟我換?'), '回覆B，我不缺鐵鎚'); g = setup(3, 8); g.give('a', 'gloves'); assert.equal(chat(g, '我有多的鐵鎚，你要用什麼跟我換?'), '回覆B，我缺鐵鎚，但沒有多的牌可以跟你換');
  g = setup(3, 8); g.P.a.know = {}; g.claims = {}; g.give('a', 'trap'); g.P.c.revealed = false; g.P.c.king = false; g.proof = { d: 3 }; assert.match(chat(g, '我有多的鐵鎚，你要用什麼跟我換?'), /我還不確定你是不是人類/);
});
test('要功能卡：有的人說可以換，交易時拿出來；要到了就不再缺；帶著有用的只有 1 張就自己留著', () => {
  let g = setup(3, 3); g.give('a', 'viewer', 'steal'); g.give('b', 'trap'); assert.match(chat(g, '有人有多的功能卡/功能牌嗎?'), /^回覆B，我有身分查驗、順手牽羊，可以跟你換，/); assert.deepEqual(barter(g, 'trap'), ['viewer']); assert.deepEqual(g.asks.b.want, [], '拿到 1 張就夠了');
  g = setup(3, 3); g.give('a', 'steal'); assert.equal(chat(g, '我想要身分查驗'), '回覆B，我沒有身分查驗'); g = setup(3, 3); assert.equal(chat(g, '誰有功能卡'), '回覆B，我沒有功能卡');
  g = setup(3, 3); g.give('a', 'shield'); assert.equal(chat(g, '我想要毫髮無傷'), '回覆B，我的毫髮無傷自己要用'); g.give('a', 'shield'); assert.match(chat(g, '我想要毫髮無傷'), /我有毫髮無傷，可以跟你換/);
  g = setup(3, 3); Object.assign(g.P.a, { zombie: true }); g.give('a', 'viewer'); g.give('b', 'trap'); assert.match(chat(g, '我想要身分查驗'), /我有身分查驗，可以跟你換/); assert.deepEqual(barter(g, 'trap'), ['viewer'], '躲著的喪屍也會拿出來');
});
test('「我不用繩索了」：電腦回答先留著，也不再去找他', () => {
  const g = pals(), v = () => g.view('a'); g.speak('b', bot.hear('我缺繩索', null)); g.speak('a', { ...bot.reply(v(), 'b', 'come') }); assert.equal(g.asks.a.meet.id, 'b');
  assert.equal(chat(g, 'A，我不用繩索了'), '回覆B，好，繩索我先留著，先不去找你了'); assert.equal(g.asks.a.meet, null); assert.deepEqual(g.asks.b.want, []); assert.equal(chat(g, 'A，我不用手套了'), '回覆B，好，我知道了');
});
test('稱呼電腦玩家要加「(AI)」，真人只打前面的名字也聽得懂', () => {
  const g = setup(3, 8); g.give('a', 'rope'); g.P.b.name = '星野(AI)'; g.P.c.name = '小楓(AI)'; g.speak('b', bot.hear('我缺繩索', null)); assert.match(bot.talk(g.view('a')).text, /星野\(AI\)，我有你要的繩索/); assert.match(bot.reply(g.view('a'), 'b', 'offer').text, /^回覆星野\(AI\)，/);
  g.P.c.pos = M.at(2, 4, 2); assert.match(bot.reply(g.view('a'), 'b', 'scan').text, /小楓\(AI\)在/); assert.equal(got('星野是喪屍'), 'a壞'); assert.equal(got('星野(AI)和小楓(AI)都是喪屍'), 'a壞 d壞'); assert.equal(who('星野(AI)，你在哪裡'), 'eta a'); assert.equal(who('星野，你在哪裡'), 'eta a');
});
test('只剩自己 1 個人類：不提醒喪屍在哪、不號召、不求救、不交易，照樣自己逃出；還有人可能是人類就照說', () => {
  const look = (f, others) => { const g = setup(6, 3); g.P.c.pos = M.at(2, 6, 2); if (!others) for (const p of ['b', 'd']) g.P[p].out = true; f(g); const v = g.view('a'); return { g, v, said: bot.talk(v), cry: bot.cry(v), act: bot.decide(v) }; };
  const cases = { 喪屍: () => {}, 有槍: g => g.give('a', 'pistol'), 任務完成: g => g.give('a', 'silver'), 多的: g => g.give('a', 'rope', 'gloves'), 感染: g => Object.assign(g.P.a, { hp: 5, poison: { by: 'c', toxic: false } }), 受傷: g => { g.P.a.hp = 3; } };
  for (const [k, f] of Object.entries(cases)) { const x = look(f), y = look(f, true); assert.equal(x.said, null, k); assert.equal(x.cry, null, k); assert.ok(y.said && y.said.text, k + '：還有別人就照說'); assert.notEqual(x.act.type, 'trade'); }
  assert.ok(look(cases.感染, true).cry); assert.equal(look(cases.有槍).act.type, 'attack', '有槍照樣打');
  const out = look(g => { g.give('a', 'silver'); g.P.a.pos = M.exits.garage.cells[0]; }); assert.equal(out.said, null); assert.deepEqual(out.act, { type: 'mission' }, '站在出口就直接逃出，不等人');
  // 自己知道是喪屍、還沒現身的人也不算：站在旁邊也不找他交易，他來找也不答應
  const spy = look(g => { g.give('a', 'rope'); g.give('c', 'silver'); Object.assign(g.P.c, { revealed: false, pos: M.at(2, 3, 2) }); g.P.a.know = { c: 'king' }; g.speak('c', bot.hear('我缺繩索，我有多的汽車鑰匙', null)); }); assert.ok(spy.v.me.legal.trade.includes('c')); assert.equal(spy.said, null); assert.notEqual(spy.act.type, 'trade');
  spy.g.turnIdx = 2; spy.g.act('c', { type: 'trade', target: 'a' }); assert.equal(bot.answer(spy.g.view('a')).agree, false);
  assert.ok(look(g => { g.P.b.out = false; }).said, '還有 1 位沒現身、不知道身分的人');
});
test('「你要來停機坪嗎」是邀他一起逃出；「你要來廚房嗎」是約碰面；「你要去停機坪嗎」「你要去哪個出口」是問他要去哪', () => {
  // 回傳 種類 誰回答 地方；rally 是說話的人正在號召的出口
  const ask = (s, rally = null) => { const me = { id: 'b', name: '甲', pos: 100, poison: 0 }, old = rally && { ...O(), rally: { at: rally, by: 6 } }; me.ask = bot.hear(s, old, CREW, {}, false, { round: 6, pos: 100, roped: [] }) || old; const q = bot.asked(s, CREW, me); return q ? [q.kind, q.who.map(p => p.id).sort().join(''), typeof q.place === 'string' ? q.place : q.place ? q.place.name : ''].join(' ').trim() : null; };
  for (const s of ['星野你要來停機坪嗎?', '星野，你要來停機坪嗎', '星野(AI) 要不要來停機坪', '星野你能來停機坪嗎', '星野，來停機坪', '星野快來停機坪']) assert.equal(ask(s), 'rally a heli', s);
  for (const s of ['有人要來停機坪嗎', '誰要來停機坪', '你要來停機坪嗎？']) assert.equal(ask(s), 'rally ad heli', s); assert.equal(ask('星野跟小楓要不要來大門'), 'rally ad gate'); assert.equal(ask('星野你要來閣樓嗎'), 'rally a attic');
  for (const s of ['星野你要來廚房嗎', '星野來廚房', '星野要不要來廚房']) assert.equal(ask(s), 'come a 廚房', s); assert.equal(ask('星野你要來2樓嗎'), 'come a 2F'); assert.equal(ask('星野來停機坪找我'), 'come a 停機坪', '找我是約碰面');
  assert.equal(ask('星野你要去停機坪嗎'), 'goal a heli'); assert.equal(ask('星野你要去哪個出口'), 'goal a'); assert.equal(ask('星野你想去哪裡'), 'goal a'); assert.equal(ask('要去哪個房間碰面').split(' ')[0], 'where');
  assert.equal(ask('星野你要來嗎', 'heli'), 'rally a heli', '剛號召過，不用再說去哪'); assert.equal(ask('星野你要去停機坪嗎', 'heli'), 'rally a heli'); assert.equal(ask('星野你要去大門嗎', 'heli'), 'goal a gate'); assert.equal(ask('星野你要來嗎'), 'come a');
  for (const s of ['星野不要來停機坪', '停機坪有喪屍，別來停機坪', '我要來停機坪', '我要去停機坪', '他要來停機坪', '喪屍來停機坪了', '星野你來過停機坪嗎', '星野你要去停機坪找鑰匙嗎', '我不知道要去哪']) { const r = ask(s); assert.ok(!r || !/^(rally|goal|come)/.test(r), s + ' ' + r); }
});
test('回答「你要來停機坪嗎」「你要去停機坪嗎」：要跟就說跟，不跟說原因；自己要去哪裡就照實說', () => {
  const g = setup(12, 8), say = s => { g.speak('b', bot.hear(s, null, [{ id: 'a', name: 'A' }], g.asks, false, { round: g.round, pos: g.P.b.pos, roped: [] }) || O()); const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b')), t = bot.reply(g.view('a'), 'b', q.kind, q.place); g.speak('a', t); return t.text; };
  g.proof = { b: 12, d: 12 }; g.P.b.pos = M.exits.gate.cells[0]; g.P.a.pos = M.at(2, 2, 2); assert.equal(say('A你要去哪個出口'), '回覆B，我還沒有要去出口'); assert.equal(say('A你要去大門嗎'), '回覆B，我還沒有要去大門');
  assert.match(say('A你要來大門嗎?'), /^回覆B，我跟你去大門，/); assert.equal(g.asks.a.join, 'b'); assert.match(say('A，你要來停機坪嗎'), /^回覆B，(我跟你去停機坪出口，|我離太遠了|我想靠自己)/);
  g.give('a', 'gloves', 'hammer'); assert.match(say('A你要來停機坪嗎'), /我的任務也完成了，我要去大門逃出/); assert.equal(say('A你要去停機坪嗎'), '回覆B，不是，我要去大門逃出'); assert.equal(say('A你要去大門嗎'), '回覆B，對，我要去大門逃出'); assert.equal(say('A你要去哪個出口'), '回覆B，我要去大門逃出');
});
test('「我有多的運動鞋」「誰要情報交流」：想要的電腦說要用什麼換，交易時真的換；都不缺就 1 位說不缺', () => {
  for (const [s, k] of [['我有多的運動鞋', 'shoes'], ['誰要情報交流', 'inspect'], ['有人要情報交流嗎', 'inspect'], ['運動鞋誰要', 'shoes'], ['我用不到運動鞋', 'shoes'], ['我有2張運動鞋', 'shoes'], ['誰要手套', 'gloves'], ['我想用運動鞋換手套', 'shoes']]) assert.equal(who(s), 'swap ad ' + k, s); assert.equal(who('星野，我有多的運動鞋'), 'swap a shoes');
  for (const s of ['我有運動鞋', '我沒有多的運動鞋', '誰要用情報交流查我']) assert.equal(who(s), null, s);
  for (const [k, s] of [['shoes', '我有多的運動鞋'], ['inspect', '誰要情報交流']]) { const g = setup(3, 8); g.P.b.pos = M.at(2, 5, 2); g.give('a', 'gloves', 'trap'); g.give('b', k); assert.match(chat(g, s), /^回覆B，我想要(運動鞋|情報交流)，可以用狗便便跟你換，(?!不過)/); assert.deepEqual(barter(g, k), ['trap']); assert.ok(g.P.a.hand.some(c => c.k === k), '真的換到'); }
  let g = setup(3, 8); g.give('a', 'shoes', 'gloves'); assert.equal(chat(g, '我有多的運動鞋'), '回覆B，我不缺運動鞋'); g = setup(3, 3); g.P.b.pos = M.at(2, 5, 2); g.give('a', 'shoes', 'gloves'); assert.match(chat(g, '我想用運動鞋換手套'), /我不缺運動鞋，但我有多的手套可以給你/); g = setup(3, 3); g.give('a', 'shoes'); assert.equal(chat(g, '我想用運動鞋換手套'), '回覆B，我沒有手套'); assert.equal(chat(g, '我有多的地圖殘頁1'), '回覆B，我不缺地圖殘頁 1');
});
test('聽懂「誰是人類」「你覺得誰是喪屍」「小楓是人類嗎」；自己在說誰是喪屍就不是在問', () => {
  const all = [...CREW, { id: 'h', name: '小明', pos: 3, ask: null }], q = s => { const r = bot.asked(s, CREW, { id: 'b', name: '甲', pos: 1, poison: 0, ask: bot.hear(s, null, all) }, all); return r && r.kind === 'who' ? r.who.map(p => p.id).sort().join('') + ' ' + (r.place.you ? '自己' : r.place.as || r.place.ids.join()) : null; };
  for (const [w, list] of Object.entries({
    'ad human': '誰是人類|有誰是人類嗎|誰可以相信|你相信誰|我不知道誰是人類', 'ad zombie': '誰是喪屍？|你覺得誰最可疑|你懷疑誰|誰不是人類|誰是喪屍王|大家覺得誰是喪屍', 'a human': '星野你覺得誰是人類|星野 誰是好人', 'a zombie': '星野，你覺得誰是喪屍',
    'a d': '小楓是人類嗎|星野，小楓是人類嗎|星野(AI)，小楓(AI)是不是喪屍？|星野你覺得小楓是喪屍嗎|小楓可疑嗎|小楓的身分是什麼|為什麼說小楓是喪屍|小楓是人類還是喪屍|星野，小楓是什麼身分?|請問星野，小楓是什麼好人還是壞人?|請問星野，小楓是好人還是壞人？|星野，小楓什麼身分|星野，小楓是好是壞|星野，你查驗過小楓了嗎|星野你看過小楓的身分嗎|星野小楓是什麼身分', 'ad h': '小明是人類嗎', 'a 自己': '星野你是人類嗎|你是喪屍嗎', 'a b': '星野你相信我嗎|星野你為什麼懷疑我', 'ad b': '你覺得我是人類嗎',
  })) for (const s of list.split('|')) { assert.equal(q(s), w, s); assert.deepEqual((bot.hear(s, null, all) || { claims: [] }).claims, [], s + ' 不是在指控'); }
  for (const s of ['我知道誰是喪屍', '我是人類', '小楓是喪屍', '我還是覺得小楓是喪屍', '誰說我是喪屍', '星野，他是人類嗎', '有人看到喪屍嗎', '誰要一起打喪屍', '小楓是醫師嗎', '星野，相信我', '誰被喪屍咬了', '小明你覺得誰是喪屍', '小楓用過急救箱，他是人類', '我查過小楓，是好人', '星野，小楓是什麼職業', '星野，你要查驗小楓嗎']) assert.equal(q(s), null, s);
});
test('回答誰是人類：說出誰用過什麼；瘋狂模式過幾輪只說「那時是人類」；不確定就說不確定', () => {
  const say = (g, s) => { const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b'), vs), t = bot.reply(g.view('a'), 'b', q.kind, q.place); g.speak('a', t); return t.text.replace('回覆B，', ''); };
  const heal = () => { const g = five([]); g.turnIdx = 4; g.P.e.hp = 4; g.give('e', 'medkit'); g.act('e', { type: 'use', card: 900 }); return g; };
  let g = five([]); assert.equal(say(g, '誰是人類'), '我還不確定誰是人類'); assert.equal(say(g, 'C是人類嗎'), '我沒有查驗過C，還不確定他是不是人類。他還沒有用過牌或能力'); assert.equal(say(g, 'A你是人類嗎'), '我是人類');
  g = heal(); assert.equal(say(g, '誰是人類'), 'E第 4 輪用過急救箱，是人類'); assert.equal(say(g, '誰是喪屍'), '還沒證明自己是人類的有你、C、D'); g.round = 9; assert.equal(say(g, 'E是人類嗎'), 'E第 4 輪用過急救箱，那時是人類'); assert.ok(!g.claims.a, '大家都看得到的事，不算自己的證詞');
  g = five(['b', 'd', 'e']); assert.match(say(g, '誰是人類'), /^[DE]第 4 輪用過牌或能力，是人類；[DE]第 4 輪用過牌或能力，是人類；我比較懷疑C$/); assert.equal(g.claims.a.c.as, 'zombie'); assert.equal(say(g, '誰是喪屍'), '我猜C是喪屍，他還沒有用過牌或能力');
  g = five([]); g.P.a.know = { c: 'zombie' }; assert.equal(say(g, 'C是人類嗎'), 'C想把病毒傳給我，是喪屍'); g = five([]); g.P.c.revealed = true; assert.match(say(g, '誰是喪屍'), /^C已經現身/); g.P.b.zombie = g.P.b.revealed = true; assert.equal(say(g, '誰是人類'), '你是喪屍，我不告訴你'); g.P.a.revealed = g.P.a.zombie = true; assert.equal(say(g, 'A你是人類嗎'), '我就是喪屍');
});
test('指名問身分：查驗過就說看到的結果，只是猜的就說沒有查驗過', () => {
  const say = (g, s) => { const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b'), vs), t = bot.reply(g.view('a'), 'b', q.kind, q.place); g.speak('a', t); return t.text.replace('回覆B，', ''); };
  const peek = (g, zombie, round = 4) => g.logs.push({ to: 'a', text: '', round, peek: { id: 'c', name: 'C', round, zombie } });
  for (const s of ['A，C是什麼身分?', '請問A，C是什麼好人還是壞人?', 'A，你查驗過C嗎']) {
    let g = five(['b', 'd', 'e']); assert.equal(say(g, s), '我沒有查驗過C，但我懷疑他是喪屍。他還沒有用過牌或能力'); assert.equal(g.claims.a.c.as, 'zombie');
    g = five([]); peek(g, false); assert.equal(say(g, s), '我第 4 輪看過C的身分，是人類'); assert.equal(g.claims.a.c.as, 'human');
    g = five([]); peek(g, true); g.P.a.know = { c: 'zombie' }; assert.equal(say(g, s), '我看過C的身分，是喪屍');
    g = five(['c']); assert.equal(say(g, s), 'C第 4 輪用過牌或能力，是人類', '沒查驗過，但大家都看得到');
    g = five(['c']); peek(g, false, 3); assert.equal(say(g, s), '我第 3 輪看過C的身分，是人類，他第 4 輪用過牌或能力，是人類');
  }
});
test('只有 1 張的牌好幾個人要：條件差不多就先給近的並說出來，別人就不再找他要；說好了不改，2 輪都沒拿到才重新決定', () => {
  // a 有 1 條繩索，b、d 都缺；b 離 5 步、d 離得比較遠
  const mk = (f = () => {}) => { const g = setup(4, 6); g.P.b.pos = M.at(2, 5, 4); g.P.d.pos = M.at(2, 11, 8); g.proof = { a: 4, b: 4, d: 4 }; g.give('a', 'rope'); g.speak('b', { want: ['rope'] }); g.speak('d', { want: ['rope'] }); f(g); return g; }, say = g => { g.turnNo++; const t = bot.talk(g.view('a')); if (t) g.speak('a', t); return t ? t.text : ''; };
  let g = mk(); assert.match(say(g), /^B，我有你要的繩索，你比D近，等等拿給你/); assert.equal(g.asks.a.keep.id, 'b'); assert.equal(say(g), '', '說 1 次就好');
  assert.match(bot.reply(g.view('a'), 'd').text, /^回覆D，繩索我只有 1 張，先答應給B了/); assert.match(bot.reply(g.view('a'), 'd', 'come').text, /繩索我只有 1 張，先答應給B了/);
  // 走得比較近也不改；2 輪後才重新決定
  g.P.d.pos = M.at(2, 2, 3); g.P.b.pos = M.at(4, 11, 0); g.turnNo += 4; assert.equal(say(g), ''); assert.equal(g.asks.a.keep.id, 'b'); g.turnNo += 5; assert.match(say(g), /^D，我有你要的繩索，你比B近，等等拿給你/); assert.equal(g.asks.a.keep.id, 'd');
  // 他拿到了就輪到另一個人
  g = mk(); say(g); g.speak('b', { want: [] }); assert.match(say(g), /^D，我有你要的繩索，等等拿給你/); assert.equal(g.asks.a.keep, null);
  // 先答應過的人、可疑的人、有 2 張
  g = mk(g => { g.asks.b = undefined; }); assert.match(say(g), /^D，/); g.speak('b', { want: ['rope'] }); assert.equal(say(g), '繩索我只有 1 張，先給D'); assert.equal(g.asks.a.keep.id, 'd');
  g = mk(g => { delete g.proof.b; g.speak('d', { want: ['rope'], }); g.claims.d = { b: { as: 'zombie', seen: true, no: 1 } }; }); assert.match(say(g), /^D，我有你要的繩索，等等拿給你/, '近的人很可疑，不說比較近');
  g = mk(g => g.give('a', 'rope')); assert.match(say(g), /拿給你/); assert.ok(!g.asks.a.keep, '有 2 張不用挑');
});
test('聽懂「我的地圖是3號」「我的地圖給小葵了」：記住幾號、牌到了誰手上；缺的人改去找他', () => {
  const all = [...CREW, { id: 'h', name: '小明', pos: 3, ask: null }], old = { want: ['rope'], have: ['map1', 'map3', 'gloves'], hold: [], called: null }, h = (s, o = old) => { const r = bot.hear(s, o, all); return r && r.want.join() + '|' + r.have.join(); };
  for (const s of ['我的地圖是3號', '我的地圖殘頁是三號', '星野，我的地圖是 3 號', '星野我的地圖是3號', '我手上的地圖是3號', '我的是3號地圖', '地圖3號在我這裡']) assert.equal(h(s, null), '|map3', s);
  assert.equal(h('我的地圖是3號，還有1號', null), '|map3,map1'); assert.equal(h('我的地圖是3號，我缺1號', null), 'map1|map3'); assert.equal(h('我缺的地圖是3號', null), 'map3|'); assert.equal(h('你的地圖是3號嗎', null), 'map3|', '問別人有沒有就是缺'); assert.equal(h('我的地圖不是3號'), 'rope|map1,gloves'); assert.equal(h('我的地圖不是3號是2號'), 'rope|map1,gloves,map2');
  for (const s of ['小楓的地圖是3號', '我覺得小楓的地圖是3號', '你的地圖是幾號']) assert.ok(!/map/.test(h(s, null)), s);
  const gave = (s, o = old) => { const r = bot.hear(s, o, all); return r && r.gave ? [r.gave.to, r.gave.ks.join(), r.have.join()].join('|') : null; };
  for (const [s, w] of [['星野，我的地圖給小楓了', 'd|map1,map3|gloves'], ['我的3號地圖給小楓了', 'd|map3|map1,gloves'], ['星野，我把手套交給小楓(AI)了', 'd|gloves|map1,map3'], ['我已經把手套拿給小明', 'h|gloves|map1,map3'], ['我給小楓手套了', 'd|gloves|map1,map3'], ['我的手套被小楓拿走了', 'd|gloves|map1,map3'], ['手套跟小楓換了', 'd|gloves|map1,map3'], ['星野，我的手套給你了', '|gloves|map1,map3'], ['我的手套給別人了', '|gloves|map1,map3'], ['我的手套給出去了', '|gloves|map1,map3'], ['我把多的手套給他了', '|gloves|map1,map3']]) assert.equal(gave(s), w, s);
  for (const s of ['我想把手套給小楓', '我沒有把手套給小楓', '小楓把手套給星野了', '我的手套給小楓了嗎', '我的手套要給小楓', '我的手套可以給你', '我給小楓看過手套了', '我給小楓補血了']) { assert.equal(gave(s), null, s); assert.match(h(s) || h('我缺繩索'), /^rope\|.*gloves/, s); }
  // a 缺地圖；b 是真人，把地圖給了 d
  const mk = (say, dAsk) => { const g = setup(3, 4); g.P.b.pos = M.at(2, 3, 2); g.P.d.pos = M.at(2, 10, 2); g.proof = { a: 3, b: 3, d: 3 }; g.give('a', 'map1', 'gloves'); if (dAsk) g.speak('d', dAsk); for (const s of say) { const vs = g.view('b').players; g.speak('b', bot.hear(s, g.asks.b, vs.filter(p => p.id !== 'b'), g.asks)); } return g; };
  const ask = (g, s, who = ['a', 'd']) => { const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => who.includes(p.id)), vs.find(p => p.id === 'b'), vs); return [q && q.kind, q && q.who.map(p => p.id).join(), q && q.who.length ? bot.reply(g.view(q.who[0].id), 'b', q.kind, q.place) : null]; };
  let g = mk(['我的地圖是3號']); let [k, w, t] = ask(g, '我的地圖是3號', ['a']); assert.equal(k, 'swap'); assert.match(t.text, /^回覆B，我缺地圖殘頁 3，可以用手套跟你換/); g.speak('a', t); assert.equal(g.asks.a.meet.id, 'b');
  const s = 'A，我的地圖給D了', v = g.view('b').players; g.speak('b', bot.hear(s, g.asks.b, v.filter(p => p.id !== 'b'), g.asks)); assert.deepEqual(g.asks.d.have, ['map3']); [k, w, t] = ask(g, s); assert.deepEqual([k, w], ['gave', 'a']); assert.equal(t.text, '回覆B，好，我知道了，地圖殘頁 3 在D那裡，先不用碰面了，我去找他換'); g.speak('a', t); assert.equal(g.asks.a.meet, null); assert.equal(g.asks.a.deal, null);
  { const h0 = g.P.a.pos, D = M.distances([g.P.d.pos]); g.P.a.pos = M.at(2, 1, 2); const did = play(g); assert.ok(g.pending ? did.some(x => x.target === 'd') : D.get(g.P.a.pos) < D.get(M.at(2, 1, 2)), '往 D 走 ' + JSON.stringify(did)); g.P.a.pos = h0; }
  // 沒說過幾號就問；回答後才去找
  g = mk([s]); t = ask(g, s)[2]; assert.equal(t.text, '回覆B，好，我知道了，地圖殘頁在D那裡。是幾號？'); g.speak('a', t); const v2 = g.view('b').players; g.speak('b', bot.hear('3號', g.asks.b, v2.filter(p => p.id !== 'b'), g.asks)); assert.deepEqual([g.asks.b.have, g.asks.d.have], [[], ['map3']]); [k, w, t] = ask(g, '3號'); assert.equal(w, 'a'); assert.match(t.text, /地圖殘頁 3 在D那裡，我去找他換$/);
  // 拿到的人自己也要；拿到的人回答；其實沒拿到
  g = mk(['我的地圖是3號', s], { want: ['map3'] }); assert.deepEqual(g.asks.d.have, []); assert.match(ask(g, s)[2].text, /他也要用，我再找別的$/);
  g = mk(['我的地圖是3號', '我的地圖給A了']); assert.equal(ask(g, '我的地圖給A了')[2].text, '回覆B，我沒有拿到你的地圖殘頁 3'); g.give('a', 'map3'); assert.equal(ask(g, '我的地圖給A了')[2].text, '回覆B，對，地圖殘頁 3 在我這裡，我自己要用');
  g = mk(['A，我的地圖給你了']); g.give('a', 'gloves'); assert.match(ask(g, 'A，我的地圖給你了')[2].text, /^回覆B，對，地圖殘頁 1 在我這裡/);
});
test('躲著的喪屍回答誰是人類：不承認自己、不說出隊友，說過的不改口，用過牌的人照實說', () => {
  const say = (g, s) => { const vs = g.view('b').players, q = bot.asked(s, vs.filter(p => p.id === 'a'), vs.find(p => p.id === 'b'), vs), t = bot.reply(g.view('a'), 'b', q.kind, q.place); g.speak('a', t); return t.text; };
  for (let i = 0; i < 30; i++) {
    const g = five(['e']); Object.assign(g.P.a, { zombie: true, know: { c: 'king' } }); assert.match(say(g, 'A你是喪屍嗎'), /我是人類/); assert.match(say(g, 'C是喪屍嗎'), /我覺得C是人類/); assert.match(say(g, 'E是喪屍嗎'), /E第 4 輪用過牌或能力，是人類/);
    const w = say(g, '誰是喪屍'); assert.ok(!/C/.test(w), w); const d = g.claims.a.d; if (d) { assert.equal(d.as, 'zombie'); assert.match(say(g, 'D是人類嗎'), /我沒有查驗過D，但我懷疑他是喪屍/); }
  }
});
test('完成任務但往出口的路上有好幾隻喪屍：改跟別的完成任務的人一起逃，也不拒絕邀請；路上安全、沒人可跟或對方可疑就照原來的走', () => {
  // a 在大廳，要經過書房去停機坪；c、d 是喪屍，站在書房；b 也完成任務，在車庫出口旁
  const mk = (f = () => {}) => { const g = setup(8, 1); for (const [k, c] of [['c', 1], ['d', 3]]) Object.assign(g.P[k], { zombie: true, revealed: true, pos: M.at(1, c, 1) }); Object.assign(g.P.b, { mission: 3, pos: M.at(3, 6, 5) }); g.proof = { a: 8, b: 8 }; g.give('a', 'rope', 'hook'); g.give('b', 'silver'); g.speak('b', { rally: { at: 'garage', by: 8 } }); f(g); return g; };
  let g = mk(), t = bot.talk(g.view('a')); assert.equal(t.text, '我的任務完成了，但去停機坪出口的路上有 2 隻喪屍。B，我跟你去車庫出口'); assert.deepEqual([t.join, t.rally], ['b', null]);
  g.speak('a', t); const far = c => M.distances(M.exits.garage.cells).get(c), was = far(g.P.a.pos); play(g); assert.ok(far(g.P.a.pos) <= was - 5, '往車庫走'); assert.match(bot.reply(g.view('a'), 'b', 'rally', 'garage').text, /我跟你去車庫出口/);
  assert.equal(bot.answer({ ...g.view('a'), pending: { kind: 'invite', data: { by: 'b', from: 'B', all: ['a'] } } }).agree, true);
  // 已經號召過：先說不去了
  g = mk(g => g.speak('a', { rally: { at: 'heli', by: 9 } })); g.turnNo++; assert.equal(bot.talk(g.view('a')).text, '去停機坪出口的路上有 2 隻喪屍，我不去了。B，我跟你去車庫出口');
  // 照原來的走
  for (const f of [g => { g.P.c.pos = M.at(4, 11, 8); g.P.d.pos = M.at(4, 10, 8); }, g => { g.asks = {}; }, g => { delete g.proof.b; g.speak('a', { claims: [{ id: 'b', as: 'zombie' }] }); g.turnNo++; }]) { const h = mk(f), u = bot.talk(h.view('a')); assert.match(u.text, /大家跟我去停機坪出口，一起逃出/); assert.equal(u.join, null); }
});
test('號召過大家的電腦把多的牌換掉後：沒有新的事要說，只更新記的事', () => {
  const g = ready(6, ['silver', 'gloves']); g.speak('a', bot.talk(g.view('a'))); assert.deepEqual(g.asks.a.have, ['gloves']);
  g.P.a.hand = g.P.a.hand.filter(c => c.k !== 'gloves'); g.turnNo++; const t = bot.talk(g.view('a')); assert.equal(t.text, ''); assert.deepEqual([t.have, t.rally.at], [[], 'garage']); g.speak('a', t); g.turnNo++; assert.equal(bot.talk(g.view('a')), null, '下一回合也不說');
});
test('聽懂真人說的「星野，一起走」「星野帶我走」「星野讓我上車」「星野等等我」：能逃出就答應並在出口等他，不能就說原因；別的話不會聽錯', () => {
  const LINES = ['A，一起走', 'A帶我走', 'A讓我上車', 'A等等我'];
  const mk = (round = 8, f = () => {}, hand = ['silver']) => { const g = ready(round, hand); g.asks = {}; g.proof = { b: round }; g.P.b.pos = M.at(2, 5, 4); f(g); return g; };
  const ask = (g, t) => { const bots = g.players.filter(p => p.id !== 'b'), h = bot.hear(t, g.asks.b, bots, g.asks, false, { round: g.round, pos: g.P.b.pos, roped: [] }); if (h) g.speak('b', { ...h, turn: -1 }); const all = g.view('b').players; return bot.asked(t, all.filter(p => p.id !== 'b' && !p.out), all.find(p => p.id === 'b'), all); };
  const say = (g, t) => { const q = ask(g, t); if (!q) return null; assert.equal(q.kind, 'take', t); const r = bot.reply(g.view(q.who[0].id), 'b', q.kind, q.place); if (r.follow) g.follow('b', r.follow); return r.text; };
  for (const t of LINES) for (const called of [false, true]) { const g = mk(8, g => called && g.speak('a', { rally: { at: 'garage', by: 8 } })); assert.match(say(g, t), /^回覆B，好，快到車庫出口，.*你大約 \d 回合到$/, t); assert.equal(g.asks.b.join, 'a', '知道他會來'); }
  assert.match(say(mk(), 'A等等我'), /我會盡量等你/); assert.match(say(mk(4), 'A帶我走'), /第 5 輪起一起逃出$/); assert.match(say(mk(8, g => { g.P.a.hp = 3; }), 'A等等我'), /我只剩 3 滴血，不能等太久/);
  // 不能帶他走
  assert.deepEqual(LINES.map(t => say(mk(8, () => {}, []), t)), ['我還不能逃出，你要去哪個出口？', '我還不能逃出，沒辦法帶你走', '我還不能逃出，沒辦法帶你走', '我還不能逃出，不會先走'].map(x => '回覆B，' + x));
  assert.match(say(mk(8, g => { g.proof = {}; g.speak('a', { claims: [{ id: 'b', as: 'zombie' }] }); }), 'A帶我走'), /我還不確定你是不是人類，不能帶你走/); assert.match(say(mk(8, g => { g.P.a.know.b = 'zombie'; }), 'A帶我走'), /你是喪屍，我不帶你走/);
  assert.match(say(mk(14, g => { g.P.b.pos = M.at(0, 11, 0); g.P.c.pos = M.at(4, 11, 8); }), 'A帶我走'), /你離車庫出口太遠了，我可能等不到你/);
  // 答應後真的會等：站在出口上，B 還差幾步就先不走；到了就邀請他
  { const g = mk(8, g => { g.P.a.pos = M.exits.garage.cells[0]; g.P.b.pos = M.at(3, 3, 3); g.speak('a', { rally: { at: 'garage', by: 8 } }); }); say(g, 'A等等我'); assert.equal(bot.decide(g.view('a')).type, 'end'); g.P.b.pos = M.at(3, 6, 6); assert.deepEqual(bot.decide(g.view('a')), { type: 'mission', invite: ['b'] }); }
  // 沒叫名字：問所有人；已經說過要跟誰就問他。自己在號召時說「一起走」是邀對方
  assert.equal(ask(mk(), '帶我走').all, true); { const g = mk(8, g => { g.speak('a', { rally: { at: 'garage', by: 8 } }); g.speak('b', { join: 'a' }); }); assert.deepEqual(ask(g, '等等我').who.map(p => p.id), ['a']); }
  { const g = mk(8, g => g.speak('b', { rally: { at: 'heli', by: 9 } })), q = ask(g, 'A，一起走'); assert.deepEqual([q.kind, q.place, g.asks.b.rally.at], ['rally', 'heli', 'heli']); }
  for (const t of ['A不要等我', '他說要帶我走', 'A，等我拿到繩索再換', 'A，一起去打喪屍', 'A，一起去停機坪', 'A讓我走', 'A帶我去廚房', 'A你先走']) assert.notEqual((ask(mk(), t) || {}).kind, 'take', t);
});
test('去拿別人多的東西前，會看值不值得走那麼遠：武器 12 步、槍 18 步，任務物品再遠都去', () => {
  // A 在 1 樓說有多的東西，B 在別的地方缺
  const mk = (k, from, f = () => {}) => { const g = pals(6); g.P.a.pos = M.at(1, 5, 4); g.P.b.pos = from; g.P.b.mission = 1; f(g); g.speak('a', { have: [k] }); g.turnIdx = g.players.findIndex(p => p.id === 'b'); g.turnNo++; return (bot.talk(g.view('b')) || { text: '' }).text; };
  const D = M.distances([M.at(1, 5, 4)]), at = n => M.cells.findIndex((c, i) => D.get(i) === n), top = Math.max(...D.values());
  assert.ok(top > 19); assert.match(mk('knife', at(8)), /A，我需要你多的刀子，等等找你換/); assert.doesNotMatch(mk('knife', at(16)), /需要你多的/, '為了刀子太遠');
  assert.match(mk('pistol', at(16)), /A，我需要你多的手槍/); assert.doesNotMatch(mk('pistol', at(top)), /需要你多的/); assert.match(mk('hook', at(top)), /A，我需要你多的安全扣/, '任務物品再遠都去');
});
test('打喪屍前會衡量自己的危險：沒有保命的東西就不去，有人一起、有毫髮無傷或格擋才去；打完退到撕咬不到的地方', () => {
  const mk = (f = () => {}, ...ks) => { const g = pals(); g.P.c.pos = M.at(2, 9, 6); g.P.a.role = 'locksmith'; g.give('a', ...ks); f(g); return g; };
  const fight = g => { const vs = g.view('b').players; return bot.reply(g.view('a'), 'b', 'fight', null).text.replace('回覆B，', ''); };
  assert.match(fight(mk(undefined, 'web')), /^好，我去/, '滿血又有人一起'); const hurt = g => { g.P.a.hp = 4; };
  assert.equal(fight(mk(hurt, 'pistol')), '抱歉，我只剩 4 滴血，過去會有危險'); assert.match(fight(mk(hurt, 'pistol', 'shield')), /^好，我去/, '有毫髮無傷'); assert.match(fight(mk(g => { hurt(g); g.P.a.role = 'guard'; g.P.a.hUses = 1; }, 'pistol')), /^好，我去/, '有格擋');
  const king = g => { g.round = 6; g.P.c.king = true; g.P.a.hp = 6; g.P.b.revealed = false; }; assert.equal(fight(mk(king, 'web')), '抱歉，我沒有能保命的東西，打喪屍王太危險了');
  // 別的電腦號召：不去也說一聲抱歉和原因，只說 1 次；沒有武器的人和躲著的喪屍說的一樣
  const call = (f, ...ks) => { const g = mk(undefined, 'pistol'); g.speak('a', { fight: { id: 'c', lead: true } }); g.P.b.role = 'locksmith'; g.P.b.pos = M.at(2, 6, 4); g.give('b', ...ks); f && f(g); g.turnIdx = g.players.findIndex(p => p.id === 'b'); g.turnNo++; return g; };
  let g = call(g => { g.P.b.hp = 4; }, 'web'), t = bot.talk(g.view('b')); assert.match(t.text, /A，抱歉，我只剩 4 滴血，過去會有危險/); assert.equal(t.fight.no, true); g.speak('b', t); g.turnNo++; assert.doesNotMatch((bot.talk(g.view('b')) || { text: '' }).text, /抱歉/, '只說 1 次');
  for (const f of [undefined, g => { g.P.b.zombie = true; }]) assert.match(bot.talk(call(f).view('b')).text, /A，抱歉，我沒有能打喪屍的武器/); assert.match(bot.talk(call(undefined, 'web').view('b')).text, /A，我跟你一起去打C/);
  // 打完就退開
  g = mk(g => { g.P.a.pos = M.at(2, 9, 4); g.P.c.hp = 9; g.rng = () => 0.5; }, 'pistol'); const v0 = bot.decide(g.view('a')); assert.equal(v0.type, 'attack'); g.act('a', v0); assert.equal(g.P.c.out, false);
  const d = () => M.distances([g.P.c.pos]).get(g.P.a.pos), was = d(), mv = bot.decide(g.view('a')); assert.equal(mv.type, 'move'); g.act('a', mv); assert.ok(d() > 6 || d() > was + 2, `${was} → ${d()}`);
});
test('任務 5：第 6 輪起去大門集合，照實說第 8 輪起才能逃出；還不能逃就讓開出口，第 8 輪走到大門就逃出', () => {
  const mk = round => { const g = setup(round, 5); Object.assign(g.P.c, { revealed: false, pos: M.at(0, 11, 0) }); g.P.a.pos = M.at(2, 5, 4); return g; }, far = g => M.distances(M.exits.gate.cells).get(g.P.a.pos);
  let g = mk(5), t = bot.talk(g.view('a')); assert.ok(!(t && t.rally), '第 5 輪還不號召');
  g = mk(6); t = bot.talk(g.view('a')); assert.match(t.text, /第 8 輪起我就能逃出，大家到大門集合，一起逃出/); assert.ok(!/我的任務完成了/.test(t.text)); assert.deepEqual([t.rally.at, t.rally.by], ['gate', 8]);
  g.speak('a', t); const was = far(g); play(g); assert.ok(far(g) < was && !g.P.a.escaped, '往大門走，還不能逃');
  g = mk(6); g.P.a.pos = M.exits.gate.cells[0]; assert.match(bot.reply(g.view('a'), 'b', 'clear', { exit: 'gate' }).text, /讓開/); g.round = 7; assert.match(bot.reply(g.view('a'), 'b', 'clear', { exit: 'gate' }).text, /第 8 輪輪到我就走/);
  g = mk(8); g.P.b.out = g.P.d.out = true; g.P.a.pos = M.exits.gate.cells[0]; assert.equal(bot.decide(g.view('a')).type, 'mission');
});
test('號召過大家的電腦決定不等、自己先逃出：說原因並道歉，1 個回合說 1 次，說完就逃出', () => {
  const mk = (round, f = () => {}) => { const g = ready(round); g.P.a.pos = M.exits.garage.cells[0]; g.P.b.pos = M.at(3, 2, 3); g.P.d.pos = M.at(0, 0, 0); g.speak('a', { rally: { at: 'garage', by: 8 } }); g.speak('b', { join: 'a' }); g.proof.b = round; f(g); g.turnNo++; return g; };
  const say = (...x) => (bot.talk(mk(...x).view('a')) || { text: '' }).text, sorry = /，我只能先逃走了，抱歉$/;
  for (const [why, round, f] of [
    [/^喪屍C快追上來了，/, 8, g => Object.assign(g.P.c, { revealed: true, pos: M.at(3, 5, 4) })], [/^我已經等很久了，/, 10], [/^B離我還很遠，/, 8, g => { g.P.b.pos = M.at(0, 11, 8); }], [/^沒有人說要跟我走，/, 9, g => g.speak('b', {})],
    [/^我只剩 3 滴血，/, 8, g => { g.P.a.hp = 3; }], [/^我被感染了，不能再等，/, 8, g => { g.P.a.poison = { by: 'c' }; }], [/^已經第 13 輪，時間不多了，/, 13], [/^D在等我讓出出口，/, 8, g => g.speak('a', { rally: { at: 'garage', by: 8 }, clear: { id: 'd', at: 'garage', cell: 0 } })],
    [/^現在不走可能就沒機會了，/, 9, g => { g.speak('a', { rally: { at: 'garage', by: 8, since: g.turnNo } }); g.speak('b', {}); }],
  ]) { const s = say(round, f); assert.match(s, sorry); assert.match(s, why); }
  assert.doesNotMatch(say(8), /抱歉/, '還在等人'); assert.doesNotMatch(say(8, g => { g.P.b.pos = M.at(3, 6, 6); }), /抱歉/, '帶人一起走'); { const g = mk(10, g => { g.asks.a = undefined; g.P.b.pos = M.at(0, 11, 8); }), t = bot.talk(g.view('a')); assert.match(t.text, /^我的任務完成了，但.+，我只能先逃走了，抱歉$/, '剛完成就要走，不先號召'); g.speak('a', t); assert.equal(bot.talk(g.view('a')), null); } assert.equal(say(10, g => { for (const k of 'bd') g.P[k].out = true; g.P.c.revealed = true; }), '', '只剩自己就不說'); assert.doesNotMatch(say(10, g => { g.P.a.pos = M.at(3, 2, 3); }), /抱歉/, '還沒走到出口');
  { const g = mk(10); g.act('a', { type: 'mission' }); g.piles.clear(); const v = g.view('b'); assert.ok(g.P.a.escaped); assert.doesNotMatch((bot.talk({ ...v, me: { ...v.me, legal: v.me.legal || {} } }) || { text: '' }).text, /我跟你去/, '號召的人走了，就不再說要跟他去'); assert.match(bot.reply(v, 'd', 'goal', 'garage').text, /我還沒有要去車庫出口/, '也不再往那裡去'); }
  const g = mk(10), t = bot.talk(g.view('a')); g.speak('a', t); assert.equal(bot.talk(g.view('a')), null, '說 1 次就好'); assert.deepEqual(bot.decide(g.view('a')), { type: 'mission' });
  const h = mk(10); Object.assign(h.P.a, { moved: true, steps: 3 }); assert.match(bot.talk(h.view('a')).text, sorry, '這回合剛走到出口也會說');
  const k = mk(10, g => { g.P.a.know = { d: 'zombie' }; }), u = bot.talk(k.view('a')); assert.match(u.text, /D想把病毒傳給我，是喪屍，大家小心。/); assert.match(u.text, sorry); assert.deepEqual(u.claims, [{ id: 'd', as: 'zombie' }]);
});
test('換到缺的東西就說不缺了；正要拿來的電腦說一聲並取消碰面，還有別的可以換就照去', () => {
  // a 缺繩索和 more，b 和 a 換，c 也有繩索、已經約好要去找 a
  const mk = (more = [], hand = ['rope', 'knife']) => { const g = setup(4, 1); Object.assign(g.P.c, { revealed: false, zombie: false, king: false, mission: 8 }); Object.assign(g.P.d, { revealed: true, zombie: true, king: true, mission: 2 }); g.proof = { a: 4, b: 4, c: 4 }; g.P.b.pos = M.at(2, 3, 2); g.P.c.pos = M.at(2, 11, 3); g.give('a', 'hook', 'knife'); g.give('b', 'rope'); g.give('c', ...hand); g.speak('a', { want: ['rope', ...more] }); g.speak('c', bot.reply(g.view('c'), 'a', 'come')); assert.equal(g.asks.c.meet.id, 'a'); return g; };
  const swap = g => { const [r] = g.P.b.hand.splice(0, 1); g.P.a.hand.push(r); g.P.a.got = { ks: ['rope'], turn: g.turnNo }; };
  let g = mk(); assert.equal(bot.settled(g.view('a')), null, '還沒換到'); swap(g); const t = bot.settled(g.view('a')); assert.equal(t.text, '我換到繩索了，不缺了'); g.speak('a', t); assert.deepEqual(g.asks.a.want, []); assert.equal(bot.settled(g.view('a')), null, '說 1 次就好');
  const c = bot.calloff(g.view('c'), 'a', t.ks); assert.equal(c.text, '回覆A，好，繩索我先留著，先不去找你了'); g.speak('c', c); assert.equal(g.asks.c.meet, null); assert.equal(bot.calloff(g.view('b'), 'a', t.ks), null, '沒有要拿來的人不說話');
  g = mk(); g.speak('b', { have: ['rope'], to: 'a' }); swap(g); assert.equal(bot.calloff(g.view('b'), 'a', ['rope']), null, '剛給他的人不用再說'); g.speak('b', { meet: { id: 'a', at: null } }); g.P.b.got = { ks: [], turn: g.turnNo }; const b0 = bot.calloff(g.view('b'), 'a', ['rope']); assert.deepEqual([b0.text, b0.meet], ['', null], '約定取消，但不說話');
  g = mk([], ['rope', 'knife']); g.speak('c', { have: ['rope'], to: 'a', meet: null }); swap(g); assert.equal(bot.calloff(g.view('c'), 'a', ['rope']).text, '回覆A，好，繩索我先留著', '只說過等等拿給你');
  g = mk(); g.speak('c', { meet: { id: 'a', at: g.P.c.pos } }); swap(g); g.speak('a', bot.settled(g.view('a'))); assert.equal(bot.calloff(g.view('c'), 'a', ['rope']).text, '回覆A，好，繩索我先留著，先不用碰面了');
  g = mk(['gloves'], ['rope', 'gloves', 'gloves']); swap(g); g.P.a.mission = 3; g.speak('a', { want: ['gloves'] }); const k = bot.calloff(g.view('c'), 'a', ['rope']); assert.equal(k.text, '回覆A，好，繩索我先留著'); g.speak('c', k); assert.equal(g.asks.c.meet.id, 'a', '還有他要的手套，照樣去');
  // 自己正要去找的人也取消
  g = mk(); g.speak('b', { have: ['rope'] }); g.speak('a', { want: ['rope'], meet: { id: 'b', at: null } }); swap(g); g.speak('b', {}); const m = bot.settled(g.view('a')); assert.equal(m.text, '我換到繩索了，不缺了。B，先不用碰面了'); g.speak('a', m); assert.equal(g.asks.a.meet, null);
  // 自己找到的：有人正要拿來才說
  g = mk(); g.give('a', 'rope'); assert.equal(bot.settled(g.view('a')).text, '我拿到繩索了，不缺了'); g.turnNo += 9; assert.equal(bot.settled(g.view('a')), null, '約定早就過期'); g.turnNo -= 9; g.speak('c', { meet: null }); assert.equal(bot.settled(g.view('a')), null); g.P.a.revealed = true; swap(g); assert.equal(bot.settled(g.view('a')), null);
});
test('真的交易完：換到的牌只有自己知道', () => {
  const g = setup(4, 1); g.give('a', 'hook', 'trap'); g.give('b', 'rope'); g.speak('a', { want: ['rope'] }); barter(g, 'rope'); assert.ok(g.P.a.hand.some(c => c.k === 'rope')); assert.deepEqual(g.view('a').me.got.ks, ['rope']); assert.ok(!JSON.stringify(g.view('b').players).includes('"got"')); assert.match(bot.settled(g.view('a')).text, /^我換到繩索了，不缺了/);
});
test('聽懂真人說「我換到繩索了」：是拿到了，不是想換；別人拿到、還沒拿到不算', () => {
  const ps = [{ ...CREW[0], ask: { want: [], have: ['rope'], hold: [], to: 'b' } }, { ...CREW[1], ask: { want: [], have: [], hold: [], meet: { id: 'b', at: null } } }], q = s => { const r = bot.asked(s, ps, { id: 'b', name: '甲', pos: 1, ask: bot.hear(s, O('rope', 'gloves'), ps) }); return r && r.kind + ' ' + r.who.map(p => p.id).join('') + ' ' + r.place.cards; };
  for (const s of ['我換到繩索了', '我拿到繩索了', '我找到繩索了', '我跟阿樹換到繩索了', '我用手套換到繩索了', '我不缺繩索了']) { assert.equal(got(s, O('rope')), '', s); assert.equal(q(s), 'drop ad rope', s); } assert.equal(q('我有繩索了'), 'drop ad rope'); assert.equal(q('星野，我換到繩索了'), 'drop a rope');
  for (const s of ['我還沒拿到繩索', '我想換到繩索', '我沒換到繩索']) { assert.equal(got(s), '缺rope', s); assert.equal(q(s), null, s); } for (const s of ['他拿到繩索了', '小楓拿到繩索了', '你拿到繩索了嗎', '誰拿到繩索了']) { assert.equal(got(s, O('rope')), null, s); assert.equal(q(s), null, s); }
});
test('任務 9：不說身上有哪些任務物品，同種有 2 張以上或已有 3 種以上才說', () => {
  const g = setup(3, 9), say = () => { g.P.a.moved = g.P.a.acted = false; g.turnNo += 4; const x = bot.talk(g.view('a')); if (x) g.speak('a', x); return x && x.text; }, no = (s, m) => assert.ok(!/繩索|安全扣|手套|鐵鎚/.test(s || ''), m + '：' + s);
  g.give('a', 'pistol', 'rope'); const s1 = say(); assert.match(s1, /我在找任務物品，哪一種都可以/); no(s1, '第 1 次說'); assert.deepEqual(g.asks.a.hold, []);
  g.give('a', 'gloves'); assert.ok(!say(), '多拿 1 種也不說，別人才不會發現'); assert.ok(!g.asks.a.want.includes('gloves'), '自己記得不缺了');
  // 別人問、說要給、說給過了：都不說自己有
  g.speak('b', { want: ['rope', 'gloves'], turn: -1 });
  const ask = (...x) => bot.reply(g.view('a'), 'b', ...x).text;
  no(ask('offer'), '問有什麼可以換'); assert.ok(!/繩索|手套/.test(ask('drop', { cards: ['rope'] }))); assert.match(ask('gave', { cards: ['rope'], list: ['rope'], to: 'a' }), /好，我知道了$/);
  g.round = 6; g.speak('b', { want: ['rope'], hold: ['hook'], turn: -1 }); no(say(), '也不說要讓給別人'); g.round = 3;
  // 正要拿手套來的人：請他不用拿了，但不說是什麼
  g.asks.a.want.push('gloves'); g.speak('b', { have: ['gloves'], to: 'a', turn: -1 }); const st = bot.settled(g.view('a')); assert.equal(st.text, 'B，先不用拿牌給我了'); assert.ok(!st.want.includes('gloves'));
  g.asks.b = undefined; delete g.asks.b;
  // 同種 2 張：說那一種；另一種還是不說
  g.give('a', 'rope'); const s2 = say(); assert.match(s2, /我有多的繩索，可以換/); assert.ok(!/手套/.test(s2)); assert.match(ask2(g), /我有多的繩索可以換/);
  // 3 種以上：可以說
  const h = setup(3, 9); h.give('a', 'pistol', 'rope', 'gloves', 'hook', 'hammer'); const s3 = bot.talk(h.view('a')).text; assert.match(s3, /我有多的/);
  // 其他任務照舊
  const k = setup(3, 8); k.give('a', 'pistol', 'gloves'); assert.match(bot.talk(k.view('a')).text, /我有手套，還缺鐵鎚/);
  function ask2(x) { return bot.reply(x.view('a'), 'b').text; }
});
test('聽得懂「我能用電擊槍跟你換手套嗎」：給得出手套就換，不行就說原因；「誰要XX」不需要時不用回答', () => {
  const mk = (mission, ...ks) => { const g = setup(3, mission); g.P.b.pos = M.at(2, 5, 2); g.give('a', ...ks); return g; };
  const go = (g, s) => { const vs = () => g.view('b').players, on = () => vs().filter(p => p.id !== 'b'), h = bot.hear(s, null, on()); if (h) g.speak('b', h); const q = bot.asked(s, on(), vs().find(p => p.id === 'b'), vs()); assert.ok(q, '沒聽懂：' + s); return { q, h, t: bot.reply(g.view('a'), 'b', q.kind, q.place) }; };
  for (const s of ['A，我能用電擊槍跟你換手套嗎?', 'A我能用電擊槍跟你換手套嗎?', 'A，可以用電擊槍換你的手套嗎', 'A，我拿電擊槍跟你換手套', 'A，你的手套可以跟我換電擊槍嗎?', 'A，你能用手套跟我換電擊槍嗎?', 'A，手套可以跟你換嗎？我有電擊槍']) {
    const { q, h, t } = go(mk(3, 'gloves'), s); assert.deepEqual([h.want, h.have, q.kind, q.who.map(p => p.id)], [['gloves'], ['needle'], 'swap', ['a']], s);
    assert.match(t.text, /^回覆B，我想要電擊槍，可以用手套跟你換，/, s); assert.deepEqual([t.deal.k, t.deal.get], ['gloves', ['needle']], s);
  }
  const s = 'A，我能用電擊槍跟你換手套嗎?', say = (...x) => go(mk(...x), s).t.text;
  assert.equal(say(8, 'gloves'), '回覆B，我想要電擊槍，但我的手套自己要用'); assert.equal(say(3, 'shoes'), '回覆B，我想要電擊槍，但我沒有手套');
  assert.match(say(3, 'knife', 'knife'), /^回覆B，我想要電擊槍，但我沒有手套，可以改用刀子跟你換，/); assert.match(say(3, 'gloves', 'needle'), /^回覆B，我不缺電擊槍，但我有多的手套可以給你，/);
  assert.equal(say(8, 'gloves', 'needle'), '回覆B，我的手套自己要用'); assert.equal(say(9, 'gloves'), '回覆B，我想要電擊槍，但我沒有多的手套', '任務 9 不說自己有');
  // 只說想要的，沒說拿什麼換
  assert.match(go(mk(3, 'gloves'), 'A，我能跟你換手套嗎?').t.text, /^回覆B，我有多的手套可以給你，/); assert.equal(go(mk(8, 'gloves'), 'A，我想換你的手套').t.text, '回覆B，我的手套自己要用');
  // 「誰要繩索」：不需要的不回答，需要的才回答
  for (const x of ['誰要繩索?', '有人要繩索嗎', '我有多的繩索，誰要？']) { const n = go(mk(8, 'gloves'), x); assert.ok(n.q.all && n.t.mute, x); const y = go(mk(1, 'gloves'), x); assert.ok(!y.t.mute && y.t.yes, x); assert.match(y.t.text, /^回覆B，我缺繩索/, x); }
});
test('任務 9：對方拿自己沒有的任務物品來就願意換；對方沒放那一種就收回，不會放來放去', () => {
  const mk = (a, b) => { const g = setup(3, 9); g.P.a.pos = M.at(2, 2, 2); g.P.b.pos = M.at(2, 3, 2); g.give('a', ...a); g.give('b', ...b); return g; };
  const chat = (g, s) => { const vs = () => g.view('b').players, on = () => vs().filter(p => p.id !== 'b'); g.speak('b', bot.hear(s, null, on())); const q = bot.asked(s, on(), vs().find(p => p.id === 'b'), vs()), t = bot.reply(g.view('a'), 'b', q.kind, q.place); g.speak('a', { ...t, turn: -1 }); return t.text; };
  const s = 'A，我能用繩索跟你換手套嗎?', ks = (g, p) => g.P[p].hand.map(c => c.k).sort().join();
  // by 提出交易，b 放 give 這些牌，電腦照自己的判斷做
  const trade = (g, by, ...give) => {
    const o = by === 'a' ? 'b' : 'a', cards = give.map(k => g.P.b.hand.find(c => c.k === k).id); let n = 0; g.turnIdx = by === 'a' ? 0 : 1; Object.assign(g.P[by], { moved: false, acted: false });
    g.act(by, { type: 'trade', target: o }); g.respond(o, g.pending.id, o === 'a' ? bot.answer(g.view('a')) : { agree: true });
    while (g.pending) { assert.ok(n++ < 12, '停不下來'); const q = g.pending, x = bot.answer(g.view('a')); if (x) { g.respond('a', q.id, x); continue; } const c = cards.find(y => !q.sides.b.cards.includes(y)); g.respond('b', q.id, c ? { put: c } : { ok: true, v: q.v }); }
    return [ks(g, 'a'), ks(g, 'b')];
  };
  for (const by of ['a', 'b']) {
    let g = mk(['gloves'], ['rope', 'knife']); assert.match(chat(g, s), /^回覆B，我缺繩索，可以用手套跟你換，/); assert.deepEqual(trade(g, by, 'rope'), ['rope', 'gloves,knife']);
    g = mk(['gloves'], ['rope', 'knife']); chat(g, s); assert.ok(trade(g, by, 'knife')[0].includes('gloves'), '對方改放刀子：手套不給');
  }
  let g = mk(['gloves', 'hook', 'map1'], ['rope']); assert.match(chat(g, s), /可以用手套跟你換/); assert.deepEqual(trade(g, 'a', 'rope'), ['hook,map1,rope', 'gloves']); // 已湊齊 3 種也可以，種類一樣多
  assert.equal(chat(mk(['gloves', 'rope'], ['rope']), s), '回覆B，我沒有多的手套', '繩索已經有了'); g = mk(['gloves'], ['rope']); g.P.a.zombie = true; assert.match(chat(g, s), /我沒有多的手套/);
  g = mk(['gloves', 'hook'], ['rope', 'map1']); chat(g, 'A，我用繩索和地圖殘頁1換你的手套和安全扣'); assert.deepEqual(trade(g, 'b', 'rope', 'map1'), ['map1,rope', 'gloves,hook'], '2 種換 2 種');
});
test('看到交易後當場用病毒血清抵銷：旁觀的電腦也知道給病毒的是喪屍，會提醒大家，說過就不重複', () => {
  // b 把病毒給 a，a 抵銷；c 是現身的喪屍王，d、e 在旁邊看
  const mk = (anti = true) => {
    const g = new Game(['a', 'b', 'c', 'd', 'e'].map(id => ({ id, name: id.toUpperCase() })), undefined, 'crazy'); g.first = 0; g.turnIdx = 1; g.round = 5; g.pending = null; g.traps.clear(); g.markers.clear();
    const far = [M.at(2, 2, 2), M.at(2, 3, 2), M.at(4, 11, 8), M.at(4, 6, 0), M.at(4, 8, 0)];
    g.players.forEach((p, i) => Object.assign(p, { role: 'guard', mission: [8, 3, 2, 1, 6][i], king: i === 2, zombie: i === 1 || i === 2, revealed: false, hp: 7, poison: null, know: {}, hand: [], pos: far[i], moved: false, acted: false })); g.P = Object.fromEntries(g.players.map(p => [p.id, p]));
    g.P.a.hand = anti ? [{ id: 900, k: 'antidote', got: 1 }] : []; g.P.b.hand = [{ id: 901, k: 'virus', got: 1 }];
    g.act('b', { type: 'trade', target: 'a' }); g.respond('a', g.pending.id, { agree: true }); g.respond('b', g.pending.id, { put: 901 }); for (const p of ['b', 'a']) g.respond(p, g.pending.id, { ok: true, v: g.pending.v }); return g;
  };
  const turn = (g, p) => { g.turnIdx = g.P[p].seat; g.turnNo++; Object.assign(g.P[p], { moved: false, acted: false }); const x = bot.talk(g.view(p)); if (x) g.speak(p, x); return x ? x.text : ''; }, sus = (g, p) => bot.guess(g.view(p));
  let g = mk(); assert.equal(sus(g, 'd').b, 1); assert.equal(sus(g, 'e').b, 1); assert.ok(sus(g, 'd').c > 0.1 && sus(g, 'd').c < 0.6, '只知道 b 是喪屍，不知道誰是喪屍王'); assert.deepEqual(g.P.d.know, {}, '只是推理，不算查驗過');
  assert.match(turn(g, 'd'), /A和B交易後用了病毒血清，B是喪屍，大家小心/); assert.ok(!/病毒血清，B/.test(turn(g, 'e')), '有人說過就不重複'); assert.ok(!/B是喪屍/.test(turn(g, 'd')), '自己說過也不重複');
  assert.match(turn(g, 'a'), /B想把病毒傳給我，是喪屍/);
  // 別人問、號召、交易：都當他是喪屍
  g = mk(); assert.match(bot.reply(g.view('d'), 'e', 'who', { as: 'zombie', you: false, ids: ['b'] }).text, /A和B交易後用了病毒血清，B是喪屍/); assert.match(bot.reply(g.view('d'), 'b', 'offer').text, /我不跟喪屍換/);
  // 躲著的喪屍也看得出來：不咬隊友，也不說他是人類
  g = mk(); assert.match(bot.reply(g.view('c'), 'e', 'who', { as: 'zombie', you: false, ids: ['b'] }).text, /B是喪屍/); for (let i = 0; i < 30; i++) { g.claims.c = {}; assert.ok(!/B是人類/.test(turn(g, 'c'))); }
  // 沒有抵銷就看不出來；自己抽到病毒再抵銷，和別人無關
  g = mk(false); assert.ok(sus(g, 'd').b < 0.9); assert.deepEqual(g.caught, {}); g.P.d.hand = [{ id: 902, k: 'antidote', got: 1 }]; g.gainVirus(g.P.d, { id: 903, k: 'virus' }, null, true); assert.deepEqual(g.caught, {});
});
test('電腦查到喪屍，不會把喪屍王的嫌疑全推給別人：偵探查到的多半就是喪屍王；看過任務牌確定不是，才懷疑其他人', () => {
  const mk = (mode, f) => { const g = new Game(['a', 'b', 'c', 'd', 'e'].map(id => ({ id, name: id.toUpperCase() })), undefined, mode); g.round = 4; g.players.forEach((p, i) => Object.assign(p, { role: 'guard', king: i === 1, zombie: i === 1, revealed: false, know: {}, hand: [] })); g.P = Object.fromEntries(g.players.map(p => [p.id, p])); f(g); return bot.guess(g.view('a')); };
  const none = mk('normal', () => {}), spy = mk('normal', g => g.peek(g.P.a, g.P.b, '看穿')), wild = mk('crazy', g => g.peek(g.P.a, g.P.b, '看穿')), mate = mk('crazy', g => { Object.assign(g.P.b, { king: false, mission: 3 }); Object.assign(g.P.c, { king: true, zombie: true }); g.peek(g.P.a, g.P.b, '身分查驗', { mission: 3 }); });
  assert.equal(spy.b, 1); assert.ok(none.c > 0.2 && spy.c < 0.05, '一般模式：查到的幾乎就是喪屍王'); assert.ok(wild.c < mate.c && mate.c > 0.3, '確定不是喪屍王，其他人才更可疑');
});
