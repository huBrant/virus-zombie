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
const self = v => v.players.find(p => p.id === v.me.id);
// ---------- 感染 ----------
const cure = v => v.me.hand.some(c => c.k === 'antidote') || (self(v).role === 'mage' && v.me.hUses > 0 && v.me.hand.some(c => c.k === 'medkit'));
const LIFE = ['antidote', 'medkit'];
const need = v => self(v).poison > 0 && !cure(v); // 感染了、手上又沒有能解的牌
const left = v => { const me = self(v); return Math.ceil(me.hp / me.poison); }; // 再結束幾個自己的回合就會變成喪屍
const longer = v => { const me = self(v); return Math.ceil(Math.min(me.hp + 2, me.maxHp) / me.poison) > left(v); }; // 補 1 次血能不能多撐 1 回合
// 人類確定會變成喪屍了嗎：解不了、逃不掉、沒有人說有病毒血清，而且也沒有急救箱能多撐，而且只剩這個回合；剩 2 回合的話，求救 1 輪都沒有人回應才算
function doomed(v) {
  if (v.me.zombie || !need(v)) return false;
  const me = self(v), has = k => v.me.hand.some(c => c.k === k), n = left(v), help = me.ask && me.ask.help;
  if ((me.role === 'doctor' && v.me.hUses > 0) || n > 2 || (has('medkit') && longer(v))) return false; // 還有急救箱能撐，就繼續等血清
  if (n > 1 && !(help && v.turnNo - help.turn >= v.players.filter(p => !p.out).length - 1)) return false;
  const D = walk([me.pos], v.roped, v.traps), near = (c, k = 6) => steps(D, c) <= k * n;
  if (v.players.some(p => p.id !== me.id && !p.out && !p.revealed && !v.me.know[p.id] && p.ask && (p.ask.have.includes('antidote') || (p.ask.have.includes('medkit') && longer(v))) && near(p.pos, 12))) return false;
  const g = exitGoals(v);
  return !(g && v.round + n - 1 >= 5 && g.exits.some(e => M.exits[e].cells.some(c => near(c))));
}
const bad = v => v.me.zombie || doomed(v); // 幫喪屍做事：喪屍，和確定會變成喪屍的人
const plea = v => `我被感染了，再 ${left(v)} 回合就會變成喪屍！誰有病毒血清或急救箱，請來找我或跟我換`;
// 還沒輪到自己、剛被感染：馬上求救
function cry(v) {
  const me = self(v), old = me.ask;
  if (me.out || me.revealed || !need(v) || (old && old.help) || doomed(v)) return null;
  const p = plan(v), o = old || { have: [], to: null, heard: 0, rally: null, join: null };
  return { want: p.want, hold: p.hold, have: o.have, to: o.to, heard: o.heard, rally: o.rally, join: o.join, help: { turn: v.turnNo, left: left(v) }, text: plea(v) };
}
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
    want: uniq([...(need(v) ? ['antidote', ...(v.me.hand.some(c => c.k === 'medkit') ? [] : ['medkit'])] : []), ...(hold.length < most ? w.filter(k => !kinds.includes(k)) : [])]), hold, // 感染了，最缺的是病毒血清，急救箱能多撐一下
    spare: v.me.hand.filter(c => (left.delete(c.k) ? false : isTask(c.k) || (c.k === 'antidote' && !w.includes(c.k) && !sick && asked.has(c.k)) || (c.k === 'medkit' && !sick && self(v).hp > 5 && asked.has(c.k)))), // 任務 12 的人要病毒血清，自己沒感染就能給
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
  return (x.give.some(c => c.k === 'antidote') ? 2 : x.give.some(c => c.k === 'medkit') ? 1 : 0) + x.get.length * 3 + x.give.length * (1.5 - 3 * risk) + (x.yield.length ? 1.5 - 5 * risk : 0) - danger(v, risk);
}
// 任務 12 只有 1 張病毒血清：留著自己逃，還是送給求救的人比較划算？回傳值得送的那個人，沒有就 null
function part(v) {
  if (v.me.mission !== 12 || bad(v) || self(v).poison || v.me.hand.filter(c => c.k === 'antidote').length !== 1) return null;
  const me = self(v), G = guess(v), D = walk([me.pos], v.roped, v.traps), lab = Math.min(...LAB.map(c => steps(D, c)));
  // 送出去或留著，再過 late 回合才開始，在實驗室待滿逃出的機會；第 15 輪前來不及就是 0
  const done = (late, stayed) => { const t = Math.ceil(lab / 6) + MISSIONS[12].stay - stayed + late; return v.round + t - 1 > 15 ? 0 : 0.93 ** t * (chasers(v, me, 8).length ? 0.6 : 1); };
  const keep = done(0, v.me.lab) * nth(v), has = o => v.players.some(p => p.id !== me.id && p.id !== o.id && !p.out && !p.revealed && p.ask && p.ask.have.includes('antidote') && G[p.id] < 0.5);
  const best = v.players.filter(o => o.id !== me.id && !o.out && !o.revealed && !v.me.know[o.id] && G[o.id] < 0.5 && o.ask && o.ask.want.includes('antidote')).map(o => {
    const late = o.poison && steps(D, o.pos) > 12 * Math.ceil(o.hp / o.poison), other = has(o); // late 趕不上；other 別人有多的
    const save = late ? 0 : !o.poison ? 1 : other ? 0.5 : o.ask.rally ? 4 : 3; // 少 1 隻喪屍；他能逃出的話，還可能帶自己走
    return { o, n: save && save * (1 - G[o.id]) + (other ? 0.5 : 0.15) * done(3, 0) * nth(v) - keep };
  }).filter(x => x.n > 0).sort((a, b) => b.n - a.n)[0];
  return best ? best.o.id : null;
}
// 和某個人交換有沒有用。get：他多的、我缺的；give：我多的、他缺的；yield：兩個人都要用、又找不到第 2 張，把我的給他，讓他先逃，之後再去撿
function match(v, o, p = plan(v)) {
  const a = o.ask, none = { get: [], give: [], yield: [] };
  if (!a || bad(v)) return none;
  const get = a.have.filter(k => p.want.includes(k)), give = [...p.spare.filter(c => a.want.includes(c.k)), ...(a.want.includes('antidote') && part(v) === o.id ? v.me.hand.filter(c => c.k === 'antidote') : [])], mine = p.hold.filter(k => a.want.includes(k));
  const all = mine.length && (a.want.every(k => mine.includes(k)) || a.want.every(k => MAP_SPOTS[k]));
  const stuck = v.round >= 4 && a.hold.some(k => p.want.includes(k)) && !inRooms(v, p.want.filter(isTask).flatMap(homeOf)).length;
  return { get, give, yield: !get.length && !give.length && all && stuck ? mine.map(k => v.me.hand.find(c => c.k === k)) : [] };
}
// 值得去找的人，最有用的在前面。剛找過、他之後也沒說新的話，就先不找
function partners(v) {
  if (bad(v)) return [];
  const p = plan(v), G = guess(v);
  return v.players.filter(o => o.id !== v.me.id && !o.out && !o.revealed && !v.me.know[o.id] && !lately(v, o)).map(o => ({ id: o.id, name: o.name, pos: o.pos, ...match(v, o, p) }))
    .map(d => ({ ...d, n: d.get.length + d.give.length + d.yield.length && gain(v, d, G[d.id]) })).filter(d => d.n > 0).sort((a, b) => b.n - a.n);
}
function lately(v, o) { const t = v.me.tried[o.id]; return !!t && !(o.ask && o.ask.no > t.no) && v.turnNo - t.turn < v.players.length * 2; }
const names = (ks, or) => { const m = ks.filter(k => MAP_SPOTS[k]), r = ks.filter(k => !MAP_SPOTS[k]).map(k => CARDS[k][0]); if (m.length) r.push(`地圖殘頁${m.length > 2 ? '' : ' ' + m.map(k => k.slice(3)).join(or ? ' 或 ' : '、')}`); return r.join('、'); };
const call = p => p.name.replace(/\(AI\)$/, '');
// 公布查驗結果或說誰是喪屍。人類說真話；躲著的喪屍會說謊：反咬指控他的人、替隊友說話、懷疑人類。回傳 [宣稱, 要說的句子, 聽到第幾則]
function accuse(v, old) {
  const mine = v.claims[v.me.id] || {}, P = id => v.players.find(p => p.id === id), z = bad(v), claims = [], words = [];
  const add = (id, as, text) => { if (P(id) && !P(id).revealed && !P(id).out && !(mine[id] && mine[id].as === as) && !claims.some(c => c.id === id)) { claims.push({ id, as }); words.push(text(call(P(id)))); } };
  const saw = n => `我看過${n}的身分，`, seen = id => v.me.checks.includes(id);
  const blame = Object.entries(v.claims).map(([by, x]) => ({ by, ...x[v.me.id] })).filter(c => c.as === 'zombie' && c.no > (old ? old.heard : 0) && c.by !== v.me.id);
  const heard = Math.max(old ? old.heard : 0, ...blame.map(c => c.no));
  const back = blame.find(c => c.seen) || blame[0];
  if (!z) {
    if (back) add(back.by, 'zombie', n => `我是人類，${n}在說謊，${n}才是喪屍`); // 不管對方是查過還是用猜的，都反咬
    const last = new Map(v.me.peeks.map(k => [k.id, k]));
    for (const [id, k] of last) if (!k.zombie && !v.me.know[id] && !(mine[id] && mine[id].as === 'zombie' && k.round < v.round - 1)) add(id, 'human', n => `${saw(n)}是人類`);
    for (const id of Object.keys(v.me.know)) add(id, 'zombie', n => (last.has(id) && last.get(id).zombie ? `${saw(n)}是喪屍，大家小心` : `${n}想把病毒傳給我，是喪屍，大家小心`));
    const G = guess(v), top = Object.keys(G).filter(id => G[id] >= 0.7 && !v.me.know[id]).sort((a, b) => G[b] - G[a])[0];
    if (top && !claims.length) add(top, 'zombie', n => `我猜${n}是喪屍`);
  } else {
    if (back) add(back.by, 'zombie', n => `我是人類，${n}在說謊，${n}才是喪屍`);
    if (!claims.length && v.round >= 2 && Object.keys(mine).length < 3 && Math.random() < (v.me.zombie ? 0.35 : 0.8)) {
      const mates = Object.keys(v.me.know).filter(id => !P(id).revealed && !P(id).out), men = v.players.filter(p => p.id !== v.me.id && !v.me.know[p.id] && !p.revealed && !p.out && !mine[p.id]);
      const t = men.find(p => seen(p.id)) || pick(men.filter(p => !(p.id in v.proof))) || pick(men), mate = pick(mates);
      if (mate && Math.random() < 0.5) add(mate, 'human', n => (seen(mate) ? `${saw(n)}是人類` : `我覺得${n}是人類`));
      else if (t) add(t.id, 'zombie', n => (seen(t.id) ? `${saw(n)}是喪屍，大家小心` : `我猜${n}是喪屍`));
    }
  }
  return [claims, words, heard];
}
// ---------- 通報哪裡有喪屍、一起打喪屍 ----------
const shown = v => v.players.filter(p => p.revealed && !p.out);
const TOOLS = ['pistol', 'shotgun', 'sniper', 'web', 'needle', 'circle']; // 不用貼身就能打，或能困住喪屍的牌
const gun = v => v.me.hand.some(c => ['pistol', 'shotgun', 'sniper'].includes(c.k));
const busy = v => { const g = v.me.zombie ? null : exitGoals(v); return g && v.round >= 4 ? g : null; }; // 可以逃出了
const fit = v => !bad(v) && !self(v).revealed && self(v).hp >= 5 && !self(v).poison && !busy(v); // 有餘力去打喪屍
// 正在一起打的喪屍：最多追 2 輪
function fighting(v) {
  const a = self(v).ask && self(v).ask.fight, o = a && v.players.find(p => p.id === a.id);
  return o && !o.out && o.revealed && v.turnNo <= a.turn + v.players.length * 2 && fit(v) && v.me.hand.some(c => TOOLS.includes(c.k)) ? o : null;
}
// 附近現身的喪屍，這一輪還沒有人說過才通報
function sight(v) {
  const me = self(v), D = walk([me.pos], v.roped);
  return shown(v).filter(z => steps(D, z.pos) <= 12 && !(v.turnNo - v.spotted[z.id] < v.players.filter(p => !p.out).length)).sort((a, b) => steps(D, a.pos) - steps(D, b.pos))[0] || null;
}
// ---------- 號召：完成任務的電腦叫大家一起去出口 ----------
const place = at => (at === 'lab' ? '實驗室' : M.exits[at].name);
// 自己完成任務後要大家去哪裡：{ at 出口（任務 12 是 lab）, by 第幾輪能逃出 }。說過的地方還能用就不改
function rally(v) {
  const me = self(v), said = me.ask && me.ask.rally;
  if (bad(v)) return said || null; // 號召過才變成喪屍：不改口，免得被看出來
  if (v.me.mission === 12) return !v.me.lab ? null : said || { at: 'lab', by: Math.max(5, v.round + MISSIONS[12].stay - v.me.lab - 1) };
  const g = exitGoals(v);
  if (!g) return null;
  if (said && g.exits.includes(said.at)) return said;
  const far = k => steps(route(v, M.exits[k].cells, me.pos), me.pos), at = [...g.exits].sort((a, b) => far(a) - far(b))[0];
  return { at, by: Math.max(5, v.round + Math.ceil(Math.min(far(at), 60) / 6) - 1) };
}
// 集合的格子：離他要逃出的格子 4 以內，才邀請得到；不站在出口上，免得擋住他
function meet(v, o) {
  const at = o.ask.rally.at, to = at === 'lab' ? [o.pos] : M.exits[at].cells;
  return M.cells.flatMap((c, i) => (c.f === M.cells[to[0]].f && !to.includes(i) && to.every(x => M.aimDist(x, i, v.roped) <= 4) ? [i] : []));
}
const STAY = 2; // 號召的人最多多等幾輪
// 要跟誰去。人類：覺得自己逃不掉、對方不可疑，而且趕得上；躲著的喪屍也會假裝要跟，前 6 輪才會，之後就現身了
function leader(v) {
  const me = self(v), z = v.me.zombie, mine = v.claims[v.me.id] || {}, calls = v.players.filter(o => o.id !== me.id && !o.out && !o.revealed && !v.me.know[o.id] && o.ask && o.ask.rally && !(mine[o.id] && mine[o.id].as === 'zombie')); // 自己說過他是喪屍就不跟
  if (!calls.length || me.revealed || doomed(v) || (z ? v.round < 4 || v.round > 6 : rally(v) || !follow(v))) return null;
  const G = z ? {} : guess(v);
  return calls.filter(o => z || G[o.id] < 0.5).map(o => ({ o, d: steps(route(v, meet(v, o), me.pos), me.pos) }))
    .filter(x => v.round + Math.max(0, Math.ceil(x.d / 6) - 1) <= x.o.ask.rally.by + STAY).sort((a, b) => a.d - b.d).map(x => x.o)[0] || null;
}
// 站在出口上了，要不要再等 1 輪：答應要來的人信得過、下一回合就到得了，而且附近沒有喪屍
function waits(v) {
  const me = self(v), r = me.ask && me.ask.rally;
  if (!r || r.at === 'lab' || v.round >= Math.min(13, r.by + STAY) || me.poison || me.hp < 4 || chasers(v, me, 8).length) return false;
  const G = guess(v), D = walk(meet(v, me), v.roped, v.traps), own = nth(v);
  return v.players.some(o => o.ask && o.ask.join === me.id && !o.out && !o.revealed && !v.me.know[o.id] && !v.me.legal.invite.includes(o.id) && (1 - G[o.id]) * (own + 2) > own && steps(D, o.pos) <= 6);
}
// 回合開頭要說的話；和上次說的一樣就不說。喪屍也會說，但不承認有多的任務物品。剛完成任務時，回合中也會馬上號召大家
function talk(v) {
  const me = v.players.find(p => p.id === v.me.id), old = me.ask;
  if (!v.me.legal || me.revealed) return null;
  const go = rally(v), was = old && old.rally, fresh = go && !(was && was.at === go.at), mid = v.me.moved || v.me.acted || (old && old.turn === v.turnNo);
  if (mid && !fresh) return null;
  const shout = !fresh ? '' : go.at === 'lab' ? `我在實驗室再停留 ${MISSIONS[12].stay - v.me.lab} 回合就能逃出，要一起走的人來找我` : v.round < 5 ? `我的任務完成了！大家到${place(go.at)}集合，第 5 輪起一起逃出` : `我的任務完成了！大家跟我去${place(go.at)}，一起逃出`;
  if (mid) return { want: [], hold: [], have: old ? old.have : [], to: old ? old.to : null, heard: old ? old.heard : 0, rally: go, text: shout };
  const p = plan(v), want = p.want, hold = want.length ? p.hold : [], have = bad(v) ? [] : uniq(p.spare.map(c => c.k)), d = partners(v)[0], to = d && !(old && old.to === d.id) ? d : null;
  const same = old ? ['want', 'hold', 'have'].every(k => [...old[k]].sort().join() === [...{ want, hold, have }[k]].sort().join()) : !want.length && !have.length;
  const [claims, words, heard] = accuse(v, old), kept = old && old.join, ld = leader(v), L = ld && !claims.some(c => c.id === ld.id && c.as === 'zombie') ? ld : null;
  const lead = L && (!v.me.zombie || kept === L.id || Math.random() < 0.4) ? L : null, join = lead && lead.id; // 喪屍不是每次都說要跟，才不會一說就被認出來
  if (fresh) words.push(shout); else if (was && !go) words.push(`先別去${place(was.at)}，我現在還不能逃出`);
  if (lead && !(old && old.join === join)) words.push(`${call(lead)}，我跟你去${place(lead.ask.rally.at)}`);
  const help = need(v) && !doomed(v) ? { turn: old && old.help ? old.help.turn : v.turnNo, left: left(v) } : old && old.help && need(v) ? old.help : null, sos = help && !doomed(v) && !(old && old.help && old.help.left === help.left);
  if (sos) words.unshift(plea(v));
  // 通報喪屍；有槍就號召大家一起打。別人號召、自己幫得上就跟著去（最多 3 個人）
  const z = sight(v), now = fighting(v), team = id => v.players.filter(p => !p.out && p.ask && p.ask.fight && p.ask.fight.id === id && v.turnNo <= p.ask.fight.turn + v.players.length * 2);
  const G = z || !v.me.zombie ? guess(v) : {}, boss = !now && fit(v) && v.me.hand.some(c => TOOLS.includes(c.k)) ? v.players.find(p => p.id !== me.id && !p.out && !p.revealed && p.ask && p.ask.fight && p.ask.fight.lead && G[p.id] < 0.5 && team(p.ask.fight.id).length < 3 && shown(v).some(o => o.id === p.ask.fight.id && steps(walk([o.pos], v.roped), me.pos) <= 18)) : null;
  const lead2 = z && !now && !boss && fit(v) && gun(v) && !team(z.id).length;
  let fight;
  if (z) words.push(`${spot(z.pos)}有喪屍${call(z)}，${lead2 ? '我有槍，誰要跟我一起去打' : '大家小心'}`);
  if (lead2) fight = { id: z.id, lead: true };
  if (boss) { fight = { id: boss.ask.fight.id }; words.push(`${call(boss)}，我跟你一起去打${call(v.players.find(p => p.id === fight.id))}`); }
  if (same && !to && !words.length) return null;
  const out = [...words];
  if (to) out.push(to.yield.length ? `${call(to)}，${names(to.yield.map(c => c.k))}先給你，你先逃，我再去撿` : to.get.length ? `${call(to)}，我需要你多的${names(to.get)}，等等找你換` : `${call(to)}，我有你要的${names(uniq(to.give.map(c => c.k)))}，等等拿給你`);
  if (!same) {
    const lack = sos ? want.filter(k => !LIFE.includes(k)) : want; // 剛求救過，不重複說缺病毒血清和急救箱
    if (lack.length) out.push(`${hold.length ? `我有${names(hold)}，還缺` : '我在找'}${lack.length > 5 ? '任務物品，哪一種都可以' : names(lack, true)}`);
    const more = have.filter(k => !(to && to.give.some(c => c.k === k))); // 剛說要拿給人的就不重複
    if (more.length) out.push(`我有多的${names(more)}，可以換`);
    if (!want.length && !have.length && !go) out.push('我要的東西都有了');
  }
  return { want, hold, have, to: d ? d.id : old ? old.to : null, heard, claims, rally: go, join, help, fight, spot: z ? z.id : null, text: out.join('。') };
}
// 真人問電腦的話。offer「你有什麼東西可以跟我換」、where「我們要在哪裡交易」、come「你能來找我嗎」、go「我去找你嗎」、serum「我被感染了」「誰有病毒血清」
// scan「哪裡有喪屍」、report「2樓有喪屍」、fight「誰能幫忙打喪屍」、aid「誰可以來救我」
// 回傳 { kind, who 要回答的電腦 }，沒在問就回傳 null。有叫名字就那幾位；沒有的話，offer 最多 2 位、有東西可以換的先說；serum、fight、aid 是所有人（幫得上的人先答）；report 是離那裡最近的；其他是剛和他說過話的那一位，都沒說過就最近的
const SERUM = /(誰|有人|有沒有|你們?)(?!.{0,2}(要|缺)).{0,8}血清|血清.{0,4}(給|借)我|(給|借)我.{0,6}血清|我(很|好|急)?(缺|要|需要).{0,6}血清/;
const Z = '(喪屍|殭屍)', FIGHT = new RegExp(`(幫|一起|誰|來|去|要不要).{0,8}(打|殺|攻擊|對付|解決|擊退)(死|掉)?.{0,4}${Z}|(打|殺).{0,2}${Z}.{0,6}(嗎|吧|誰|幫)`);
const SCAN = new RegExp(`(哪裡?|哪邊|哪兒|哪個房間|哪一?層?樓|什麼地方).{0,5}${Z}|${Z}.{0,5}(哪|什麼地方)`), SEEN = new RegExp(`(有|出現|來了|跑到|看到).{0,6}${Z}|${Z}.{0,4}(在|跑到|出現|去|到)`);
// 話裡說到的地方：房間或樓層，回傳 { name, cells }；沒說就回傳 null
const ROOMS = uniq(M.cells.map(c => c.room)).sort((a, b) => b.length - a.length);
const LEVELS = [/B ?2|地下(二|2|實驗室)/i, /B ?1|地下(一|1|車庫)/i, /[1一]樓|1F/i, /[2二]樓|2F/i, /[3三頂]樓|3F/i];
function placeIn(t) {
  const n = LEVELS.findIndex(x => x.test(t)), room = ROOMS.find(r => t.includes(r) && !t.includes('地下' + r));
  if (!room && n < 0) return null;
  return { name: room || M.FLOORS[4 - n].name, cells: new Set(M.cells.flatMap((c, i) => ((room ? c.room === room : c.f === 4 - n) ? [i] : []))) };
}
const PLACE = '(哪裡?|哪邊|哪兒|什麼地方|甚麼地方|哪個房間)', DEAL = '(交易|換|碰面|見面|會合)';
const WHERE = new RegExp(`${PLACE}.{0,6}${DEAL}|${DEAL}.{0,6}${PLACE}`), COME = /(來|過來)找我|過來(我這|一下|吧|嗎|[?？]|$)|來我(這|旁邊)/, GO = /我.{0,8}(去|過去)(找你|你那)|我過去(找你|嗎|吧|[?？]|$)/;
const OFFER = /(什麼|甚麼|啥|哪些).{0,8}(換|交易|給我)|(什麼|甚麼|啥|哪些)多的|(換|交易)(什麼|甚麼|啥|哪些)|有(沒有)?(東西|物品|牌)?(可以|能)(跟我|和我)?(換|交易)[嗎嘛]/;
function asked(text, players, me) { // players 是還在場上的電腦，me 是說話的人
  const at0 = placeIn(text), no = /不用|不要|別|喪屍|誰|他|她|了[。！!]*$/.test(text), kind = SERUM.test(text) || (SICK.test(text) && !/[嗎嘛?？]/.test(text)) ? 'serum' : FIGHT.test(text) ? 'fight' : SAVE.test(text) ? (me.poison ? 'serum' : 'aid') : SCAN.test(text) ? 'scan' : at0 && SEEN.test(text) && !/是(喪屍|殭屍)|沒有?(喪屍|殭屍)/.test(text) ? (/[嗎嘛?？]/.test(text) ? 'scan' : 'report') : WHERE.test(text) ? 'where' : COME.test(text) && !no ? 'come' : GO.test(text) && !no ? 'go' : OFFER.test(text) && !cardsIn(text).length ? 'offer' : '';
  if (!kind || !players.length) return null;
  const at = p => text.indexOf(call(p)), named = players.filter(p => at(p) >= 0).sort((a, b) => at(a) - at(b));
  if (named.length && kind !== 'report') return { kind, place: at0, who: named };
  if (kind !== 'offer') {
    if (kind === 'scan' || kind === 'report') { const D = walk(at0 ? [...at0.cells] : [me.pos], []); return { kind, place: at0, who: players.filter(p => !p.revealed && !(kind === 'report' && named.includes(p))).sort((a, b) => steps(D, a.pos) - steps(D, b.pos)).slice(0, 1) }; }
    if (['serum', 'fight', 'aid'].includes(kind)) return { kind, all: true, who: players.filter(p => !p.revealed) };
    const D = walk([me.pos], []), last = p => (p.ask && p.ask.chat && p.ask.chat.id === me.id ? p.ask.chat.no : 0);
    return { kind, who: players.filter(p => !p.revealed).sort((a, b) => last(b) - last(a) || steps(D, a.pos) - steps(D, b.pos)).slice(0, 1) };
  }
  const n = p => (p.ask && !p.revealed ? p.ask.have.length * 2 + p.ask.want.length : 0);
  return { kind, who: players.filter(p => !p.revealed).map(p => [n(p), Math.random(), p]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 2).map(x => x[2]) };
}
const spot = c => `${M.FLOORS[M.cells[c].f].name}的${M.cells[c].room}`;
const FAR = 18; // 走超過 3 回合就太遠
// 約碰面：回傳 [要說的話, 約定]。約定 at：在哪一格等；沒有 at 就是走去找對方
function date(v, o, kind, p) {
  const me = self(v), z = v.me.zombie, g = z ? null : exitGoals(v), x = match(v, o, p), path = walk([o.pos], v.roped, v.traps), d = steps(path, me.pos);
  if (!z && guess(v)[o.id] >= 0.6) return ['我還不確定你是不是人類，先不要碰面'];
  if (!z && o.ask && o.ask.want.length + o.ask.have.length && !x.get.length && !x.give.length && !x.yield.length) return ['我們沒有可以換的東西，先不用碰面'];
  if (g && v.round >= 4) return [`我要去${M.exits[g.exits[0]].name}逃出了，不能等你`];
  if (d <= 1) return ['我就在你旁邊，輪到我們時就能交易', { at: me.pos }];
  const here = { at: me.pos }, stay = !z && v.me.mission === 12 && v.me.lab > 0;
  if (kind === 'go') return [`好，我在${spot(me.pos)}等你`, here];
  if (stay) return [`我要留在${spot(me.pos)}，你來找我`, here];
  if (kind === 'come') return d > FAR ? [`太遠了，我在${spot(me.pos)}，我們各走一半比較快`] : [`好，我去${spot(o.pos)}找你，大約 ${Math.ceil(d / 6)} 回合`, { at: null }];
  const mine = walk([me.pos], v.roped, v.traps), mid = M.cells.map((c, i) => [Math.max(steps(mine, i), steps(path, i)) + (steps(mine, i) + steps(path, i)) / 1000, i]).sort((a, b) => a[0] - b[0])[0];
  return mid[0] >= 99 ? ['路被封住了，現在碰不到面'] : [`在${spot(mid[1])}碰面，我會在那裡等你`, { at: mid[1] }];
}
// 對方要病毒血清。自己感染了要留 1 張，任務 12 要看划不划算；躲著的喪屍有時會騙人說有，好靠近他。yes：說了要給
function serum(v, o, p) {
  const n = v.me.hand.filter(c => c.k === 'antidote').length, own = self(v).poison || (v.me.mission === 12 && part(v) !== o.id) ? 1 : 0, lie = bad(v) && Math.random() < 0.4;
  const kit = n <= own && !bad(v) && p.spare.some(c => c.k === 'medkit') && o.poison, what = kit && !lie ? '急救箱' : '病毒血清', none = n ? '我的病毒血清自己要用' : '我沒有病毒血清';
  if (!lie && !kit && (bad(v) || n <= own)) return [bad(v) ? '我沒有病毒血清' : none];
  if (!lie && guess(v)[o.id] >= 0.6) return ['我還不確定你是不是人類，先不給你'];
  let [text, meet] = date(v, o, 'come', p);
  if (!meet && text.startsWith('太遠了')) [text, meet] = date(v, o, 'where', p);
  const pre = what === '急救箱' ? `${none}，但有急救箱` : '我有病毒血清';
  return meet ? [`${pre}可以給你，${text.replace(/^好，/, '')}`, { ...meet, kit: what === '急救箱' }] : [`${pre}，不過${text}`];
}
// 要不要去幫忙打喪屍。回傳 [要說的話, 要記住的事]；躲著的喪屍有時假裝要幫忙，其實是去找他
function assist(v, o, kind) {
  const me = self(v), D = walk([o.pos], v.roped), z = shown(v).filter(x => x.id !== o.id).sort((a, b) => steps(D, a.pos) - steps(D, b.pos))[0];
  if (!z) return ['現在沒有現身的喪屍'];
  if (kind === 'aid' && steps(D, z.pos) > 12) return [`現身的喪屍離你還很遠，最近的是在${spot(z.pos)}的${call(z)}`];
  const d = steps(walk([z.pos], v.roped), me.pos), g = busy(v), can = v.me.hand.some(c => TOOLS.includes(c.k)), go = `好，我去${spot(z.pos)}打${call(z)}，大約 ${Math.max(1, Math.ceil((d - 2) / 6))} 回合`;
  if (bad(v)) return Math.random() < 0.4 && steps(D, me.pos) <= FAR ? [`好，我去${spot(o.pos)}幫你`, { meet: { at: null, id: o.id } }] : ['我沒有能打喪屍的武器'];
  if (guess(v)[o.id] >= 0.6) return ['我還不確定你是不是人類，不能過去'];
  if (g) return [`我要去${M.exits[g.exits[0]].name}逃出了，幫不上忙`];
  if (!can) return ['我沒有能打喪屍的武器'];
  if (!fit(v)) return [me.poison ? '我感染了，沒辦法幫忙' : '我血量太少，過去會有危險'];
  return d > FAR ? ['我離太遠了，趕不到'] : [go, { fight: { id: z.id } }];
}
// 回答哪裡有喪屍。place 是他說的地方，沒說就是整棟房子
function scan(v, o, kind, place) {
  const me = self(v), all = shown(v), here = place ? all.filter(z => place.cells.has(z.pos)) : all, list = a => a.map(z => `${call(z)}在${spot(z.pos)}`).join('，');
  if (kind === 'scan') return [here.length ? `有，${list(here)}` : `${place ? place.name : ''}現在沒有現身的喪屍`];
  if (here.length) {
    const z = here[0], d = steps(walk([z.pos], v.roped), me.pos);
    if (fit(v) && gun(v) && d <= FAR && guess(v)[o.id] < 0.6) return [`對，${list(here)}，我有槍，我去打`, { fight: { id: z.id }, spot: z.id }];
    return [`對，${list(here)}，我會小心`, { spot: z.id }];
  }
  const in1 = v.players.filter(p => !p.out && p.id !== o.id && place.cells.has(p.pos));
  if (in1.some(p => p.id === me.id)) return [`我就在${place.name}，沒看到現身的喪屍`];
  return [in1.length === 1 ? `你是說${call(in1[0])}是喪屍嗎？我會小心` : `${place.name}沒有現身的喪屍，你是說誰？`];
}
// 約好要碰面的人：最多等 2 輪；對方出局、現身，或自己可以逃出了就不等
function meeting(v) {
  const me = self(v), a = me.ask && me.ask.meet, o = a && v.players.find(p => p.id === a.id);
  if (!o || o.out || o.revealed || me.revealed || v.turnNo > a.turn + v.players.length * 2 || (!v.me.zombie && (v.me.know[o.id] || (exitGoals(v) && v.round >= 4)))) return null;
  return { o, goals: a.at === null ? M.neighbors(o.pos, v.roped) : [a.at] };
}
// 電腦的回答。by 是問的人；躲著的喪屍不承認有多的任務物品。說出來的缺和有會記下來，其他電腦也聽得到
function reply(v, by, kind = 'offer', place = null) {
  const me = self(v), o = v.players.find(p => p.id === by), old = me.ask, n = call(o);
  if (me.out || o.out) return null;
  if (['scan', 'report', 'fight', 'aid'].includes(kind)) {
    if (me.revealed) return { text: `${n}，我就是喪屍` };
    if (kind !== 'scan' && !v.me.zombie && (o.revealed || v.me.know[by])) return { text: `${n}，你是喪屍，我不幫你` };
    const [text, x = {}] = kind === 'scan' || kind === 'report' ? scan(v, o, kind, place) : assist(v, o, kind);
    return { ...(old || { want: [], hold: [], have: [] }), chat: by, meet: undefined, fight: undefined, spot: null, ...x, yes: !!(x.fight || x.meet), text: `${n}，${text}` };
  }
  if (me.revealed) return { text: `${n}，我是喪屍，不能交易` };
  if (!v.me.zombie && (o.revealed || v.me.know[by])) return { text: `${n}，我不跟喪屍換` };
  const p = plan(v), have = bad(v) ? [] : uniq(p.spare.map(c => c.k)), want = p.want, hold = want.length ? p.hold : [];
  const base = { want, hold, have, to: old ? old.to : null, heard: old ? old.heard : 0, rally: old ? old.rally : null, join: old ? old.join : null, chat: by };
  if (kind !== 'offer') { const [text, meet] = kind === 'serum' ? serum(v, o, p) : date(v, o, kind, p); return { ...base, want: old ? old.want : [], hold: old ? old.hold : [], have: kind === 'serum' ? have : old ? old.have : [], meet: meet ? { ...meet, id: by } : null, yes: meet ? (meet.kit ? 1 : 2) : 0, text: `${n}，${text}` }; } // 約碰面時沒說到牌，缺和有照舊
  const a = have.length ? `我有多的${names(have)}可以換` : '我沒有多的任務物品可以換', b = !want.length ? (have.length ? '我沒有缺東西' : '也沒有缺東西') : `我缺${want.length > 5 ? '任務物品，哪一種都可以' : names(want, true)}`;
  return { ...base, text: `${n}，${a}，${b}` };
}
// 聽懂真人說的「我缺繩索」「我有多的手套」「手套換鐵鎚」「我都缺」「我跟你去」，回傳更新後的 want、hold、have、join；都無關就回傳 null
const TASKS = Object.keys(CARDS).filter(isTask);
const GIVE = /給我(?!的).*(?<!了)$/; // 「有多的繩索可以給我」是缺，不是有
const ANY = /(都|全部?|通通|統統)(還|很)?(缺|需要|想?要)[了啊喔哦的啦]*\s*$|任務(物品|用品|道具).*給我|多的(牌|物品|東西|道具)?.{0,6}給我|(缺|需要|想要|在找)(所有|全部)?(的)?任務(物品|用品|道具)/; // 沒說是哪一種：有多的任務物品都可以給我
const SICK = /我(已經|也|剛剛?|又|好像)?(被.{0,6}(感染|咬)|感染)/, SAVE = /救(救)?我|救命/; // 說自己感染了：缺病毒血清和急救箱。只說救我，要看他有沒有感染
const JOIN = /跟著?你們?(一起)?(去|走|逃|過去|[啊喔哦]?\s*$)|等我|我也去|一起(去|走|逃)|帶我/, STAYS = /(不|別)(用|要)?(跟|等|去)|自己(走|逃|去)|你先(走|逃)/;
const WORDS = [['medkit', /急救箱|醫藥箱/], ['hook', /安全[扣釦]/], ['rope', /繩/], ['gold', /直升機|飛機/], ['silver', /汽車|車鑰匙/], ['circle', /獸夾/], ['hammer', /[鎚槌錘]/], ['gloves', /手套/], ['antidote', /血清/]];
function cardsIn(t) {
  const m = t.match(/地圖(?:殘頁|碎片)?((?:\s*[1-3](?!\s*[張個]))?(?:\s*[、和或跟]\s*[1-3](?!\s*[張個]))*)/), ns = m && m[1].match(/[1-3]/g);
  return [...WORDS.filter(([, re]) => re.test(t)).map(([k]) => k), ...(m ? (ns || ['1', '2', '3']).map(n => 'map' + n) : [])];
}
function hear(text, old, players = [], asks = {}, poison = false) { // poison：說話的人感染了
  const want = new Set(old ? old.want : []), have = new Set(old ? [...old.have, ...old.hold] : []);
  const claims = [];
  let how = '', hit = false, who = null, loose = [], join = old ? old.join : null; // loose：說了牌名、還沒說是缺還是有
  const calls = players.filter(p => !p.out && !p.revealed && asks[p.id] && asks[p.id].rally).sort((a, b) => asks[b.id].no - asks[a.id].no); // 正在號召的人，最近說話的在前面
  const put = (ks, h) => { for (const k of ks) { hit = true; want.delete(k); if (h !== 'none') have.delete(k); if (h === 'want') want.add(k); if (h === 'have') have.add(k); } };
  for (const s of String(text).split(/[，。！,.!；;\n]+|(?<=[？?])/)) {
    // 「小明是喪屍」「我查過小明，是人類」；問句不算
    const sick = (SICK.test(s) || (poison && SAVE.test(s))) && !/[嗎嘛?？]/.test(s); // 「我被喪屍咬了」不是在說誰是喪屍
    if (sick) put(LIFE, 'want');
    const at = sick ? -1 : s.search(/喪屍|人類|好人/), said = players.map(p => [s.slice(0, at < 0 ? undefined : at).lastIndexOf(call(p)), p.id]).filter(y => y[0] >= 0).sort((a, b) => b[0] - a[0])[0];
    if (said) who = said[1];
    if (at >= 0) { if (who && !/我是|[嗎嘛?？]|是不是|會不會/.test(s)) claims.push({ id: who, as: /不是(人類|好人)|喪屍/.test(s) && !/不是喪屍/.test(s) ? 'zombie' : 'human' }); continue; }
    if (calls.length && !/[嗎嘛?？]/.test(s)) { // 答應跟號召的人去；有叫名字就是那個人
      if (STAYS.test(s)) { if (join) hit = true; join = null; } else if (JOIN.test(s) && !/大家|誰/.test(s)) { join = (calls.find(p => p.id === who) || calls[0]).id; hit = true; }
    }
    const ks = cardsIn(s), x = s.match(/^(.*?)換(.+)$/), after = x ? cardsIn(x[2]) : [];
    if (!ks.length && ANY.test(s) && !/不(?!管)|別給|(你|(?<!其)他|她|誰|大家)們?都(?!有)/.test(s)) { // 「繩索和安全扣，我都缺」只算說到的那幾樣
      const rest = /其他|其它|其餘|剩下|什麼|任務/.test(s);
      put(loose.length && !rest ? loose : TASKS.filter(k => !have.has(k)), 'want'); loose = []; how = ''; continue;
    }
    if (/(都有|齊|不缺)了?/.test(s) && !ks.length) { if (want.size) hit = true; want.clear(); continue; }
    if (after.length) { put(cardsIn(x[1]), 'have'); put(after, 'want'); how = ''; continue; }
    const cue = GIVE.test(s) ? 'want' : /用不到|(誰|有人|你們?).{0,2}(要|缺)/.test(s) ? 'have' : /不[缺要用]|不需要|拿到|找到/.test(s) ? 'none' : /(^|[^有])沒有?/.test(s) ? 'gone'
      : /誰|有沒有|缺|要|找|求|[嗎嘛]/.test(s) ? 'want' : /有|給|多|可以換/.test(s) ? 'have' : '';
    if (!cue) loose.push(...ks); else if (ks.length) loose = [];
    how = cue || how;
    if (how) put(ks, how);
  }
  return hit || claims.length ? { want: [...want], hold: [], have: [...have], claims, join } : null;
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
  const z = v.me.zombie, sus = z ? {} : guess(v), ally = doomed(v); // ally：還是人類，但確定會變成喪屍，改幫喪屍
  const doubt = ids => ids.filter(id => !foe(id) && sus[id] > 0 && sus[id] < 0.95).sort((a, b) => sus[b] - sus[a])[0]; // 最值得查的人：最可疑、還沒確定的

  if (!z && L.mission) { if (waits(v)) return { type: 'end' }; const to = bring(v, L.invite); return to.length ? { type: 'mission', invite: to } : { type: 'mission' }; }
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
  } else if (ally) { // 用牌拖住還沒現身的人，優先拖住要逃出的人
    for (const k of ['web', 'needle']) {
      const c = card(k), t = c && L.cards[c.id].players.filter(id => !foe(id) && sus[id] < 0.6 && !P(id).next.web && !P(id).next.stun).sort((a, b) => !!(P(b).ask && P(b).ask.rally) - !!(P(a).ask && P(a).ask.rally))[0];
      if (t) return { type: 'use', card: c.id, target: t };
    }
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
  const g = z || ally ? null : exitGoals(v);
  // 順手牽羊：先抽現身的喪屍（沒有病毒），缺任務物品時才抽別人
  if (card('steal')) {
    const t = L.cards[card('steal').id].players, open = t.filter(id => P(id).revealed), lack = !g && wants(v).length;
    const sure = id => v.me.hand.some(c => c.k === 'antidote') || v.me.peeks.some(k => k.id === id && !k.zombie);
    const pool = open.length ? open : lack ? t.filter(id => !foe(id) && (sure(id) || v.round >= 6)) : [];
    if (pool.length) return { type: 'use', card: card('steal').id, target: pick(pool) };
  }
  const deals = partners(v), spare = z || ally || g ? null : plan(v).spare[0];
  // 要去哪裡。sure：不是亂走，值得為它用牌
  const adj = c => M.neighbors(c, v.roped);
  const people = v.players.filter(p => !p.out && p.id !== me.id);
  let goals = [], sure = false;
  if (z && (me.revealed || v.round >= 5)) goals = people.filter(p => !foe(p.id)).flatMap(p => adj(p.pos));
  if (g && v.round <= 4) goals = deals.filter(d => d.give.length && steps(walk(adj(d.pos), v.roped), me.pos) <= 6).flatMap(d => adj(d.pos)); // 還不能逃，先把多的拿給附近的人
  if (!goals.length && g && v.round >= 3) { // 有好幾個出口能走時，去自己說過的那個；被別人站住就換
    const r = me.ask && me.ask.rally, cells = g.exits.flatMap(e => M.exits[e].cells), told = r && g.exits.includes(r.at) ? M.exits[r.at].cells : [];
    goals = told.some(c => !people.some(p => p.pos === c)) ? told : cells;
  }
  const lead = leader(v);
  if (lead && (!z || (me.ask && me.ask.join === lead.id))) goals = meet(v, lead); // 跟著完成任務的人去出口
  // 任務 12：有病毒血清就去實驗室，到了就待著
  if (!goals.length && !z && v.me.mission === 12 && v.me.hand.some(c => c.k === 'antidote')) goals = LAB;
  // 任務 11：拿著捕獸夾就去找還能困的喪屍，困住 1 次後就去大門
  if (!goals.length && !z && v.me.mission === 11 && v.me.hand.some(c => c.k === 'circle')) goals = people.filter(p => p.revealed && !p.skip && p.trapped < 2).flatMap(p => adj(p.pos));
  const pal = meeting(v); // 和真人約好碰面：這回合走得到他旁邊就直接去交易，不然先去約好的地方
  // 救人或求救：自己有病毒血清或急救箱、對方感染了，或對方有、自己感染了
  const save = !pal && !(g && v.round >= 4) && deals.find(d => ((need(v) && d.get.some(k => LIFE.includes(k))) || (P(d.id).poison && d.give.some(c => LIFE.includes(c.k)))) && steps(walk(adj(d.pos), v.roped), me.pos) <= 18);
  const dear = pal ? pal.o : save ? P(save.id) : null;
  if (save) goals = adj(save.pos);
  const prey2 = !pal && !save && !ally ? fighting(v) : null;
  if (prey2) goals = [...M.reach(prey2.pos, 2, { roped: v.roped }).keys()]; // 說好要打的喪屍
  if (ally) goals = people.filter(p => !foe(p.id) && !p.revealed && sus[p.id] < 0.6).flatMap(p => adj(p.pos)); // 變成喪屍後，下一回合就能下手
  if (dear && !v.me.acted) {
    if (L.trade.includes(dear.id)) return { type: 'trade', target: dear.id };
    const c = v.me.hand.length && !dear.next.lock ? M.neighbors(dear.pos, v.roped).filter(c => L.moves.includes(c)).sort((a, b) => L.dist[a] - L.dist[b])[0] : undefined;
    if (c !== undefined && !M.neighbors(me.pos, v.roped).includes(dear.pos)) return { type: 'move', cell: c };
  }
  if (pal && !ally) goals = pal.goals;
  sure = goals.length > 0;
  // 缺任務物品就去找得到的房間；中控室和槍械室有好槍，前 4 輪最近的 2 個人會先去拿，要打喪屍的人（任務 5、10）拿到槍為止都想去
  const hunter = !z && [5, 10].includes(v.me.mission);
  const inside = rooms => inRooms(v, rooms), has = k => v.me.hand.some(c => c.k === k);
  let aim = z || ally || g || me.revealed ? [] : inside(plan(v).want.filter(isTask).flatMap(homeOf));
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
  if (chain && !z && !ally) { const a = seal(v, me, chain, sure ? goals : []); if (a) return a; }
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
  if (!z && !ally) {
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
  const gift = bad(v) ? undefined : [...x.give, ...x.yield].find(free); // 對方說他缺的，先給
  const spare = bad(v) || o.ask ? undefined : p.spare.find(free); // 不知道他缺什麼，才拿多的任務物品去問；喪屍不會給出任務物品
  if (d.first) {
    if (!d.mine.length && !d.locked) { const c = d.last === 'back' ? null : gift || spare || JUNK.map(k => hand.find(c => c.k === k && !(k === 'medkit' && self(v).poison))).find(Boolean); return c ? put(c) : { cancel: true }; }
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
  if (bad(v)) return true; // 快變成喪屍的人，跟著逃是唯一的活路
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
      return { agree: bad(v) || (!v.me.know[d.by] && 0.8 + gain(v, match(v, o), risk) - risk > 0) };
    }
    case 'trade': return deal(v, d);
    case 'invite': return { agree: follow(v) };
    case 'leave': { const to = bring(v, d.ids); return to.length ? { invite: to } : {}; }
  }
  return {};
}
module.exports = { decide, answer, talk, hear, asked, reply, cry };
