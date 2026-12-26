'use strict';
// 電腦玩家：只看 game.view(自己) 給的資訊，不偷看別人的牌
const M = require('./map');
const { HOMES, CARDS, MISSIONS, MAP_SPOTS, RANGE } = require('./data');
const pick = a => a[Math.floor(Math.random() * a.length)];
const isTask = k => CARDS[k][2] === 'task';

const LAB = M.cells.flatMap((c, i) => (c.room === '實驗室' ? [i] : []));
function wants(v) { // 自己任務需要的物品
  const m = v.me.mission;
  if (MISSIONS[m].need) return MISSIONS[m].need;
  if (m === 4) return ['map1', 'map2', 'map3'];
  if (m === 5 || m === 12) return ['antidote'];
  if (m === 11) return ['circle'];
  if (m === 9) return Object.keys(CARDS).filter(isTask);
  return [];
}
const homeOf = k => HOMES.find(h => h.cards.includes(k)).rooms;
// 可以拿去交易的任務物品：自己用不到的
function useless(v, c, w) { return isTask(c.k) && !w.includes(c.k); }
function exitGoals(v) { // 現在可以前往的出口
  const m = v.me.mission, has = k => v.me.hand.some(c => c.k === k), D = MISSIONS[m];
  if (D.need) { const n = D.need.filter(has).length; return n === D.need.length ? { exits: D.exits } : null; }
  const maps = Object.keys(MAP_SPOTS).filter(has);
  if (m === 4 && maps.length > 1) { const s = maps.flatMap(k => MAP_SPOTS[k]); return { exits: s.filter((x, i) => s.indexOf(x) !== i) }; }
  if (m === 5 && (v.me.kingOut || v.me.vaccine)) return { exits: ['gate'] };
  if (m === 9 && new Set(v.me.hand.filter(c => isTask(c.k)).map(c => c.k)).size >= 3) return { exits: ['duct'] };
  if (m === 10 && v.me.slayer) return { exits: ['gate'] };
  return null;
}
// 走到最近目標的步數；avoid 是要繞開的格子（狗便便）
function walk(goals, roped, avoid = []) {
  const no = new Set(avoid), D = new Map(goals.map(c => [c, 0]));
  let q = [...D.keys()];
  while (q.length) {
    const nq = [];
    for (const a of q) for (const b of M.stairTo.has(a) ? [...M.neighbors(a, roped), M.stairTo.get(a)] : M.neighbors(a, roped))
      if (!D.has(b) && !no.has(b)) { D.set(b, D.get(a) + 1); nq.push(b); }
    q = nq;
  }
  return D;
}
const steps = (D, c) => (D.has(c) ? D.get(c) : 99);
// 平常繞開狗便便；要繞很遠或根本繞不過去時，才硬走過去
function route(v, goals, from) {
  const safe = walk(goals, v.roped, v.traps);
  if (!v.traps.length) return safe;
  const all = walk(goals, v.roped);
  return steps(safe, from) <= steps(all, from) + 4 ? safe : all;
}
function moveToward(v, goals, moves) {
  const me = v.players.find(p => p.id === v.me.id);
  if (!goals.length) return null;
  const D = route(v, goals, me.pos);
  let best = null, bd = steps(D, me.pos);
  for (const c of moves) if (steps(D, c) < bd) { bd = steps(D, c); best = c; }
  return best;
}
// 要擋誰：人類擋追過來的喪屍，躲著的喪屍擋快走到出口的人。每項：[要擋的人, 他想去的格子, 還差幾步]
function chasers(v, me, foe, max) {
  const people = v.players.filter(p => !p.out && p.id !== me.id), jobs = [];
  if (!v.me.zombie) for (const p of people) { if (p.revealed && !p.skip) jobs.push([p, [me.pos]]); }
  else if (v.round >= 4) for (const p of people) if (!foe(p.id)) for (const e of Object.values(M.exits)) jobs.push([p, e.cells]);
  return jobs.map(([p, to]) => [p, to, steps(walk(to, v.roped, v.traps), p.pos)]).filter(j => j[2] <= max);
}
// 自己要去的地方：人類是 goals，喪屍是還沒現身的人。擋路時不能擋到自己
const mine = (v, me, foe, goals) => (v.me.zombie ? v.players.filter(p => !p.out && p.id !== me.id && !foe(p.id)).map(p => p.pos) : goals);
// 鐵鍊封門：先走到（或已經站在）門邊，封住後對方要繞遠路。封門不算行動，封完還能繼續走
function seal(v, me, chain, goals, foe, last) {
  const L = v.me.legal, z = v.me.zombie, near = chasers(v, me, foe, last ? 30 : z ? 12 : 8);
  if (!near.length || v.roped.length > 1) return null;
  const own = mine(v, me, foe, goals), was = own.length ? steps(walk(own, v.roped, v.traps), me.pos) : 0;
  let best = null;
  for (const d of M.doors) {
    if (v.roped.includes(d.id)) continue;
    const shut = [...v.roped, d.id];
    const spots = [...new Set(d.edges.flat())].filter(c => c === me.pos || (!last && L.moves.includes(c)));
    if (!spots.length) continue;
    const back = own.length ? walk(own, shut, v.traps) : null, far = z ? Math.max(...near.map(([p, to, n]) => steps(walk(to, shut, v.traps), p.pos) - n)) : 0;
    for (const c of spots) {
      if (back && steps(back, c) > was + 2) continue;
      const D = z ? null : walk([c], shut, v.traps); // 人類：封住後，追來的喪屍下一回合都咬不到自己
      const n = z ? far : Math.min(...near.map(([p]) => steps(D, p.pos)));
      if (n < (last ? 3 : z ? 6 : 9)) continue;
      const cost = c === me.pos ? 0 : L.dist[c];
      if (!best || cost < best.cost) best = { cost, a: cost ? { type: 'move', cell: c } : { type: 'use', card: chain.id, door: d.id } };
    }
  }
  return best && best.a;
}
// 狗便便：放在對方過來的路上，讓他繞路或停下。躲著的喪屍會先走到門邊，把門口擋住；last 是現身前，能擋一點就放
function snare(v, me, trap, goals, foe, last) {
  const L = v.me.legal, z = v.me.zombie, near = chasers(v, me, foe, last ? 30 : z ? 12 : 8).filter(j => j[2] > 1), own = mine(v, me, foe, goals);
  if (!near.length) return null;
  const now = L.cards[trap.id] ? L.cards[trap.id].cells : [], taken = new Set([...v.traps, ...v.players.filter(p => !p.out).map(p => p.pos)]);
  const doors = z && !last ? M.doors.filter(d => d.edges.length === 1 && !v.roped.includes(d.id)).flatMap(d => d.edges[0]).filter(c => !now.includes(c) && !taken.has(c) && !M.stairTo.has(c) && !M.isLift(c)) : [];
  let best = null;
  for (const c of [...now, ...doors]) {
    const walkTo = now.includes(c) ? null : M.neighbors(c, v.roped).filter(x => L.moves.includes(x)).sort((a, b) => L.dist[a] - L.dist[b])[0];
    if (walkTo === undefined) continue;
    const traps = [...v.traps, c], gain = near.map(([p, to, n]) => steps(walk(to, v.roped, traps), p.pos) - n), n = z ? Math.max(...gain) : Math.min(...gain);
    if (n < (last ? 1 : 2) || (best && n <= best.n)) continue;
    if (own.length && steps(walk(own, v.roped, traps), walkTo === null ? me.pos : walkTo) > steps(walk(own, v.roped, v.traps), me.pos) + 2) continue;
    best = { n, a: walkTo === null ? { type: 'use', card: trap.id, cell: c } : { type: 'move', cell: walkTo } };
  }
  return best && best.a;
}
// 電梯磁扣：這回合走不到，搭電梯又能少走 6 步以上。喪屍只要搭了這回合就咬得到人，也值得
function lift(v, me, card, goals) {
  const L = v.me.legal, D = route(v, goals, me.pos), now = steps(D, me.pos);
  if (now <= L.max) return null;
  const c = L.cards[card.id].cells.reduce((x, y) => (steps(D, y) < steps(D, x) ? y : x)), d = steps(D, c);
  return now - d >= 6 || (v.me.zombie && !v.me.acted && d <= L.max) ? { type: 'use', card: card.id, cell: c } : null;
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
    if (virus && tt.length) return { type: 'trade', target: pick(tt) };
    prey.sort((a, b) => P(a).hp - P(b).hp);
    const biting = prey.length && (me.revealed || v.round >= 4), others = v.players.filter(p => !p.out && p.id !== me.id && !foe(p.id));
    if (!me.revealed) {
      // 躲著時：現身後手牌就不能用了，咬人或現身之前先用掉
      const last = biting || (L.flip && v.round >= 7), hunt = others.flatMap(p => M.neighbors(p.pos, v.roped));
      const steal = card('steal');
      if (steal && (last || v.round >= 3)) { // 先抽站在出口旁邊的人，再抽等一下要咬的人
        const t = L.cards[steal.id].players.filter(id => !foe(id)), out = t.filter(id => Object.keys(M.exits).some(e => M.nearExit(P(id).pos, e, v.roped)));
        if (t.length) return { type: 'use', card: steal.id, target: out.length ? pick(out) : t.includes(prey[0]) ? prey[0] : pick(t) };
      }
      if (!biting && v.round >= 5 && card('scroll') && hunt.length) { const a = lift(v, me, card('scroll'), hunt); if (a) return a; }
      if (last) {
        const chain = card('chain'), trap = card('trap'), a = (chain && seal(v, me, chain, [], foe, true)) || (trap && snare(v, me, trap, [], foe, true));
        if (a) return a;
      }
    }
    if (biting) return { type: 'bite', target: prey[0] };
    if (me.revealed && L.ability && L.ability.players) { const t = L.ability.players.filter(id => !foe(id)); if (t.length) return { type: 'ability', target: pick(t) }; }
    if (!me.revealed && L.flip && v.round >= 7) return { type: 'reveal' };
  } else {
    // 任務 12 要留著病毒血清：血量撐得到停留完就先不解除感染
    const hold = v.me.mission === 12 && v.me.hand.filter(c => c.k === 'antidote').length === 1 && me.hp > me.poison * (MISSIONS[12].stay - v.me.lab);
    if (me.poison && card('antidote') && !hold) return { type: 'use', card: card('antidote').id };
    if (me.poison && me.role === 'mage' && L.ability) return { type: 'ability' };
    if (me.hp <= 5 && card('medkit')) return { type: 'use', card: card('medkit').id };
    if (me.role === 'doctor' && L.ability && L.ability.players.includes(me.id) && me.hp <= 3) return { type: 'ability', target: me.id };
    if (v.me.mission === 11 && card('circle')) { const t = L.cards[card('circle').id].players; if (t.length) return { type: 'use', card: card('circle').id, target: pick(t) }; }
    // 警察的拘留和捕獸夾共用次數，要用捕獸夾困喪屍的人就不拘留
    if (['priest', 'alchemist', 'detective'].includes(me.role) && L.ability && !(me.role === 'priest' && v.me.mission === 11)) {
      const t = L.ability.players.filter(id => (me.role === 'detective' ? !foe(id) : foe(id)));
      if (t.length) return { type: 'ability', target: pick(t) };
    }
    for (const k of ['viewer', 'inspect']) { const c = card(k); if (c) { const t = L.cards[c.id].players.filter(id => !foe(id)); if (t.length) return { type: 'use', card: c.id, target: pick(t) }; } }
    for (const k of ['web', 'needle', 'circle']) {
      const c = card(k);
      if (c && !(k === 'circle' && v.me.mission === 9)) { const t = L.cards[c.id].players.filter(id => P(id).revealed && !P(id).next.web && !P(id).next.stun); if (t.length) return { type: 'use', card: c.id, target: t[0] }; }
    }
    // 攻擊已知的喪屍
    let shot = null;
    for (const c of v.me.hand) for (const id of L.weapons[c.id] || []) if (foe(id)) {
      const s = { knife: 4, hammer: 2, pistol: 3.3, shotgun: 6, sniper: 7 }[c.k];
      if (!shot || s > shot.s) shot = { s, a: { type: 'attack', card: c.id, target: id } };
    }
    if (shot) return me.role === 'hunter' && L.ability ? { type: 'ability' } : shot.a;
  }
  const g = z ? null : exitGoals(v);
  // 順手牽羊：先抽現身的喪屍（沒有病毒），缺任務物品時才抽別人
  if (!z && card('steal')) {
    const t = L.cards[card('steal').id].players, open = t.filter(id => P(id).revealed), lack = !g && wants(v).length;
    const sure = id => v.me.hand.some(c => c.k === 'antidote') || v.me.peeks.some(k => k.id === id && !k.zombie);
    const pool = open.length ? open : lack ? t.filter(id => !foe(id) && (sure(id) || v.round >= 6)) : [];
    if (pool.length) return { type: 'use', card: card('steal').id, target: pick(pool) };
  }
  const spare = z || g ? null : v.me.hand.find(c => useless(v, c, wants(v)));
  // 要去哪裡。sure：不是亂走，值得為它用牌
  const adj = c => M.neighbors(c, v.roped);
  const people = v.players.filter(p => !p.out && p.id !== me.id);
  let goals = [], sure = false;
  if (z && (me.revealed || v.round >= 5)) goals = people.filter(p => !foe(p.id)).flatMap(p => adj(p.pos));
  if (!goals.length && g && v.round >= 3) goals = g.exits.flatMap(e => M.exits[e].cells);
  // 任務 12：有病毒血清就去實驗室，到了就待著
  if (!goals.length && !z && v.me.mission === 12 && v.me.hand.some(c => c.k === 'antidote')) goals = LAB;
  // 任務 11：拿著捕獸夾就去找還能困的喪屍；困住後守在旁邊，等他跳過回合把捕獸夾撿回來
  if (!goals.length && !z && v.me.mission === 11 && v.me.cages < 2) {
    if (v.me.hand.some(c => c.k === 'circle')) goals = people.filter(p => p.revealed && !p.skip && p.trapped < 2).flatMap(p => adj(p.pos));
    else if (v.me.cages && v.circles.length) goals = v.circles.flatMap(adj);
  }
  // 有人守在出口旁邊，多半是東西找齊了在等人：自己逃不出去的人類，後半場跟過去一起走
  if (!goals.length && !z && v.round >= 6) {
    const wait = people.filter(p => !p.revealed && !foe(p.id) && Object.keys(M.exits).some(e => M.nearExit(p.pos, e, v.roped)));
    goals = wait.flatMap(p => [...M.reach(p.pos, 3, { roped: v.roped }).keys()]).filter(c => c !== me.pos || !v.markers.length);
  }
  sure = goals.length > 0;
  // 缺任務物品就去找得到的房間；中控室和槍械室有好槍，前 4 輪最近的 2 個人會先去拿，喪屍殺手拿到槍為止都想去
  const inside = rooms => v.markers.filter(c => rooms.includes(M.cells[c].room)), has = k => v.me.hand.some(c => c.k === k);
  let aim = z || g || me.revealed ? [] : inside(wants(v).filter(k => isTask(k) && !has(k)).flatMap(homeOf));
  if (!aim.length && !me.revealed) {
    const guns = inside(homeOf('sniper')), D = walk(guns, v.roped);
    if (v.me.mission === 10 && !z ? !has('sniper') && !has('shotgun') : v.round <= 4 && people.filter(p => !p.revealed && steps(D, p.pos) < steps(D, me.pos)).length < 2) aim = guns;
  }
  if (!goals.length) goals = aim;
  if (!goals.length && !me.revealed) goals = [...v.markers, ...v.piles.map(p => p[0])];
  if (!goals.length && v.me.mission === 10 && !z) goals = people.filter(p => foe(p.id)).map(p => p.pos);
  if (!goals.length && spare && !v.me.acted) goals = people.filter(p => !foe(p.id) && !p.revealed).flatMap(p => adj(p.pos));
  if (!goals.length) goals = [pick(M.starts)];
  // 路被鐵鍊封住、要繞很遠：走到那扇門旁邊拆掉
  if (v.roped.length && steps(walk(goals, v.roped), me.pos) > steps(walk(goals, null), me.pos) + 6) {
    // 2 扇都封住時，先拆拆掉後路最短的那扇；一樣短就拆比較近的
    const cost = v.roped.map(d => [steps(walk(goals, v.roped.filter(x => x !== d)), me.pos), steps(walk(M.doors[d].edges.flat(), v.roped), me.pos), d]).sort((a, b) => (a[0] === b[0] ? 0 : a[0] - b[0]) || (a[1] === b[1] ? 0 : a[1] - b[1]));
    const door = cost[0][2];
    if (L.unrope && L.unrope.includes(door)) return { type: 'unrope', door };
    if (!v.me.acted) goals = M.doors[door].edges.flat();
  }
  const scroll = card('scroll');
  if (scroll && sure && v.round >= 4) { const a = lift(v, me, scroll, goals); if (a) return a; }
  if (L.piles.length) return { type: 'pickup', cell: L.piles[0] };
  if (!z && me.role === 'locksmith' && L.ability) return { type: 'ability' };
  if (L.takes.length) return { type: 'take', cell: L.takes.find(c => aim.includes(c)) ?? L.takes[0] };
  // 湊不齊物品時找人交換：給出自己用不到的任務物品
  if (spare && L.trade.length) { const t = L.trade.filter(id => !foe(id)); if (t.length) return { type: 'trade', target: pick(t) }; }

  // 鐵鍊封門
  const chain = v.me.hand.find(c => c.k === 'chain');
  if (chain && !me.revealed) { const a = seal(v, me, chain, sure ? goals : [], foe); if (a) return a; }
  const trap = z && !me.revealed && v.me.hand.find(c => c.k === 'trap');
  if (trap) { const a = snare(v, me, trap, [], foe); if (a) return a; }
  // 移動
  if (L.moves.length) {
    const energy = card('energy');
    if (energy && v.round >= 5 && (g || z)) return { type: 'use', card: energy.id };
    // 田徑選手：東西齊了，衝刺後這回合就走得到出口
    if (!z && g && v.round >= 5 && me.role === 'messenger' && L.ability) { const d = steps(walk(goals, v.roped, v.traps), me.pos); if (d > L.max && d <= L.max + 6) return { type: 'ability' }; }
    const c = moveToward(v, goals, L.moves);
    if (c !== null) return { type: 'move', cell: c };
  }
  // 要結束了：擋住追來的人；快被咬死又擋不住，就搭電梯離開
  if (!me.revealed) {
    const trap = card('trap'), a = trap && snare(v, me, trap, sure ? goals : [], foe);
    if (a) return a;
    if (scroll && !z && me.hp <= 4) {
      const D = walk(people.filter(p => p.revealed && !p.skip).map(p => p.pos), v.roped, v.traps), c = L.cards[scroll.id].cells.reduce((x, y) => (steps(D, y) > steps(D, x) ? y : x));
      if (steps(D, me.pos) <= 6 && steps(D, c) >= 8) return { type: 'use', card: scroll.id, cell: c };
    }
  }
  return { type: 'end' };
}

