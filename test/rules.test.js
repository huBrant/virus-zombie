'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game } = require('../game');
const M = require('../map');

// 建立固定局面：a 先手、其他人依序。dice 為之後的擲骰結果
function setup(n = 4, round = 5) {
  const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'abcdefg'[i], name: 'ABCDEFG'[i] })));
  g.first = 0; g.turnIdx = 0; g.round = round; g.pending = null; g.over = null;
  const roles = ['doctor', 'messenger', 'locksmith', 'merchant', 'hunter', 'guard', 'mage'], ms = [3, 1, 2, 10, 5, 13, 8];
  g.players.forEach((p, i) => Object.assign(p, { role: roles[i], mission: ms[i], king: ms[i] === 2, zombie: ms[i] === 2, hand: [], pos: M.at(0, 4 + i, 9), moved: false, acted: false, hUses: 2, zUses: 2, now: { bonus: 0, slow: 0 }, next: { bonus: 0, slow: 0 } }));
  g.dice = []; g.d6 = () => { assert.ok(g.dice.length, '骰子用完'); return g.dice.shift(); };
  g.traps.clear();
  let id = 900;
  g.give = (p, ...ks) => ks.map(k => { const c = { id: id++, k, got: 1 }; g.byId(p).hand.push(c); return c.id; });
  g.turn = p => { g.turnIdx = g.byId(p).seat; Object.assign(g.byId(p), { moved: false, steps: 0, halt: '', acted: false, bites: 0, extra: 0 }); };
  g.ans = r => g.respond(g.pending.pid, g.pending.id, r);
  g.P = Object.fromEntries(g.players.map(p => [p.id, p]));
  return g;
}
const at = (g, p, c, r, f = 0) => { g.P[p].pos = M.at(f, c, r); };

