'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game, RuleError } = require('../game');
const { SETUP, CARDS } = require('../data');
const bot = require('../bot');

const N = Number(process.env.SIM || 300);
function check(g, total) {
  const all = [...g.players.flatMap(p => p.hand), ...g.itemDeck, ...g.weaponDeck, ...[...g.piles.values()].flat(), ...g.circles.map(c => c.card), ...(g.ropeCard ? [g.ropeCard] : [])];
  assert.equal(new Set(all.map(c => c.id)).size, all.length, '牌不可以重複');
  assert.ok(all.length <= total);
  const items = [...g.markers.values()].filter(k => k === 'item').length;
  if (!(g.pending && g.pending.kind === 'eyes')) assert.equal(items, g.itemDeck.length);
  assert.equal(g.markers.size - items, g.weaponDeck.length);
  const pos = g.players.filter(p => !p.out).map(p => p.pos);
  assert.equal(new Set(pos).size, pos.length, '兩人不能同格');
  for (const p of g.players) {
    assert.ok(p.out || p.hp > 0, '在場的人血量要大於 0'); assert.ok(p.hp <= p.maxHp);
    if (!p.zombie) assert.ok(!p.hand.some(c => c.k === 'virus'), '人類不會持有病毒');
    if (p.revealed) assert.ok(!p.hand.some(c => CARDS[c.k][2] === 'task'));
    for (const o of g.players) if (o !== p && !g.over) {
      const s = g.view(o.id), q = s.players.find(x => x.id === p.id);
      assert.ok(!('zombie' in q) && !('mission' in q) && !('hand' in q));
      if (p.king && !p.revealed) assert.equal(q.king, undefined);
    }
  }
}
// 隨機亂按所有合法行動，專門找例外狀況
function randomAct(g, v) {
  const L = v.me.legal, r = a => a[Math.floor(Math.random() * a.length)], o = [{ type: 'end' }];
  for (const c of [r([...L.moves, null]), r([...L.wallMoves, null])]) if (c) o.push({ type: 'move', cell: c }, { type: 'move', cell: c });
  for (const c of L.takes) o.push({ type: 'take', cell: c, eyes: Math.random() < 0.5 });
  for (const c of L.piles) o.push({ type: 'pickup', cell: c });
  for (const [c, t] of Object.entries(L.weapons)) o.push({ type: 'attack', card: +c, target: r(t) });
  for (const t of L.bite) o.push({ type: 'bite', target: t });
  for (const t of L.kingFlip) o.push({ type: 'kingFlip', target: t });
  for (const t of L.trade) o.push({ type: 'trade', target: t, cards: v.me.hand.filter(c => (c.k !== 'virus' || v.round >= c.got + 2) && Math.random() < 0.4).map(c => c.id) });
  for (const [c, u] of Object.entries(L.cards)) o.push({ type: 'use', card: +c, target: u.players && r(u.players), cell: u.cells && r(u.cells), door: u.doors && r(u.doors) });
  if (L.ability) o.push({ type: 'ability', target: L.ability.players && r(L.ability.players) });
  if (L.mission) o.push({ type: 'mission' });
  if (L.unrope) o.push({ type: 'unrope' });
  if (L.flip && Math.random() < 0.2) o.push({ type: 'reveal' });
  for (const e of L.breaks) o.push({ type: 'break', exit: e, card: r(v.me.hand).id });
  return r(o);
}
function randomAnswer(v) {
  const c = Math.random, d = v.pending.data;
  return { use: v.pending.kind === 'defend' ? ['shield', 'block', ''][Math.floor(c() * 3)] : c() < 0.5, refuse: c() < 0.5, antidote: c() < 0.5, card: d.cards && d.cards[0].id,
    accept: (d.cards || []).filter(() => c() < 0.6).map(x => x.id), give: v.me.hand.filter(x => (x.k !== 'virus' || v.round >= x.got + 2) && c() < 0.3).map(x => x.id) };
}
module.exports = n => { for (const mode of ['bot', 'random']) test(`${mode} ${n} 人局模擬 ${N} 場`, () => {
  const stat = {};
  for (let i = 0; i < N; i++) {
    const g = new Game(Array.from({ length: n }, (_, k) => ({ id: 'p' + k, name: 'P' + k })));
    const S = SETUP[n];
    assert.equal(g.itemDeck.length, S.items); assert.equal(g.weaponDeck.length, S.weapons);
    const total = S.items + S.weapons + n * (S.deal + 1);
    let steps = 0;
    while (!g.over) {
      assert.ok(++steps < 6000, '遊戲卡住');
      const q = g.pending, v = g.view(q ? q.pid : g.cur.id);
      try {
        if (q) g.respond(q.pid, q.id, mode === 'bot' ? bot.answer(v) : randomAnswer(v));
        else g.act(g.cur.id, mode === 'bot' ? bot.decide(v) : randomAct(g, v));
      } catch (e) { if (!(e instanceof RuleError && mode === 'random' && e.message === '至少要給 1 張牌')) throw e; }
      if (steps % 5 === 0) check(g, total);
    }
    assert.ok(g.round <= 10);
    const k = g.over.winner; stat[k] = (stat[k] || 0) + 1; stat.rounds = (stat.rounds || 0) + g.round;
  }
  console.log(mode, n, '人類勝', ((stat.human || 0) / N * 100).toFixed(0) + '%', '平均輪數', (stat.rounds / N).toFixed(1));
}); };