// 交易視窗：一次做一個動作；回傳 null 表示先等對方
function deal(v, d, w) {
  const hand = v.me.hand.filter(c => !d.mine.includes(c.id)), put = c => ({ put: c.id });
  const virus = !v.me.know[d.with] && hand.find(c => c.k === 'virus' && v.round >= c.got + 2);
  if (!d.locked && virus) return put(virus);
  const spare = hand.find(c => useless(v, c, w));
  if (d.first) {
    if (!d.mine.length && !d.locked) return d.last !== 'back' && spare ? put(spare) : { cancel: true };
  } else if (!d.locked) {
    if (!d.theirs.length) return d.mine.length ? { back: d.mine[0] } : null; // 對方還沒放牌：先不給
    const give = spare || hand.find(c => c.k === 'knife');
    if (!d.mine.length && give && (d.last === 'back' || (!d.last && Math.random() < 0.7))) return put(give);
  }
  return d.ok ? null : { ok: true, v: d.v, antidote: true };
}
function answer(v) {
  const q = v.pending, d = q.data, w = v.me.zombie ? [] : wants(v);
  switch (q.kind) {
    case 'antidote': return { use: true };
    case 'defend': return { use: d.block ? 'block' : d.shield ? 'shield' : '' };
    case 'tradeAsk': return { agree: v.me.zombie || !v.me.know[d.by] }; // 知道對方是喪屍才拒絕
    case 'trade': return deal(v, d, w);
    case 'inspected': return { use: true };
  }
  return {};
}
module.exports = { decide, answer };
