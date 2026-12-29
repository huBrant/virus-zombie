'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game } = require('../game');
const M = require('../map');
const { HOMES, MISSIONS, MAP_SPOTS, CARDS, ROLES } = require('../data');

// 建立固定局面：a 先手、其他人依序。dice 為之後的擲骰結果
function setup(n = 4, round = 5) {
  const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'abcdefg'[i], name: 'ABCDEFG'[i] })));
  g.first = 0; g.turnIdx = 0; g.round = round; g.pending = null; g.over = null;
  const roles = ['doctor', 'messenger', 'locksmith', 'merchant', 'hunter', 'guard', 'mage'], ms = [3, 1, 2, 8, 5, 10, 7];
  g.players.forEach((p, i) => Object.assign(p, { role: roles[i], mission: ms[i], king: ms[i] === 2, zombie: ms[i] === 2, hand: [], pos: M.at(2, i, 2), moved: false, acted: false, hUses: 2, zUses: 2, now: { bonus: 0, slow: 0 }, next: { bonus: 0, slow: 0 } }));
  g.dice = []; g.d6 = () => { assert.ok(g.dice.length, '骰子用完'); return g.dice.shift(); };
  g.traps.clear();
  let id = 900;
  g.give = (p, ...ks) => ks.map(k => { const c = { id: id++, k, got: 1 }; g.byId(p).hand.push(c); return c.id; });
  g.turn = p => { g.turnIdx = g.byId(p).seat; Object.assign(g.byId(p), { moved: false, steps: 0, halt: '', acted: false, bites: 0, extra: 0 }); };
  g.ans = r => g.respond(g.pending.pid, g.pending.id, r);
  g.say = (p, r) => g.respond(p, g.pending.id, r); // 交易視窗：指定誰做的動作
  g.ok = (p, o) => g.say(p, { ok: true, v: g.pending.v, ...o });
  g.ask2 = (p, t) => { g.act(p, { type: 'trade', target: t }); g.ans({ agree: true }); };
  // 整套交易：提出、同意、各自放牌、兩邊確認
  g.swap = (p, t, a, b = [], o = {}) => { g.ask2(p, t); for (const c of a) g.say(p, { put: c }); for (const c of b) g.say(t, { put: c }); g.ok(p); g.ok(t, o); };
  g.P = Object.fromEntries(g.players.map(p => [p.id, p]));
  return g;
}
const at = (g, p, c, r, f = 2) => { g.P[p].pos = M.at(f, c, r); };

test('地圖：距離、門、牆、樓梯', () => {
  const a = M.at;
  assert.equal(M.lineDist(a(1, 5, 1), a(1, 5, 2)), 1);
  assert.equal(M.lineDist(a(1, 3, 1), a(1, 3, 2)), Infinity);
  assert.equal(M.lineDist(a(2, 0, 2), a(2, 11, 2)), 11);
  // 武器、牌和能力可以斜向：距離是橫加直，兩格正中央的連線碰到牆、牆角或封住的門就打不到
  assert.equal(M.aimDist(a(2, 1, 1), a(2, 4, 2)), 4); assert.equal(M.aimDist(a(2, 3, 1), a(2, 4, 2)), 2); assert.equal(M.aimDist(a(0, 2, 2), a(0, 7, 7)), 10);
  assert.equal(M.aimDist(a(1, 3, 1), a(1, 4, 2)), Infinity, '隔牆'); assert.equal(M.aimDist(a(2, 7, 1), a(2, 8, 2)), Infinity, '碰到門邊的牆角'); assert.equal(M.aimDist(a(0, 3, 3), a(1, 4, 4)), Infinity, '不同樓層');
  assert.ok(M.aimDist(a(2, 2, 3), a(2, 3, 6)) < 9); assert.equal(M.aimDist(a(2, 2, 3), a(2, 3, 6), [10]), Infinity, '門被封住');
  assert.equal(M.lineDist(a(2, 2, 4), a(2, 2, 5), [10]), Infinity);
  assert.equal(M.lineDist(a(2, 3, 4), a(2, 3, 5), [10]), Infinity, '並排兩扇算同一扇');
  assert.equal(M.reach(a(2, 7, 0), 1).has(a(1, 7, 0)), true);
  assert.equal(M.adjacent(a(2, 7, 0), a(1, 7, 0)), false);
});
test('地圖：五層樓全部走得到，標誌、樓梯、出口不重疊，地圖殘頁指向 3 個密道', () => {
  assert.deepEqual(M.FLOORS.map(f => f.name), ['別墅三樓', '別墅二樓', '別墅一樓', '地下一樓', '地下二樓']);
  assert.equal(new Set(M.FLOORS.map(f => f.w + 'x' + f.h)).size, 1, '每層一樣大');
  for (const [n, a, b] of M.stairs) assert.deepEqual([M.cells[a].c, M.cells[a].r], [M.cells[b].c, M.cells[b].r], `梯${n}上下層要在同一格`);
  const area = n => M.cells.filter(c => c.room === n).length; assert.ok(area('主臥室') > area('閣樓'), '主臥室要比閣樓大');
  // 樓梯的兩頭都在房間的角落；一樓有 5 座樓梯，所以甲、丁不在樓層的四個角落
  for (const [n, ...ends] of M.stairs) if (!'甲丁'.includes(n)) for (const c of ends) { const q = M.cells[c]; assert.ok([0, M.FLOORS[q.f].w - 1].includes(q.c) && [0, M.FLOORS[q.f].h - 1].includes(q.r), `梯${n}要在樓層的角落`); }
  const corner = c => { const q = M.cells[c], [, a, b, x, y] = M.FLOORS[q.f].rooms.find(r => r[0] === q.room); return q.room + (q.c === a ? '左' : q.c === x ? '右' : '？') + (q.r === b ? '上' : q.r === y ? '下' : '？'); };
  assert.deepEqual(M.stairs.map(([n, a, b]) => [n, corner(a), corner(b)].join()), ['甲,大廳右上,書房右上', '乙,玄關左下,車庫左下', '丙,廚房右上,儲藏室右上', '丁,廚房右下,酒窖右下', '戊,中控室右下,槍械室右下', '己,書房左上,停機坪左上', '庚,車庫左上,實驗室左上']);
  assert.equal(M.distances([M.starts[0]]).size, M.cells.length); assert.ok(M.cells.every(c => c.room));
  const links = new Set(M.doors.map(d => d.edges[0].map(c => M.cells[c].room).sort().join())), linked = (a, b) => links.has([a, b].sort().join());
  for (const [a, b] of [['主臥室', '閣樓'], ['浴室', '管道間'], ['閣樓', '管道間'], ['書房', '管道間'], ['儲藏室', '管道間']]) assert.ok(linked(a, b), a + b);
  for (const [a, b] of [['槍械室', '酒窖'], ['玄關', '中控室'], ['會議室', '廚房'], ['主臥室', '管道間'], ['儲藏室', '書房']]) assert.ok(!linked(a, b), a + b);
  const room = c => M.cells[c].room;
  assert.deepEqual(M.stairs.map(([n, a, b]) => n + room(a) + room(b)), ['甲大廳書房', '乙玄關車庫', '丙廚房儲藏室', '丁廚房酒窖', '戊中控室槍械室', '己書房停機坪', '庚車庫實驗室']);
  assert.deepEqual(Object.values(M.exits).map(e => room(e.cells[0])), ['停機坪', '管道間', '玄關', '車庫', '下水道', '閣樓', '酒窖']);
  // 電梯：每層樓 4 格的正方形，位置一樣，都在指定的房間裡
  assert.deepEqual(M.lifts.map(l => [...new Set(l.map(room))].join()), ['停機坪', '管道間', '大廳', '車庫', '實驗室']);
  for (const l of M.lifts) { assert.deepEqual(l.map(c => [M.cells[c].c, M.cells[c].r]), M.lifts[0].map(c => [M.cells[c].c, M.cells[c].r])); assert.equal(new Set(l).size, 4); assert.ok(M.adjacent(l[0], l[1]) && M.adjacent(l[1], l[3]) && M.adjacent(l[3], l[2]) && M.adjacent(l[2], l[0])); }
  assert.ok(M.starts.every(c => !M.isLift(c)));
  const used = [...M.spots, ...M.lifts.flat(), ...M.stairs.flatMap(x => x.slice(1)), ...Object.values(M.exits).flatMap(e => e.cells)]; assert.equal(new Set(used).size, used.length);
  const pair = (a, b) => MAP_SPOTS[a].filter(x => MAP_SPOTS[b].includes(x)).map(k => room(M.exits[k].cells[0])).join();
  assert.deepEqual([pair('map1', 'map2'), pair('map1', 'map3'), pair('map2', 'map3')], ['下水道', '閣樓', '酒窖']);
});
test('武器：骰 1 失敗、手槍傷害、防彈衣；手套和鐵鎚不影響傷害', () => {
  const g = setup(); const [c] = g.give('a', 'pistol'); g.give('a', 'hammer'); g.give('b', 'gloves', 'vest');
  g.dice = [5]; g.act('a', { type: 'attack', card: c, target: 'b' }); g.ans({});
  assert.equal(g.P.b.hp, 7 - (5 - 2));
  g.turn('a'); g.dice = [1]; g.act('a', { type: 'attack', card: c, target: 'b' });
  assert.equal(g.P.b.hp, 4); assert.equal(g.pending, null);
});
test('鐵鎚：距離 1、傷害 2 的武器，也是任務物品', () => {
  const g = setup(); at(g, 'a', 3, 2); at(g, 'b', 4, 2); at(g, 'd', 5, 2); at(g, 'c', 10, 0); const [k] = g.give('a', 'hammer');
  assert.deepEqual(g.legal(g.P.a).weapons[k], ['b'], '打不到距離 2 的人');
  g.dice = [2]; g.act('a', { type: 'attack', card: k, target: 'b' }); g.ans({}); assert.equal(g.P.b.hp, 5); assert.ok(g.has(g.P.a, 'hammer'), '用了不會移除');
  g.turn('a'); g.dice = [1]; g.act('a', { type: 'attack', card: k, target: 'b' }); assert.equal(g.P.b.hp, 5);
  g.give('c', 'hammer', 'chain', 'vest'); g.reveal(g.P.c); assert.deepEqual(g.P.c.hand.map(c => c.k), ['chain', 'vest'], '現身時只掉任務物品'); assert.ok(!g.holds(g.P.c, 'vest'), '現身後防彈衣沒有作用');
});
test('打死人類：兩人都出局，換下一位', () => {
  const g = setup(); const [c] = g.give('a', 'sniper'); g.dice = [3];
  g.act('a', { type: 'attack', card: c, target: 'b' }); g.ans({});
  assert.ok(g.P.a.out && g.P.b.out); assert.equal(g.cur.id, 'c'); assert.ok(!g.over);
});
test('狙擊槍打中扣 7 滴，防彈衣減 2、厚皮減 1；喪屍王未現身時剩 7，再中 1 槍才出局', () => {
  const g = setup(); const [c] = g.give('a', 'sniper'); g.dice = [3];
  g.act('a', { type: 'attack', card: c, target: 'c' }); g.ans({});
  assert.equal(g.P.c.hp, 7); assert.ok(g.P.c.revealed && !g.P.c.out);
  g.turn('a'); g.dice = [6]; g.act('a', { type: 'attack', card: c, target: 'c' });
  assert.ok(g.P.c.out && !g.P.a.out); assert.equal(g.P.a.kingKills, 1);
  const h = setup(), [s] = h.give('a', 'sniper'); h.P.c.role = 'guard'; h.reveal(h.P.c); h.dice = [3]; h.act('a', { type: 'attack', card: s, target: 'c' }); assert.equal(h.P.c.hp, 8, '厚皮減 1');
  const z = setup(), [q] = z.give('a', 'sniper'); Object.assign(z.P.b, { role: 'guard', zombie: true }); z.reveal(z.P.b); z.dice = [3]; z.act('a', { type: 'attack', card: q, target: 'b' }); assert.deepEqual([z.P.b.hp, z.P.b.out], [3, false], '普通喪屍 9 滴，有厚皮，剩 3 滴');
  const v = setup(), [k] = v.give('a', 'sniper'); v.give('b', 'vest'); v.dice = [3]; v.act('a', { type: 'attack', card: k, target: 'b' }); assert.match(v.view('b').pending.data.text, /狙擊槍：基本傷害 7/); v.ans({}); assert.deepEqual([v.P.b.hp, v.P.b.out], [2, false], '穿防彈衣的人類剩 2 滴');
});
test('喪屍的牌只能持有：不管現身了沒，武器、物品卡、功能卡都不能用，運動鞋、防彈衣、毫髮無傷沒有作用；還能交易', () => {
  const all = Object.keys(CARDS).filter(k => k !== 'virus');
  for (const revealed of [false, true]) for (const king of [false, true]) {
    const g = setup(5, 5), id = king ? 'c' : 'd', p = g.P[id]; p.zombie = true; at(g, id, 3, 2); at(g, 'b', 4, 2); at(g, 'a', 3, 3); g.give('b', 'medkit'); p.hp = 3; p.poison = revealed ? null : { by: 'a', toxic: false }; g.turn(id);
    const max = g.legal(p).max, ids = g.give(id, ...all); if (revealed) g.reveal(p); p.hp = 3; g.turn(id);
    const L = g.legal(p); assert.deepEqual([L.cards, L.weapons], [{}, {}]); assert.equal(L.max, revealed ? 5 : max, '運動鞋沒有作用');
    for (const c of ids) { assert.throws(() => g.act(id, { type: 'use', card: c, target: 'b' })); assert.throws(() => g.act(id, { type: 'attack', card: c, target: 'b' })); }
    assert.equal(p.hand.length, all.filter(k => !revealed || CARDS[k][2] !== 'task').length, '現身時任務物品掉在腳下'); assert.equal(L.trade.length > 0, !revealed); assert.ok(L.bite.includes('b'));
  }
  const g = setup(), d = g.P.d; d.zombie = true; g.give('d', 'vest', 'shield'); at(g, 'd', 4, 2); at(g, 'a', 3, 2); const [k] = g.give('a', 'knife'); g.turn('a'); g.dice = [4];
  g.act('a', { type: 'attack', card: k, target: 'd' }); assert.equal(g.pending.data.shield, false); g.ans({ use: 'shield' }); assert.equal(d.hp, 3, '防彈衣和毫髮無傷都沒有作用'); assert.equal(d.hand.length, 2); assert.ok(!d.revealed);
});
test('普通喪屍上限 9 滴：被咬成喪屍是 9 滴，自願現身加 2 滴；躲著被打到歸零先現身加血，還是歸零才出局', () => {
  let g = setup(), { a, b, c } = g.P; g.turnByBite(b, c, '被撕咬'); assert.deepEqual([b.hp, b.maxHp], [9, 9]); assert.ok(g.view('a').logs.some(l => l.text === 'B 現身了！他是喪屍，血量 9 滴'));
  g = setup(); b = g.P.b; Object.assign(b, { zombie: true, hp: 4 }); g.reveal(b); assert.deepEqual([b.hp, b.maxHp], [6, 9]); assert.ok(g.view('a').logs.some(l => l.text === 'B 現身了！他是喪屍，血量 +2'));
  for (const [hp, left, dead] of [[7, 2, false], [6, 1, false], [5, 0, true]]) { g = setup(); ({ a, b } = g.P); Object.assign(b, { zombie: true, hp }); const [k] = g.give('a', 'sniper'); g.dice = [3]; g.act('a', { type: 'attack', card: k, target: 'b' }); g.ans({}); assert.ok(b.revealed); assert.deepEqual([b.hp, b.out, a.out, a.kills], [left, dead, false, dead ? 1 : 0]); assert.ok(g.view('c').logs.some(l => l.text === `B 扣 7 滴血，${dead ? '出局' : '存活'}`)); }
  g = setup(); b = g.P.b; Object.assign(b, { zombie: true, hp: 1, poison: { by: 'c', toxic: false } }); g.turn('b'); g.act('b', { type: 'end' }); assert.deepEqual([b.hp, b.revealed, b.out], [9, true, false], '感染扣到 0 才現身，也是 9 滴');
});
test('咬人：4 點＋感染，兩個回合後變喪屍並計 3 分', () => {
  const g = setup(4, 3); g.turn('c'); g.dice = [2];
  g.act('c', { type: 'bite', target: 'd' }); g.ans({});
  assert.equal(g.P.d.hp, 3); assert.ok(g.P.d.poison); assert.ok(g.P.c.revealed);
  assert.deepEqual(g.legal(g.P.c).bite, []);
  g.act('c', { type: 'end' }); g.act('d', { type: 'end' }); assert.equal(g.P.d.hp, 1);
  g.turn('d'); g.act('d', { type: 'end' });
  assert.ok(g.P.d.zombie && g.P.d.revealed); assert.equal(g.P.d.hp, 9); assert.deepEqual(g.P.d.infectedBy, { by: 'c', how: 'bite' });
});
test('喪屍王第 5 輪起咬 2 次、7 點；毫髮無傷擋整個回合', () => {
  const g = setup(); g.turn('c'); g.give('b', 'shield'); g.dice = [6, 3];
  g.act('c', { type: 'bite', target: 'b' }); g.ans({ use: 'shield' });
  g.act('c', { type: 'bite', target: 'b' });
  assert.equal(g.P.b.hp, 7); assert.ok(!g.P.b.poison && !g.P.b.zombie);
  assert.throws(() => g.act('c', { type: 'bite', target: 'b' }));
});
test('喪屍王前 2 輪不能攻擊，第 5 輪前不能同類轉化', () => {
  const g = setup(4, 2); g.turn('c'); g.give('c', 'knife');
  const L = g.legal(g.P.c); assert.deepEqual([L.bite, L.weapons, L.kingFlip], [[], {}, []]);
});
test('同類轉化：直接現身、無法防禦', () => {
  const g = setup(); g.turn('c'); g.give('d', 'shield', 'antidote', 'hook');
  g.act('c', { type: 'kingFlip', target: 'd' });
  assert.ok(g.P.d.revealed && g.P.c.revealed); assert.equal(g.piles.get(g.P.d.pos).length, 1); assert.equal(g.P.c.hp, 14);
});
test('交易傳病毒：不能退回、隔 1 輪才能再傳、2 分', () => {
  const g = setup(); g.turn('c'); const [v, k] = g.give('c', 'virus', 'knife');
  g.ask2('c', 'd'); g.say('c', { put: k }); g.say('c', { put: v });
  assert.throws(() => g.say('c', { back: v }), /不能收回/); g.say('c', { back: k });
  for (const p of ['c', 'd']) assert.throws(() => g.say(p, { cancel: true }), /不能取消/);
  g.ok('c'); assert.ok(!g.P.d.zombie, '兩邊都確認才生效'); g.ok('d');
  assert.ok(g.P.d.zombie && !g.P.d.revealed); assert.deepEqual(g.P.d.hand.map(c => c.k), ['virus']);
  assert.equal(g.P.c.hand.length, 1); assert.equal(g.P.c.know.d, 'zombie'); assert.ok(!g.view('a').logs.some(l => /病毒/.test(l.text)));
  g.give('d', 'knife'); g.turn('d'); g.ask2('d', 'c'); assert.throws(() => g.say('d', { put: v }), /第 7 輪/);
});
test('交易：先問對方，不同意或取消都不換牌；牌放上去對方才看得到', () => {
  const g = setup(), tips = id => g.view(id).logs.filter(l => l.pop).map(l => l.pop); g.turn('b'); const [k, w] = g.give('b', 'knife', 'web'), [m] = g.give('a', 'medkit');
  g.act('b', { type: 'trade', target: 'a' });
  assert.deepEqual(g.view('a').pending.data, { from: 'B', by: 'b' }, '還沒同意時看不到牌'); assert.equal(g.view('b').pending, null);
  g.ans({ agree: false }); assert.deepEqual([tips('b'), tips('a'), tips('d')], [['B 想和 A 交易', 'A 不同意交易'], ['B 想和 A 交易', 'A 不同意交易'], ['B 想和 A 交易', 'A 不同意交易']]); assert.ok(g.P.b.acted, '行動用掉了');
  g.turn('b'); g.ask2('b', 'a'); const see = p => g.view(p).pending.data;
  assert.deepEqual([see('a').theirs, see('b').theirs], [[], []]);
  g.say('b', { put: k }); assert.deepEqual(see('a').theirs, [{ id: k, k: 'knife' }]);
  assert.ok(!JSON.stringify(g.view('d')).includes('knife')); assert.deepEqual([g.view('d').pending, g.view('d').trading], [null, ['b', 'a']]);
  assert.throws(() => g.say('d', { cancel: true })); assert.throws(() => g.say('a', { put: w }), '不能放別人的牌');
  assert.throws(() => g.say('b', { put: k }), /已經放上去/);
  g.say('a', { cancel: true }); assert.equal(g.pending, null); assert.equal(tips('b').at(-1), 'A 取消交易');
  assert.deepEqual([g.P.a.hand.length, g.P.b.hand.length], [1, 2]);
  g.turn('b'); g.swap('b', 'a', [k], [m]); assert.deepEqual([g.P.a.hand.map(c => c.k), g.P.b.hand.map(c => c.k)], [['knife'], ['web', 'medkit']]);
  assert.match(g.view('b').logs.at(-1).text, /急救箱/); assert.ok(!JSON.stringify(g.view('d').logs).includes('急救箱'));
});
test('交易：換了牌要重新確認，看到舊內容的確認無效；提出的人至少放 1 張', () => {
  const g = setup(); g.turn('b'); const [k] = g.give('b', 'knife'), [m] = g.give('a', 'medkit'); g.ask2('b', 'a');
  assert.throws(() => g.ok('b'), /至少要放 1 張/); g.say('b', { put: k }); const v = g.pending.v; g.ok('b');
  g.say('b', { back: k }); assert.throws(() => g.say('a', { ok: true, v }), /換了牌/);
  g.say('b', { put: k }); g.ok('b'); g.say('a', { put: m }); assert.ok(!g.view('b').pending.data.ok, '對方換牌後要重新確認');
  g.ok('b'); g.say('b', { ok: false }); g.ok('a'); assert.ok(g.pending); g.ok('b'); assert.equal(g.pending, null); assert.equal(g.P.a.hand[0].k, 'knife');
});
test('交易：手上只有還不能傳的病毒時不能提出，隔 1 輪後就可以', () => {
  const g = setup(), a = g.P.a; assert.deepEqual(g.legal(a).trade, [], '沒有牌');
  a.hand.push({ id: 700, k: 'virus', got: g.round }); assert.deepEqual(g.legal(a).trade, []); assert.throws(() => g.act('a', { type: 'trade', target: 'b' })); assert.equal(a.acted, false);
  g.give('a', 'web'); assert.ok(g.legal(a).trade.includes('b')); a.hand.pop();
  g.round += 2; assert.ok(g.legal(a).trade.includes('b'));
});