test('地圖：距離、門、牆、樓梯', () => {
  const a = M.at;
  assert.equal(M.lineDist(a(0, 4, 2), a(0, 5, 2)), 1);
  assert.equal(M.lineDist(a(0, 4, 1), a(0, 5, 1)), Infinity);
  assert.equal(M.lineDist(a(0, 7, 5), a(0, 7, 14)), 9);
  assert.equal(M.lineDist(a(0, 7, 5), a(0, 7, 6), 3), Infinity);
  assert.equal(M.lineDist(a(0, 8, 5), a(0, 8, 6), 3), Infinity, '並排兩扇算同一扇');
  assert.equal(M.reach(a(0, 11, 6), 1).has(a(1, 0, 6)), true);
  assert.equal(M.adjacent(a(0, 11, 6), a(1, 0, 6)), false);
});
test('武器：骰 1 失敗、手槍傷害、手套、鐵鎚', () => {
  const g = setup(); const [c] = g.give('a', 'pistol'); g.give('a', 'hammer'); g.give('b', 'gloves');
  g.dice = [5]; g.act('a', { type: 'attack', card: c, target: 'b' }); g.ans({});
  assert.equal(g.P.b.hp, 7 - (5 + 1 - 2));
  g.turn('a'); g.dice = [1]; g.act('a', { type: 'attack', card: c, target: 'b' });
  assert.equal(g.P.b.hp, 3); assert.equal(g.pending, null);
});
test('打死人類：兩人都出局，換下一位', () => {
  const g = setup(); const [c] = g.give('a', 'sniper'); g.dice = [3];
  g.act('a', { type: 'attack', card: c, target: 'b' }); g.ans({});
  assert.ok(g.P.a.out && g.P.b.out); assert.equal(g.cur.id, 'c'); assert.ok(!g.over);
});
test('喪屍王：狙擊槍扣 10，未現身時剩 4', () => {
  const g = setup(); const [c] = g.give('a', 'sniper'); g.dice = [3];
  g.act('a', { type: 'attack', card: c, target: 'c' }); g.ans({});
  assert.equal(g.P.c.hp, 4); assert.ok(g.P.c.revealed && !g.P.c.out);
  g.turn('a'); g.dice = [6]; g.act('a', { type: 'attack', card: c, target: 'c' });
  assert.ok(g.P.c.out && !g.P.a.out); assert.equal(g.P.a.kingKills, 1);
});
test('喪屍王和同伴互打到歸零：無效且都現身', () => {
  const g = setup(); g.P.b.zombie = true; g.P.b.hp = 3; const [c] = g.give('c', 'knife'); g.turn('c'); g.dice = [4];
  g.act('c', { type: 'attack', card: c, target: 'b' }); g.ans({});
  assert.equal(g.P.b.hp, 3); assert.ok(g.P.b.revealed && g.P.c.revealed); assert.equal(g.P.c.hp, 14);
});
test('咬人：4 點＋中毒，兩個回合後變喪屍並計 3 分', () => {
  const g = setup(4, 3); g.turn('c'); g.dice = [2];
  g.act('c', { type: 'bite', target: 'd' }); g.ans({});
  assert.equal(g.P.d.hp, 3); assert.ok(g.P.d.poison); assert.ok(g.P.c.revealed);
  assert.deepEqual(g.legal(g.P.c).bite, []);
  g.act('c', { type: 'end' }); g.act('d', { type: 'end' }); assert.equal(g.P.d.hp, 1);
  g.turn('d'); g.act('d', { type: 'end' });
  assert.ok(g.P.d.zombie && g.P.d.revealed); assert.equal(g.P.d.hp, 7); assert.deepEqual(g.P.d.infectedBy, { by: 'c', how: 'bite' });
});
test('喪屍王第 5 輪起咬 2 次、7 點；盾牌擋整個回合', () => {
  const g = setup(); g.turn('c'); g.give('b', 'shield'); g.dice = [6, 3];
  g.act('c', { type: 'bite', target: 'b' }); g.ans({ use: 'shield' });
  g.act('c', { type: 'bite', target: 'b' });
  assert.equal(g.P.b.hp, 7); assert.ok(!g.P.b.poison && !g.P.b.zombie);
  assert.throws(() => g.act('c', { type: 'bite', target: 'b' }));
});
test('喪屍王前 2 輪不能攻擊，第 5 輪前不能翻牌感染', () => {
  const g = setup(4, 2); g.turn('c'); g.give('c', 'knife');
  const L = g.legal(g.P.c); assert.deepEqual([L.bite, L.weapons, L.kingFlip], [[], {}, []]);
});
test('翻牌感染：直接現身、無法防禦', () => {
  const g = setup(); g.turn('c'); g.give('d', 'shield', 'antidote', 'hook');
  g.act('c', { type: 'kingFlip', target: 'd' });
  assert.ok(g.P.d.revealed && g.P.c.revealed); assert.equal(g.piles.get(g.P.d.pos).length, 1); assert.equal(g.P.c.hp, 14);
});
test('交易傳病毒：不能退回、隔 1 輪才能再傳、2 分', () => {
  const g = setup(); g.turn('c'); const [v, k] = g.give('c', 'virus', 'knife');
  g.act('c', { type: 'trade', target: 'd', cards: [v, k] });
  g.ans({ accept: [], give: [] });
  assert.ok(g.P.d.zombie && !g.P.d.revealed); assert.deepEqual(g.P.d.hand.map(c => c.k), ['virus']);
  assert.equal(g.P.c.hand.length, 1); assert.equal(g.P.c.know.d, 'zombie'); assert.ok(!g.view('a').logs.some(l => /病毒/.test(l.text)));
  g.turn('d'); assert.throws(() => g.act('d', { type: 'trade', target: 'c', cards: [v] }), /第 7 輪/);
});
test('解毒劑抵銷病毒，任務 5 帶殘頁逃出', () => {
  const g = setup(6); g.turn('c'); const [v] = g.give('c', 'virus'); g.give('d', 'antidote'); g.P.d.mission = 5;
  g.act('c', { type: 'trade', target: 'd', cards: [v] }); g.ans({ antidote: true, accept: [], give: [] });
  assert.ok(!g.P.d.zombie && g.P.d.vaccine);
  g.act('c', { type: 'end' }); at(g, 'd', 7, 15); assert.equal(g.legal(g.P.d).mission, null);
  g.give('d', 'map1'); g.act('d', { type: 'mission' }); assert.equal(g.over.winner, 'human');
});
test('身分查驗：人類查到喪屍要現身；喪屍王查驗感染不曝光', () => {
  let g = setup(); let [i] = g.give('b', 'inspect'); g.turn('b');
  g.act('b', { type: 'use', card: i, target: 'c' }); assert.ok(g.P.c.revealed);
  g = setup(); [i] = g.give('c', 'inspect'); g.turn('c');
  g.act('c', { type: 'use', card: i, target: 'd' }); g.ans({ use: true });
  assert.ok(g.P.d.zombie && !g.P.d.revealed && !g.P.c.revealed); assert.equal(g.P.d.know.c, 'king');
  assert.ok(!g.view('a').logs.some(l => /感染/.test(l.text)));
});
test('任務逃出：4 步內的人類跟著逃，積分正確', () => {
  const g = setup(); g.P.a.kills = 1; g.give('a', 'gold', 'silver'); at(g, 'a', 7, 15); at(g, 'b', 7, 12); at(g, 'c', 8, 15); at(g, 'd', 0, 0);
  g.act('a', { type: 'mission' });
  assert.deepEqual(g.over.rows.map(r => r.score), [13, 4, 0, 0]); assert.ok(g.over.rows[0].titles.includes('逃脫王'));
});
test('第 4 輪以前不能逃出；只有 1 樣物品不能逃出，也沒有硬闖', () => {
  let g = setup(4, 4); g.give('a', 'gold', 'silver'); at(g, 'a', 7, 16); assert.equal(g.legal(g.P.a).mission, null);
  g = setup(); const [c] = g.give('a', 'gold'); at(g, 'a', 7, 16); assert.equal(g.legal(g.P.a).mission, null);
  assert.throws(() => g.act('a', { type: 'break', exit: 'gate', card: c }), /無效的指令/);
});
test('魔術陣儀式：要魔術陣和任意 1 把鑰匙，兩個回合各做 1 次', () => {
  for (const key of ['gold', 'silver']) {
    const g = setup(), a = g.P.a; a.mission = 6; a.pos = M.exits.altar.cells[0]; g.give('a', 'circle'); assert.equal(g.legal(a).mission, null);
    const [k] = g.give('a', key); g.act('a', { type: 'mission' }); assert.ok(a.ritual && !g.over);
    g.turn('a'); const card = g.take(a, k); assert.equal(g.legal(a).mission, null, '第 2 次也要有鑰匙');
    a.hand.push(card); g.act('a', { type: 'mission' }); assert.equal(g.over.winner, 'human');
  }
});
test('攻擊、咬人、執行任務不能夾在移動中間', () => {
  const far = g => { at(g, 'c', 0, 16); at(g, 'd', 1, 16); }, step = (g, p) => { const L = g.legal(g.P[p]); g.act(p, { type: 'move', cell: L.moves.find(c => L.dist[c] === 1 && M.lineDist(c, g.P.b.pos) < 5) }); };
  // 先走再攻擊：剩下的步數作廢，也不能靠鞋子或能量藥劑接著走
  let g = setup(); far(g); at(g, 'a', 5, 9); at(g, 'b', 7, 9); let [w, e] = g.give('a', 'pistol', 'energy'); step(g, 'a'); if (!g.legal(g.P.a).weapons[w]) at(g, 'a', 6, 9);
  g.dice = [1]; g.act('a', { type: 'attack', card: w, target: 'b' }); assert.deepEqual([g.legal(g.P.a).max, g.legal(g.P.a).moves.length, g.legal(g.P.a).halt], [0, 0, 'act']);
  g.act('a', { type: 'use', card: e }); assert.equal(g.legal(g.P.a).max, 0);
  g.act('a', { type: 'end' }); g.turn('a'); assert.ok(g.legal(g.P.a).max > 0);
  // 先攻擊再走：可以走完，也可以分段
  g = setup(); far(g); at(g, 'a', 5, 9); at(g, 'b', 7, 9); [w] = g.give('a', 'pistol'); g.dice = [1]; g.act('a', { type: 'attack', card: w, target: 'b' });
  step(g, 'a'); assert.equal(g.legal(g.P.a).max, 5); step(g, 'a'); assert.equal(g.legal(g.P.a).max, 4);
  // 走了又收回，就不算走過
  g = setup(); far(g); at(g, 'a', 5, 9); at(g, 'b', 7, 9); [w] = g.give('a', 'pistol'); step(g, 'a'); g.act('a', { type: 'undo' }); g.dice = [1]; g.act('a', { type: 'attack', card: w, target: 'b' }); assert.equal(g.legal(g.P.a).max, 6);
  // 咬人
  g = setup(4, 3); at(g, 'c', 5, 9); at(g, 'b', 7, 9); at(g, 'a', 0, 16); at(g, 'd', 1, 16); g.turn('c'); g.act('c', { type: 'move', cell: M.at(0, 6, 9) }); g.dice = [1]; g.act('c', { type: 'bite', target: 'b' }); assert.equal(g.legal(g.P.c).max, 0);
  // 任務：第 1 次儀式
  g = setup(); far(g); at(g, 'b', 2, 16); const alt = M.exits.altar.cells[0]; g.P.a.mission = 6; g.P.a.pos = M.neighbors(alt)[0]; g.give('a', 'circle', 'gold'); g.act('a', { type: 'move', cell: alt }); g.act('a', { type: 'mission' }); assert.equal(g.legal(g.P.a).max, 0);
  // 交易夾在中間可以接著走
  g = setup(); far(g); at(g, 'a', 5, 9); at(g, 'b', 7, 9); const [x] = g.give('a', 'web'); g.act('a', { type: 'move', cell: M.at(0, 6, 9) }); g.act('a', { type: 'trade', target: 'b', cards: [x] }); g.ans({ accept: [x], give: [] }); assert.equal(g.legal(g.P.a).max, 5);
});
test('撿到鞋子馬上多 2 步', () => {
  const g = setup(), a = g.P.a; at(g, 'b', 0, 16); at(g, 'c', 1, 16); at(g, 'd', 2, 16);
  const L = g.legal(a); g.act('a', { type: 'move', cell: L.moves.find(c => L.dist[c] === 6) }); assert.equal(g.legal(a).max, 0);
  g.piles.set(a.pos, [{ id: 777, k: 'shoes' }]); g.act('a', { type: 'pickup', cell: a.pos }); assert.equal(g.legal(a).max, 2);
});
test('鎖匠：開鎖多拿 1 次不算行動，鎖死不能帶頭逃出和交易', () => {
  const g = setup(), a = g.P.a; a.role = 'locksmith'; const near = [a.pos, ...M.neighbors(a.pos)];
  for (const c of near.slice(0, 3)) g.markers.set(c, 'weapon');
  g.act('a', { type: 'ability' }); assert.equal(a.hUses, 1); assert.equal(g.legal(a).ability, null, '同時只能開 1 次');
  g.act('a', { type: 'take', cell: near[0] }); assert.equal(a.acted, false); g.act('a', { type: 'take', cell: near[1] }); assert.equal(a.acted, true);
  assert.deepEqual(g.legal(a).takes, []); assert.throws(() => g.act('a', { type: 'take', cell: near[2] }));
  g.act('a', { type: 'ability' }); assert.ok(g.legal(a).takes.includes(near[2])); assert.deepEqual(g.legal(a).weapons, {}, '只多拿取，不能多攻擊');
  g.act('a', { type: 'undo' }); assert.equal(a.hUses, 1); g.act('a', { type: 'ability' }); g.act('a', { type: 'end' }); g.turn('a'); a.extra = 0;
  const z = setup(); z.turn('c'); z.P.c.role = 'locksmith'; z.P.c.zUses = 1; z.reveal(z.P.c); at(z, 'c', 7, 12); at(z, 'd', 7, 15); at(z, 'a', 8, 15); at(z, 'b', 0, 0); z.P.d.mission = 3; const [k] = z.give('d', 'gold', 'silver');
  z.act('c', { type: 'ability', target: 'd' }); assert.equal(z.legal(z.P.c).ability, null); z.act('c', { type: 'end' });
  const L = z.legal(z.P.d); assert.equal(L.mission, null); assert.deepEqual(L.trade, []); assert.throws(() => z.act('d', { type: 'trade', target: 'a', cards: [k] }));
  z.act('d', { type: 'end' }); z.act('a', { type: 'end' }); z.act('b', { type: 'end' }); z.act('c', { type: 'end' }); assert.ok(z.legal(z.P.d).mission, '只影響 1 個回合');
});
test('鎖死：到他下一回合結束前，別人也不能找他交易', () => {
  const g = setup(), c = g.P.c; c.role = 'locksmith'; g.reveal(c); at(g, 'c', 7, 9); at(g, 'd', 8, 9); at(g, 'a', 9, 9); at(g, 'b', 0, 0); g.give('a', 'medkit');
  assert.deepEqual(g.legal(g.P.a).trade, ['d']);
  g.turn('c'); g.act('c', { type: 'ability', target: 'd' }); g.turn('a'); assert.deepEqual(g.legal(g.P.a).trade, []);
  g.turn('c'); g.P.c.acted = true; g.act('c', { type: 'end' }); g.act('d', { type: 'end' }); assert.equal(g.cur.id, 'a'); assert.deepEqual(g.legal(g.P.a).trade, ['d'], '他的回合結束後恢復');
});
test('咬到未現身的喪屍：擲出 1 對方也要現身；咬人類擲出 1 沒事', () => {
  const g = setup(), c = g.P.c, d = g.P.d; at(g, 'c', 7, 9); at(g, 'd', 8, 9); at(g, 'b', 6, 9); at(g, 'a', 0, 0); d.zombie = true; d.hp = 5;
  g.turn('c'); g.dice = [1, 1]; g.act('c', { type: 'bite', target: 'd' }); assert.ok(d.revealed); assert.equal(d.hp, 5); assert.equal(g.pending, null);
  g.act('c', { type: 'bite', target: 'b' }); assert.equal(g.P.b.revealed, false); assert.equal(g.P.b.hp, 7);
});
test('獵魔人 4 人局立刻逃出；前 4 輪殺掉要等第 5 輪', () => {
  const g = setup(4, 4); g.P.a.mission = 13; g.P.c.king = false; g.P.c.mission = 9; g.P.c.hp = 1; const [c] = g.give('a', 'pistol'); g.dice = [3];
  g.act('a', { type: 'attack', card: c, target: 'c' }); g.ans({}); assert.ok(g.P.c.out && !g.over);
  for (const p of ['a', 'b', 'd']) g.act(p, { type: 'end' });
  assert.equal(g.over.winner, 'human'); assert.equal(g.over.rows[0].score, 9 + 1 * 2 + 3);
});
test('移動加減：蛛網、緩速、能量、鞋子', () => {
  const g = setup(), p = g.P.a; g.give('a', 'shoes'); assert.equal(g.moveMax(p), 8);
  p.now = { bonus: 5, slow: 3 }; assert.equal(g.moveMax(p), 10);
  p.now = { bonus: 5, slow: 3, web: true }; assert.equal(g.moveMax(p), 0);
  p.now = { bonus: 0, slow: 3 }; g.P.c.now = { bonus: 0, slow: 3 }; g.reveal(g.P.c); assert.equal(g.moveMax(g.P.c), 2);
});
test('捕獸夾、繩索封門、魔術陣', () => {
  const g = setup(); at(g, 'a', 7, 6); at(g, 'b', 7, 5); at(g, 'c', 8, 6); at(g, 'd', 0, 0);
  const [t, r, m] = g.give('a', 'trap', 'rope', 'circle');
  g.act('a', { type: 'use', card: t, cell: M.at(0, 7, 7) });
  g.act('a', { type: 'use', card: r, door: 3 });
  assert.ok(!g.legal(g.P.a).trade.includes('b'));
  g.reveal(g.P.c); g.act('a', { type: 'use', card: m, target: 'c' });
  g.act('a', { type: 'move', cell: M.at(0, 7, 7) }); assert.equal(g.traps.size, 0); assert.deepEqual(g.legal(g.P.a).moves, []);
  g.act('a', { type: 'end' }); g.act('b', { type: 'unrope' }); assert.equal(g.P.b.hand[0].k, 'rope');
  g.act('b', { type: 'end' }); assert.equal(g.cur.id, 'd', '被困的喪屍跳過'); assert.equal(g.piles.get(M.at(0, 8, 6)).length, 1);
});
test('穿牆的喪屍盜墓者最多穿 1 面牆', () => {
  const g = setup(); g.P.c.role = 'robber'; g.turn('c'); at(g, 'c', 0, 6); g.reveal(g.P.c);
  const n = g.P.c.zUses; assert.ok(g.legal(g.P.c).wallMoves.includes(M.at(0, 0, 3)));
  g.act('c', { type: 'move', cell: M.at(0, 0, 3) }); assert.equal(g.P.c.zUses, n - 1);
});
test('第 10 輪結束，喪屍族獲勝與稱號', () => {
  const g = setup(4, 10); for (const p of ['a', 'b', 'c', 'd']) g.act(p, { type: 'end' });
  assert.equal(g.over.winner, 'zombie'); assert.equal(g.over.rows[2].score, 3); assert.ok(g.over.rows[2].titles.includes('喪屍王'));
});

