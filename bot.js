'use strict';
// 電腦玩家：只看 game.view(自己) 給的資訊，不偷看別人的牌
const M = require('./map');
const { SETUP, HOMES, CARDS, MISSIONS, MAP_SPOTS, RANGE } = require('./data');
const pick = a => a[Math.floor(Math.random() * a.length)];
const isTask = k => CARDS[k][2] === 'task';

const LAB = M.cells.flatMap((c, i) => (c.room === '實驗室' ? [i] : []));
function wants(v) { // 自己任務需要的物品
  const m = v.me.mission;
  if (MISSIONS[m].need) return MISSIONS[m].need;
  if (m === 4) return ['map1', 'map2', 'map3'];
  if (m === 12) return ['antidote'];
  if (m === 11) return v.me.done ? [] : ['circle'];
  if (m === 9) return Object.keys(CARDS).filter(isTask);
  return [];
}
const homeOf = k => HOMES.find(h => h.cards.includes(k)).rooms;
// ---------- 商量：說自己缺什麼、有什麼，也看別人說的 ----------
const uniq = a => [...new Set(a)];
// want 還缺的、hold 有但自己要用的、spare 用不到可以給人的牌（牌本身）
function plan(v) {
  const m = v.me.mission, said = v.players.find(p => p.id === v.me.id).ask, asked = new Set(v.players.flatMap(p => (p.id !== v.me.id && p.ask ? p.ask.want : [])));
  // 喪屍王假裝有任務，說過就一直照著說
  const w = !v.me.king ? wants(v) : said ? [...said.want, ...said.hold] : MISSIONS[pick([1, 3, 6, 7, 8])].need;
  const kinds = uniq(v.me.hand.map(c => c.k)).filter(k => w.includes(k)).sort((a, b) => asked.has(a) - asked.has(b)), most = v.me.king ? w.length : { 4: 2, 9: 3 }[m] || w.length;
  const hold = kinds.slice(0, most), left = new Set(hold), sick = v.players.find(p => p.id === v.me.id).poison;
  return {
    want: hold.length < most ? w.filter(k => !kinds.includes(k)) : [], hold,
    spare: v.me.hand.filter(c => (left.delete(c.k) ? false : isTask(c.k) || (c.k === 'antidote' && !w.includes(c.k) && !sick && asked.has(c.k)))), // 任務 12 的人要病毒血清，自己沒感染就能給
  };
}
const inRooms = (v, rooms) => v.markers.filter(c => rooms.includes(M.cells[c].room));
// ---------- 判斷誰可疑 ----------
// 自己是人類時，猜每個人是喪屍的機率（0～1）。線索：自己查到的、誰用過牌（喪屍不能用牌，所以那時是人類）、大家說的話。說話的人越可疑，他的話越不算數
const viruses = v => (v.mode === 'crazy' ? SETUP[v.players.length].virus - v.gone : 0);
function guess(v) {
  const others = v.players.filter(o => o.id !== v.me.id), know = v.me.know, odds = p => p / (1 - p), clean = {};
  for (const [id, r] of Object.entries(v.proof)) clean[id] = r;
  for (const k of v.me.peeks) if (!k.zombie) clean[k.id] = Math.max(clean[k.id] || 0, k.round);
  const maybe = others.filter(o => !o.escaped && !o.revealed && !(o.id in clean) && know[o.id] !== 'zombie'); // 可能是喪屍王的人
  const king = v.players.some(o => o.king) || Object.values(know).includes('king') ? 0 : 1 / Math.max(1, maybe.length);
  const base = {}, trust = {}, out = {};
  for (const o of others) {
    const k = maybe.includes(o) ? king : 0, turned = viruses(v) > 0 ? Math.min(0.25, 0.03 * (v.round - (clean[o.id] || 1))) : 0;
    base[o.id] = o.revealed || know[o.id] ? 1 : o.escaped ? 0 : k + turned * (1 - k);
  }
  const said = others.flatMap(c => Object.entries(v.claims[c.id] || {}).map(([id, x]) => ({ by: c.id, id, ...x, z: x.as === 'zombie' })));
  for (const o of others) { // 說過的話和自己知道的事對不對得上
    let x = odds(Math.min(0.97, base[o.id]));
    for (const c of said) if (c.by === o.id) {
      const t = v.players.find(p => p.id === c.id), bad = t.revealed || know[c.id];
      if (c.id === v.me.id) x *= !c.z ? 0.8 : c.seen ? 20 : 2;
      else if (bad) x *= c.z ? 0.35 : 2;
      else if (c.z && v.me.peeks.some(k => k.id === c.id && !k.zombie)) x *= c.seen ? 6 : 1.5;
    }
    trust[o.id] = x / (1 + x);
  }
  for (const o of others) {
    if (base[o.id] === 0 || base[o.id] >= 0.999) { out[o.id] = base[o.id]; continue; }
    let x = odds(Math.max(base[o.id], trust[o.id]));
    for (const c of said) if (c.id === o.id) {
      const q = trust[c.by], mix = (h, z) => (1 - q) * h + q * z; // 人類和喪屍各會這樣說的機會
      x *= c.z ? (c.seen ? mix(0.95, 0.15) / mix(0.02, 0.35) : mix(0.3, 0.1) / mix(0.12, 0.3)) : c.seen ? mix(0.05, 0.5) / mix(0.95, 0.2) : mix(0.2, 0.4) / mix(0.3, 0.15);
    }
    out[o.id] = Math.min(0.97, x / (1 + x));
  }
  return out;
}
// 交易的好處減掉風險。好處：拿到自己缺的、幫隊友湊齊；風險：對方可能是喪屍，會放病毒，或把任務物品藏起來
function danger(v, risk) { return viruses(v) > 0 && v.round >= 3 ? risk * Math.min(0.35, 0.15 * viruses(v)) * (v.me.hand.some(c => c.k === 'antidote') ? 1 : 6) : 0; }
function gain(v, x, risk) {
  return x.get.length * 3 + x.give.length * (1.5 - 3 * risk) + (x.yield.length ? 1.5 - 5 * risk : 0) - danger(v, risk);
}
// 和某個人交換有沒有用。get：他多的、我缺的；give：我多的、他缺的；yield：兩個人都要用、又找不到第 2 張，把我的給他，讓他先逃，之後再去撿
function match(v, o, p = plan(v)) {
  const a = o.ask, none = { get: [], give: [], yield: [] };
  if (!a || v.me.zombie) return none;
  const get = a.have.filter(k => p.want.includes(k)), give = p.spare.filter(c => a.want.includes(c.k)), mine = p.hold.filter(k => a.want.includes(k));
  const all = mine.length && (a.want.every(k => mine.includes(k)) || a.want.every(k => MAP_SPOTS[k]));
  const stuck = v.round >= 4 && a.hold.some(k => p.want.includes(k)) && !inRooms(v, p.want.filter(isTask).flatMap(homeOf)).length;
  return { get, give, yield: !get.length && !give.length && all && stuck ? mine.map(k => v.me.hand.find(c => c.k === k)) : [] };
}
// 值得去找的人，最有用的在前面。剛找過、他之後也沒說新的話，就先不找
function partners(v) {
  if (v.me.zombie) return [];
  const p = plan(v), G = guess(v);
  return v.players.filter(o => o.id !== v.me.id && !o.out && !o.revealed && !v.me.know[o.id] && !lately(v, o)).map(o => ({ id: o.id, name: o.name, pos: o.pos, ...match(v, o, p) }))
    .map(d => ({ ...d, n: d.get.length + d.give.length + d.yield.length && gain(v, d, G[d.id]) })).filter(d => d.n > 0).sort((a, b) => b.n - a.n);
}
function lately(v, o) { const t = v.me.tried[o.id]; return !!t && !(o.ask && o.ask.no > t.no) && v.turnNo - t.turn < v.players.length * 2; }
const names = (ks, or) => { const m = ks.filter(k => MAP_SPOTS[k]), r = ks.filter(k => !MAP_SPOTS[k]).map(k => CARDS[k][0]); if (m.length) r.push(`地圖殘頁${m.length > 2 ? '' : ' ' + m.map(k => k.slice(3)).join(or ? ' 或 ' : '、')}`); return r.join('、'); };
const call = p => p.name.replace(/\(AI\)$/, '');
// 公布查驗結果或說誰是喪屍。人類說真話；躲著的喪屍會說謊：反咬指控他的人、替隊友說話、懷疑人類。回傳 [宣稱, 要說的句子, 聽到第幾則]
function accuse(v, old) {
  const mine = v.claims[v.me.id] || {}, P = id => v.players.find(p => p.id === id), z = v.me.zombie, claims = [], words = [];
  const add = (id, as, text) => { if (P(id) && !P(id).revealed && !P(id).out && !(mine[id] && mine[id].as === as) && !claims.some(c => c.id === id)) { claims.push({ id, as }); words.push(text(call(P(id)))); } };
  const saw = n => `我看過${n}的身分，`, seen = id => v.me.checks.includes(id);
  const blame = Object.entries(v.claims).map(([by, x]) => ({ by, ...x[v.me.id] })).filter(c => c.as === 'zombie' && c.no > (old ? old.heard : 0) && c.by !== v.me.id);
  const heard = Math.max(old ? old.heard : 0, ...blame.map(c => c.no));
  const back = blame.find(c => c.seen) || blame[0];
  if (!z) {
    const last = new Map(v.me.peeks.map(k => [k.id, k]));
    for (const [id, k] of last) if (!k.zombie && !v.me.know[id]) add(id, 'human', n => `${saw(n)}是人類`);
    for (const id of Object.keys(v.me.know)) add(id, 'zombie', n => (last.has(id) && last.get(id).zombie ? `${saw(n)}是喪屍，大家小心` : `${n}想把病毒傳給我，是喪屍，大家小心`));
    if (back && back.seen) add(back.by, 'zombie', n => `我是人類，${n}在說謊，${n}才是喪屍`); else if (back) words.push(`我是人類，${call(P(back.by))}猜錯了`);
    const G = guess(v), top = Object.keys(G).filter(id => G[id] >= 0.7 && !v.me.know[id]).sort((a, b) => G[b] - G[a])[0];
    if (top && !claims.length) add(top, 'zombie', n => `我猜${n}是喪屍`);
  } else {
    if (back) add(back.by, 'zombie', n => `我是人類，${n}在說謊，${n}才是喪屍`);
    if (!claims.length && v.round >= 2 && Object.keys(mine).length < 3 && Math.random() < 0.35) {
      const mates = Object.keys(v.me.know).filter(id => !P(id).revealed && !P(id).out), men = v.players.filter(p => p.id !== v.me.id && !v.me.know[p.id] && !p.revealed && !p.out && !mine[p.id]);
      const t = men.find(p => seen(p.id)) || pick(men.filter(p => !(p.id in v.proof))) || pick(men), mate = pick(mates);
      if (mate && Math.random() < 0.5) add(mate, 'human', n => (seen(mate) ? `${saw(n)}是人類` : `我覺得${n}是人類`));
      else if (t) add(t.id, 'zombie', n => (seen(t.id) ? `${saw(n)}是喪屍，大家小心` : `我猜${n}是喪屍`));
    }
  }
  return [claims, words, heard];
}
// 回合開頭要說的話；和上次說的一樣就不說。喪屍也會說，但不承認有多的任務物品
function talk(v) {
  const me = v.players.find(p => p.id === v.me.id), old = me.ask;
  if (!v.me.legal || me.revealed || v.me.moved || v.me.acted || (old && old.turn === v.turnNo)) return null;
  const p = plan(v), want = p.want, hold = want.length ? p.hold : [], have = v.me.zombie ? [] : uniq(p.spare.map(c => c.k)), d = partners(v)[0], to = d && !(old && old.to === d.id) ? d : null;
  const same = old ? ['want', 'hold', 'have'].every(k => [...old[k]].sort().join() === [...{ want, hold, have }[k]].sort().join()) : !want.length && !have.length;
  const [claims, words, heard] = accuse(v, old);
  if (same && !to && !words.length) return null;
  const out = [...words];
  if (to) out.push(to.yield.length ? `${call(to)}，${names(to.yield.map(c => c.k))}先給你，你先逃，我再去撿` : to.get.length ? `${call(to)}，我需要你多的${names(to.get)}，等等找你換` : `${call(to)}，我有你要的${names(uniq(to.give.map(c => c.k)))}，等等拿給你`);
  if (!same) {
    if (want.length) out.push(`${hold.length ? `我有${names(hold)}，還缺` : '我在找'}${want.length > 5 ? '任務物品，哪一種都可以' : names(want, true)}`);
    const more = have.filter(k => !(to && to.give.some(c => c.k === k))); // 剛說要拿給人的就不重複
    if (more.length) out.push(`我有多的${names(more)}，可以換`);
    if (!want.length && !have.length) out.push('我要的東西都有了');
  }
  return { want, hold, have, to: d ? d.id : old ? old.to : null, heard, claims, text: out.join('。') };
}
// 聽懂真人說的「我缺繩索」「我有多的手套」「手套換鐵鎚」，回傳更新後的 want、hold、have；和交換無關就回傳 null
const WORDS = [['hook', /安全[扣釦]/], ['rope', /繩/], ['gold', /直升機|飛機/], ['silver', /汽車|車鑰匙/], ['circle', /獸夾/], ['hammer', /[鎚槌錘]/], ['gloves', /手套/], ['antidote', /血清/]];
function cardsIn(t) {
  const m = t.match(/地圖(?:殘頁|碎片)?((?:\s*[1-3](?!\s*[張個]))?(?:\s*[、和或跟]\s*[1-3](?!\s*[張個]))*)/), ns = m && m[1].match(/[1-3]/g);
  return [...WORDS.filter(([, re]) => re.test(t)).map(([k]) => k), ...(m ? (ns || ['1', '2', '3']).map(n => 'map' + n) : [])];
}
function hear(text, old, players = []) {
  const want = new Set(old ? old.want : []), have = new Set(old ? [...old.have, ...old.hold] : []);
  const claims = [];
  let how = '', hit = false, who = null;
  const put = (ks, h) => { for (const k of ks) { hit = true; want.delete(k); if (h !== 'none') have.delete(k); if (h === 'want') want.add(k); if (h === 'have') have.add(k); } };
  for (const s of String(text).split(/[，。！,.!；;\n]+|(?<=[？?])/)) {
    // 「小明是喪屍」「我查過小明，是人類」；問句不算
    const at = s.search(/喪屍|人類|好人/), said = players.map(p => [s.slice(0, at < 0 ? undefined : at).lastIndexOf(call(p)), p.id]).filter(y => y[0] >= 0).sort((a, b) => b[0] - a[0])[0];
    if (said) who = said[1];
    if (at >= 0) { if (who && !/我是|[嗎嘛?？]|是不是|會不會/.test(s)) claims.push({ id: who, as: /不是(人類|好人)|喪屍/.test(s) && !/不是喪屍/.test(s) ? 'zombie' : 'human' }); continue; }
    const ks = cardsIn(s), x = s.match(/^(.*?)換(.+)$/), after = x ? cardsIn(x[2]) : [];
    if (/(都有|齊|不缺)了?/.test(s) && !ks.length) { if (want.size) hit = true; want.clear(); continue; }
    if (after.length) { put(cardsIn(x[1]), 'have'); put(after, 'want'); how = ''; continue; }
    how = /用不到|(誰|有人|你們?).{0,2}(要|缺)/.test(s) ? 'have' : /不[缺要用]|不需要|拿到|找到/.test(s) ? 'none' : /(^|[^有])沒有?/.test(s) ? 'gone'
      : /誰|有沒有|缺|要|找|求|[嗎嘛]/.test(s) ? 'want' : /有|給|多|可以換/.test(s) ? 'have' : how;
    if (how) put(ks, how);
  }
  return hit || claims.length ? { want: [...want], hold: [], have: [...have], claims } : null;
}
function exitGoals(v) { // 現在可以前往的出口
  const m = v.me.mission, has = k => v.me.hand.some(c => c.k === k), D = MISSIONS[m];
  if (D.need) { const n = D.need.filter(has).length; return n === D.need.length ? { exits: D.exits } : null; }
  const maps = Object.keys(MAP_SPOTS).filter(has);
  if (m === 4 && maps.length > 1) { const s = maps.flatMap(k => MAP_SPOTS[k]); return { exits: s.filter((x, i) => s.indexOf(x) !== i) }; }
  if (m === 5) { const shown = v.players.filter(p => p.revealed); return shown.length && shown.every(p => p.out) ? { exits: ['gate'] } : null; }
  if (m === 9 && new Set(v.me.hand.filter(c => isTask(c.k)).map(c => c.k)).size >= 3) return { exits: ['duct'] };
  if ([10, 11].includes(m) && v.me.done) return { exits: ['gate'] };
  return null;
}
// 走到最近目標的步數；avoid 是要繞開的格子（狗便便）
function walk(goals, roped, avoid = []) {
  const no = new Set(avoid), D = new Map(goals.map(c => [c, 0])), lift = M.openLifts(goals);
  let q = [...D.keys()];
  while (q.length) {
    const nq = [];
    for (const a of q) for (const b of M.stairTo.has(a) ? [...M.into(a, roped, lift), M.stairTo.get(a)] : M.into(a, roped, lift))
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
// 人類要擋追過來的喪屍（喪屍不能用牌，擋不了人）。每項：[要擋的人, 他想去的格子, 還差幾步]
function chasers(v, me, max) {
  const jobs = v.players.filter(p => !p.out && p.id !== me.id && p.revealed && !p.skip).map(p => [p, [me.pos]]);
  return jobs.map(([p, to]) => [p, to, steps(walk(to, v.roped, v.traps), p.pos)]).filter(j => j[2] <= max);
}
// 鐵鍊封門：先走到（或已經站在）門邊，封住後對方要繞遠路。封門不算行動，封完還能繼續走
function seal(v, me, chain, own) { // own：自己要去的地方，不能擋到自己
  const L = v.me.legal, near = chasers(v, me, 8);
  if (!near.length || v.roped.length > 1) return null;
  const was = own.length ? steps(walk(own, v.roped, v.traps), me.pos) : 0;
  let best = null;
  for (const d of M.doors) {
    if (v.roped.includes(d.id)) continue;
    const shut = [...v.roped, d.id];
    const spots = [...new Set(d.edges.flat())].filter(c => c === me.pos || L.moves.includes(c));
    if (!spots.length) continue;
    const back = own.length ? walk(own, shut, v.traps) : null;
    for (const c of spots) {
      if (back && steps(back, c) > was + 2) continue;
      const D = walk([c], shut, v.traps); // 封住後，追來的喪屍下一回合都撕咬不到自己
      if (Math.min(...near.map(([p]) => steps(D, p.pos))) < 9) continue;
      const cost = c === me.pos ? 0 : L.dist[c];
      if (!best || cost < best.cost) best = { cost, a: cost ? { type: 'move', cell: c } : { type: 'use', card: chain.id, door: d.id } };
    }
  }
  return best && best.a;
}
// 狗便便：放在喪屍過來的路上，讓他繞路或停下
function snare(v, me, trap, own) {
  const near = chasers(v, me, 8).filter(j => j[2] > 1), most = own.length ? steps(walk(own, v.roped, v.traps), me.pos) + 2 : 0;
  if (!near.length) return null;
  let best = null;
  for (const c of v.me.legal.cards[trap.id].cells) {
    const traps = [...v.traps, c], n = Math.min(...near.map(([p, to, n]) => steps(walk(to, v.roped, traps), p.pos) - n));
    if (n < 2 || (best && n <= best.n) || (own.length && steps(walk(own, v.roped, traps), me.pos) > most)) continue;
    best = { n, a: { type: 'use', card: trap.id, cell: c } };
  }
  return best && best.a;
}
// 電梯磁扣：這回合走不到，搭電梯又能少走 6 步以上
function lift(v, me, card, goals) {
  const L = v.me.legal, D = route(v, goals, me.pos), now = steps(D, me.pos);
  if (now <= L.max) return null;
  const c = L.cards[card.id].cells.reduce((x, y) => (steps(D, y) < steps(D, x) ? y : x)), d = steps(D, c);
  return now - d >= 6 ? { type: 'use', card: card.id, cell: c } : null;
}

function decide(v) {
  const L = v.me.legal, me = v.players.find(p => p.id === v.me.id);
  if (!L) return null;
  const P = id => v.players.find(p => p.id === id);
  const foe = id => P(id).revealed || v.me.know[id];
  const card = k => v.me.hand.find(c => c.k === k && L.cards[c.id]);
  const z = v.me.zombie, sus = z ? {} : guess(v);
  const doubt = ids => ids.filter(id => !foe(id) && sus[id] > 0 && sus[id] < 0.95).sort((a, b) => sus[b] - sus[a])[0]; // 最值得查的人：最可疑、還沒確定的

  if (!z && L.mission) { const to = bring(v, L.invite); return to.length ? { type: 'mission', invite: to } : { type: 'mission' }; }
  // 喪屍
  if (z) {
    const prey = L.bite.filter(id => !v.me.know[id]);
    if (L.kingFlip.length && v.round >= 6) { const t = L.kingFlip.filter(id => !v.me.know[id]); if (t.length) return { type: 'kingFlip', target: pick(t) }; }
    const virus = v.me.hand.find(c => c.k === 'virus' && v.round >= c.got + 2);
    const tt = L.trade.filter(id => !v.me.know[id]);
    if (virus && tt.length) return { type: 'trade', target: pick(tt) };
    prey.sort((a, b) => P(a).hp - P(b).hp);
    const biting = prey.length && (me.revealed || v.round >= 4);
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
    if (v.me.mission === 11 && !v.me.done && card('circle')) { const t = L.cards[card('circle').id].players; if (t.length) return { type: 'use', card: card('circle').id, target: pick(t) }; }
    // 警察的拘留和捕獸夾共用次數，要用捕獸夾困喪屍的人就不拘留
    if (['priest', 'alchemist', 'detective'].includes(me.role) && L.ability && !(me.role === 'priest' && v.me.mission === 11 && !v.me.cages)) {
      const t = me.role === 'detective' ? [doubt(L.ability.players)].filter(Boolean) : L.ability.players.filter(foe);
      if (t.length) return { type: 'ability', target: pick(t) };
    }
    for (const k of ['viewer', 'inspect']) { const c = card(k), t = c && doubt(L.cards[c.id].players); if (t) return { type: 'use', card: c.id, target: t }; }
    for (const k of ['web', 'needle', 'circle']) {
      const c = card(k);
      if (c && !(k === 'circle' && v.me.mission === 9)) { const t = L.cards[c.id].players.filter(id => P(id).revealed && !P(id).next.web && !P(id).next.stun); if (t.length) return { type: 'use', card: c.id, target: t[0] }; }
    }
    // 攻擊已知的喪屍
    let shot = null;
    for (const c of v.me.hand) for (const id of L.weapons[c.id] || []) if (foe(id) || sus[id] >= 0.9) {
      const s = { knife: 4, hammer: 2, pistol: 3.3, shotgun: 6, sniper: 7 }[c.k];
      if (!shot || s > shot.s) shot = { s, a: { type: 'attack', card: c.id, target: id } };
    }
    if (shot) return me.role === 'hunter' && L.ability ? { type: 'ability' } : shot.a;
  }
  const g = z ? null : exitGoals(v);
  // 順手牽羊：先抽現身的喪屍（沒有病毒），缺任務物品時才抽別人
  if (card('steal')) {
    const t = L.cards[card('steal').id].players, open = t.filter(id => P(id).revealed), lack = !g && wants(v).length;
    const sure = id => v.me.hand.some(c => c.k === 'antidote') || v.me.peeks.some(k => k.id === id && !k.zombie);
    const pool = open.length ? open : lack ? t.filter(id => !foe(id) && (sure(id) || v.round >= 6)) : [];
    if (pool.length) return { type: 'use', card: card('steal').id, target: pick(pool) };
  }
  const deals = partners(v), spare = z || g ? null : plan(v).spare[0];
  // 要去哪裡。sure：不是亂走，值得為它用牌
  const adj = c => M.neighbors(c, v.roped);
  const people = v.players.filter(p => !p.out && p.id !== me.id);
  let goals = [], sure = false;
  if (z && (me.revealed || v.round >= 5)) goals = people.filter(p => !foe(p.id)).flatMap(p => adj(p.pos));
  if (g && v.round <= 4) goals = deals.filter(d => d.give.length && steps(walk(adj(d.pos), v.roped), me.pos) <= 6).flatMap(d => adj(d.pos)); // 還不能逃，先把多的拿給附近的人
  if (!goals.length && g && v.round >= 3) goals = g.exits.flatMap(e => M.exits[e].cells);
  // 任務 12：有病毒血清就去實驗室，到了就待著
  if (!goals.length && !z && v.me.mission === 12 && v.me.hand.some(c => c.k === 'antidote')) goals = LAB;
  // 任務 11：拿著捕獸夾就去找還能困的喪屍，困住 1 次後就去大門
  if (!goals.length && !z && v.me.mission === 11 && v.me.hand.some(c => c.k === 'circle')) goals = people.filter(p => p.revealed && !p.skip && p.trapped < 2).flatMap(p => adj(p.pos));
  sure = goals.length > 0;
  // 缺任務物品就去找得到的房間；中控室和槍械室有好槍，前 4 輪最近的 2 個人會先去拿，要打喪屍的人（任務 5、10）拿到槍為止都想去
  const hunter = !z && [5, 10].includes(v.me.mission);
  const inside = rooms => inRooms(v, rooms), has = k => v.me.hand.some(c => c.k === k);
  let aim = z || g || me.revealed ? [] : inside(plan(v).want.filter(isTask).flatMap(homeOf));
  if (!aim.length && !me.revealed) {
    const guns = inside(homeOf('sniper')), D = walk(guns, v.roped);
    if (hunter ? !has('sniper') && !has('shotgun') : v.round <= 4 && people.filter(p => !p.revealed && steps(D, p.pos) < steps(D, me.pos)).length < 2) aim = guns;
  }
  // 任務 5、10：手上有槍就去追現身的喪屍，不等標誌拿完
  if (!goals.length && hunter && ['pistol', 'shotgun', 'sniper'].some(has)) goals = people.filter(p => p.revealed).flatMap(p => [...M.reach(p.pos, 2, { roped: v.roped }).keys()]);
  if (!goals.length) goals = [...aim, ...deals.filter(d => d.get.length).flatMap(d => adj(d.pos))]; // 去房間找，或去找有多的人換，看哪個近
  if (!goals.length) goals = deals.flatMap(d => adj(d.pos));
  // 還缺任務物品、該找的房間都拿光了：逃出的人和喪屍會把任務物品留在地上，先去撿
  if (!goals.length && !z && !g && wants(v).length) goals = v.piles.map(p => p[0]);
  if (!goals.length && !me.revealed) goals = [...v.markers, ...v.piles.map(p => p[0])];
  if (!goals.length && hunter) goals = people.filter(p => foe(p.id)).map(p => p.pos);
  if (!goals.length && spare && !v.me.acted) goals = people.filter(p => !foe(p.id) && !p.revealed).flatMap(p => (p.ask || lately(v, p) ? [] : adj(p.pos)));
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
  const mate = deals.find(d => L.trade.includes(d.id));
  if (mate && (mate.get.length || mate.yield.length || !L.takes.some(c => aim.includes(c)))) return { type: 'trade', target: mate.id };
  if (L.takes.length) return { type: 'take', cell: L.takes.find(c => aim.includes(c)) ?? L.takes[0] };
  // 還沒說過自己缺什麼的人：直接問他要不要換，給出自己用不到的任務物品
  if (spare && L.trade.length) { const t = L.trade.filter(id => !foe(id) && !P(id).ask && !lately(v, P(id)) && 0.8 > danger(v, sus[id]) + sus[id]); if (t.length) return { type: 'trade', target: pick(t) }; }

  // 鐵鍊封門
  const chain = v.me.hand.find(c => c.k === 'chain');
  if (chain && !z) { const a = seal(v, me, chain, sure ? goals : []); if (a) return a; }
  // 移動
  if (L.moves.length) {
    const energy = card('energy');
    if (energy && v.round >= 5 && g) return { type: 'use', card: energy.id };
    // 田徑選手：東西齊了，衝刺後這回合就走得到出口
    if (!z && g && v.round >= 5 && me.role === 'messenger' && L.ability) { const d = steps(walk(goals, v.roped, v.traps), me.pos); if (d > L.max && d <= L.max + 6) return { type: 'ability' }; }
    const c = moveToward(v, goals, L.moves);
    if (c !== null) return { type: 'move', cell: c };
  }
  // 要結束了：擋住追來的人；快被撕咬死又擋不住，就搭電梯離開
  if (!z) {
    const trap = card('trap'), a = trap && snare(v, me, trap, sure ? goals : []);
    if (a) return a;
    if (scroll && me.hp <= 4) {
      const D = walk(people.filter(p => p.revealed && !p.skip).map(p => p.pos), v.roped, v.traps), c = L.cards[scroll.id].cells.reduce((x, y) => (steps(D, y) > steps(D, x) ? y : x));
      if (steps(D, me.pos) <= 6 && steps(D, c) >= 8) return { type: 'use', card: scroll.id, cell: c };
    }
  }
  return { type: 'end' };
}

// 交易視窗：一次做一個動作；回傳 null 表示先等對方
const JUNK = ['knife', 'trap', 'needle', 'energy', 'scroll', 'chain', 'viewer', 'inspect', 'web', 'steal', 'shoes', 'vest', 'shield', 'medkit', 'pistol'];
function deal(v, d) {
  const hand = v.me.hand.filter(c => !d.mine.includes(c.id)), put = c => ({ put: c.id });
  const virus = !v.me.know[d.with] && hand.find(c => c.k === 'virus' && v.round >= c.got + 2);
  if (!d.locked && virus) return put(virus);
  const o = v.players.find(x => x.id === d.with), p = plan(v), x = match(v, o, p), free = c => !d.mine.includes(c.id);
  const gift = v.me.zombie ? undefined : [...x.give, ...x.yield].find(free); // 對方說他缺的，先給
  const spare = v.me.zombie || o.ask ? undefined : p.spare.find(free); // 不知道他缺什麼，才拿多的任務物品去問；喪屍不會給出任務物品
  if (d.first) {
    if (!d.mine.length && !d.locked) { const c = d.last === 'back' ? null : gift || spare || JUNK.map(k => hand.find(c => c.k === k)).find(Boolean); return c ? put(c) : { cancel: true }; }
    if (!d.locked && gift && d.last !== 'back') return put(gift);
    // 是來換自己缺的：對方確認了卻沒有放，就收回不換
    if (!d.locked && x.get.length && !x.give.length && !d.theirs.some(c => p.want.includes(c.k))) return d.okOther ? { back: d.mine[0] } : null;
  } else if (!d.locked) {
    if (!d.theirs.length) return d.mine.length ? { back: d.mine[0] } : null; // 對方還沒放牌：先不給
    if (gift) return put(gift);
    const give = spare || hand.find(c => c.k === 'knife');
    if (!d.mine.length && give && (d.last === 'back' || (!d.last && Math.random() < 0.7))) return put(give);
  }
  // 最後再算一次：給的比拿的多太多就不換（放了病毒就不能取消）
  const risk = v.me.zombie ? 0 : guess(v)[d.with], worth = k => (p.want.includes(k) ? 3 : isTask(k) ? 0 : k === 'knife' ? 0.5 : 1), kind = id => v.me.hand.find(c => c.id === id).k;
  const net = d.theirs.reduce((s, c) => s + worth(c.k), 0) + d.mine.reduce((s, id) => s + (o.ask && o.ask.want.includes(kind(id)) ? 1.5 - 3 * risk : 0) - worth(kind(id)), 0);
  if (!v.me.zombie && !d.locked && (d.okOther || d.theirs.length) && net < -1) return { cancel: true };
  return d.ok ? null : { ok: true, v: d.v, antidote: true };
}
// 逃出時要帶誰：每帶 1 人多 2 分，但只要有 1 個喪屍同意，自己就出局。從最不可疑的開始，期望的分數變高才帶
const nth = v => Math.max(4, 8 - new Set(v.players.filter(p => p.escaped).map(p => p.escaped)).size); // 下一個逃出的分數
function bring(v, ids) {
  const G = guess(v), own = nth(v), to = [];
  let best = own, risk = 0;
  for (const id of ids.filter(id => !v.me.know[id]).sort((a, b) => G[a] - G[b])) {
    const x = (1 - risk - G[id]) * (own + 2 * (to.length + 1));
    if (x <= best) break;
    best = x; risk += G[id]; to.push(id);
  }
  return to;
}
// 要不要跟著逃：喪屍一定同意（對方出局，自己得 3 分）；人類跟著逃得 3 分，覺得靠自己逃得到更多分才拒絕
function follow(v) {
  if (v.me.zombie) return true;
  const me = v.players.find(p => p.id === v.me.id), left = 16 - v.round;
  return (v.me.done ? Math.min(0.85, left * 0.25) : Math.min(0.6, left * 0.055)) * (me.poison ? 0.5 : 1) * nth(v) < 3;
}
function answer(v) {
  const q = v.pending, d = q.data;
  switch (q.kind) {
    case 'antidote': return { use: true };
    case 'defend': return { use: d.block ? 'block' : d.shield ? 'shield' : '' };
    case 'tradeAsk': { // 好處比風險大才答應：可能換到牌算 0.8
      const o = v.players.find(p => p.id === d.by), risk = v.me.zombie ? 0 : guess(v)[d.by];
      return { agree: v.me.zombie || (!v.me.know[d.by] && 0.8 + gain(v, match(v, o), risk) - risk > 0) };
    }
    case 'trade': return deal(v, d);
    case 'invite': return { agree: follow(v) };
    case 'leave': { const to = bring(v, d.ids); return to.length ? { invite: to } : {}; }
  }
  return {};
}
module.exports = { decide, answer, talk, hear };
