'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game, RuleError } = require('../game');
const { SETUP, CARDS } = require('../data');
const bot = require('../bot');

const N = Number(process.env.SIM || 300);
function check(g, total, spare) {
  const all = [...g.players.flatMap(p => p.hand), ...g.itemDeck, ...g.funcDeck, ...[...g.piles.values()].flat(), ...g.circles.map(c => c.card), ...g.ropeCards, ...[...g.markers.values()].filter(k => k.k)];
  assert.equal(new Set(all.map(c => c.id)).size, all.length, '牌不可以重複');
  assert.ok(all.length <= total);
  // 開局一般標誌比牌多 spare 個（4、6 人局是少 1 個），明星的粉絲應援會再多抽 1 張；牌抽完後，剩下的一般標誌是空的
  const left = g.itemDeck.length + g.funcDeck.length, more = [...g.markers.values()].filter(k => !k.k).length - left - spare;
  assert.ok(more === 0 || (more === 1 && g.players.some(p => p.role === 'locksmith' && !p.hUses)) || !left, `標誌比牌多 ${more + spare} 個`);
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
  for (const c of [r([...L.moves, null])]) if (c) o.push({ type: 'move', cell: c }, { type: 'move', cell: c });
  for (const c of L.takes) o.push({ type: 'take', cell: c });
  for (const c of L.piles) o.push({ type: 'pickup', cell: c });
  for (const [c, t] of Object.entries(L.weapons)) o.push({ type: 'attack', card: +c, target: r(t) });
  for (const t of L.bite) o.push({ type: 'bite', target: t });
  for (const t of L.kingFlip) o.push({ type: 'kingFlip', target: t });
  for (const t of L.trade) o.push({ type: 'trade', target: t });
  for (const [c, u] of Object.entries(L.cards)) o.push({ type: 'use', card: +c, target: u.players && r(u.players), cell: u.cells && r(u.cells), door: u.doors && r(u.doors) });
  if (L.ability) o.push({ type: 'ability', target: L.ability.players && r(L.ability.players) });
  if (L.mission && !L.mission.no) o.push({ type: 'mission' });
  if (L.unrope) o.push({ type: 'unrope', door: r(L.unrope) });
  if (L.flip && Math.random() < 0.2) o.push({ type: 'reveal' });
  return r(o);
}
function randomAnswer(v) {
  const c = Math.random, d = v.pending.data;
  if (v.pending.kind === 'trade') { // 亂放、亂收、亂確認，也會故意按不能按的
    const h = v.me.hand[Math.floor(c() * v.me.hand.length)], x = c();
    return x < 0.35 && h ? { put: h.id } : x < 0.5 && h ? { back: h.id } : x < 0.55 ? { cancel: true } : x < 0.6 ? { ok: false } : { ok: true, v: d.v, antidote: c() < 0.5 };
  }
  return { use: v.pending.kind === 'defend' ? ['shield', 'block', ''][Math.floor(c() * 3)] : c() < 0.5, agree: c() < 0.7, antidote: c() < 0.5, card: d.cards && d.cards[0].id };
}
module.exports = n => { for (const mode of ['bot', 'random']) test(`${mode} ${n} 人局模擬 ${N} 場`, () => {
  const stat = {};
  for (let i = 0; i < N; i++) {
    const g = new Game(Array.from({ length: n }, (_, k) => ({ id: 'p' + k, name: 'P' + k })));
    const S = SETUP[n];
    assert.equal(g.funcDeck.length, S.funcs);
    const total = g.itemDeck.length + S.funcs + n * S.deal + 12, spare = S.items - g.itemDeck.length;
    assert.ok(spare >= -1, '標誌最多比牌少 1 個'); // 4、6 人局會剩 1 張牌留在牌堆，明星多抽時才拿得到
    let steps = 0;
    while (!g.over) {
      assert.ok(++steps < 6000, '遊戲卡住');
      const q = g.pending;
      if (q && q.pids) { // 交易視窗：兩邊輪流動作
        if (mode === 'random' && Math.random() < 0.05) g.timeout();
        else if (mode === 'bot') { const id = q.pids.find(id => bot.answer(g.view(id))); assert.ok(id, 'AI 交易卡住'); g.respond(id, q.id, bot.answer(g.view(id)) || { cancel: true }); }
        else try { const id = q.pids[Math.floor(Math.random() * 2)]; g.respond(id, q.id, randomAnswer(g.view(id))); } catch (e) { if (!(e instanceof RuleError)) throw e; }
        if (steps % 5 === 0) check(g, total, spare);
        continue;
      }
      const v = g.view(q ? q.pid : g.cur.id);
      try {
        if (q) g.respond(q.pid, q.id, mode === 'bot' ? bot.answer(v) : randomAnswer(v));
        else g.act(g.cur.id, mode === 'bot' ? bot.decide(v) : randomAct(g, v));
      } catch (e) { e.message += JSON.stringify(q && q.kind); throw e; }
      if (steps % 5 === 0) check(g, total, spare);
    }
    assert.ok(g.round <= 10);
    const k = g.over.winner; stat[k] = (stat[k] || 0) + 1; stat.rounds = (stat.rounds || 0) + g.round;
  }
  console.log(mode, n, '人類勝', ((stat.human || 0) / N * 100).toFixed(0) + '%', '平均輪數', (stat.rounds / N).toFixed(1));
}); };