test('收回：移動和道具可以一步一步收回，抽牌、結束回合後不行', () => {
  const g = setup(), a = g.P.a, from = a.pos; const [trap, web] = g.give('a', 'trap', 'web');
  assert.throws(() => g.act('a', { type: 'undo' }), /沒有可以收回/);
  const L = g.legal(a), spot = L.cards[trap].cells[0];
  g.act('a', { type: 'use', card: trap, cell: spot }); g.act('a', { type: 'use', card: web, target: 'b' });
  g.act('a', { type: 'move', cell: spot }); // 踩到自己的夾子
  assert.equal(g.traps.size, 0); assert.equal(g.view('a').me.undo, '移動'); assert.equal(g.view('b').me.undo, null);
  assert.throws(() => g.act('b', { type: 'undo' }), /還沒輪到你/);
  g.act('a', { type: 'undo' });
  assert.deepEqual([a.pos, a.moved, g.traps.has(spot)], [from, false, true]); assert.ok(!g.logs.some(l => /踩中/.test(l.text)));
  g.act('a', { type: 'undo' }); assert.ok(!g.P.b.next.web);
  g.act('a', { type: 'undo' }); assert.deepEqual([g.traps.size, a.hand.map(c => c.id)], [0, [trap, web]]);
  assert.deepEqual(g.legal(a), L, '回到一開始的狀態');
  assert.throws(() => g.act('a', { type: 'move', cell: -1 })); assert.equal(g.undos.length, 0);
  // 移動後拿標誌：已經看到牌，移動不能再收回
  const to = g.legal(a).moves.find(c => M.neighbors(c).length > 1); g.act('a', { type: 'move', cell: to });
  g.markers.set(to, 'weapon'); g.act('a', { type: 'take', cell: to });
  assert.equal(g.view('a').me.undo, null); assert.throws(() => g.act('a', { type: 'undo' }), /沒有可以收回/);
  // 先拿再走：可以收回走路，拿到的牌留著
  const n = (g.act('a', { type: 'end' }), g.turn('a'), g.markers.set(a.pos, 'weapon'), g.act('a', { type: 'take', cell: a.pos }), a.hand.length);
  g.act('a', { type: 'move', cell: g.legal(a).moves[0] }); g.act('a', { type: 'undo' }); assert.deepEqual([a.pos, a.hand.length, a.acted], [to, n, true]);
  g.act('a', { type: 'move', cell: g.legal(a).moves[0] }); g.act('a', { type: 'end' }); assert.equal(g.undos.length, 0);
});