test('拿取：標誌一定是空的時候不能拿；還有牌或任務物品就可以；掉落的牌不受影響', () => {
  const g = setup(), a = g.P.a, [c, d] = M.neighbors(a.pos, []); g.markers.clear(); g.markers.set(c, 'card'); g.piles.set(d, [{ id: 701, k: 'web' }]);
  assert.deepEqual([g.legal(a).takes, g.legal(a).piles], [[c], [d]]);
  g.deck = []; assert.deepEqual([g.legal(a).takes, g.legal(a).piles, g.legal(a).bare], [[], [d], true]);
  g.markers.set(M.at(1, 1, 1), { id: 702, k: 'rope' }); assert.deepEqual(g.legal(a).takes, [c], '任務物品還沒找完，不能洩漏這個是空的');
  a.acted = true; assert.deepEqual([g.legal(a).takes, g.legal(a).piles], [[], []]); a.acted = false; a.revealed = true; assert.deepEqual([g.legal(a).takes, g.legal(a).piles], [[], []]);
});

test('交易時間到：沒有病毒就取消，放了病毒就直接完成；別人看不出差別', () => {
  let g = setup(); g.turn('c'); const [k] = g.give('c', 'knife'); g.ask2('c', 'd'); g.say('c', { put: k }); g.timeout();
  assert.equal(g.pending, null); assert.equal(g.P.c.hand.length, 1); assert.ok(!g.over);
  g = setup(); g.turn('c'); const [v] = g.give('c', 'virus'); g.give('d', 'knife'); g.ask2('c', 'd'); g.say('d', { put: g.P.d.hand[0].id });
  const pub = () => { const { logs, waiting, trading, players } = g.view('a'); return JSON.stringify([logs, waiting, trading, players]); }, was = pub();
  g.say('c', { put: v }); assert.equal(pub(), was, '放上病毒時旁邊的人看不出來'); g.timeout();
  assert.ok(g.P.d.zombie); assert.deepEqual(g.P.c.hand.map(c => c.k), ['knife']);
});
test('病毒血清抵銷病毒：收到的當下打出就不會變喪屍，但不算完成任務 5', () => {
  const g = setup(6); g.turn('c'); const [v] = g.give('c', 'virus'); g.give('d', 'antidote'); g.P.d.mission = 5;
  g.swap('c', 'd', [v], [], { antidote: true });
  assert.ok(!g.P.d.zombie && !g.P.d.hand.some(c => c.k === 'antidote')); assert.ok(!g.goal(g.P.d));
});
test('任務 5：第 8 輪起還是人類，走到大門就能用行動逃出，不用帶物品；變成喪屍就不行', () => {
  const g = setup(7), { d } = g.P; d.mission = 5; const at8 = l => l.filter(x => x.text === '你完成任務了').length, gate = () => { g.turn('d'); d.pos = M.exits.gate.cells[0]; g.checkTasks(); return g.legal(d).mission; };
  assert.ok(!gate(), '第 7 輪還不行'); assert.equal(d.done, false); g.round = 8; assert.ok(gate()); assert.ok(d.done); g.checkTasks(); assert.equal(at8(g.view('d').logs), 1, '只通知 1 次'); assert.ok(!g.P.c.revealed, '有沒有喪屍現身都可以');
  d.zombie = true; assert.ok(!gate()); d.zombie = false; at(g, 'd', 1, 1); g.turn('d'); assert.ok(!g.legal(d).mission, '要走到大門');
  gate(); g.act('d', { type: 'mission' }); assert.equal(d.escaped, 1); assert.ok(!g.over, '還有人類在屋裡');
});
test('情報交流：查到喪屍只有 2 個人知道，喪屍不用現身；互看任務，不用回應；喪屍王不能用', () => {
  let g = setup(); let [i] = g.give('b', 'inspect'); g.turn('b');
  g.act('b', { type: 'use', card: i, target: 'c' }); assert.ok(!g.P.c.revealed && !g.pending);
  assert.deepEqual([g.view('b').me.peeks[0].zombie, g.view('b').me.know.c, g.view('c').me.peeks[0].id], [true, 'king', 'b']);
  for (const o of ['a', 'd']) { const v = g.view(o); assert.ok(!v.me.know.c && !v.me.peeks.length && !v.players.find(p => p.id === 'c').revealed); assert.ok(!v.logs.some(l => /C 是喪屍|現身/.test(l.text)), '別人不知道結果'); }
  g = setup(); [i] = g.give('b', 'inspect'); g.turn('b'); g.act('b', { type: 'use', card: i, target: 'a' }); assert.ok(!g.pending); assert.deepEqual([g.view('a').me.peeks[0].id, g.view('b').me.peeks[0].id], ['b', 'a']);
  g = setup(); [i] = g.give('c', 'inspect'); g.turn('c'); assert.throws(() => g.act('c', { type: 'use', card: i, target: 'd' }), /不能用/); assert.ok(!g.P.d.zombie && !g.P.c.revealed);
});
test('逃出：只有自己離開，手牌留在出口；活著的人類全部逃出，人類隊才獲勝，分數照順序遞減', () => {
  const g = setup(), { a, b, c, d } = g.P; a.kills = 1; g.give('a', 'silver', 'rope', 'hook'); at(g, 'a', 6, 8, 3); at(g, 'b', 4, 5, 3); const cell = a.pos;
  g.act('a', { type: 'mission' }); assert.ok(!g.over && a.out); assert.equal(a.escaped, 1); assert.equal(b.escaped, 0, '旁邊的人不會跟著逃'); assert.equal(g.cur, b, '換下一位');
  assert.deepEqual(g.piles.get(cell).map(x => x.k), ['silver', 'rope', 'hook']); const v = g.view('b').players[0]; assert.deepEqual([v.out, v.escaped, v.pos, v.cards], [true, 1, null, 0]); assert.ok(g.view('a').me.done);
  assert.ok(!c.revealed, '有人逃出時，躲著的喪屍不用現身'); assert.throws(() => g.act('a', { type: 'end' }), /還沒輪到你/);
  g.give('b', 'rope', 'hook'); b.pos = M.exits.heli.cells[0]; g.act('b', { type: 'mission' }); assert.ok(!g.over); g.turn('d'); g.give('d', 'gloves', 'hammer'); d.pos = M.exits.gate.cells[0]; g.act('d', { type: 'mission' });
  assert.equal(g.over.winner, 'human'); assert.match(g.over.reason, /全部逃出/); assert.deepEqual(g.over.rows.map(r => r.score), [7 + 2 + 2, 6 + 2, 0, 5 + 2]); assert.deepEqual(g.over.rows.map(r => r.titles.includes('逃脫王')), [true, false, false, false]);
});
test('有人逃出後，留下的人類變成喪屍、出局或第 15 輪還沒逃出，都是喪屍族獲勝；逃出的分數保留', () => {
  const go = () => { const g = setup(); g.give('a', 'silver'); at(g, 'a', 6, 8, 3); g.act('a', { type: 'mission' }); return g; }, sc = g => g.over.rows.map(r => r.score);
  let g = go(); g.turnByBite(g.P.b, g.P.c, '被撕咬'); assert.ok(!g.over, 'd 還在'); g.turnByBite(g.P.d, g.P.c, '被撕咬'); assert.equal(g.over.winner, 'zombie'); assert.deepEqual(sc(g), [7, 4, 8, 4], '喪屍族獲勝，逃出的人沒有多 2 分');
  g = go(); g.kill(g.P.b); g.kill(g.P.d); g.checkEnd(); assert.equal(g.over.winner, 'zombie'); assert.deepEqual(sc(g), [7, 0, 2, 0]);
  g = go(); g.round = 15; g.P.d.kills = 1; for (const p of ['b', 'c', 'd']) g.act(p, { type: 'end' }); assert.equal(g.over.winner, 'zombie'); assert.match(g.over.reason, /還有人類沒逃出/); assert.deepEqual(sc(g), [7, 0, 2, 2]);
  g = go(); g.kill(g.P.c); g.kill(g.P.b); g.turn('d'); g.give('d', 'gloves', 'hammer'); g.P.d.pos = M.exits.gate.cells[0]; g.act('d', { type: 'mission' }); assert.equal(g.over.winner, 'human', '出局的人不用逃'); assert.deepEqual(sc(g), [9, 2, 0, 8], '出局的人類也有獲勝的 2 分，喪屍沒有');
});
// a 站在車庫出口拿著汽車鑰匙，b、d 是人類，c 是喪屍王，都在距離 4 以內
const party = (n = 4) => { const g = setup(n); g.give('a', 'silver'); at(g, 'a', 6, 8, 3); const near = M.cells.map((_, i) => i).filter(i => i !== g.P.a.pos && M.aimDist(g.P.a.pos, i, []) <= 4); ['b', 'c', 'd'].forEach((p, i) => { g.P[p].pos = near[i]; }); return g; };
const scores = g => g.over.rows.map(r => r.score);
test('邀請逃出：距離 4 以內、還沒現身的人都能邀請，可以只選 1 個；超過距離、已現身或被封殺的不行', () => {
  const g = party(), L = () => g.legal(g.P.a); assert.deepEqual(L().invite.sort(), ['b', 'c', 'd'], '看不出誰是喪屍');
  for (const n of [4, 5]) { g.P.b.pos = M.cells.findIndex((_, i) => M.aimDist(g.P.a.pos, i, []) === n); assert.ok(g.P.b.pos >= 0); assert.equal(L().invite.includes('b'), n === 4, `距離 ${n}`); }
  g.P.b.pos = M.at(3, 8, 8); assert.ok(!L().invite.includes('b'), '隔著牆不能邀請');
  g.P.b.pos = M.at(4, 11, 0); assert.deepEqual(L().invite.sort(), ['c', 'd']); g.P.c.revealed = true; assert.deepEqual(L().invite, ['d']); g.P.d.next.lock = true; assert.deepEqual(L().invite, []);
  for (const invite of [[], ['b'], ['d'], ['a'], 'd', null]) assert.throws(() => g.act('a', { type: 'mission', invite }), /不能邀請/); g.P.d.next.lock = false; assert.throws(() => g.act('a', { type: 'mission', invite: ['d', 'd'] }), /不能邀請/);
  assert.ok(!g.P.a.acted && !g.pending, '邀請失敗不會用掉行動'); g.round = 4; assert.deepEqual(L().invite, []);
});
test('邀請逃出：同意的人類一起逃出，手牌留在自己的格子；被帶的人得 3 分、不算名次，邀請的人每帶 1 人加 2 分', () => {
  let g = party(); g.give('b', 'rope'); const cell = g.P.b.pos; g.P.b.kills = 1; g.act('a', { type: 'mission', invite: ['b', 'd'] });
  assert.equal(g.view('b').pending.kind, 'invite'); assert.equal(g.view('d').pending.kind, 'invite'); assert.equal(g.view('a').pending, null); assert.equal(g.view('c').pending, null); assert.throws(() => g.say('c', { agree: true }), /已經結束/);
  g.say('d', { agree: true }); assert.equal(g.view('d').pending, null, '回答過了'); assert.ok(!g.P.d.out, '全部回答後才公布'); assert.ok(!g.logs.some(l => /同意/.test(l.text))); assert.throws(() => g.say('d', { agree: false }), /已經結束/);
  g.say('b', { agree: true }); assert.equal(g.over.winner, 'human'); assert.deepEqual(scores(g), [7 + 4 + 2, 3 + 2 + 2, 0, 3 + 2], '被帶的人也有獲勝的 2 分'); assert.deepEqual(g.over.rows.map(r => r.titles.includes('逃脫王')), [true, false, false, false]); assert.deepEqual(g.piles.get(cell).map(c => c.k), ['rope']);
  g = party(); g.act('a', { type: 'mission', invite: ['b'] }); g.say('b', { agree: true }); assert.ok(!g.over); assert.equal(g.cur.id, 'c', '逃出的人不再輪到'); assert.ok(!g.P.c.revealed);
  g.turn('d'); g.give('d', 'gloves', 'hammer'); g.P.d.pos = M.exits.gate.cells[0]; g.act('d', { type: 'mission' }); assert.deepEqual(scores(g), [7 + 2 + 2, 3 + 2, 0, 6 + 2], '被帶的人不佔名次');
});
test('邀請逃出：拒絕、時間到都算不去；沒有人同意就自己逃出', () => {
  let g = party(); g.act('a', { type: 'mission', invite: ['b', 'c'] }); g.say('b', { agree: false }); g.timeout(); assert.ok(!g.pending); assert.equal(g.P.a.escaped, 1); assert.equal(g.P.a.guided, 0); assert.ok(!g.P.b.out && !g.P.c.out && !g.P.c.revealed, '拒絕的喪屍不用現身');
  g = party(); g.act('a', { type: 'mission' }); assert.ok(g.P.a.escaped && !g.pending, '自己逃出不問別人');
});
test('邀請逃出：有喪屍同意，只有邀請的人出局；同意的人類留在原地，喪屍現身得 3 分', () => {
  let g = party(); g.P.a.kills = 1; const cell = g.P.a.pos; g.act('a', { type: 'mission', invite: ['b', 'c', 'd'] }); for (const p of ['b', 'c']) g.say(p, { agree: true }); g.say('d', { agree: false });
  const { a, b, c, d } = g.P; assert.ok(a.out && !a.escaped); assert.ok(!b.out && !d.out && !c.out && c.revealed); assert.equal(c.hp, 14); assert.deepEqual(g.piles.get(cell).map(x => x.k), ['silver']); assert.equal(g.cur.id, 'b'); assert.ok(!g.over);
  g.kill(b); g.kill(d); g.checkEnd(); assert.deepEqual(scores(g), [2, 0, 3 + 2, 0], '出局的人留著打死喪屍的分數');
  g = party(); g.kill(g.P.b); g.kill(g.P.d); g.act('a', { type: 'mission', invite: ['c'] }); g.say('c', { agree: true }); assert.equal(g.over.winner, 'zombie', '最後 1 位人類出局');
});
test('邀請逃出的飛字：都是橘色；全部回答後才飛「同意邀請」「拒絕邀請」，逃出的人再飛「逃出」', () => {
  const ups = g => g.view('d').logs.flatMap(l => l.up || []).map(([id, t, c]) => [id, t, c].join(' '));
  let g = party(); g.act('a', { type: 'mission', invite: ['b', 'd'] }); g.say('b', { agree: true }); assert.deepEqual(ups(g).slice(-1), ['a 邀請逃出 o'], '還沒全部回答，看不到別人的答案');
  const at = g.P.b.pos; g.say('d', { agree: false }); assert.deepEqual(ups(g).slice(-4), ['b 同意邀請 o', 'd 拒絕邀請 o', 'a 逃出 o', 'b 逃出 o']); assert.equal(g.view('d').logs.flatMap(l => l.up || []).at(-1)[3], at, '字飛在他原本的位置');
  g = party(); g.act('a', { type: 'mission' }); assert.equal(ups(g).at(-1), 'a 逃出 o');
  g = party(); g.act('a', { type: 'mission', invite: ['c'] }); g.say('c', { agree: true }); assert.ok(!ups(g).some(t => / 逃出 /.test(t))); assert.ok(ups(g).includes('c 同意邀請 o'));
});
test('任務 12 邀請逃出：停留滿 5 回合時，附近有人就先問要不要邀請；時間到算自己逃出', () => {
  const start = () => { const g = setup(4, 5); g.P.a.mission = 12; g.P.a.lab = 4; g.give('a', 'antidote'); at(g, 'a', 3, 3, 4); at(g, 'b', 4, 3, 4); g.turn('a'); g.act('a', { type: 'end' }); return g; };
  let g = start(); assert.deepEqual(g.view('a').pending.data, { ids: ['b'] }); assert.throws(() => g.say('a', { invite: ['d'] }), /不能邀請/); g.say('a', { invite: ['b'] }); g.say('b', { agree: true }); assert.deepEqual([g.P.a.guided, g.P.b.led, g.cur.id], [1, 'a', 'c']);
  g = start(); g.say('a', {}); assert.ok(g.P.a.escaped && !g.P.b.out); g = start(); g.timeout(); assert.ok(g.P.a.escaped && !g.P.b.out && !g.pending);
});
test('打死所有喪屍：屋裡還有活著的人類，人類隊立刻獲勝；還有未現身的喪屍就繼續', () => {
  const go = f => { const g = setup(); g.P.c.revealed = true; g.P.c.hp = 1; at(g, 'a', 2, 2, 2); at(g, 'c', 3, 2, 2); f && f(g); g.weaponDamage(g.P.a, g.P.c, 4, 'A 用刀子攻擊 C'); return g; };
  let g = go(); assert.equal(g.over.winner, 'human'); assert.equal(g.over.reason, '喪屍全部出局'); assert.equal(g.pending, null); assert.deepEqual(g.over.rows.map(r => r.score), [4 + 2, 2, 0, 2], '打死喪屍王 4 分，活著的人類各加 2 分'); assert.ok(!g.over.rows.some(r => r.titles.includes('逃脫王')));
  g = go(g => { g.P.d.zombie = true; }); assert.ok(!g.over, 'D 是未現身的喪屍'); g.P.d.revealed = true; g.P.d.hp = 1; g.weaponDamage(g.P.a, g.P.d, 4, ''); assert.equal(g.over.winner, 'human');
  g = go(g => { g.P.b.out = true; g.P.b.escaped = 1; }); assert.deepEqual(g.over.rows.map(r => r.score), [6, 9, 0, 2], '先逃出的人保留分數');
});
// 規則書：屋裡的人類和喪屍全部出局，也算喪屍族獲勝
test('所有人都出局，沒有人逃出，是喪屍族獲勝', () => { const g = setup(); for (const p of g.players) g.kill(p); g.checkEnd(); assert.equal(g.over.winner, 'zombie'); });
test('逃出的分數：7、6、5、4、3，第 6 個也是 3；人類隊獲勝，逃出的人再加 2；喪屍族獲勝，出局的喪屍王也有 2', () => {
  for (const w of ['human', 'zombie']) {
    const g = setup(7); let i = 0; for (const p of g.players) if (!p.zombie) { p.escaped = ++i; p.out = true; } g.P.c.out = true; g.finish(w, ''); const n = w === 'human' ? 2 : 0; assert.deepEqual(g.over.rows.map(r => r.score), [7 + n, 6 + n, w === 'human' ? 0 : 2, 5 + n, 4 + n, 3 + n, 3 + n]); assert.equal(g.over.rows[0].items.some(x => x[0] === '人類隊獲勝'), !!n);
  }
});
test('人類隊獲勝，每位人類加 2 分：出局的也有，打死喪屍的分數也算；變成喪屍的沒有', () => {
  for (const w of ['human', 'zombie']) { const g = setup(), { a, b, c, d } = g.P; Object.assign(a, { escaped: 1, out: true }); Object.assign(b, { kills: 1, kingKills: 1, out: true }); c.out = true; Object.assign(d, { zombie: true, out: true }); g.finish(w, ''); assert.deepEqual(g.over.rows.map(r => r.score), w === 'human' ? [9, 2 + 4 + 2, 0, 0] : [7, 2 + 4, 2, 4]); }
});
test('喪屍族獲勝：喪屍王 +2、其他喪屍 +4，出局的也有；人類隊獲勝就沒有', () => {
  for (const w of ['zombie', 'human']) for (const out of [false, true]) { const g = setup(), { b, c } = g.P; c.out = out; Object.assign(b, { zombie: true, out }); g.finish(w, ''); assert.deepEqual([1, 2].map(i => g.over.rows[i].score), w === 'zombie' ? [4, 2] : [0, 0]); }
});
test('任務 4、12 自己逃出再加 1 分；被別人帶出去的不加', () => {
  for (const [mode, m, n] of [['normal', 4, 1], ['crazy', 4, 1], ['normal', 12, 1], ['crazy', 12, 1], ['normal', 1, 0]]) for (const led of [null, 'b']) { const g = setup(), { a, b } = g.P; g.mode = mode; Object.assign(a, { mission: m, escaped: 1, out: true, led }); Object.assign(b, { mission: 3, escaped: led ? 1 : 2, out: true }); g.finish('zombie', ''); assert.deepEqual(g.over.rows.slice(0, 2).map(r => r.score), led ? [3, 7] : [7 + n, 6]); }
});
test('第 4 輪以前不能逃出；少 1 樣物品不能逃出，也沒有硬闖', () => {
  let g = setup(4, 4); g.P.a.mission = 8; g.give('a', 'gloves', 'hammer'); at(g, 'a', 1, 8); assert.equal(g.legal(g.P.a).mission, null);
  g = setup(); g.P.a.mission = 8; const [c] = g.give('a', 'gloves'); at(g, 'a', 1, 8); assert.equal(g.legal(g.P.a).mission, null);
  assert.throws(() => g.act('a', { type: 'break', exit: 'gate', card: c }), /無效的指令/);
});
test('每張任務：物品和出口都要對', () => {
  const cases = { 1: [['rope', 'hook'], 'heli'], 3: [['silver'], 'garage'], 4: [['map1', 'map2'], 'sewer'], 6: [['gold'], 'heli'], 7: [['rope', 'hook'], 'sewer'], 8: [['gloves', 'hammer'], 'gate'], 9: [['circle', 'map1', 'map2'], 'duct'] };
  assert.deepEqual(Object.keys(MISSIONS).map(Number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  for (const [m, [need, exit]] of Object.entries(cases)) for (const e of Object.keys(M.exits)) for (const cut of [0, 1]) {
    const g = setup(), a = g.P.a, cell = M.exits[e].cells[0]; a.mission = +m; a.pos = cell; g.P.b.pos = M.neighbors(cell)[0];
    g.give('a', ...need.slice(cut), 'sniper', 'shotgun'); const x = g.legal(a).mission;
    assert.equal(!!x, e === exit && !cut, `任務 ${m} ${e} ${cut}`);
    if (x) { g.kill(g.P.b); g.kill(g.P.d); g.act('a', { type: 'mission' }); assert.equal(g.over.winner, 'human'); }
  }
  for (const [two, e] of [[['map1', 'map3'], 'attic'], [['map2', 'map3'], 'cellar']]) { const g = setup(); g.P.a.mission = 4; g.P.a.pos = M.exits[e].cells[0]; g.give('a', ...two); assert.ok(g.legal(g.P.a).mission); }
});
test('逃出要站在出口格上：出口有好幾格時任何 1 格都可以，站在旁邊不行，只會提示', () => {
  const all = Object.keys(M.exits).flatMap(k => M.exits[k].cells.map(c => [k, c])); assert.deepEqual(Object.values(M.exits).map(e => e.cells.length), [4, 1, 2, 2, 2, 1, 1]);
  const kit = { heli: [6, 'gold'], duct: [9, 'rope', 'hook', 'gold'], gate: [8, 'gloves', 'hammer'], garage: [3, 'silver'], sewer: [7, 'rope', 'hook'], attic: [4, 'map1', 'map3'], cellar: [4, 'map2', 'map3'] };
  for (const [k, c] of all) {
    const g = setup(), a = g.P.a, [m, ...ks] = kit[k]; a.mission = m; g.give('a', ...ks); a.pos = c; let L = g.legal(a); assert.ok(L.mission && !L.byExit, `${k} ${c}`);
    for (const n of M.neighbors(c, []).filter(n => !M.exits[k].cells.includes(n))) { a.pos = n; L = g.legal(a); assert.equal(L.mission, null, `${k} 旁邊`); assert.ok(L.byExit); assert.throws(() => g.act('a', { type: 'mission' }), /還不能逃出/); }
    g.round = 4; assert.ok(!g.legal(a).byExit, '第 5 輪才提示');
  }
});
test('任務 3、6：只要帶對鑰匙到出口，旁邊沒有人也能逃出；封殺的回合不能', () => {
  for (const [m, key, wrong, exit] of [[3, 'silver', 'gold', 'garage'], [6, 'gold', 'silver', 'heli']]) {
    const g = setup(), a = g.P.a; a.mission = m; a.pos = M.exits[exit].cells[0]; g.give('a', wrong, 'circle'); assert.equal(g.legal(a).mission, null, '另一把鑰匙不行');
    g.give('a', key); a.now.lock = true; assert.equal(g.legal(a).mission, null); a.now.lock = false; assert.ok(g.legal(a).mission); g.act('a', { type: 'mission' }); assert.equal(a.escaped, 1);
  }
});
test('現身時只掉任務物品，狙擊槍和散彈槍留在身上', () => {
  const g = setup(); g.give('c', 'sniper', 'shotgun', 'circle', 'map1', 'shoes'); g.reveal(g.P.c);
  assert.deepEqual(g.P.c.hand.map(c => c.k), ['sniper', 'shotgun', 'shoes']); assert.deepEqual(g.piles.get(g.P.c.pos).map(c => c.k), ['circle', 'map1']);
});
test('攻擊、咬人、同類轉化不能夾在移動中間', () => {
  const far = g => { at(g, 'c', 8, 1); at(g, 'd', 9, 1); }, step = (g, p) => { const L = g.legal(g.P[p]); g.act(p, { type: 'move', cell: L.moves.find(c => L.dist[c] === 1 && M.lineDist(c, g.P.b.pos) < 5) }); };
  // 先走再攻擊：剩下的步數作廢，也不能靠運動鞋或能量飲料接著走
  let g = setup(); far(g); at(g, 'a', 1, 2); at(g, 'b', 3, 2); let [w, e] = g.give('a', 'pistol', 'energy'); step(g, 'a'); if (!g.legal(g.P.a).weapons[w]) at(g, 'a', 2, 2);
  g.dice = [1]; g.act('a', { type: 'attack', card: w, target: 'b' }); assert.deepEqual([g.legal(g.P.a).max, g.legal(g.P.a).moves.length, g.legal(g.P.a).halt], [0, 0, 'act']);
  g.act('a', { type: 'use', card: e }); assert.equal(g.legal(g.P.a).max, 0);
  g.act('a', { type: 'end' }); g.turn('a'); assert.ok(g.legal(g.P.a).max > 0);
  // 先攻擊再走：可以走完，也可以分段
  g = setup(); far(g); at(g, 'a', 1, 2); at(g, 'b', 3, 2); [w] = g.give('a', 'pistol'); g.dice = [1]; g.act('a', { type: 'attack', card: w, target: 'b' });
  step(g, 'a'); assert.equal(g.legal(g.P.a).max, 5); step(g, 'a'); assert.equal(g.legal(g.P.a).max, 4);
  // 走了又收回，就不算走過
  g = setup(); far(g); at(g, 'a', 1, 2); at(g, 'b', 3, 2); [w] = g.give('a', 'pistol'); step(g, 'a'); g.act('a', { type: 'undo' }); g.dice = [1]; g.act('a', { type: 'attack', card: w, target: 'b' }); assert.equal(g.legal(g.P.a).max, 6);
  // 咬人
  g = setup(4, 3); at(g, 'c', 1, 2); at(g, 'b', 3, 2); at(g, 'a', 8, 1); at(g, 'd', 9, 1); g.turn('c'); g.act('c', { type: 'move', cell: M.at(2, 2, 2) }); g.dice = [1]; g.act('c', { type: 'bite', target: 'b' }); assert.equal(g.legal(g.P.c).max, 0);
  // 交易夾在中間可以接著走
  g = setup(); far(g); at(g, 'a', 1, 2); at(g, 'b', 3, 2); const [x] = g.give('a', 'web'); g.act('a', { type: 'move', cell: M.at(2, 2, 2) }); g.swap('a', 'b', [x]); assert.equal(g.legal(g.P.a).max, 5);
});
test('撿到運動鞋馬上多 2 步', () => {
  const g = setup(), a = g.P.a; at(g, 'b', 8, 1); at(g, 'c', 9, 1); at(g, 'd', 10, 1);
  const L = g.legal(a); g.act('a', { type: 'move', cell: L.moves.find(c => L.dist[c] === 6) }); assert.equal(g.legal(a).max, 0);
  g.piles.set(a.pos, [{ id: 777, k: 'shoes' }]); g.act('a', { type: 'pickup', cell: a.pos }); assert.equal(g.legal(a).max, 2);
});
test('能力次數：人類能力整場 1 次（富商的談生意除外），喪屍能力整場 1 次或一直有效', () => {
  for (const [k, r] of Object.entries(ROLES)) { assert.equal(r.h[1], k === 'merchant' ? 0 : 1, r.name); assert.ok(r.z[1] <= 1, r.name); }
});
test('明星的粉絲應援：拿 1 個標誌抽 2 張，用掉 1 次行動；旁邊沒有標誌時不能用', () => {
  const g = setup(), a = g.P.a; a.role = 'locksmith'; a.hUses = 1; g.markers.clear(); assert.equal(g.legal(a).ability, null);
  const near = M.neighbors(a.pos); g.markers.set(near[0], 'card'); g.markers.set(near[1], 'card'); g.deck = ['viewer', 'medkit', 'knife'].map((k, i) => ({ id: 710 + i, k }));
  g.act('a', { type: 'ability' }); assert.equal(a.hUses, 0); assert.equal(g.legal(a).ability, null);
  g.act('a', { type: 'take', cell: near[0] }); assert.equal(a.hand.length, 2); assert.deepEqual([a.hand.map(c => c.k), g.deck.map(c => c.k)], [['knife', 'medkit'], ['viewer']]);
  assert.equal(a.acted, true); assert.deepEqual(g.legal(a).takes, []); assert.throws(() => g.act('a', { type: 'take', cell: near[1] }));
});
test('粉絲應援：牌堆不夠時有幾張抽幾張；抽完後，還有任務物品沒找到時仍可以拿，拿到空的也用掉行動', () => {
  const g = setup(), a = g.P.a; a.role = 'locksmith'; g.markers.clear(); const near = M.neighbors(a.pos); for (const c of near) g.markers.set(c, 'card');
  g.deck = [{ id: 701, k: 'rope' }]; assert.ok(near.length > 1);
  g.act('a', { type: 'ability' }); g.act('a', { type: 'take', cell: near[0] }); assert.equal(a.hand.length, 1); assert.equal(g.markers.size, near.length - 1);
  assert.ok(g.logs.some(l => l.text.includes('抽了 1 張物品/功能卡')));
  g.markers.set(M.at(1, 1, 1), { id: 702, k: 'hook' }); g.turn('a'); g.act('a', { type: 'take', cell: near[1] }); assert.equal(a.hand.length, 1); assert.ok(a.acted); assert.equal(g.markers.has(near[1]), false); assert.ok(g.logs.some(l => l.text.includes('裡面沒有牌')));
});
test('拿到狙擊槍、散彈槍時，別人看到的訊息和任務物品一樣', () => {
  const say = k => { const g = setup(); at(g, 'a', 3, 2); g.turn('a'); g.markers.clear(); g.markers.set(M.at(2, 4, 2), { id: 801, k }); g.act('a', { type: 'take', cell: M.at(2, 4, 2) }); return g.view('b').logs.map(l => l.text).pop(); };
  assert.equal(say('sniper'), say('rope')); assert.equal(say('shotgun'), say('rope')); assert.match(say('rope'), /找到 1 張任務物品/);
});
test('任務物品的標誌：直接拿到那張牌；粉絲應援多抽的那張從牌堆抽，沒有牌就只拿任務物品', () => {
  for (const [use, left, want] of [[false, 1, ['rope']], [true, 1, ['rope', 'medkit']], [true, 0, ['rope']]]) {
    const g = setup(), a = g.P.a; a.role = 'locksmith'; g.markers.clear(); g.markers.set(a.pos, { id: 700, k: 'rope' }); g.deck = left ? [{ id: 701, k: 'medkit' }] : [];
    if (use) g.act('a', { type: 'ability' }); g.act('a', { type: 'take', cell: a.pos }); assert.deepEqual(a.hand.map(c => c.k), want); assert.ok(a.acted); assert.equal(g.markers.size, 0);
    const pub = g.view('b').logs.map(l => l.text).join(); assert.ok(pub.includes('找到 1 張任務物品') && !pub.includes('繩索'), '別人不知道是哪一樣');
    assert.deepEqual(g.view('a').me.found, [['rope', M.cells[a.pos].room]]); assert.ok(!JSON.stringify(g.view('b')).includes('"rope"'), '在哪裡找到只有自己知道');
  }
});
test('粉絲應援同時抽到病毒和病毒血清：可以當場抵銷；抽到 2 張病毒會一張一張處理', () => {
  for (const [deck, use, zombie, own] of [[['antidote', 'virus'], [true], false], [['virus', 'antidote'], [true], false], [['virus', 'virus'], [true], true, 'antidote'], [['rope', 'virus'], [], true]]) {
    const g = setup(), a = g.P.a; a.role = 'locksmith'; if (own) g.give('a', own); g.markers.clear(); g.markers.set(a.pos, 'card'); g.deck = [{ id: 700, k: 'knife' }, ...deck.map((k, i) => ({ id: 710 + i, k }))];
    g.act('a', { type: 'ability' }); g.act('a', { type: 'take', cell: a.pos }); for (const u of use) { assert.equal(g.pending.kind, 'antidote'); g.ans({ use: u }); }
    assert.equal(g.pending, null); assert.equal(a.zombie, zombie); assert.equal(g.deck.length, 1);
  }
});
test('醫師急救補滿血但不解除感染；田徑選手衝刺 +6；上班族加班讓人下一回合不能移動，還能行動', () => {
  let g = setup(), a = g.P.a; a.hp = 1; a.poison = { by: 'c', toxic: false }; a.hUses = 1; g.act('a', { type: 'ability', target: 'a' }); assert.equal(a.hp, 7); assert.ok(a.poison); assert.equal(g.legal(a).ability, null);
  g = setup(); a = g.P.a; a.role = 'messenger'; a.hUses = 1; const max = g.legal(a).max; g.act('a', { type: 'ability' }); assert.equal(g.legal(a).max, max + 6); assert.equal(g.legal(a).ability, null);
  g = setup(); a = g.P.a; a.role = 'alchemist'; a.hUses = 1; g.give('b', 'medkit'); g.act('a', { type: 'ability', target: 'b' }); g.act('a', { type: 'end' }); const L = g.legal(g.P.b); assert.equal(L.max, 0); assert.deepEqual(L.moves, []); assert.ok(L.trade.length);
});
test('獵人瞄準：一定命中、傷害 +2，打得到人時才能用，只算 1 次攻擊', () => {
  for (const [w, dice, hp] of [['knife', [], 1], ['pistol', [1], 4], ['hammer', [], 3]]) {
    const g = setup(), a = g.P.a; a.role = 'hunter'; a.hUses = 1; assert.equal(g.legal(a).ability, null); const [c] = g.give('a', w);
    g.act('a', { type: 'ability' }); assert.equal(g.legal(a).ability, null); g.dice = dice; g.act('a', { type: 'attack', card: c, target: 'b' }); g.ans({}); assert.equal(g.P.b.hp, hp, w); assert.equal(a.now.aim, false);
  }
  const g = setup(), a = g.P.a; a.role = 'hunter'; const [c] = g.give('a', 'knife'); g.dice = [1]; g.act('a', { type: 'attack', card: c, target: 'b' }); assert.equal(g.pending, null, '沒用瞄準就會失敗'); assert.equal(g.P.b.hp, 7);
  const s = setup(), [k] = s.give('a', 'sniper'); s.P.a.role = 'hunter'; at(s, 'b', 0, 5); s.act('a', { type: 'ability' }); s.act('a', { type: 'attack', card: k, target: 'c' }); s.ans({}); assert.equal(s.P.c.hp, 5, '喪屍王 7＋7 滴，扣 7＋2 滴');
});
test('武術家格擋：完全擋下咬人，直接變成喪屍的也能擋，整場 1 次；擋不住武器', () => {
  for (const roll of [3, 6]) {
    const g = setup(), b = g.P.b; b.role = 'guard'; b.hUses = 1; g.turn('c'); g.dice = [roll, roll]; g.act('c', { type: 'bite', target: 'b' }); assert.equal(g.pending.data.block, true); g.ans({ use: 'block' });
    assert.equal(b.hp, 7); assert.equal(b.poison, null); assert.equal(b.zombie, false); assert.equal(b.hUses, 0);
    g.act('c', { type: 'bite', target: 'b' }); assert.equal(g.pending.data.block, false); g.ans({ use: 'block' }); assert.ok(b.zombie);
  }
  const g = setup(); g.P.b.role = 'guard'; const [c] = g.give('a', 'knife'); g.dice = [3]; g.act('a', { type: 'attack', card: c, target: 'b' }); assert.equal(g.pending.data.block, false); g.ans({ use: 'block' }); assert.equal(g.P.b.hp, 3);
});
test('喪屍上班族的消極：咬傷的人下一回合移動 −3，沒咬傷就沒有', () => {
  for (const [ks, slow] of [[[], 3], [['vest', 'shield'], 0]]) {
    const g = setup(), d = g.P.d, b = g.P.b; Object.assign(d, { role: 'alchemist', zombie: true }); at(g, 'd', 1, 1); at(g, 'b', 1, 2); g.give('b', ...ks); g.turn('d'); g.dice = [3]; g.act('d', { type: 'bite', target: 'b' }); g.ans(ks.length ? { use: 'shield' } : {});
    assert.equal(b.next.slow, slow); assert.equal(b.zombie, false); assert.equal(g.legal(d).ability, null);
  }
});
test('明星的誘惑：沿直線拉到旁邊，旁邊有人不能拉，中間有狗便便就停在那裡', () => {
  const make = () => { const g = setup(), d = g.P.d; Object.assign(d, { zombie: true, zUses: 1, role: 'locksmith' }); g.reveal(d); at(g, 'd', 1, 2); at(g, 'b', 4, 2); at(g, 'a', 5, 4); at(g, 'c', 0, 4); g.turn('d'); return g; };
  let g = make(); g.act('d', { type: 'ability', target: 'b' }); assert.equal(g.P.b.pos, M.at(2, 2, 2)); assert.deepEqual(g.legal(g.P.d).bite, ['b']); assert.equal(g.legal(g.P.d).ability, null);
  g = make(); at(g, 'a', 2, 2); assert.ok(!((g.legal(g.P.d).ability || {}).players || []).includes('b'));
  g = make(); g.traps.add(M.at(2, 3, 2)); g.act('d', { type: 'ability', target: 'b' }); assert.equal(g.P.b.pos, M.at(2, 3, 2)); assert.equal(g.P.b.next.stun, true); assert.equal(g.traps.size, 0);
});
test('富商的封殺：不能逃出和交易', () => {
  const z = setup(); z.turn('c'); z.P.c.role = 'merchant'; z.P.c.zUses = 1; z.reveal(z.P.c); at(z, 'c', 2, 5); at(z, 'd', 2, 8); at(z, 'a', 2, 7); at(z, 'b', 10, 0); z.P.d.mission = 8; const [k] = z.give('d', 'gloves', 'hammer');
  z.act('c', { type: 'ability', target: 'd' }); assert.equal(z.legal(z.P.c).ability, null); z.act('c', { type: 'end' });
  const L = z.legal(z.P.d); assert.equal(L.mission, null); assert.deepEqual(L.trade, []); assert.throws(() => z.act('d', { type: 'trade', target: 'a' }));
  z.act('d', { type: 'end' }); z.act('a', { type: 'end' }); z.act('b', { type: 'end' }); z.act('c', { type: 'end' }); assert.ok(z.legal(z.P.d).mission, '只影響 1 個回合');
});
test('封殺：到他下一回合結束前，別人也不能找他交易', () => {
  const g = setup(), c = g.P.c; c.role = 'merchant'; g.reveal(c); at(g, 'c', 3, 3); at(g, 'd', 4, 3); at(g, 'a', 5, 3); at(g, 'b', 10, 0); g.give('a', 'medkit');
  assert.deepEqual(g.legal(g.P.a).trade, ['d']);
  g.turn('c'); g.act('c', { type: 'ability', target: 'd' }); g.turn('a'); assert.deepEqual(g.legal(g.P.a).trade, []);
  g.turn('c'); g.P.c.acted = true; g.act('c', { type: 'end' }); g.act('d', { type: 'end' }); assert.equal(g.cur.id, 'a'); assert.deepEqual(g.legal(g.P.a).trade, ['d'], '他的回合結束後恢復');
});
test('咬到未現身的喪屍：擲出 1 對方也要現身；咬人類擲出 1 沒事', () => {
  const g = setup(), c = g.P.c, d = g.P.d; at(g, 'c', 3, 3); at(g, 'd', 4, 3); at(g, 'b', 2, 3); at(g, 'a', 10, 0); d.zombie = true; d.hp = 5;
  g.turn('c'); g.dice = [1, 1]; g.act('c', { type: 'bite', target: 'd' }); assert.ok(d.revealed); assert.equal(d.hp, 5 + 2, '現身加 2 滴'); assert.equal(g.pending, null);
  g.act('c', { type: 'bite', target: 'b' }); assert.equal(g.P.b.revealed, false); assert.equal(g.P.b.hp, 7);
});
test('喪屍殺手：前 4 輪打死也算，第 5 輪起要到大門用行動逃出，4 人局也不會立刻逃出', () => {
  const g = setup(4, 4); g.P.a.mission = 10; g.P.c.king = false; g.P.c.mission = 7; g.P.c.hp = 1; g.P.d.zombie = true; /* 還有未現身的喪屍，遊戲才會繼續 */ const [c] = g.give('a', 'pistol'); g.dice = [3];
  g.act('a', { type: 'attack', card: c, target: 'c' }); g.ans({}); assert.ok(g.P.c.out && !g.over);
  for (const p of ['a', 'b', 'd']) g.act(p, { type: 'end' });
  const a = g.P.a; assert.equal(g.cur, a); assert.equal(g.round, 5); assert.ok(a.done && !a.escaped, '不會立刻逃出'); a.pos = M.at(0, 5, 0); assert.equal(g.legal(a).mission, null, '要走到大門');
  a.pos = M.exits.gate.cells[0]; g.act('a', { type: 'mission' }); assert.equal(a.escaped, 1); assert.ok(!g.over);
});
test('科學家：感染時用急救箱調劑解除；變成喪屍後擲出 5 就直接變成喪屍，上班族不行', () => {
  const g = setup(), a = g.P.a; a.role = 'mage'; a.hUses = 1; a.poison = { by: 'c', toxic: false }; assert.equal(g.legal(a).ability, null, '沒有急救箱'); g.give('a', 'medkit');
  g.act('a', { type: 'ability' }); assert.equal(a.poison, null); assert.equal(a.hand.length, 0); assert.equal(g.legal(a).ability, null);
  for (const [role, direct] of [['mage', true], ['alchemist', false]]) {
    const z = setup(), d = z.P.d, b = z.P.b; Object.assign(d, { role, zombie: true }); at(z, 'd', 1, 1); at(z, 'b', 1, 2); z.turn('d'); z.dice = [5]; z.act('d', { type: 'bite', target: 'b' }); z.ans({}); assert.equal(b.zombie, direct, role);
  }
});
test('能量飲料對喪屍無效：變成喪屍前喝的也一樣；衝刺和飲料可以一起加', () => {
  const g = setup(), { a, b } = g.P; g.d6 = () => 6;
  a.role = 'messenger'; for (const c of g.give('a', 'energy')) g.act('a', { type: 'use', card: c }); g.act('a', { type: 'ability' }); assert.equal(g.moveMax(a), 6 + 5 + 6);
  g.turnByBite(a, g.P.c, '被撕咬'); assert.ok(a.revealed && !a.next.bonus); a.now = a.next; assert.equal(g.moveMax(a), 5 + 2, '只剩狂奔');
  b.role = 'guard'; b.now = { bonus: 5, slow: 0 }; assert.equal(g.moveMax(b), 11); g.infect(b, null); assert.equal(g.moveMax(b), 6, '未現身的喪屍也沒有效果'); assert.equal(b.now.bonus, 5, '頭像旁的 +5 還在，別人看不出來');
});
test('移動加減：麻醉槍、消極、能量飲料、運動鞋', () => {
  const g = setup(), p = g.P.a; g.give('a', 'shoes'); assert.equal(g.moveMax(p), 8);
  p.now = { bonus: 5, slow: 3 }; assert.equal(g.moveMax(p), 10);
  p.now = { bonus: 5, slow: 3, web: true }; assert.equal(g.moveMax(p), 0);
  p.now = { bonus: 0, slow: 3 }; g.P.c.now = { bonus: 0, slow: 3 }; g.reveal(g.P.c); assert.equal(g.moveMax(g.P.c), 2);
});
test('狗便便、鐵鍊封門、捕獸夾；繩索不能封門', () => {
  const g = setup(); at(g, 'a', 5, 4); at(g, 'b', 5, 5); at(g, 'c', 6, 4); at(g, 'd', 10, 0);
  const [t, r, m] = g.give('a', 'trap', 'chain', 'circle'); const [r0] = g.give('d', 'rope'); g.P.d.pos = M.doors[0].edges[0][0]; assert.equal(g.cardUse(g.P.d, 'rope'), null); g.P.d.hand = g.P.d.hand.filter(c => c.id !== r0); at(g, 'd', 10, 0);
  { const h = setup(); at(h, 'a', 2, 3); const [x] = h.give('a', 'trap'); assert.throws(() => h.act('a', { type: 'use', card: x, cell: M.at(2, 1, 3) }), /不能選/, '電梯格不能放狗便便'); h.act('a', { type: 'use', card: x, cell: M.at(2, 3, 3) }); }
  g.act('a', { type: 'use', card: t, cell: M.at(2, 4, 4) });
  g.act('a', { type: 'use', card: r, door: 7 });
  assert.ok(!g.legal(g.P.a).trade.includes('b'));
  g.reveal(g.P.c); g.act('a', { type: 'use', card: m, target: 'c' });
  g.act('a', { type: 'move', cell: M.at(2, 4, 4) }); assert.equal(g.traps.size, 0); assert.deepEqual(g.legal(g.P.a).moves, []);
  g.act('a', { type: 'end' }); g.act('b', { type: 'unrope' }); assert.equal(g.P.b.hand[0].k, 'chain');
  g.act('b', { type: 'end' }); assert.equal(g.cur.id, 'd', '被困的喪屍跳過'); assert.equal(g.piles.get(M.at(2, 6, 4)).length, 1);
});
test('第 15 輪結束，喪屍族獲勝與稱號；第 10 輪結束還會繼續', () => {
  const g = setup(4, 10), all = () => { for (const p of ['a', 'b', 'c', 'd']) g.act(p, { type: 'end' }); };
  all(); assert.ok(!g.over); assert.equal(g.round, 11); assert.equal(g.view('a').last, 15);
  g.round = 15; all(); assert.match(g.over.reason, /第 15 輪結束/);
  assert.equal(g.over.winner, 'zombie'); assert.equal(g.over.rows[2].score, 2); assert.ok(g.over.rows[2].titles.includes('最強喪屍'));
});

test('取消移動：只能退回移動，可以一次一次退；用牌、能力、拆除、抽牌、結束回合後，之前的都不能退', () => {
  const g = setup(), a = g.P.a, from = a.pos; const [trap, web] = g.give('a', 'trap', 'web');
  assert.throws(() => g.act('a', { type: 'undo' }), /沒有可以取消/);
  const spot = g.legal(a).cards[trap].cells[0], none = () => { assert.equal(g.view('a').me.undo, false); assert.throws(() => g.act('a', { type: 'undo' }), /沒有可以取消/); };
  g.act('a', { type: 'use', card: trap, cell: spot }); none(); g.act('a', { type: 'use', card: web, target: 'b' }); none(); const L = g.legal(a);
  g.act('a', { type: 'move', cell: spot }); // 踩到自己的夾子
  assert.equal(g.traps.size, 0); assert.equal(g.view('a').me.undo, true); assert.equal(g.view('b').me.undo, false);
  assert.throws(() => g.act('b', { type: 'undo' }), /還沒輪到你/);
  g.act('a', { type: 'undo' });
  assert.deepEqual([a.pos, a.moved, g.traps.has(spot)], [from, false, true]); assert.ok(!g.logs.some(l => /踩中/.test(l.text)));
  none(); assert.ok(g.P.b.next.web); assert.deepEqual(g.legal(a), L, '回到走之前的狀態');
  const near = () => { const l = g.legal(a); return l.moves.filter(c => !g.traps.has(c)).sort((a, b) => l.dist[a] - l.dist[b])[0]; }, one = near(); g.act('a', { type: 'move', cell: one }); g.act('a', { type: 'move', cell: near() }); g.act('a', { type: 'undo' }); assert.equal(a.pos, one); g.act('a', { type: 'undo' }); assert.equal(a.pos, from); none();
  { const [e] = g.give('a', 'energy'); g.act('a', { type: 'move', cell: near() }); const at = a.pos; g.act('a', { type: 'use', card: e }); none(); g.act('a', { type: 'move', cell: near() }); g.act('a', { type: 'undo' }); assert.equal(a.pos, at, '用牌之後再走的可以退'); none(); }
  assert.throws(() => g.act('a', { type: 'move', cell: -1 })); assert.equal(g.undos.length, 0);
  // 移動後拿標誌：已經看到牌，移動不能再收回
  const to = g.legal(a).moves.find(c => M.neighbors(c).length > 1); g.act('a', { type: 'move', cell: to });
  g.markers.set(to, 'card'); g.act('a', { type: 'take', cell: to });
  assert.equal(g.view('a').me.undo, false); assert.throws(() => g.act('a', { type: 'undo' }), /沒有可以取消/);
  // 先拿再走：可以收回走路，拿到的牌留著
  const n = (g.act('a', { type: 'end' }), g.turn('a'), g.markers.set(a.pos, 'card'), g.act('a', { type: 'take', cell: a.pos }), a.hand.length);
  g.act('a', { type: 'move', cell: g.legal(a).moves[0] }); g.act('a', { type: 'undo' }); assert.deepEqual([a.pos, a.hand.length, a.acted], [to, n, true]);
  g.act('a', { type: 'move', cell: g.legal(a).moves[0] }); g.act('a', { type: 'end' }); assert.equal(g.undos.length, 0);
});

test('分段移動：走幾步、行動、再走剩下的步數', () => {
  const g = setup(), a = g.P.a; at(g, 'b', 8, 1); at(g, 'c', 9, 1); at(g, 'd', 10, 1);
  const go = d => { const L = g.legal(a), c = L.moves.find(c => L.dist[c] === d && M.cells[c].room === '大廳'); g.act('a', { type: 'move', cell: c }); return g.legal(a).max; };
  g.give('a', 'shoes'); assert.equal(g.legal(a).max, 8);
  assert.equal(go(3), 5);
  g.deck = g.deck.filter(c => (c.k || c) !== 'virus'); // 抽到病毒會變成喪屍，運動鞋就沒有用
  g.markers.set(a.pos, 'card'); g.act('a', { type: 'take', cell: a.pos });
  assert.equal(g.legal(a).max, 5, '拿完還剩 5 步');
  assert.ok(Object.values(g.legal(a).dist).every(d => d >= 1 && d <= 5));
  assert.equal(go(2), 3); g.act('a', { type: 'undo' }); assert.equal(g.legal(a).max, 5, '收回後步數也還原');
  assert.equal(go(2), 3); assert.equal(go(3), 0); assert.equal(g.legal(a).moves.length, 0);
  const [e] = g.give('a', 'energy'); g.act('a', { type: 'use', card: e }); assert.equal(g.legal(a).max, 5, '走完後喝能量飲料還能走');
  // 放陷阱後還能走；踩到夾子就停
  g.turn('a'); a.now.bonus = 0; go(1); const [t] = g.give('a', 'trap'), cell = g.legal(a).cards[t].cells[0];
  g.act('a', { type: 'use', card: t, cell }); assert.equal(g.legal(a).max, 7);
  g.act('a', { type: 'move', cell }); assert.deepEqual([g.legal(a).max, g.legal(a).moves.length], [0, 0]);
  g.act('a', { type: 'undo' }); assert.equal(g.legal(a).max, 7);
});
test('樓梯：甲到庚都能走到別的樓層，算 1 步', () => {
  for (const [, x, y] of M.stairs) for (const [from, to] of [[x, y], [y, x]]) {
    const g = setup(), a = g.P.a; a.pos = from; assert.equal(g.legal(a).dist[to], 1);
    g.act('a', { type: 'move', cell: to }); assert.equal(a.pos, to); assert.equal(g.legal(a).max, 5);
  }
});

test('電梯磁扣：在任何地方用，到任何一層沒有人的電梯格，用完移除；沒有磁扣，站在電梯裡也不能換樓層', () => {
  const g = setup(), a = g.P.a; at(g, 'a', 11, 8, 4); at(g, 'b', 0, 3, 0); at(g, 'd', 10, 0); const [s] = g.give('a', 'scroll');
  assert.deepEqual(g.legal(a).cards[s].cells, M.lifts.flat().filter(c => c !== g.P.b.pos)); assert.throws(() => g.act('a', { type: 'use', card: s, cell: g.P.b.pos })); assert.throws(() => g.act('a', { type: 'use', card: s, cell: M.stairs[0][1] }), /不能選/);
  const max = g.legal(a).max; g.act('a', { type: 'use', card: s, cell: M.at(0, 1, 3) }); assert.equal(a.pos, M.at(0, 1, 3)); assert.equal(a.hand.length, 0); assert.equal(g.legal(a).max, max, '之後還能走剩下的步數');
  assert.ok(g.legal(a).moves.every(c => !M.isLift(c) || M.cells[c].f === 0), '走路不能搭電梯');
});
test('電梯：只有右邊是開口，可以走進去停下，但這回合不能再走出來；下一回合或搭到別層後可以走出來', () => {
  const g = setup(), a = g.P.a, L2 = M.lifts[2], out = m => m.moves.filter(c => !M.isLift(c)); for (const p of 'bcd') at(g, p, 11, 'bcd'.indexOf(p) + 5);
  // 只有右邊是開口，每層樓都一樣；牆也擋住攻擊、交易和直線距離
  for (const [f, l] of M.lifts.entries()) { assert.deepEqual(l.flatMap(c => M.neighbors(c).filter(x => !M.isLift(x)).map(x => [c, x])), [[l[1], M.at(f, 2, 3)], [l[3], M.at(f, 2, 4)]]); for (const r of [3, 4]) assert.equal(M.lineDist(M.at(f, 0, r), M.at(f, 3, r)), 3); }
  assert.equal(M.lineDist(M.at(4, 1, 2), M.at(4, 1, 3)), Infinity); assert.equal(M.lineDist(M.at(4, 1, 2), M.at(4, 1, 5)), Infinity);
  { const h = setup(); at(h, 'a', 1, 2); at(h, 'b', 1, 3); at(h, 'c', 11, 5); at(h, 'd', 11, 6); const [k] = h.give('a', 'knife'); assert.deepEqual([h.legal(h.P.a).weapons[k], h.legal(h.P.a).trade], [undefined, []]); at(h, 'a', 2, 3); assert.deepEqual([h.legal(h.P.a).weapons[k], h.legal(h.P.a).trade], [['b'], ['b']]); }
  // 走進電梯要繞到右邊
  at(g, 'a', 1, 5, 4); let m = g.legal(a); for (const c of M.lifts[4]) assert.ok(m.moves.includes(c)); assert.equal(m.dist[M.at(4, 1, 2)], 5, '要繞過電梯，不是 3 步'); assert.equal(m.dist[M.at(4, 1, 4)], 3, '從右邊進去');
  // 走進去後只能在電梯裡走動，收回就恢復；下一回合可以走出來
  at(g, 'a', 2, 3); g.act('a', { type: 'move', cell: L2[1] }); m = g.legal(a); assert.ok(m.boxed && m.max === 5); assert.deepEqual([...m.moves].sort((x, y) => x - y), L2.filter(c => c !== a.pos)); assert.throws(() => g.act('a', { type: 'move', cell: M.at(2, 2, 3) }));
  g.act('a', { type: 'move', cell: L2[3] }); assert.deepEqual(out(g.legal(a)), []); g.act('a', { type: 'undo' }); assert.ok(g.legal(a).boxed); g.act('a', { type: 'undo' }); assert.ok(!g.legal(a).boxed && out(g.legal(a)).length);
  g.act('a', { type: 'move', cell: L2[2] }); g.act('a', { type: 'end' }); g.turnIdx = g.players.length - 1; g.pending = null; g.act(g.cur.id, { type: 'end' }); assert.equal(g.cur, a); m = g.legal(a); assert.ok(!m.boxed && out(m).length); assert.equal(m.dist[M.at(2, 2, 4)], 2);
  // 走出來再走進去，一樣不能再出來；從電梯出發也不能穿過別層的電梯
  g.act('a', { type: 'move', cell: M.at(2, 2, 4) }); g.act('a', { type: 'move', cell: L2[3] }); assert.deepEqual(out(g.legal(a)), []);
  // 走進電梯後用磁扣：搭到的那一層可以走出來
  const [s] = g.give('a', 'scroll'); g.act('a', { type: 'use', card: s, cell: M.at(0, 1, 3) }); assert.ok(!g.legal(a).boxed && out(g.legal(a)).length);
  { const h = setup(), x = h.P.a; for (const p of 'bcd') at(h, p, 11, 'bcd'.indexOf(p) + 5); at(h, 'a', 0, 3, 4); x.now.bonus = 20; const r = h.legal(x); assert.ok(r.moves.includes(M.at(3, 1, 3))); h.act('a', { type: 'move', cell: M.at(3, 1, 3) }); assert.deepEqual(out(h.legal(x)), []); }
  // 往回算的步數不穿過電梯；每一格都走得到
  const D = M.distances([M.at(4, 1, 2)]); assert.equal(D.get(M.at(4, 1, 5)), 5); assert.equal(D.get(M.at(4, 1, 4)), 4); const all = M.reach(M.at(2, 3, 2), 99); assert.equal(all.size, M.cells.length);
  for (const c of [M.at(0, 11, 8), M.at(4, 11, 8), M.at(1, 0, 8), M.at(1, 0, 4)]) assert.equal(M.distances([c]).get(M.at(2, 3, 2)), all.get(c).d);
  // 4 步內的人在電梯裡也算
  assert.ok(M.reach(M.at(2, 2, 3), 4).has(L2[2]) && M.reach(L2[2], 4).has(M.at(2, 2, 3))); assert.equal(M.reach(M.at(4, 1, 5), 4).has(M.at(4, 1, 2)), false);
  // 誘惑：可以拉進電梯、拉出電梯，不能隔著電梯的牆拉
  const k = setup(), z = k.P.a; for (const p of 'cd') at(k, p, 11, 'cd'.indexOf(p) + 5); Object.assign(z, { role: 'locksmith', zombie: true, revealed: true, zUses: 1 }); at(k, 'b', 0, 3); at(k, 'a', 3, 3); assert.deepEqual(k.legal(z).ability.players, ['b']);
  at(k, 'a', 0, 3); at(k, 'b', 3, 3); assert.deepEqual(k.legal(z).ability.players, ['b']); at(k, 'a', 1, 5, 4); at(k, 'b', 1, 2, 4); assert.equal(k.legal(z).ability, null);
});
test('公開動作路線：移動、對象、拿取，收回時一起拿掉，不含秘密', () => {
  const g = setup(), a = g.P.a, from = a.pos, last = () => g.view('b').trails.at(-1); g.act('a', { type: 'end' }); g.turn('a'); g.trails.at(-1).ev.length = 0;
  const c = g.legal(a).moves[0]; g.act('a', { type: 'move', cell: c }); assert.deepEqual(last().ev, [{ k: 'move', a: from, b: c, path: M.way(from, c, 6, { stop: g.traps }) }]);
  { const path = last().ev[0].path; assert.equal(path[0], from); assert.equal(path.at(-1), c); assert.equal(path.length - 1, a.steps); path.slice(1).forEach((x, i) => assert.ok(M.neighbors(path[i]).includes(x) || M.stairTo.get(path[i]) === x, '一格一格走')); }
  g.act('a', { type: 'undo' }); assert.deepEqual(last().ev, []);
  const [w] = g.give('a', 'web'); g.act('a', { type: 'use', card: w, target: 'b' }); assert.deepEqual(last().ev, [{ k: 'to', a: from, b: g.P.b.pos }]);
  g.markers.set(from, 'card'); g.act('a', { type: 'take', cell: from }); assert.deepEqual(last().ev[1], { k: 'at', b: from });
  assert.throws(() => g.act('a', { type: 'take', cell: from })); assert.equal(last().ev.length, 2);
  g.act('a', { type: 'end' }); assert.equal(g.view('b').trails.length, 2); assert.equal(last().id, 'b');
});
test('被看穿、身分查驗、情報交流時，被查的人遊戲紀錄多 1 行只有自己看得到的，也跳通知', () => {
  const mine = (g, id) => g.view(id).logs.filter(l => l.mine).map(l => [l.kind, l.text, l.peek]), one = (g, by, id, text) => { assert.deepEqual(mine(g, id), [['private', text, undefined]]); for (const p of g.players) if (p.id !== id) assert.deepEqual(mine(g, p.id), [], '別人看不到'); };
  let g = setup(); g.P.a.role = 'detective'; g.act('a', { type: 'ability', target: 'b' }); one(g, 'a', 'b', 'A 對你使用看穿，知道你是人類');
  g = setup(); g.P.a.role = 'detective'; g.act('a', { type: 'ability', target: 'c' }); one(g, 'a', 'c', 'A 對你使用看穿，知道你是喪屍'); assert.ok(!g.P.c.revealed);
  g = setup(); let [i] = g.give('a', 'viewer'); g.give('b', 'knife', 'medkit'); g.act('a', { type: 'use', card: i, target: 'b' }); one(g, 'a', 'b', `A 對你使用身分查驗，知道你是人類，也看到任務「${MISSIONS[1].name}」和 2 張手牌`);
  g = setup(); [i] = g.give('a', 'viewer'); g.P.b.hand = []; g.act('a', { type: 'use', card: i, target: 'b' }); assert.match(mine(g, 'b')[0][1], /」和 0 張手牌$/);
  g = setup(); [i] = g.give('a', 'inspect'); g.act('a', { type: 'use', card: i, target: 'b' }); one(g, 'a', 'b', `A 對你使用情報交流，知道你是人類，也看到任務「${MISSIONS[1].name}」`); assert.equal(g.view('b').me.peeks.length, 1, '看到對方任務的那 1 行還在');
});
test('別人對你做的事：你會收到寫著「你」的通知，別人看到的不變、也不會收到你的', () => {
  // f 做一件事，回傳 id 收到的通知；同時確認其他人都沒有收到「對你」的通知
  const got = (id, f, set = () => {}) => { const g = setup(); at(g, 'a', 3, 2); at(g, 'b', 4, 2); at(g, 'c', 3, 3); g.turn('a'); set(g, g.P); f(g); for (const p of g.players) if (p.id !== id) assert.deepEqual(g.view(p.id).logs.filter(l => l.mine), [], p.id); assert.ok(!g.view('d').logs.some(l => /你/.test(l.pop || ''))); return g.view(id).logs.filter(l => l.mine).map(l => l.pop || l.text); };
  const use = (k, target = 'b') => g => { const [c] = g.give('a', k); g.act('a', { type: 'use', card: c, target }); }, skill = (p, target) => g => g.act(p, { type: 'ability', target });
  assert.deepEqual(got('b', use('web')), ['A 對你使用麻醉槍，你下一回合最多走 2 步']); assert.deepEqual(got('b', use('needle')), ['A 對你使用電擊槍，你下一回合不能移動']);
  assert.deepEqual(got('c', use('circle', 'c'), (g, P) => { P.c.revealed = true; }), ['A 對你使用捕獸夾，你跳過下一回合']);
  assert.deepEqual(got('b', use('steal'), g => g.give('b', 'knife')), ['A 對你使用順手牽羊，抽走你的刀子'], '同一件事只跳 1 次'); assert.match(got('b', use('viewer'))[0], /^A 對你使用身分查驗，知道你是人類/);
  const hit = (roll, r) => g => { const [k] = g.give('a', 'knife'); g.dice = [roll]; g.act('a', { type: 'attack', card: k, target: 'b' }); if (g.pending) g.ans(r || {}); };
  assert.deepEqual(got('b', hit(1)), ['A 用刀子攻擊你，沒打中']); assert.deepEqual(got('b', hit(4)), ['A 用刀子攻擊你，你扣 4 滴血']); assert.deepEqual(got('b', hit(4), (g, P) => { P.b.hp = 4; }), ['A 用刀子攻擊你，你扣 4 滴血，出局了']);
  assert.deepEqual(got('b', hit(4, { use: 'shield' }), g => g.give('b', 'shield')), ['A 用刀子攻擊你，被你擋下']);
  const bite = (roll, role = 'hunter', o = {}, r) => got('b', g => { g.turn('c'); g.dice = [roll]; g.act('c', { type: 'bite', target: 'b' }); if (g.pending) g.ans(r || {}); }, (g, P) => { at(g, 'c', 5, 2); Object.assign(P.c, { king: false, revealed: true, role }); g.P.b.hand = []; Object.assign(P.b, o); });
  assert.deepEqual(bite(1), ['C 撕咬你，沒撕咬到']); assert.deepEqual(bite(3), ['C 撕咬你，你扣 4 滴血，感染了']); assert.deepEqual(bite(6), ['C 撕咬你，你變成喪屍了']); assert.deepEqual(bite(3, 'hunter', { hp: 4 }), ['C 撕咬你，你扣 4 滴血', '你被撕咬到血量歸零，變成喪屍了']);
  assert.deepEqual(bite(3, 'alchemist').sort(), ['C 撕咬你，你扣 4 滴血，感染了', 'C 的消極：你下一回合移動 −3']); assert.deepEqual(bite(3, 'doctor').sort(), ['C 撕咬你，你扣 4 滴血，感染了', 'C 的劇毒：你每回合改扣 3 滴血'].sort());
  assert.deepEqual(bite(3, 'detective', { hand: [{ id: 990, k: 'medkit', got: 1 }] }), ['C 的搜刮：你的急救箱掉在腳下', 'C 撕咬你，你扣 4 滴血，感染了']); assert.deepEqual(bite(3, 'hunter', { role: 'guard', hUses: 1 }, { use: 'block' }), ['C 撕咬你，被你擋下']);
  const own = role => (g, P) => Object.assign(P.a, { role, hUses: 1 }), z = role => (g, P) => { g.turn('c'); at(g, 'b', 3, 5); Object.assign(P.c, { king: false, revealed: true, role, zUses: 1 }); };
  assert.deepEqual(got('b', skill('a', 'b'), (g, P) => { own('doctor')(g, P); P.b.hp = 2; }), ['A 對你使用急救，你的血補滿了']); assert.deepEqual(got('a', skill('a', 'a'), (g, P) => { own('doctor')(g, P); P.a.hp = 2; }), [], '對自己用不算');
  assert.deepEqual(got('b', skill('a', 'b'), own('alchemist')), ['A 對你使用加班，你下一回合不能移動']); assert.deepEqual(got('b', skill('a', 'b'), own('detective')), ['A 對你使用看穿，知道你是人類']);
  assert.deepEqual(got('c', skill('a', 'c'), (g, P) => { own('priest')(g, P); P.c.revealed = true; }), ['A 對你使用拘留，你跳過下一回合']); assert.deepEqual(got('b', skill('c', 'b'), z('priest')), ['C 對你使用鎮壓，你下一回合最多走 3 步']);
  assert.deepEqual(got('b', skill('c', 'b'), z('merchant')), ['C 對你使用封殺，到你下一回合結束前，不能交易也不能逃出']); assert.deepEqual(got('b', skill('c', 'b'), z('locksmith')), ['C 對你使用誘惑，把你拉過去']);
  assert.deepEqual(got('b', skill('c', 'b'), (g, P) => { z('locksmith')(g, P); g.traps.add(g.pullPath(P.c, P.b).find(x => x !== P.b.pos)); }), ['C 對你使用誘惑，把你拉過去', '你踩到狗便便，下一回合不能移動']);
});
test('使用功能卡和物品卡的紀錄是橘色（use），職業能力是橘色粗體（skill），攻擊和撕咬不是', () => {
  const kind = (g, re) => { const l = g.view('d').logs.filter(l => re.test(l.text)); assert.equal(l.length, 1); return l[0].kind; };
  for (const k of ['viewer', 'inspect', 'steal']) { const g = setup(), [i] = g.give('a', k); g.give('b', 'knife'); g.act('a', { type: 'use', card: i, target: 'b' }); assert.equal(kind(g, /^A 對 B 使用/), 'use', k); }
  let g = setup(); const [k] = g.give('a', 'knife'); g.give('b', 'shield'); g.dice = [4]; g.act('a', { type: 'attack', card: k, target: 'b' }); g.ans({ use: 'shield' }); assert.equal(kind(g, /^B 打出「毫髮無傷」/), 'use'); assert.equal(kind(g, /^A 用刀子/), 'hit');
  for (const i of ['energy', 'web']) { g = setup(); const [c] = g.give('a', i); g.act('a', { type: 'use', card: c, ...(i === 'web' && { target: 'b' }) }); assert.equal(kind(g, /^A .*使用/), 'use', i); }
  g = setup(); const [ch] = g.give('a', 'chain'); g.P.a.pos = M.doors[0].edges[0][0]; g.act('a', { type: 'use', card: ch, door: 0 }); assert.equal(kind(g, /^A 用鐵鍊封住/), 'use');
  g = setup(); g.give('b', 'antidote'); g.gainVirus(g.P.b, { id: 990, k: 'virus' }, g.P.c, true); assert.equal(kind(g, /^B 公開打出病毒血清/), 'use');
  g = setup(); g.P.a.role = 'detective'; g.act('a', { type: 'ability', target: 'b' }); assert.equal(kind(g, /^A 對 B 使用看穿/), 'skill');
  g = setup(); g.P.a.role = 'messenger'; g.act('a', { type: 'ability' }); assert.equal(kind(g, /^A 使用/), 'skill', '沒有對象的能力');
  g = setup(4, 3); g.P.b.role = 'guard'; g.P.b.hUses = 1; at(g, 'c', 3, 2); at(g, 'b', 4, 2); g.turn('c'); g.dice = [3]; g.act('c', { type: 'bite', target: 'b' }); g.ans({ use: 'block' }); assert.equal(kind(g, /^B 使用格擋/), 'skill'); assert.equal(kind(g, /^C 撕咬 B/), 'hit');
  g = setup(); at(g, 'a', 3, 2); g.traps.add(M.at(2, 4, 2)); g.enter(g.P.a, M.at(2, 4, 2), true); assert.equal(kind(g, /^A 踩到狗便便/), 'use');
});
test('查看結果：之後可以再看，只有自己看得到', () => {
  let g = setup(); let [i] = g.give('a', 'viewer'); g.give('b', 'knife');
  g.act('a', { type: 'use', card: i, target: 'b' });
  assert.deepEqual(g.view('a').me.peeks, [{ id: 'b', name: 'B', zombie: false, hand: ['knife'], mission: 1, round: 5 }]);
  for (const o of ['b', 'c', 'd']) { assert.deepEqual(g.view(o).me.peeks, []); assert.ok(!g.view(o).logs.some(l => l.peek)); }
  g = setup(); [i] = g.give('a', 'inspect'); g.act('a', { type: 'use', card: i, target: 'b' });
  assert.equal(g.view('b').me.peeks[0].id, 'a'); assert.ok(!g.pending);
});

test('捕獸夾：正被困住的不能再困；跳過回合後可以撿回來，同一隻最多 2 次', () => {
  const g = setup(6, 4); g.P.a.mission = 8; for (const p of ['c', 'd']) Object.assign(g.P[p], { zombie: true, revealed: true, king: p === 'c' });
  at(g, 'a', 3, 2); at(g, 'c', 4, 2); at(g, 'd', 3, 3); const [k] = g.give('a', 'circle'), who = () => { const [x] = g.give('a', 'circle'), r = g.legal(g.P.a).cards[x].players.sort(); g.P.a.hand = []; return r; };
  g.act('a', { type: 'use', card: k, target: 'c' }); g.turn('a'); assert.deepEqual(who(), ['d']);
  g.P.c.skipNext = false; g.releaseCircles(g.P.c); assert.deepEqual(g.piles.get(g.P.c.pos).map(c => c.id), [k]); assert.deepEqual(who(), ['c', 'd']);
  g.P.a.hand = [{ id: k, k: 'circle', got: 4 }]; g.act('a', { type: 'use', card: k, target: 'c' }); g.P.c.skipNext = false; g.turn('a'); assert.deepEqual(who(), ['d'], '同一隻最多 2 次');
});
test('下方的精簡文字：拿取、交易、攻擊、咬人、用牌都有，寫出數值；別人看到的一樣，不洩漏是什麼牌；自己拿到牌時改看自己的', () => {
  const pops = (g, id) => g.view(id).logs.filter(l => l.pop).map(l => l.pop), other = (g, ids = ['c', 'd']) => { const [x, y] = ids.map(id => g.view(id).logs.filter(l => l.pop)); assert.deepEqual(x.map(l => l.mine || l.pop), y.map((l, i) => (x[i] || {}).mine || l.pop), '除了對自己做的事，看到的都一樣'); return pops(g, ids[1]); };
  let g = setup(); at(g, 'a', 3, 2); at(g, 'b', 4, 2); g.turn('a'); const [e, h, w] = g.give('a', 'energy', 'medkit', 'knife'), [m] = g.give('b', 'medkit'); g.P.a.hp = g.P.a.maxHp - 1;
  g.act('a', { type: 'use', card: h }); g.turn('a'); g.act('a', { type: 'use', card: e }); g.turn('a'); g.swap('a', 'b', [w], [m]);
  assert.deepEqual(other(g), ['A 用急救箱，回復 1 滴血', 'A 用能量飲料，這回合和下一回合移動 +5', 'A 想和 B 交易', 'A 和 B 交易，1 張換 1 張']); assert.equal(pops(g, 'a').at(-1), '交易完成，拿到急救箱'); assert.ok(!pops(g, 'a').some(t => /張換/.test(t)), '同一件事不顯示 2 次');
  g = setup(); at(g, 'a', 3, 2); at(g, 'c', 4, 2); at(g, 'b', 2, 2); const hit = (roll, use, target = 'c') => { g.turn('a'); const [k] = g.give('a', 'knife'); g.dice = [roll]; g.act('a', { type: 'attack', card: k, target }); const wait = pops(g, 'b').length; if (g.pending) { g.ans(use || {}); assert.equal(pops(g, 'b').length, wait + 1, '等結果出來才顯示'); } return other(g, ['b', 'd']).at(-1); };
  assert.equal(hit(1), 'A 用刀子攻擊 C，失敗'); g.give('b', 'shield'); assert.equal(hit(4, { use: 'shield' }, 'b'), 'A 用刀子攻擊 B，被擋下'); assert.equal(hit(4), 'A 用刀子攻擊 C，對方扣 4 滴血');
  const bite = roll => { g.turn('c'); g.dice = [roll]; g.act('c', { type: 'bite', target: 'a' }); if (g.pending) g.ans({}); return other(g, ['b', 'd']).at(-1); };
  assert.equal(bite(1), 'C 撕咬 A，失敗'); bite(3); assert.deepEqual(other(g, ['b', 'd']).slice(-3), ['C 撕咬 A，對方扣 7 滴血', 'A 變成喪屍', 'A 現身，是喪屍，血量 9 滴']);
  g = setup(); at(g, 'a', 3, 2); g.turn('a'); g.markers.clear(); g.markers.set(M.at(2, 4, 2), { id: 801, k: 'rope' }); g.act('a', { type: 'take', cell: M.at(2, 4, 2) }); g.turn('a'); g.drop(M.at(2, 3, 3), [{ id: 802, k: 'pistol', got: 1 }, { id: 803, k: 'steal', got: 1 }]); g.act('a', { type: 'pickup', cell: M.at(2, 3, 3) });
  assert.deepEqual(other(g), ['A 拿取 1 張任務物品', 'A 撿取地上的 2 張物品/功能卡']); assert.deepEqual(pops(g, 'a'), ['拿到繩索', '撿到手槍、順手牽羊']); assert.equal(g.view('b').logs.find(l => l.text === 'A 拿取標誌，找到 1 張任務物品').kind, 'found', '遊戲紀錄用黃底標出來'); assert.ok(!/繩索|手槍/.test(JSON.stringify(g.view('b').logs)), '別人看不到拿了什麼');
});
test('遊戲紀錄：扣血時寫出存活或出局，寫了出局就不再多 1 行，飛字照樣有', () => {
  const hit = (hp, f = () => {}) => { const g = setup(); at(g, 'a', 3, 2); at(g, 'b', 4, 2); at(g, 'c', 3, 3); g.P.b.hp = g.P.c.hp = hp; f(g); const from = g.logs.length, go = target => { g.turn('a'); const [k] = g.give('a', 'knife'); g.dice = [4]; g.act('a', { type: 'attack', card: k, target }); if (g.pending) g.ans({}); return g.logs.slice(from); }; return { g, go }; };
  const T = ls => ls.map(l => l.text), ups = ls => ls.flatMap(l => l.up || []).map(u => u[0] + u[1]);
  let ls = hit(6).go('b'); assert.ok(T(ls).includes('B 扣 4 滴血，存活')); assert.ok(!T(ls).some(t => /出局/.test(t)));
  ls = hit(4).go('b'); assert.ok(T(ls).includes('B 扣 4 滴血，出局')); assert.ok(!T(ls).includes('B 出局'), '不多寫 1 行'); assert.ok(T(ls).includes('A 出局'), '攻擊者不是因為扣血，照樣寫'); assert.deepEqual(ups(ls).filter(u => /出局/.test(u)), ['b出局', 'a出局']);
  let x = hit(3); ls = x.go('c'); assert.ok(T(ls).includes('C 扣 4 滴血，存活'), '喪屍王現身 +7，還活著'); assert.ok(!x.g.P.c.out); assert.ok(x.g.P.c.hp > 0);
  x = hit(3, g => { g.P.c.revealed = true; }); ls = x.go('c'); assert.ok(T(ls).includes('C 扣 4 滴血，出局')); assert.ok(!T(ls).includes('C 出局')); assert.ok(ups(ls).includes('c出局')); assert.ok(x.g.P.c.out);
  const bite = hp => { const g = setup(); at(g, 'c', 3, 2); at(g, 'b', 4, 2); g.P.c.revealed = true; g.P.b.hp = hp; g.turn('c'); g.dice = [3]; g.act('c', { type: 'bite', target: 'b' }); if (g.pending) g.ans({}); return T(g.logs); };
  assert.ok(bite(9).includes('B 扣 7 滴血，存活')); ls = bite(7); assert.ok(ls.includes('B 扣 7 滴血')); assert.ok(ls.some(t => /B .*變成喪屍/.test(t)), '變成喪屍不算出局');
  const g = setup(); g.P.a.hp = 5; g.P.a.poison = { by: 'c', toxic: false }; g.turn('a'); g.act('a', { type: 'end' }); assert.ok(T(g.logs).includes('A 感染中，扣 2 滴血，存活'));
});
test('下方的精簡文字：拿取標誌時不寫是物品卡還是功能卡，遊戲紀錄也一樣', () => {
  for (const k of ['medkit', 'viewer']) { const g = setup(); g.deck = [{ id: 701, k }]; at(g, 'a', 3, 2); g.turn('a'); g.markers.clear(); g.markers.set(M.at(2, 4, 2), 'card'); g.act('a', { type: 'take', cell: M.at(2, 4, 2) }); const l = g.view('b').logs.find(x => x.pop); assert.deepEqual([l.pop, l.text], ['A 拿取 1 張物品/功能卡', 'A 拿取標誌，抽了 1 張物品/功能卡']); }
});
test('下方的精簡文字：每一種可以使用的牌都寫出效果', () => {
  const say = (k, o = {}, before) => { const g = setup(); at(g, 'a', 3, 2); at(g, 'b', 4, 2); g.turn('a'); const [c] = g.give('a', k); g.give('b', 'knife'); if (before) before(g); const u = g.legal(g.P.a).cards[c]; g.act('a', { type: 'use', card: c, ...(u.players && { target: u.players[0] }), ...(u.cells && { cell: u.cells[0] }), ...(u.doors && { door: u.doors[0] }), ...o }); return g.view('d').logs.filter(l => l.pop)[0].pop; };
  assert.equal(say('web'), 'A 對 B 使用麻醉槍，使其下一回合最多走 2 步'); assert.equal(say('needle'), 'A 對 B 使用電擊槍，使其下一回合不能移動'); assert.equal(say('steal'), 'A 對 B 使用順手牽羊，抽走 1 張牌');
  assert.equal(say('viewer'), 'A 對 B 使用身分查驗，查看其身分、手牌和任務'); assert.equal(say('inspect'), 'A 對 B 使用情報交流，查看其身分，並互看任務'); assert.match(say('scroll'), /^A 用電梯磁扣，到.+的電梯$/); assert.equal(say('trap'), 'A 用狗便便，放在地上');
  assert.equal(say('antidote', {}, g => { g.P.a.poison = { by: 'c' }; }), 'A 用病毒血清，解除感染'); assert.equal(say('circle', { target: 'c' }, g => { at(g, 'c', 3, 3); g.P.c.revealed = true; }), 'A 對 C 使用捕獸夾，使其跳過下一回合');
  assert.match(say('chain', {}, g => { const d = Object.entries(M.doors).find(([, x]) => x.edges.length); g.P.a.pos = d[1].edges[0][0]; }), /^A 用鐵鍊封住/);
});
test('頭像上飛出的字：動作和結果各寫在誰頭上、什麼顏色；每個人看到的一樣，不洩漏是什麼牌', () => {
  const ups = (g, n = 1) => { const all = ['a', 'b', 'c', 'd'].map(id => g.view(id).logs.filter(l => l.up).slice(-n).flatMap(l => l.up.map(([id, t, c]) => id + c + ' ' + t))); for (const o of all) assert.deepEqual(o, all[0]); return all[0]; };
  let g = setup(); at(g, 'a', 3, 2); at(g, 'b', 4, 2); g.turn('a'); const [e, h, w, w2] = g.give('a', 'energy', 'medkit', 'knife', 'pistol'), [m] = g.give('b', 'medkit'); g.P.a.hp = g.P.a.maxHp - 2;
  g.act('a', { type: 'use', card: h }); assert.deepEqual(ups(g), ['ao 使用', 'ag +2🩸']); g.turn('a'); g.act('a', { type: 'use', card: e }); assert.deepEqual(ups(g), ['ao 使用', 'ab +5👟']);
  g.turn('a'); g.swap('a', 'b', [w, w2], [m]); assert.deepEqual(ups(g, 2), ['ao 交易', 'ab +1🃏'], '只有發起人；一提出就飛出交易，成交再飛張數');
  g.turn('a'); g.act('a', { type: 'trade', target: 'b' }); assert.deepEqual(ups(g), ['ao 交易'], '對方還沒回答就飛出'); g.ans({ agree: false }); assert.deepEqual(ups(g), ['bw 拒絕']);
  g = setup(); at(g, 'a', 3, 2); at(g, 'c', 4, 2); at(g, 'b', 2, 2); const hit = (roll, use, target = 'c') => { g.turn('a'); const [k] = g.give('a', 'knife'); g.dice = [roll]; g.act('a', { type: 'attack', card: k, target }); if (g.pending) g.ans(use || {}); return ups(g); };
  assert.deepEqual(hit(1), ['ar 攻擊', 'cw 沒打中']); g.give('b', 'shield'); assert.deepEqual(hit(4, { use: 'shield' }, 'b'), ['ar 攻擊', 'bg 擋下']); assert.deepEqual(hit(4), ['ar 攻擊', 'cr -4🩸']);
  const bite = roll => { g.turn('c'); g.dice = [roll]; g.act('c', { type: 'bite', target: 'a' }); if (g.pending) g.ans({}); };
  bite(1); assert.deepEqual(ups(g), ['cr 撕咬', 'aw 沒撕咬到']); bite(3); assert.deepEqual(ups(g, 2), ['cr 撕咬', 'ar -7🩸', 'ar 變成喪屍']);
  g = setup(); g.deck = [{ id: 701, k: 'viewer' }, { id: 702, k: 'medkit' }]; at(g, 'a', 3, 2); g.turn('a'); Object.assign(g.P.a, { role: 'locksmith', hUses: 1 }); g.markers.clear(); g.markers.set(g.P.a.pos, 'card'); g.act('a', { type: 'ability' }); g.act('a', { type: 'take', cell: g.P.a.pos });
  assert.deepEqual(ups(g), ['ao 拿取', 'ab +2🃏']); assert.ok(!/身分查驗|急救箱/.test(JSON.stringify(g.view('b').logs)));
});
test('做到任務會通知自己 1 次並標記已完成；東西沒了就取消，再湊齊會再通知；別人看不到，變成喪屍就取消', () => {
  const said = (g, id) => g.view(id).logs.filter(l => l.text === '你完成任務了').length, look = (g, id = 'a') => [g.view(id).me.done, said(g, id)];
  let g = setup(), a = g.P.a; a.mission = 1; at(g, 'a', 3, 2); at(g, 'b', 4, 2); g.turn('a'); const [r] = g.give('a', 'rope'); g.checkTasks(); assert.deepEqual(look(g), [false, 0], '只有 1 樣還不算');
  const [k] = g.give('b', 'hook'), [w] = g.give('a', 'knife'); g.swap('a', 'b', [w], [k]); assert.deepEqual(look(g), [true, 1], '第 5 輪、還沒到出口也算完成');
  g.checkTasks(); assert.deepEqual(look(g), [true, 1], '不重複通知'); for (const o of ['b', 'c', 'd']) assert.equal(said(g, o), 0);
  const c = a.hand.find(x => x.id === r); a.hand = a.hand.filter(x => x !== c); g.checkTasks(); assert.deepEqual(look(g), [false, 1]); a.hand.push(c); g.checkTasks(); assert.deepEqual(look(g), [true, 2]);
  a.zombie = true; g.checkTasks(); assert.deepEqual(look(g), [false, 2]);
  const done = (n, mission, set) => { const q = setup(n, 3); q.P.a.mission = mission; q.checkTasks(); assert.ok(!q.P.a.done, '任務 ' + mission); set(q, q.P.a); q.checkTasks(); return q.P.a.done; };
  for (const [m, ks] of [[3, ['silver']], [4, ['map1', 'map3']], [6, ['gold']], [7, ['rope', 'hook']], [8, ['gloves', 'hammer']], [9, ['rope', 'circle', 'map2']]]) assert.ok(done(4, m, q => q.give('a', ...ks)), '任務 ' + m);
  assert.ok(!done(4, 4, q => q.give('a', 'map1'))); assert.ok(!done(4, 9, q => q.give('a', 'rope', 'hook', 'rope')), '同樣的只算 1 樣');
  assert.ok(done(6, 5, q => { q.round = 8; })); assert.ok(done(6, 10, (q, p) => { p.slayer = true; })); assert.ok(done(4, 11, (q, p) => { p.cages = 1; }));
  g = setup(4, 3); a = g.P.a; a.mission = 11; g.reveal(g.P.c); at(g, 'a', 3, 2); at(g, 'c', 4, 2); g.turn('a'); const [t] = g.give('a', 'circle'); g.act('a', { type: 'use', card: t, target: 'c' }); assert.deepEqual(look(g), [true, 1]);
});
test('任務 10、11：現身的喪屍都出局也算完成，不管是誰打死的，至少要 1 隻；躲著的不算，又有喪屍現身就取消', () => {
  for (const [n, m] of [[4, 10], [4, 11], [6, 10], [6, 11]]) {
    const g = setup(n), { a, b, c } = g.P; a.mission = m; b.zombie = true;
    g.checkTasks(); assert.ok(!a.done, '還沒有喪屍現身'); g.reveal(c); g.checkTasks(); assert.ok(!a.done); g.kill(c); g.checkTasks(); assert.ok(a.done, 'b 還躲著，不用管'); assert.ok(g.view('a').me.done); assert.equal(g.view('a').logs.filter(l => l.text === '你完成任務了').length, 1);
    g.reveal(b); g.checkTasks(); assert.ok(!a.done, '又有喪屍現身'); g.kill(b); g.checkTasks(); assert.ok(a.done);
    g.turn('d'); g.act('d', { type: 'end' }); for (let i = 0; i < n && g.cur !== a && !a.escaped; i++) g.act(g.cur.id, { type: 'end' });
    assert.equal(a.escaped, 0, '不會立刻逃出');
    assert.equal(g.legal(a).mission, null, '要走到大門'); a.pos = M.exits.gate.cells[0]; g.act('a', { type: 'mission' }); assert.equal(a.escaped, 1);
  }
});
test('喪屍捕手：用捕獸夾困住 1 次，第 5 輪起到大門用行動逃出；不會當場逃出，前 4 輪困住也算，變成喪屍就作廢，警察的拘留不算', () => {
  const gate = M.exits.gate.cells[0], go = g => { g.turn('a'); g.P.a.pos = gate; return g.legal(g.P.a).mission; };
  for (const n of [4, 6, 7]) for (const round of [3, 5]) {
    const g = setup(n, round), a = g.P.a; a.mission = 11; g.reveal(g.P.c); at(g, 'a', 3, 2); at(g, 'c', 4, 2);
    a.pos = gate; assert.ok(!g.legal(a).mission, '還沒困住過，到大門也不能逃'); at(g, 'a', 3, 2);
    const [k] = g.give('a', 'circle'); g.act('a', { type: 'use', card: k, target: 'c' }); assert.equal(a.cages, 1); assert.ok(!g.over && !g.P.a.escaped, '不會當場逃出'); assert.ok(!g.legal(a).mission, '要走到大門');
    if (round < 5) { assert.ok(!go(g), '第 5 輪起才能逃'); g.round = 5; g.startTurn(); assert.ok(!g.over && !g.P.a.escaped); }
    a.zombie = true; assert.ok(!go(g)); a.zombie = false; assert.ok(go(g)); g.act('a', { type: 'mission' });
    assert.equal(g.P.a.escaped, 1);
  }
  const g = setup(4, 5); Object.assign(g.P.a, { mission: 11, role: 'priest' }); g.reveal(g.P.c); at(g, 'a', 3, 2); at(g, 'c', 4, 2); g.act('a', { type: 'ability', target: 'c' }); assert.equal(g.P.c.trapped, 1); assert.equal(g.P.a.cages, 0); assert.ok(!go(g));
  g.P.c.skipNext = false; at(g, 'a', 3, 2); assert.equal(g.legal(g.P.a).ability, null, '被困過的，拘留無效');
});
test('終結病毒：帶病毒血清在實驗室連續停留 5 回合就逃出；離開、失去病毒血清重新算；4～7 人局都會發到任務 5、12', () => {
  const start = () => { const g = setup(6, 5); g.P.a.mission = 12; g.give('a', 'antidote'); at(g, 'a', 3, 3, 4); return g; };
  const stay = (g, n) => { for (let i = 0; i < n; i++) { g.turn('a'); g.act('a', { type: 'end' }); } };
  let g = start(); stay(g, 4); assert.equal(g.P.a.lab, 4); assert.ok(!g.over && !g.P.a.escaped); assert.equal(g.view('b').me.lab, 0); stay(g, 1); assert.equal(g.P.a.escaped, 1);
  g = start(); stay(g, 4); at(g, 'a', 8, 4, 4); stay(g, 1); assert.equal(g.P.a.lab, 0); at(g, 'a', 3, 3, 4); stay(g, 4); assert.ok(!g.over && !g.P.a.escaped, '離開過要重新算');
  g = start(); stay(g, 4); const kept = g.P.a.hand.splice(0); stay(g, 1); assert.equal(g.P.a.lab, 0); g.P.a.hand.push(...kept); stay(g, 4); assert.ok(!g.over && !g.P.a.escaped, '沒有病毒血清不算');
  g = start(); stay(g, 4); g.P.a.zombie = true; stay(g, 1); assert.ok(!g.over && !g.P.a.escaped, '變成喪屍就作廢');
  g = start(); g.round = 4; stay(g, 5); assert.ok(!g.over && !g.P.a.escaped, '第 5 輪起才能逃出'); g.round = 5; stay(g, 1); assert.equal(g.P.a.escaped, 1);
  for (const n of [4, 5, 6, 7]) { const seen = new Set(); for (let i = 0; i < 200; i++) { const l = new Game([...'abcdefg'].slice(0, n).map(id => ({ id, name: id }))).players.map(p => p.mission); assert.equal(new Set(l).size, n); assert.ok(l.includes(2), '每場都有喪屍王'); l.forEach(m => seen.add(m)); } assert.equal(seen.size, 12, `${n} 人局 12 種任務都會出現`); }
});
test('物品在哪個房間的表：依離大廳起始格的步數，近的排前面', () => {
  const far = M.starts.map(c => M.reach(c, 99)), steps = r => Math.min(...M.spots.filter(c => M.cells[c].room === r).flatMap(c => far.map(d => d.get(c).d)));
  const rows = HOMES.map(h => h.rooms.map(steps)), up = (a, b) => { for (let i = 0; i < 2; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  for (const r of rows) assert.deepEqual(r, [...r].sort((a, b) => a - b)); assert.deepEqual(rows, [...rows].sort(up));
});
test('繩索和安全扣 2 張、其他任務物品每種 1 張，一般模式沒有病毒和功能卡；任務物品和狙擊槍、散彈槍各在指定的房間，同一種的 2 張不在同一間；鐵鍊、運動鞋、防彈衣和瘋狂模式的功能卡都是 2 張，急救箱 3 張，瘋狂模式病毒 4～7 人局是 1、1、2、2 張，病毒血清 6～7 人局 4 張、其他 2 張，每人發 3 張，標誌放滿 41 個圓圈；開局的牌是物品卡和瘋狂模式的功能卡混在一起發，不會有任務物品和病毒', () => {
  let dealt = 0;
  for (const mode of ['normal', 'crazy']) for (const n of [4, 5, 6, 7]) for (let i = 0; i < 20; i++) {
    const g = new Game(Array.from({ length: n }, (_, k) => ({ id: 'p' + k, name: 'P' + k })), Math.random, mode), crazy = mode === 'crazy';
    const fixed = [...g.markers].filter(([, k]) => k.k), room = k => fixed.filter(([, c]) => c.k === k).map(([c]) => M.cells[c].room);
    assert.deepEqual(fixed.map(([, c]) => c.k).sort(), [...Object.keys(CARDS).filter(k => CARDS[k][2] === 'task').flatMap(k => (['rope', 'hook'].includes(k) ? [k, k] : [k])), 'shotgun', 'sniper'].sort());
    for (const { cards, rooms } of HOMES) { const at = cards.map(room), all = at.flat(); assert.ok(at.every(l => new Set(l).size === l.length), '同一種不會放在同一間'); assert.ok(all.every(r => rooms.includes(r))); if (all.length < rooms.length) assert.equal(all.length, 1); else assert.deepEqual([...all].sort(), rooms.flatMap(r => Array(all.length / rooms.length).fill(r)).sort(), '每個房間一樣多'); }
    assert.ok(![...g.deck, ...g.players.flatMap(p => p.hand)].some(c => CARDS[c.k][2] === 'task' || ['sniper', 'shotgun'].includes(c.k)));
    assert.ok(!JSON.stringify(g.view('p0').markers).includes('k'), '看不到標誌裡是什麼');
    for (const [k, c] of [['chain', 2], ['vest', 2], ['shoes', 2], ['medkit', 3], ['antidote', n > 5 ? 4 : 2], ['virus', crazy ? [1, 1, 2, 2][n - 4] : 0], ['viewer', crazy ? 2 : 0], ['inspect', crazy ? 2 : 0], ['steal', crazy ? 2 : 0], ['shield', crazy ? 2 : 0]]) assert.equal([...g.deck, ...g.players.flatMap(p => p.hand)].filter(x => x.k === k).length, c);
    assert.equal(g.markers.size, 41); assert.equal(M.spots.length, 41); assert.equal([...g.markers.values()].filter(k => k === 'card').length, 27);
    assert.equal(g.deck.length + n * 3, (crazy ? [37, 37, 40, 40] : [28, 28, 30, 30])[n - 4]); assert.ok(!g.players.some(p => p.hand.some(c => c.k === 'virus')));
    for (const p of g.players) { assert.equal(p.hand.length, 3); assert.ok(p.hand.every(c => ['tool', 'func'].includes(CARDS[c.k][2]) || ['knife', 'pistol'].includes(c.k))); dealt += p.hand.filter(c => CARDS[c.k][2] === 'func').length; }
  }
  assert.ok(dealt > 0, '開局會發到功能卡');
});
test('喪屍帶著運動鞋也不會多走，只有自己的能力有用；一般模式沒有毫髮無傷，擋不了就不詢問，瘋狂模式一律詢問', () => {
  const g = setup(), p = g.P.a, max = x => { Object.assign(p, { zombie: false, revealed: false, role: 'doctor', hand: [] }, x); const n = g.moveMax(p); g.give('a', 'shoes'); return [n, g.moveMax(p)]; };
  assert.deepEqual([max({}), max({ zombie: true }), max({ zombie: true, revealed: true }), max({ zombie: true, revealed: true, role: 'messenger' })], [[6, 8], [6, 6], [5, 5], [7, 7]]);
  for (const [mode, role, asked] of [['normal', 'doctor', false], ['normal', 'guard', true], ['crazy', 'doctor', true], ['crazy', 'guard', true]]) {
    const g = setup(4, 3), { b, c } = g.P; g.mode = mode; Object.assign(b, { role, zombie: false, hp: 7, hUses: 1, poison: null }); g.d6 = () => 3; g.reveal(c); g.pending = null; b.pos = M.at(2, 5, 4); c.pos = M.at(2, 6, 4);
    g.bite(c, b); assert.equal(!!(g.pending && g.pending.kind === 'defend'), asked, mode + role); assert.equal(b.hp, asked ? 7 : 3);
  }
});
test('鐵鍊：全場同時最多封 2 扇；封過的門不能再封；拆的時候選哪扇就拆哪扇', () => {
  const g = setup(), a = g.P.a, by = c => M.doors.filter(d => d.edges.some(e => e.includes(c))).map(d => d.id);
  const cell = M.doors.flatMap(d => d.edges.flat()).find(c => by(c).length > 1); let x, y;
  if (cell !== undefined) { [x, y] = by(cell); a.pos = cell; } else { x = 0; y = 1; a.pos = M.doors[0].edges[0][0]; }
  const [r1, r2, r3] = g.give('a', 'chain', 'chain', 'chain'); g.act('a', { type: 'use', card: r1, door: x });
  assert.ok(!(g.cardUse(a, 'chain') || { doors: [] }).doors.includes(x), '同一扇不能封 2 次'); assert.throws(() => g.act('a', { type: 'use', card: r2, door: x }));
  a.pos = M.doors[y].edges[0][0]; g.act('a', { type: 'use', card: r2, door: y }); assert.deepEqual(g.view('b').roped, [x, y]);
  for (const d of [x, y]) for (const [p, q] of M.doors[d].edges) assert.ok(!M.adjacent(p, q, g.roped) && M.adjacent(p, q, []), '2 扇都不能通過');
  a.pos = M.doors.find(d => d.id !== x && d.id !== y).edges[0][0]; assert.equal(g.cardUse(a, 'chain'), null, '第 3 扇不能封'); assert.ok(a.hand.some(c => c.id === r3));
  g.turn('a'); a.pos = M.doors[x].edges[0][0]; assert.ok(g.legal(a).unrope.includes(x)); g.act('a', { type: 'unrope', door: x }); assert.deepEqual(g.roped, [y]); assert.ok(a.hand.some(c => c.id === r1) && !a.hand.some(c => c.id === r2)); assert.ok(g.logs.some(l => /^A 拆除了.+的鐵鍊並收走$/.test(l.text)));
  const z = g.P.c; z.revealed = true; g.turn('c'); z.pos = M.doors[y].edges[0][0]; g.act('c', { type: 'unrope', door: y }); assert.deepEqual(g.roped, []); // 已現身的喪屍是破門，鐵鍊掉在腳下
  assert.ok(g.logs.some(l => /^C 破開.+的門，鐵鍊掉在他腳下$/.test(l.text)) && g.piles.get(z.pos).some(c => c.id === r2) && !z.hand.length);
});
test('鐵鍊：拆掉後收到手上，可以再封；2 雙運動鞋只加 2；2 張防彈衣只減 2，手套不減', () => {
  const g = setup(); const [r1] = g.give('a', 'chain'); g.P.a.pos = M.doors[0].edges[0][0];
  g.act('a', { type: 'use', card: r1, door: 0 }); assert.equal(g.P.a.hand.length, 0); { const n = g.legal(g.P.a).max; g.give('a', 'shoes', 'shoes'); assert.equal(g.legal(g.P.a).max, n + 2); g.P.a.hand = []; } g.turn('a'); g.act('a', { type: 'unrope' }); assert.ok(g.legal(g.P.a).cards[r1]);
  const h = setup(); const [k] = h.give('a', 'knife'); h.give('b', 'gloves', 'vest', 'vest'); at(h, 'a', 3, 2); at(h, 'b', 4, 2); h.dice = [3]; h.act('a', { type: 'attack', card: k, target: 'b' }); if (h.pending) h.ans({}); assert.equal(h.P.b.hp, 5);
});
test('規則書寫明的疊加和限制：能量飲料 +10、衝刺 +6、2 次咬人之間不能走、劇毒會加重感染', () => {
  let g = setup(), a = g.P.a; const max = g.legal(a).max;
  for (const c of g.give('a', 'energy', 'energy')) g.act('a', { type: 'use', card: c }); assert.equal(g.legal(a).max, max + 10); assert.equal(a.next.bonus, 10);
  g = setup(); a = g.P.a; Object.assign(a, { role: 'messenger', hUses: 1 }); g.act('a', { type: 'ability' }); assert.equal(g.legal(a).max, max + 6);
  g = setup(); g.turn('c'); at(g, 'c', 5, 5); at(g, 'a', 6, 5); assert.deepEqual(g.legal(g.P.c).bite, ['a']);
  g.dice = [1]; g.act('c', { type: 'bite', target: 'a' }); assert.deepEqual(g.legal(g.P.c).bite, ['a'], '喪屍王可以再咬 1 次');
  const c = g.legal(g.P.c).moves.find(x => M.adjacent(x, g.P.a.pos)); g.act('c', { type: 'move', cell: c }); assert.deepEqual(g.legal(g.P.c).bite, [], '走過就不能再咬');
  g = setup(); a = g.P.a; Object.assign(g.P.b, { zombie: true, role: 'doctor' }); a.hp = 7; a.poison = { by: 'c', toxic: false }; g.turn('b'); at(g, 'b', 3, 2); at(g, 'a', 4, 2); g.dice = [3]; g.act('b', { type: 'bite', target: 'a' }); if (g.pending) g.ans({}); assert.equal(a.poison.toxic, true);
});

test('距離 2 以上的武器、牌和能力可以斜向，只有誘惑要在同一直線；距離 1 還是要相鄰', () => {
  const g = setup(), put = (c, r) => { at(g, 'b', 4 + c, 1 + r); }; at(g, 'a', 4, 1); at(g, 'c', 0, 8, 0); at(g, 'd', 1, 8, 0); g.turn('a');
  const [v, w, n, p, k, s] = g.give('a', 'viewer', 'web', 'needle', 'pistol', 'knife', 'steal'); g.give('b', 'medkit');
  const can = id => { const L = g.legal(g.P.a); return !!((L.weapons[id] || []).includes('b') || L.cards[id] && L.cards[id].players.includes('b')); };
  put(1, 1); assert.deepEqual([v, w, n, p, k, s].map(can), [true, true, true, true, false, false], '斜對角是距離 2');
  put(2, 2); assert.deepEqual([v, w, n, p].map(can), [true, true, false, true], '橫 2 直 2 是距離 4');
  put(3, 2); assert.deepEqual([v, w, n, p].map(can), [false, false, false, true], '橫 3 直 2 是距離 5');
  put(1, 0); assert.deepEqual([k, s].map(can), [true, true]);
  // 能力：偵探 4、富商主動交易 3、喪屍王同類轉化 2、獵人喪屍飛撲 2
  const role = (r, o = {}) => Object.assign(g.P.a, { role: r, zombie: false, revealed: false, king: false }, o), L = () => g.legal(g.P.a);
  role('detective'); put(2, 2); assert.deepEqual(L().ability.players, ['b']); role('merchant'); put(2, 1); assert.deepEqual(L().trade, ['b']); put(2, 2); assert.deepEqual(L().trade, []);
  role('doctor', { zombie: true, king: true }); put(1, 1); assert.deepEqual(L().kingFlip, ['b']); role('hunter', { zombie: true, revealed: true }); assert.deepEqual(L().bite, ['b']);
  role('doctor', { zombie: true, revealed: true }); assert.deepEqual(L().bite, [], '一般撕咬要相鄰');
  // 誘惑：同一直線才能拉
  role('locksmith', { zombie: true, revealed: true }); assert.equal(L().ability, null); put(2, 1); assert.equal(L().ability, null); put(3, 0); assert.deepEqual(L().ability.players, ['b']);
  g.act('a', { type: 'ability', target: 'b' }); assert.equal(g.P.b.pos, M.at(2, 5, 1), '拉到旁邊，移動 2 格');
});
test('喪屍的能力發揮作用時都寫進遊戲紀錄，沒有作用就不寫', () => {
  const said = g => g.logs.filter(l => l.kind === 'skill').map(l => l.text);
  const bite = (role, dice, more = () => {}) => { const g = setup(); Object.assign(g.P.a, { role, zombie: true, hand: [] }); g.reveal(g.P.a); g.P.a.pos = M.at(2, 3, 3); g.P.b.pos = M.at(2, 4, 3); g.P.b.hand = []; more(g); g.dice = [dice]; g.act('a', { type: 'bite', target: 'b' }); while (g.pending) g.respond(g.pending.pid, g.pending.id, {}); return said(g); };
  assert.deepEqual(bite('doctor', 3), ['A 的劇毒：B 每回合改扣 3 滴血']); assert.deepEqual(bite('doctor', 1), []); assert.deepEqual(bite('doctor', 3, g => { g.P.b.poison = { by: 'a', toxic: true }; g.P.b.hp = 6; }), [], '已經是劇毒就不再寫');
  assert.deepEqual(bite('alchemist', 3), ['A 的消極：B 下一回合移動 −3']); assert.deepEqual(bite('detective', 3, g => g.give('b', 'rope')), ['A 的搜刮：B 掉了 1 張手牌在腳下']); assert.deepEqual(bite('detective', 3), []);
  assert.deepEqual(bite('mage', 5), ['A 的突變：擲出 5點也會直接變成喪屍']); assert.deepEqual(bite('mage', 6), [], '6 本來就會'); assert.deepEqual(bite('guard', 5), []);
  assert.deepEqual(bite('hunter', 3, g => { g.P.b.pos = M.at(2, 5, 3); }), ['A 的飛撲：從距離 2 撕咬 B']); assert.deepEqual(bite('hunter', 3), [], '相鄰時不是飛撲');
  // 擲出 6（突變是 5 或 6）：同一行就寫出直接變喪屍；對方其實是喪屍就不寫
  const line = (role, dice, more) => { let g; bite(role, dice, x => { g = x; if (more) more(x); }); return g.logs.find(l => l.text.includes(`擲出 ${dice}點`) && l.kind === 'hit').text; };
  assert.equal(line('guard', 6), 'A 撕咬 B，擲出 6點，直接變喪屍'); assert.equal(line('mage', 5), 'A 撕咬 B，擲出 5點，直接變喪屍'); assert.equal(line('guard', 5), 'A 撕咬 B，擲出 5點'); assert.equal(line('guard', 6, g => { g.P.b.zombie = true; }), 'A 撕咬 B，擲出 6點');
  const shot = role => { const g = setup(), [s] = g.give('a', 'sniper'); g.P.c.role = role; g.reveal(g.P.c); g.dice = [3]; g.act('a', { type: 'attack', card: s, target: 'c' }); return said(g); };
  assert.deepEqual(shot('guard'), ['C 的厚皮：武器傷害 −1']); assert.deepEqual(shot('doctor'), []);
  const run = (...ds) => { const g = setup(); Object.assign(g.P.a, { role: 'messenger', zombie: true, hand: [], pos: M.at(0, 0, 0) }); g.reveal(g.P.a); g.markers.clear(); for (const d of ds) g.act('a', { type: 'move', cell: M.at(0, d, 0) }); return said(g); };
  assert.deepEqual(run(5), [], '5 步以內還沒用到'); assert.deepEqual(run(3, 6, 7), ['A 的狂奔：這回合移動 +2'], '一回合只寫 1 次');
});
test('看穿、收到病毒、抽到病毒：只知道對方是喪屍，不知道是喪屍王；看到任務牌才知道', () => {
  const mk = () => { const g = setup(5); g.P.b.role = 'detective'; g.P.b.hUses = 1; return g; }, seen = (g, p) => { const v = g.view(p); return [v.me.know.c, v.players.find(x => x.id === 'c').king, v.logs.some(l => /喪屍王/.test(l.text)), v.me.peeks.some(k => k.mission)]; };
  let g = mk(); assert.ok(g.P.c.king && !g.P.c.revealed); g.turn('b'); g.act('b', { type: 'ability', target: 'c' }); assert.deepEqual(seen(g, 'b'), ['zombie', undefined, false, false], '看穿');
  assert.ok(g.view('c').logs.some(l => /知道你是喪屍$/.test(l.text)), '喪屍王也知道對方只看到喪屍');
  for (const anti of [true, false]) { g = mk(); if (anti) g.give('b', 'antidote'); g.gainVirus(g.P.b, { id: 990, k: 'virus' }, g.P.c, anti); assert.deepEqual(seen(g, 'b'), ['zombie', undefined, false, false], '收到病毒'); }
  g = mk(); let [i] = g.give('b', 'steal'); g.P.c.hand = [{ id: 991, k: 'virus', got: 1 }]; g.turn('b'); g.act('b', { type: 'use', card: i, target: 'c' }); assert.deepEqual(seen(g, 'b').slice(0, 2), ['zombie', undefined], '順手牽羊');
  g = mk(); [i] = g.give('b', 'viewer'); g.turn('b'); g.act('b', { type: 'use', card: i, target: 'c' }); assert.equal(g.view('b').me.know.c, 'king', '身分查驗看得到任務牌');
  g.learn(g.P.b, g.P.c); assert.equal(g.view('b').me.know.c, 'king', '已經知道的不會忘記');
  g = mk(); g.P.c.revealed = true; g.learn(g.P.b, g.P.c); assert.equal(g.P.b.know.c, 'king', '現身的喪屍王大家都知道');
});
test('遊戲紀錄的開頭：本局設定、本局角色、遊戲開始、擲骰決定先後', () => {
  for (const [mode, name] of [['normal', '一般模式'], ['crazy', '瘋狂模式']]) for (const n of [4, 7]) {
    const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), undefined, mode), t = g.view('p0').logs.map(l => l.text);
    assert.equal(t[0], '本局設定：' + name); assert.match(t[1], /^本局角色：/);
    assert.deepEqual(t[1].slice(5).split('、').sort(), g.players.map(p => ROLES[p.role].name).sort(), '每位玩家的角色各 1 次');
    assert.equal(t[2], '所有玩家確認身份與任務，遊戲開始！'); assert.match(t[3], new RegExp('^擲骰決定先後：(P\\d [1-6]點、?){' + n + '}$')); assert.ok(!t.some(x => /^這場是/.test(x))); assert.ok(t.includes(`由 ${g.cur.name} 開始順時針行動`));
  }
});
