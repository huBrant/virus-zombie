'use strict';
// 電腦玩家：只看 game.view(自己) 給的資訊，不偷看別人的牌
const M = require('./map');
const { CARDS, MISSIONS, MAP_SPOTS, RANGE } = require('./data');
const pick = a => a[Math.floor(Math.random() * a.length)];
const isTask = k => CARDS[k][2] === 'task';

function wants(v) { // 自己任務需要的物品
  const m = v.me.mission;
  if (MISSIONS[m].need) return MISSIONS[m].need;
  if (m === 4 || m === 5) return ['map1', 'map2', 'map3'];
  if (m === 12) return Object.keys(CARDS).filter(isTask);
  return [];
}
function exitGoals(v) { // 現在可以前往的出口
  const m = v.me.mission, has = k => v.me.hand.some(c => c.k === k), D = MISSIONS[m];
  if (D.need) { const n = D.need.filter(has).length; return n === D.need.length ? { exits: D.exits } : null; }
  const maps = Object.keys(MAP_SPOTS).filter(has);
  if (m === 4 && maps.length > 1) { const s = maps.flatMap(k => MAP_SPOTS[k]); return { exits: s.filter((x, i) => s.indexOf(x) !== i) }; }
  if (m === 5 && (v.me.kingOut || (v.me.vaccine && maps.length))) return { exits: ['gate'] };
  if (m === 12 && new Set(v.me.hand.filter(c => isTask(c.k)).map(c => c.k)).size >= 3) return { exits: ['duct'] };
  if (m === 13 && v.me.slayer) return { exits: ['gate'] };
  return null;
}
function moveToward(v, goals, moves) {
  const me = v.players.find(p => p.id === v.me.id);
  if (!goals.length) return null;
  const D = M.distances(goals, v.roped);
  const val = c => (D.has(c) ? D.get(c) : 99);
  let best = null, bd = val(me.pos);
  for (const c of moves) if (!v.traps.includes(c) && val(c) < bd) { bd = val(c); best = c; }
  return best;
}