test('分段移動：走幾步、行動、再走剩下的步數', () => {
  const g = setup(), a = g.P.a; at(g, 'b', 0, 16); at(g, 'c', 1, 16); at(g, 'd', 2, 16);
  const go = d => { const L = g.legal(a), c = L.moves.find(c => L.dist[c] === d && M.cells[c].room === '大廳'); g.act('a', { type: 'move', cell: c }); return g.legal(a).max; };
  g.give('a', 'shoes'); assert.equal(g.legal(a).max, 8);
  assert.equal(go(3), 5);
  g.markers.set(a.pos, 'weapon'); g.act('a', { type: 'take', cell: a.pos });
  assert.equal(g.legal(a).max, 5, '拿完還剩 5 步');
  assert.ok(Object.values(g.legal(a).dist).every(d => d >= 1 && d <= 5));
  assert.equal(go(2), 3); g.act('a', { type: 'undo' }); assert.equal(g.legal(a).max, 5, '收回後步數也還原');
  assert.equal(go(2), 3); assert.equal(go(3), 0); assert.equal(g.legal(a).moves.length, 0);
  const [e] = g.give('a', 'energy'); g.act('a', { type: 'use', card: e }); assert.equal(g.legal(a).max, 5, '走完後喝能量藥劑還能走');
  // 放陷阱後還能走；踩到夾子就停
  g.turn('a'); a.now.bonus = 0; go(1); const [t] = g.give('a', 'trap'), cell = g.legal(a).cards[t].cells[0];
  g.act('a', { type: 'use', card: t, cell }); assert.equal(g.legal(a).max, 7);
  g.act('a', { type: 'move', cell }); assert.deepEqual([g.legal(a).max, g.legal(a).moves.length], [0, 0]);
  g.act('a', { type: 'undo' }); assert.equal(g.legal(a).max, 7);
});
test('樓梯：甲乙丙丁都能走到別的樓層，算 1 步', () => {
  for (const [, x, y] of M.stairs) for (const [from, to] of [[x, y], [y, x]]) {
    const g = setup(), a = g.P.a; a.pos = from; assert.equal(g.legal(a).dist[to], 1);
    g.act('a', { type: 'move', cell: to }); assert.equal(a.pos, to); assert.equal(g.legal(a).max, 5);
  }
});