function decide(v) {
  const L = v.me.legal, me = v.players.find(p => p.id === v.me.id);
  if (!L) return null;
  const P = id => v.players.find(p => p.id === id);
  const foe = id => P(id).revealed || v.me.know[id];
  const card = k => v.me.hand.find(c => c.k === k && L.cards[c.id]);
  const z = v.me.zombie;
  const friend = id => z && foe(id);

  // 載人的任務：附近有不確定是喪屍的人才宣告
  if (!z && L.mission && !L.mission.no && (!L.mission.riders || L.mission.riders.some(id => !foe(id)))) return { type: 'mission' };
  // 喪屍
  if (z) {
    const prey = L.bite.filter(id => !v.me.know[id]);
    if (L.kingFlip.length && v.round >= 6) { const t = L.kingFlip.filter(id => !v.me.know[id]); if (t.length) return { type: 'kingFlip', target: pick(t) }; }
    const ins = card('inspect');
    if (ins && v.me.king && v.round >= 5) { const t = L.cards[ins.id].players.filter(id => !foe(id)); if (t.length) return { type: 'use', card: ins.id, target: pick(t) }; }
    const virus = v.me.hand.find(c => c.k === 'virus' && v.round >= c.got + 2);
    const tt = L.trade.filter(id => !v.me.know[id]);
    if (virus && tt.length) return { type: 'trade', target: pick(tt), cards: [virus.id] };
    if (prey.length && (me.revealed || v.round >= 4)) return { type: 'bite', target: prey.sort((a, b) => P(a).hp - P(b).hp)[0] };
    if (me.revealed && L.ability && L.ability.players) { const t = L.ability.players.filter(id => !foe(id)); if (t.length) return { type: 'ability', target: pick(t) }; }
    if (!me.revealed && L.flip && v.round >= 7) return { type: 'reveal' };
  } else {
    if (me.poison && card('antidote')) return { type: 'use', card: card('antidote').id };
    if (me.poison && me.role === 'alchemist' && L.ability) return { type: 'ability' };
    if (me.hp <= 5 && card('medkit')) return { type: 'use', card: card('medkit').id };
    if (me.role === 'doctor' && L.ability && L.ability.players.includes(me.id) && me.hp <= 4) return { type: 'ability', target: me.id };
    if (['priest', 'mage', 'detective'].includes(me.role) && L.ability) {
      const t = L.ability.players.filter(id => (me.role === 'detective' ? !foe(id) : foe(id)));
      if (t.length && !(me.role === 'mage' && P(t[0]).next.slow)) return { type: 'ability', target: pick(t) };
    }
    for (const k of ['viewer', 'inspect']) { const c = card(k); if (c) { const t = L.cards[c.id].players.filter(id => !foe(id)); if (t.length) return { type: 'use', card: c.id, target: pick(t) }; } }
    for (const k of ['web', 'needle', 'circle']) {
      const c = card(k);
      if (c && !(k === 'circle' && v.me.mission === 12)) { const t = L.cards[c.id].players.filter(id => P(id).revealed && !P(id).next.web && !P(id).next.stun); if (t.length) return { type: 'use', card: c.id, target: t[0] }; }
    }
    // 攻擊已知的喪屍
    let shot = null;
    for (const c of v.me.hand) for (const id of L.weapons[c.id] || []) if (foe(id)) {
      const s = { knife: 4, pistol: 3.3, shotgun: 6, sniper: 7 }[c.k];
      if (!shot || s > shot.s) shot = { s, a: { type: 'attack', card: c.id, target: id } };
    }
    if (shot) return shot.a;
  }
  const g = z ? null : exitGoals(v);
  if (!z && me.role === 'locksmith' && L.ability && v.me.acted && [me.pos, ...M.neighbors(me.pos, v.roped)].some(c => v.markers.includes(c) || v.piles.some(p => p[0] === c))) return { type: 'ability' };
  if (L.piles.length) return { type: 'pickup', cell: L.piles[0] };
  if (L.takes.length) return { type: 'take', cell: L.takes[0], eyes: true };
  // 湊不齊物品時找人交換：給出自己用不到的任務物品
  const spare = z || g ? null : v.me.hand.find(c => isTask(c.k) && !wants(v).includes(c.k));
  if (spare && L.trade.length) { const t = L.trade.filter(id => !foe(id)); if (t.length) return { type: 'trade', target: pick(t), cards: [spare.id] }; }
  if (L.unrope && Math.random() < 0.5) return { type: 'unrope' };

  // 移動
  if (L.moves.length) {
    let goals = [];
    const adj = c => M.neighbors(c, v.roped);
    const people = v.players.filter(p => !p.out && p.id !== me.id);
    if (z && (me.revealed || v.round >= 5)) goals = people.filter(p => !foe(p.id)).flatMap(p => adj(p.pos));
    if (!goals.length && g && v.round >= 3) goals = g.exits.flatMap(e => M.exits[e].cells);
    // 有人守在出口旁邊，多半是東西找齊了在等人：自己逃不出去的人類，後半場跟過去一起走
    if (!goals.length && !z && v.round >= 6) {
      const wait = people.filter(p => !p.revealed && !foe(p.id) && Object.keys(M.exits).some(e => M.nearExit(p.pos, e, v.roped)));
      goals = wait.flatMap(p => [...M.reach(p.pos, 3, { roped: v.roped }).keys()]).filter(c => c !== me.pos || !v.markers.length);
    }
    if (!goals.length && !me.revealed) goals = [...v.markers, ...v.piles.map(p => p[0])];
    if (!goals.length && v.me.mission === 13 && !z) goals = people.filter(p => foe(p.id)).map(p => p.pos);
    if (!goals.length && spare && !v.me.acted) goals = people.filter(p => !foe(p.id) && !p.revealed).flatMap(p => adj(p.pos));
    if (!goals.length) goals = [pick(M.starts)];
    const energy = card('energy');
    if (energy && v.round >= 5 && (g || z)) return { type: 'use', card: energy.id };
    const c = moveToward(v, goals, L.moves);
    if (c !== null) return { type: 'move', cell: c };
  }
  return { type: 'end' };
}

function answer(v) {
  const q = v.pending, d = q.data, w = v.me.zombie ? [] : wants(v);
  switch (q.kind) {
    case 'eyes': return { card: (d.cards.find(c => w.includes(c.k)) || d.cards.find(c => isTask(c.k)) || d.cards[0]).id };
    case 'antidote': return { use: true };
    case 'reroll': return { use: d.can };
    case 'defend': return { use: d.shield ? 'shield' : d.block ? 'block' : '' };
    case 'refuse': return { refuse: !v.me.zombie };
    case 'inspected': return { use: true };
    case 'offer': {
      let give = [];
      if (d.canGive) {
        const virus = v.me.hand.find(c => c.k === 'virus' && v.round >= c.got + 2);
        const spare = v.me.hand.find(c => isTask(c.k) && !w.includes(c.k)) || v.me.hand.find(c => c.k === 'knife');
        if (virus) give = [virus.id]; else if (spare && Math.random() < 0.7) give = [spare.id];
      }
      return { accept: d.cards.map(c => c.id), give, antidote: true };
    }
  }
  return {};
}
module.exports = { decide, answer };