test('公開動作路線：移動、對象、拿取，收回時一起拿掉，不含秘密', () => {
  const g = setup(), a = g.P.a, from = a.pos, last = () => g.view('b').trails.at(-1); g.act('a', { type: 'end' }); g.turn('a'); g.trails.at(-1).ev.length = 0;
  const c = g.legal(a).moves[0]; g.act('a', { type: 'move', cell: c }); assert.deepEqual(last().ev, [{ k: 'move', a: from, b: c }]);
  g.act('a', { type: 'undo' }); assert.deepEqual(last().ev, []);
  const [w] = g.give('a', 'web'); g.act('a', { type: 'use', card: w, target: 'b' }); assert.deepEqual(last().ev, [{ k: 'to', a: from, b: g.P.b.pos }]);
  g.markers.set(from, 'weapon'); g.act('a', { type: 'take', cell: from }); assert.deepEqual(last().ev[1], { k: 'at', b: from });
  assert.throws(() => g.act('a', { type: 'take', cell: from })); assert.equal(last().ev.length, 2);
  g.act('a', { type: 'end' }); assert.equal(g.view('b').trails.length, 2); assert.equal(last().id, 'b');
});
test('查看結果：之後可以再看，只有自己看得到', () => {
  let g = setup(); let [i] = g.give('a', 'viewer'); g.give('b', 'knife');
  g.act('a', { type: 'use', card: i, target: 'b' });
  assert.deepEqual(g.view('a').me.peeks, [{ id: 'b', name: 'B', zombie: false, hand: ['knife'], mission: 1, round: 5 }]);
  for (const o of ['b', 'c', 'd']) { assert.deepEqual(g.view(o).me.peeks, []); assert.ok(!g.view(o).logs.some(l => l.peek)); }
  g = setup(); [i] = g.give('a', 'inspect'); g.act('a', { type: 'use', card: i, target: 'b' });
  assert.equal(g.view('b').me.peeks[0].id, 'a'); assert.ok(g.view('b').logs.some(l => l.quiet)); assert.equal(g.pending.kind, 'inspected');
});
