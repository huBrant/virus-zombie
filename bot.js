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
// 看到有人交易後當場用病毒血清抵銷病毒：給病毒的一定是喪屍，不用等人說。只知道是喪屍，不知道是不是喪屍王
function wise(v) {
  const ids = Object.keys(v.caught || {}).filter(id => id !== v.me.id && !v.me.know[id]);
  return ids.length ? { ...v, me: { ...v.me, know: { ...v.me.know, ...Object.fromEntries(ids.map(id => [id, 'caught'])) } } } : v;
}
const deduced = (v, id, n) => { const by = v.players.find(p => p.id === v.caught[id].by); return `${by.id === v.me.id ? '我' : call(by)}和${n}交易後用了病毒血清，${n}是喪屍`; };
const homeOf = k => HOMES.find(h => h.cards.includes(k)).rooms;
const self = v => v.players.find(p => p.id === v.me.id);
// 場上可能是人類的其他玩家：還沒出局、沒現身，自己也不知道他是喪屍。一個都沒有就是只剩自己，不用再說話，專心逃出
const mates = v => v.players.filter(o => o.id !== v.me.id && !o.out && !o.revealed && !v.me.know[o.id]), alone = v => !mates(v).length;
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
  return !(g && v.round + n - 1 >= opens(v) && g.exits.some(e => M.exits[e].cells.some(c => near(c))));
}
const bad = v => v.me.zombie || doomed(v); // 幫喪屍做事：喪屍，和確定會變成喪屍的人
const plea = v => `我被感染了，再 ${left(v)} 回合就會變成喪屍！誰有病毒血清或急救箱，請來找我或跟我換`;
// 還沒輪到自己、剛被感染：馬上求救
function cry(v) {
  const me = self(v), old = me.ask;
  if (me.out || me.revealed || alone(v) || !need(v) || (old && old.help) || doomed(v)) return null;
  const p = plan(v), o = old || { have: [], to: null, heard: 0, rally: null, join: null };
  return { want: p.want, hold: told(v, p), have: o.have, to: o.to, heard: o.heard, rally: o.rally, join: o.join, help: { turn: v.turnNo, left: left(v) }, text: plea(v) };
}
// ---------- 受傷：剩 5 滴血以下（有急救箱就會用的血量），手上又沒有急救箱，就開口要 ----------
// 能自己補滿血的醫師、快逃出的人不要；躲著的喪屍也照樣要，才不會被看出來
function hurt(v) {
  const me = self(v);
  return me.hp <= 5 && !me.poison && !v.me.hand.some(c => c.k === 'medkit') && !(me.role === 'doctor' && v.me.hUses > 0) && (v.me.zombie || !(exitGoals(v) && v.round >= 4));
}
// ---------- 武器：沒有就開口要，有多的就給 ----------
const GUNS = ['sniper', 'shotgun', 'pistol'], ARMS = [...GUNS, 'knife'], isArm = k => ARMS.includes(k); // 好用的在前面
const fits = (arm, k) => (arm === 'gun' ? GUNS.includes(k) : arm === 'weapon' && isArm(k)); // 他要的是槍，還是什麼武器都可以
// ---------- 功能卡和道具：電腦自己不會開口要，真人要才拿出來換 ----------
const FUNCS = Object.keys(CARDS).filter(k => CARDS[k][2] === 'func'), GEAR = [...FUNCS, ...Object.keys(CARDS).filter(k => CARDS[k][2] === 'tool' && !LIFE.includes(k))], isGear = k => GEAR.includes(k);
const loan = (v, c) => bad(v) || !['shield', 'vest', 'shoes'].includes(c.k) || v.me.hand.filter(x => x.k === c.k).length > 1; // 帶著就有用的，只有 1 張時自己留著。喪屍不能用牌，什麼都肯換
const asks = (o, k) => !!o.ask && (o.ask.want.includes(k) || fits(o.ask.arm, k));
// 自己要不要武器：什麼武器都沒有（鐵鎚也能打），或要打喪屍的人（任務 10）沒有槍。快逃出就不要。躲著的喪屍也照樣要，才不會被看出來
function arm(v) {
  if (!v.me.zombie && exitGoals(v) && v.round >= 4) return null;
  if (!v.me.hand.some(c => RANGE[c.k])) return v.me.mission === 10 ? 'gun' : 'weapon';
  return v.me.mission === 10 && !v.me.hand.some(c => GUNS.includes(c.k)) ? 'gun' : null;
}
// 有人要，才說自己有多的；最好的 1 把留著自己用
function extra(v) {
  const has = v.me.hand.filter(c => isArm(c.k)).sort((a, b) => ARMS.indexOf(a.k) - ARMS.indexOf(b.k)).slice(1);
  return has.filter(c => v.players.some(p => p.id !== v.me.id && !p.out && !p.revealed && p.ask && fits(p.ask.arm, c.k)));
}
// ---------- 商量：說自己缺什麼、有什麼，也看別人說的 ----------
const uniq = a => [...new Set(a)];
// want 還缺的、hold 有但自己要用的、spare 用不到可以給人的牌（牌本身）
function plan(v) {
  const m = v.me.mission, said = v.players.find(p => p.id === v.me.id).ask, asked = new Set(v.players.flatMap(p => (p.id !== v.me.id && p.ask ? p.ask.want : [])));
  // 喪屍王假裝有任務，說過就一直照著說
  const w = !v.me.king ? wants(v) : said ? [...said.want, ...said.hold].filter(isTask) : MISSIONS[pick([1, 3, 6, 7, 8])].need;
  const kinds = uniq(v.me.hand.map(c => c.k)).filter(k => w.includes(k)).sort((a, b) => asked.has(a) - asked.has(b)), most = v.me.king ? w.length : { 4: 2, 9: 3 }[m] || w.length;
  const hold = kinds.slice(0, most), left = new Set(hold), more = extra(v), sick = v.players.find(p => p.id === v.me.id).poison;
  return {
    arm: arm(v),
    want: uniq([...(need(v) ? ['antidote', ...(v.me.hand.some(c => c.k === 'medkit') ? [] : ['medkit'])] : hurt(v) ? ['medkit'] : []), ...(hold.length < most ? w.filter(k => !kinds.includes(k)) : [])]), hold, // 感染了，最缺的是病毒血清，急救箱能多撐一下
    spare: v.me.hand.filter(c => (left.delete(c.k) ? false : isTask(c.k) || more.includes(c) || (isGear(c.k) && asked.has(c.k) && loan(v, c)) || (c.k === 'antidote' && !w.includes(c.k) && !sick && asked.has(c.k)) || (c.k === 'medkit' && !sick && self(v).hp > 5 && asked.has(c.k)))), // 任務 12 的人要病毒血清，自己沒感染就能給
  };
}
// 任務 9（物資收藏家）要的東西跟誰都有衝突：平常不說自己有哪些任務物品，同種有 2 張以上（說那一種）或已有 3 種以上才說
const mum = (v, k) => v.me.mission === 9 && isTask(k) && v.me.hand.filter(c => c.k === k).length < 2 && uniq(v.me.hand.map(c => c.k)).filter(isTask).length < 3;
const told = (v, p) => (p.want.length && v.me.mission !== 9 ? p.hold : []); // 還沒湊齊時，會說出來的「我有」
const inRooms = (v, rooms) => v.markers.filter(c => rooms.includes(M.cells[c].room));
// ---------- 判斷誰可疑 ----------
// 自己是人類時，猜每個人是喪屍的機率（0～1）。線索：自己查到的、誰用過牌（喪屍不能用牌，所以那時是人類）、大家說的話。說話的人越可疑，他的話越不算數
const balks = (v, id) => (v.stuck[id] ? v.stuck[id].n : 0); // 被請離開出口，幾次都沒讓開
const viruses = v => (v.mode === 'crazy' ? SETUP[v.players.length].virus - v.gone : 0);
function guess(v) {
  const others = v.players.filter(o => o.id !== v.me.id), know = v.me.know, odds = p => p / (1 - p), clean = {};
  for (const [id, r] of Object.entries(v.proof)) clean[id] = r;
  for (const k of v.me.peeks) if (!k.zombie) clean[k.id] = Math.max(clean[k.id] || 0, k.round);
  const maybe = others.filter(o => !o.escaped && !o.revealed && !(o.id in clean) && !v.me.peeks.some(k => k.id === o.id && k.mission && k.mission !== 2)); // 可能是喪屍王的人：看過任務牌、不是「喪屍之王」的才排除
  const turn = o => (viruses(v) > 0 ? Math.min(0.25, 0.03 * (v.round - (clean[o.id] || 1))) : 0); // 後來才變成喪屍的機率
  const share = o => (v.me.peeks.some(k => k.id === o.id && k.zombie) ? 1 / Math.max(0.02, turn(o)) : 1); // 查到是喪屍的人：越不可能是後來才變的，就越可能是喪屍王，其他人的嫌疑跟著變小
  const king = v.players.some(o => o.king) || Object.values(know).includes('king') ? 0 : 1 / Math.max(1, maybe.reduce((s, o) => s + share(o), 0));
  const base = {}, trust = {}, out = {};
  for (const o of others) {
    const k = maybe.includes(o) ? king : 0, turned = turn(o);
    base[o.id] = o.revealed || know[o.id] ? 1 : o.escaped ? 0 : k + turned * (1 - k);
  }
  const said = others.flatMap(c => Object.entries(v.claims[c.id] || {}).map(([id, x]) => ({ by: c.id, id, ...x, z: x.as === 'zombie' })));
  for (const o of others) { // 說過的話和自己知道的事對不對得上
    let x = odds(Math.min(0.97, base[o.id]));
    for (const c of said) if (c.by === o.id) {
      const t = v.players.find(p => p.id === c.id), bad = t.revealed || know[c.id], was = x;
      if (c.id === v.me.id) x *= !c.z ? 0.8 : c.seen ? 20 : 2;
      else if (bad) x *= c.z ? 0.35 : 2;
      else if (c.z && v.me.peeks.some(k => k.id === c.id && !k.zombie)) x *= c.seen ? 6 : 1.5;
      if (c.half && was) x = was * Math.sqrt(x / was); // 「其中一個是壞人」：說得不確定，對他自己的影響也小
    }
    if (balks(v, o.id)) x *= 5 * 2.5 ** (Math.min(3, balks(v, o.id)) - 1); // 請他離開出口卻不讓：人類很少這樣，躲著的喪屍才會賴著
    trust[o.id] = x / (1 + x);
  }
  for (const o of others) {
    if (base[o.id] === 0 || base[o.id] >= 0.999) { out[o.id] = base[o.id]; continue; }
    let x = odds(Math.max(base[o.id], trust[o.id]));
    for (const c of said) if (c.id === o.id) {
      const q = trust[c.by], was = x / (1 + x), mix = (h, z) => (1 - q) * h + q * z; // 人類和喪屍各會這樣說的機會
      x *= c.z ? (c.seen ? mix(0.95, 0.15) / mix(0.02, 0.35) : mix(0.3, 0.1) / mix(0.12, 0.3)) : c.seen ? mix(0.05, 0.5) / mix(0.95, 0.2) : mix(0.2, 0.4) / mix(0.3, 0.15);
      if (c.half) x = odds((was + x / (1 + x)) / 2); // 懷疑只加直接說的一半
    }
    out[o.id] = Math.min(0.97, x / (1 + x));
  }
  return out;
}
// 交易的好處減掉風險。好處：拿到自己缺的、幫隊友湊齊；風險：對方可能是喪屍，會放病毒，或把任務物品藏起來
function danger(v, risk) { return viruses(v) > 0 && v.round >= 3 ? risk * Math.min(0.35, 0.15 * viruses(v)) * (v.me.hand.some(c => c.k === 'antidote') ? 1 : 6) : 0; }
function gain(v, x, risk) {
  const guns = x.get.filter(k => isArm(k) || isGear(k) || (k === 'medkit' && !need(v))).length, gifts = x.give.filter(c => isArm(c.k) || isGear(c.k)).length; // 武器、道具和補血沒有任務物品那麼要緊
  return (x.give.some(c => c.k === 'antidote') ? 2 : x.give.some(c => c.k === 'medkit') ? 1 : 0) + (x.get.length - guns) * 3 + guns + (x.give.length - gifts) * (1.5 - 3 * risk) + gifts * (1 - 2.5 * risk) + (x.yield.length ? 1.5 - 5 * risk : 0) - danger(v, risk);
}
// 任務 12 只有 1 張病毒血清：留著自己逃，還是送給求救的人比較划算？回傳值得送的那個人，沒有就 null
function part(v) {
  if (v.me.mission !== 12 || bad(v) || self(v).poison || v.me.hand.filter(c => c.k === 'antidote').length !== 1) return null;
  const me = self(v), G = guess(v), D = walk([me.pos], v.roped, v.traps), lab = Math.min(...LAB.map(c => steps(D, c)));
  // 送出去或留著，再過 late 回合才開始，在實驗室待滿逃出的機會；第 15 輪前來不及就是 0
  const done = (late, stayed) => { const t = Math.ceil(lab / 6) + MISSIONS[12].stay - stayed + late; return v.round + t - 1 > 15 ? 0 : 0.93 ** t * (chasers(v, me, 8).length ? 0.6 : 1); };
  const own = nth(v) + team(v), keep = done(0, v.me.lab) * own, has = o => v.players.some(p => p.id !== me.id && p.id !== o.id && !p.out && !p.revealed && p.ask && p.ask.have.includes('antidote') && G[p.id] < 0.5);
  const best = v.players.filter(o => o.id !== me.id && !o.out && !o.revealed && !v.me.know[o.id] && G[o.id] < 0.5 && o.ask && o.ask.want.includes('antidote')).map(o => {
    const late = o.poison && steps(D, o.pos) > 12 * Math.ceil(o.hp / o.poison), other = has(o); // late 趕不上；other 別人有多的
    const save = late ? 0 : !o.poison ? 1 : other ? 0.5 : o.ask.rally ? 4 + team(v, [o.id]) : 3; // 少 1 隻喪屍；他能逃出的話，還可能帶自己走，一起拿到獲勝的分數
    return { o, n: save && save * (1 - G[o.id]) + (other ? 0.5 : 0.15) * done(3, 0) * own - keep };
  }).filter(x => x.n > 0).sort((a, b) => b.n - a.n)[0];
  return best ? best.o.id : null;
}
// 和某個人交換有沒有用。get：他多的、我缺的；give：我多的、他缺的；yield：兩個人都要用、又找不到第 2 張，把我的給他，讓他先逃，之後再去撿
function match(v, o, p = plan(v), mine0 = vowed(v, self(v))) {
  const a = o.ask, none = { get: [], give: [], yield: [] };
  if (!a || bad(v)) return none;
  const vow = self(v).ask && self(v).ask.deal, nice = vow && vow.id === o.id && vow.get ? vow.get.filter(k => !p.want.includes(k) && !v.me.hand.some(c => c.k === k)) : []; // 說好要跟他換的道具
  const spare = left1(p.spare, mine0, o.id), his = vowed(v, o), open = k => !his || his.id === v.me.id || !his.ks.includes(k); // 他已經說好要先給別人的牌，就不去找他要
  const get = [...a.have.filter(k => open(k) && (p.want.includes(k) || nice.includes(k))), ...a.have.filter(k => fits(p.arm, k)).slice(0, 1)], give = [...spare.filter(c => a.want.includes(c.k) && !isGear(c.k)), ...spare.filter(c => a.want.includes(c.k) && isGear(c.k)).slice(0, 1), ...spare.filter(c => fits(a.arm, c.k)).slice(0, 1), ...(a.want.includes('antidote') && part(v) === o.id ? v.me.hand.filter(c => c.k === 'antidote') : [])], mine = p.hold.filter(k => a.want.includes(k) && !mum(v, k)); // 任務 9 不說自己有，也就不會讓給別人
  const all = mine.length && (a.want.every(k => mine.includes(k) || k === 'medkit') || a.want.every(k => MAP_SPOTS[k]));
  const stuck = v.round >= 4 && a.hold.some(k => p.want.includes(k)) && !inRooms(v, p.want.filter(isTask).flatMap(homeOf)).length;
  return { get, give, yield: !get.length && !give.length && all && stuck ? mine.map(k => v.me.hand.find(c => c.k === k)) : [] };
}
// 只有 1 張、好幾個人都缺的牌，說好先給誰（keep：{ id, ks, turn }）。他拿到了、出局或現身，或牌已經不在，就不算數
function vowed(v, o) {
  const k = o.ask && o.ask.keep, p = k && !o.out && !o.revealed && v.players.find(x => x.id === k.id), ks = p && !p.out && !p.revealed && p.ask ? k.ks.filter(x => o.ask.have.includes(x) && p.ask.want.includes(x)) : [];
  return !ks.length || (o.id === v.me.id && (bad(v) || v.me.know[p.id] || lately(v, p))) ? null : { ...k, ks };
}
const left1 = (spare, keep, id) => (keep && keep.id !== id ? spare.filter(c => !keep.ks.includes(c.k)) : spare); // 扣掉要留給別人的
// 決定只有 1 張的牌先給誰：已經說好的人先（2 輪都沒拿到就重新決定），不然條件差不多時選離自己最近的。near 是要說的理由，沒有人搶就回傳 null
function choose(v) {
  if (bad(v)) return null;
  const me = self(v), old = me.ask || {}, p = plan(v), L = partners(v, null), needs = k => L.filter(d => d.give.some(c => c.k === k));
  const k = uniq(p.spare.map(c => c.k)).find(k => (isTask(k) || isGear(k)) && !LIFE.includes(k) && p.spare.filter(c => c.k === k).length === 1 && needs(k).length > 1);
  if (!k) return null;
  const all = needs(k), free = all.filter(d => !v.players.some(o => { const x = o.id !== me.id && vowed(v, o); return x && x.id === d.id && x.ks.includes(k); })), list = free.length ? free : all; // 別人已經說好要給他，就先給還沒有著落的
  const now = vowed(v, me), date = [old.deal, old.meet].find(x => x && !(x.turn < live(v)) && list.some(d => d.id === x.id)), told = now ? now.turn >= live(v) && now.id : date ? date.id : !old.keep && old.to;
  const D = walk([me.pos], v.roped), far = d => steps(D, d.pos), same = list.filter(d => d.n > list[0].n - 0.5).sort((a, b) => far(a) - far(b)), d = list.find(d => d.id === told) || same[0];
  const ks = uniq(d.give.map(c => c.k)).filter(x => x === k || (now && now.id === d.id && now.ks.includes(x))), rest = all.filter(x => x !== d);
  if (now && now.id === d.id && now.ks.includes(k)) return { keep: now, d };
  return { keep: { id: d.id, ks, turn: v.turnNo }, d, fresh: true, near: d.id !== told && rest.every(x => far(d) < far(x)) ? (rest.length > 1 ? '離我最近' : `比${call(rest[0])}近`) : '' };
}
// 值得去找的人，最有用的在前面。剛找過、他之後也沒說新的話，就先不找
// 為了這次交換最多值得走幾步。任務物品、感染時救命的牌：再遠都去；槍和受傷要用的急救箱 3 回合、刀子和鐵鎚這類武器或道具 2 回合。拿東西給別人也一樣；要打喪屍的人（任務 10）缺槍就多走一點
function reach(v, d, p = plan(v)) {
  const urgent = need(v) || (v.players.find(p => p.id === d.id) || {}).poison, far = k => (isTask(k) || (LIFE.includes(k) && urgent) ? 99 : GUNS.includes(k) ? (v.me.mission === 10 ? 24 : 18) : k === 'medkit' && hurt(v) ? 18 : 12);
  return Math.max(0, ...d.get.map(k => (isTask(k) && !p.want.includes(k) ? 12 : far(k))), ...d.give.map(c => far(c.k)), ...d.yield.map(() => 99)); // 鐵鎚只是想當武器時，和刀子一樣
}
function partners(v, keep) {
  if (bad(v)) return [];
  const p = plan(v), G = guess(v); let D; // 有人能換才算距離
  return v.players.filter(o => o.id !== v.me.id && !o.out && !o.revealed && !v.me.know[o.id] && !lately(v, o)).map(o => ({ id: o.id, name: o.name, pos: o.pos, ...match(v, o, p, keep) }))
    .map(d => ({ ...d, n: d.get.length + d.give.length + d.yield.length && gain(v, d, G[d.id]) })).filter(d => d.n > 0 && steps(D ||= walk([self(v).pos], v.roped), d.pos) - 1 <= reach(v, d, p)).sort((a, b) => b.n - a.n);
}
function lately(v, o) { const t = v.me.tried[o.id]; return !!t && !(o.ask && o.ask.no > t.no) && v.turnNo - t.turn < v.players.length * 2; }
const names = (ks, or) => { const m = ks.filter(k => MAP_SPOTS[k]), r = ks.filter(k => !MAP_SPOTS[k]).map(k => CARDS[k][0]); if (m.length) r.push(`地圖殘頁${m.length > 2 ? '' : ' ' + m.map(k => k.slice(3)).join(or ? ' 或 ' : '、')}`); return r.join('、'); };
const call = p => p.name; // 稱呼電腦玩家要加「(AI)」，那是全名的一部分
const nick = p => p.name.replace(/\(AI\)$/, ''); // 聽別人說話時用：真人只打「星野」也認得
// 公布查驗結果或說誰是喪屍。人類說真話；躲著的喪屍會說謊：反咬指控他的人、替隊友說話、懷疑人類。回傳 [宣稱, 要說的句子, 聽到第幾則]
function accuse(v, old) {
  const mine = v.claims[v.me.id] || {}, P = id => v.players.find(p => p.id === id), z = bad(v), claims = [], words = [];
  const add = (id, as, text) => { if (P(id) && !P(id).revealed && !P(id).out && !(mine[id] && mine[id].as === as) && !claims.some(c => c.id === id)) { claims.push({ id, as }); words.push(text(call(P(id)))); } };
  const saw = n => `我看過${n}的身分，`, seen = id => v.me.checks.includes(id);
  const blame = Object.entries(v.claims).map(([by, x]) => ({ by, ...x[v.me.id] })).filter(c => c.as === 'zombie' && !c.half && c.no > (old ? old.heard : 0) && c.by !== v.me.id);
  const heard = Math.max(old ? old.heard : 0, ...blame.map(c => c.no));
  const back = blame.find(c => c.seen) || blame[0];
  if (!z) {
    if (back) add(back.by, 'zombie', n => `我是人類，${n}在說謊，他才是喪屍`); // 不管對方是查過還是用猜的，都反咬
    const last = new Map(v.me.peeks.map(k => [k.id, k]));
    for (const [id, k] of last) if (!k.zombie && !v.me.know[id] && !(mine[id] && mine[id].as === 'zombie' && k.round < v.round - 1)) add(id, 'human', n => `${saw(n)}是人類`);
    const told = id => Object.entries(v.claims).some(([by, x]) => by !== v.me.id && x[id] && x[id].as === 'zombie' && x[id].no > v.caught[id].no); // 推理出來的，有人說過就不用再說
    for (const id of Object.keys(v.me.know)) if (v.me.know[id] !== 'caught' || (last.has(id) && last.get(id).zombie)) add(id, 'zombie', n => (last.has(id) && last.get(id).zombie ? `${saw(n)}是喪屍，大家小心` : `${n}想把病毒傳給我，是喪屍，大家小心`));
    for (const id of Object.keys(v.me.know)) if (v.me.know[id] === 'caught' && !told(id)) add(id, 'zombie', n => `${deduced(v, id, n)}，大家小心`);
    const G = guess(v), top = Object.keys(G).filter(id => G[id] >= 0.7 && !v.me.know[id]).sort((a, b) => G[b] - G[a])[0];
    const j = jam(v), pest = j && j.who.map(p => p.id).filter(id => balks(v, id) && G[id] >= 0.5 && !v.me.know[id]).sort((a, b) => G[b] - G[a])[0]; // 擋住自己、請了又不讓開的人
    if (pest) add(pest, 'zombie', n => `${n}一直擋住${M.exits[j.at].name}不讓開，我懷疑他是喪屍`);
    if (top && !claims.length) add(top, 'zombie', n => `我猜${n}是喪屍`);
  } else {
    if (back) add(back.by, 'zombie', n => `我是人類，${n}在說謊，他才是喪屍`);
    if (!claims.length && v.round >= 2 && Object.keys(mine).length < 3 && Math.random() < (v.me.zombie ? 0.35 : 0.8)) {
      const mates = Object.keys(v.me.know).filter(id => !P(id).revealed && !P(id).out && !(v.caught || {})[id]), men = v.players.filter(p => p.id !== v.me.id && !v.me.know[p.id] && !p.revealed && !p.out && !mine[p.id]);
      const t = men.find(p => seen(p.id)) || pick(men.filter(p => !(p.id in v.proof))) || pick(men), mate = pick(mates);
      if (mate && Math.random() < 0.5) add(mate, 'human', n => (seen(mate) ? `${saw(n)}是人類` : `我覺得${n}是人類`));
      else if (t) add(t.id, 'zombie', n => (seen(t.id) ? `${saw(n)}是喪屍，大家小心` : `我猜${n}是喪屍`));
    }
  }
  return [claims, words, heard];
}
// ---------- 回答「誰是人類」「你覺得誰是喪屍」「小楓是人類嗎」 ----------
// asks：別人指名問這個人的身分，沒查驗過就說清楚只是猜的。
// 對某個人的看法：{ text 要說的話, rank 有多值得說（自己查過 3、懷疑他 2、大家都看得到的 0）, as 要記成自己說過的話 }。by 是問的人；G 是 minds 算出來的
function judge(v, o, by, G, asks) {
  const n = o.id === by ? '你' : call(o), it = o.id === by ? '你' : '他', id = o.id, z = bad(v), mine = (v.claims[v.me.id] || {})[id], r = v.proof[id], used = r && `第 ${r} 輪用過${v.deed[id] || '牌或能力'}`;
  if (id === v.me.id) return { text: o.revealed ? '我就是喪屍' : `我是人類${used ? `，${used}` : ''}`, rank: 3 };
  if (o.revealed) return { text: `${n}已經現身，是喪屍`, rank: 0 };
  if (o.out) return { text: `${n}已經${o.escaped ? '逃出，是人類' : '出局了'}`, rank: 0 };
  const late = x => viruses(v) > 0 && v.round - x >= 2, was = x => (late(x) ? '那時是人類' : '是人類'), saw = v.me.checks.includes(id), k = [...v.me.peeks].reverse().find(x => x.id === id);
  const evil = v.players.filter(p => p.id !== v.me.id && p.id !== id && !p.revealed && v.claims[p.id] && v.claims[p.id][id] && v.claims[p.id][id].as === 'zombie').map(p => (p.id === by ? '你' : call(p)))[0];
  const hint = balks(v, id) ? `，請${it}離開出口都不讓` : evil ? `，${evil}說過${it}是喪屍` : !r ? `，${it}還沒有用過牌或能力` : '';
  const proven = { text: `${n}${used}，${was(r)}${G[id] >= 0.5 ? '，但後來可能變成喪屍了' : ''}`, rank: G[id] >= 0.5 ? 2 : 0 };
  if (v.caught && v.caught[id] && (z || v.me.know[id] === 'caught') && !(k && k.zombie)) return { text: deduced(v, id, n), rank: 3, as: 'zombie' }; // 大家都看得出來，躲著的喪屍也照實說
  if (!z) {
    if (v.me.know[id]) return { text: k && k.zombie ? `我看過${n}的身分，是喪屍` : `${n}想把病毒傳給我，是喪屍`, rank: 3, as: 'zombie' };
    if (r && !(k && (asks || k.round > r))) return proven;
    if (k) return { text: `我第 ${k.round} 輪看過${n}的身分，${was(k.round)}${r > k.round ? `，${it}${used}，${was(r)}` : ''}${G[id] >= 0.5 ? '，但後來可能變成喪屍了' : ''}`, rank: 3, as: G[id] < 0.5 ? 'human' : null };
  } else { // 躲著的喪屍：看得出來的照實說，說過的不改口，替隊友說話
    if (r && (!late(r) || !mine)) return proven;
    if (G[id] <= 0.1) return { text: saw ? `我看過${n}的身分，是人類` : `我覺得${n}是人類`, rank: 2, as: 'human' };
    if (saw && G[id] >= 0.7) return { text: `我看過${n}的身分，是喪屍`, rank: 3, as: 'zombie' };
  }
  if (asks) { // 只是猜的
    const no = `我沒有查驗過${n}，`, why = hint && `。${hint.slice(1)}`;
    return G[id] >= 0.5 ? { text: `${no}但我懷疑${it}是喪屍${why}`, rank: 2, as: G[id] >= 0.7 ? 'zombie' : null } : { text: `${no}${G[id] < 0.1 ? `但${it}應該是人類` : `還不確定${it}是不是人類${why}`}`, rank: 0 };
  }
  if (G[id] >= 0.7) return { text: `我猜${n}是喪屍${hint}`, rank: 2, as: 'zombie' };
  if (G[id] >= 0.5) return { text: `${n}很可疑${hint}`, rank: 2 };
  if (G[id] < 0.1) return { text: `${n}應該是人類`, rank: 0 };
  return { text: `我還不確定${n}是不是人類${hint}`, rank: 0 };
}
// 對每個人的懷疑。人類照推理；躲著的喪屍照說過的話，替隊友說話，有時挑 1 個還沒證明是人類的人來懷疑
function minds(v, by, only) {
  if (!bad(v)) return guess(v);
  const mine = v.claims[v.me.id] || {}, G = {}, men = v.players.filter(p => p.id !== v.me.id && !p.out && !p.revealed);
  for (const p of men) G[p.id] = v.caught && v.caught[p.id] ? 0.97 : p.id in v.proof && !(viruses(v) > 0 && mine[p.id]) ? 0 : mine[p.id] ? (mine[p.id].as === 'zombie' ? 0.8 : 0.1) : v.me.know[p.id] || v.me.checks.includes(p.id) ? 0.1 : 0.35;
  const free = men.filter(p => G[p.id] === 0.35 && (only ? only.includes(p.id) : p.id !== by));
  if (free.length && !men.some(p => G[p.id] >= 0.7) && Math.random() < 0.5) G[pick(free).id] = 0.8;
  return G;
}
function opinion(v, by, q) {
  const P = id => v.players.find(p => p.id === id), ids = q.you ? [v.me.id] : q.ids, G = minds(v, by, ids), out = [], mine = v.claims[v.me.id] || {}, said = [];
  const say = (o, x = judge(v, o, by, G)) => { out.push(x.text); said.push({ id: o.id, ...x }); };
  const rest = v.players.filter(p => p.id !== v.me.id && !p.out && !p.revealed), name = p => (p.id === by ? '你' : call(p));
  const sure = p => p.id in v.proof || (!bad(v) && v.me.peeks.some(k => k.id === p.id && !k.zombie)), top = [...rest].sort((a, b) => G[b.id] - G[a.id]).filter(p => G[p.id] >= 0.5);
  const tie = top.filter(p => G[p.id] < 0.7 && G[top[0].id] - G[p.id] < 0.03 && !v.me.know[p.id]).slice(0, 3); // 一樣可疑的人
  if (ids) for (const id of ids.slice(0, 3)) say(P(id), judge(v, P(id), by, G, true));
  else if (q.as === 'human') {
    const good = rest.filter(p => G[p.id] < 0.2 && (sure(p) || (bad(v) && G[p.id] <= 0.1))).sort((a, b) => (a.id === by) - (b.id === by) || G[a.id] - G[b.id]);
    for (const p of good.filter((p, i) => p.id !== by || !i).slice(0, 2)) say(p);
    if (!good.length) out.push(rest.length && rest.every(p => G[p.id] < 0.1) ? '還沒現身的人應該都是人類' : '我還不確定誰是人類');
    if (top[0]) { const x = judge(v, top[0], by, G); if (x.rank === 3) say(top[0], x); else { out.push(`我比較懷疑${tie.length > 1 ? tie.map(name).join('、') : name(top[0])}`); said.push({ id: top[0].id, ...x }); } }
  } else {
    const shownUp = shown(v).filter(p => p.id !== v.me.id), pool = rest.filter(p => !sure(p) && G[p.id] > 0.1);
    if (shownUp.length) out.push(`${shownUp.map(call).join('、')}已經現身`);
    if (tie.length > 1) { out.push(`${tie.map(name).join('、')}都很可疑${tie.every(p => !(p.id in v.proof)) ? '，都還沒有用過牌或能力' : ''}`); said.push({ id: tie[0].id, rank: 2 }); } else for (const p of top.slice(0, 2)) say(p);
    if (!top.length) out.push(!pool.length ? '其他人應該都是人類' : pool.length > 3 ? '其他人我還看不出來' : `還沒證明自己是人類的有${pool.map(name).join('、')}`);
  }
  return [out.join('；'), { claims: said.filter(x => x.as && !(mine[x.id] && mine[x.id].as === x.as && !mine[x.id].half)).map(({ id, as }) => ({ id, as })), yes: Math.max(0, ...said.map(x => x.rank)) }];
}
// ---------- 通報哪裡有喪屍、一起打喪屍 ----------
const shown = v => v.players.filter(p => p.revealed && !p.out);
const TOOLS = ['pistol', 'shotgun', 'sniper', 'web', 'needle', 'circle']; // 不用貼身就能打，或能困住喪屍的牌
const gun = v => v.me.hand.some(c => ['pistol', 'shotgun', 'sniper'].includes(c.k));
const busy = v => { const g = v.me.zombie ? null : exitGoals(v); return g && v.round >= 4 ? g : null; }; // 可以逃出了
const fit = v => !bad(v) && !self(v).revealed && !self(v).poison && !busy(v); // 能去打喪屍；值不值得冒險看 dare
// 去打喪屍 z，自己被變成喪屍的機會（估計）：擲出 6 直接變、血量被撕咬光，或感染了解不掉。有毫髮無傷、格擋、病毒血清、防彈衣就低很多。pals：有幾個人一起打
function peril(v, z, pals = 0) {
  const me = self(v), has = k => v.me.hand.some(c => c.k === k), king = z.king && v.round >= 5, hp = me.hp - Math.max(0, (king ? 7 : 4) - (has('vest') ? 2 : 0)), now = z.role === 'mage' ? 1 / 3 : 1 / 6;
  const ends = Math.ceil(hp / (z.role === 'doctor' ? 3 : 2)), sick = hp <= 0 ? 1 : has('antidote') || (me.role === 'mage' && v.me.hUses > 0 && has('medkit')) ? 0.05 : ends < 2 ? 0.85 : ends < 3 ? 0.6 : 0.45;
  let p = now + (5 / 6 - now) * sick;
  if (king) p = 1 - (1 - p) ** 2; // 喪屍王第 5 輪起可以撕咬 2 次
  if (gun(v)) p *= 0.7; // 能從遠處打，打完再退開
  if (pals) p *= me.hp >= 6 ? 1 / (1 + pals) : 0.8; // 有人一起打，不一定撕咬自己；血少的人比較容易被盯上
  const most = Math.max(0, ...v.me.hand.map(c => ({ sniper: 7, shotgun: 5, pistol: 4 }[c.k] || 0))) + (me.role === 'hunter' && v.me.hUses > 0 ? 2 : 0);
  if (z.hp <= most) p *= 0.4; // 很可能 1 次就打死
  if (z.skip) p *= 0.3;
  const D = walk([z.pos], v.roped), more = shown(v).filter(o => o.id !== z.id && !o.skip && steps(D, o.pos) <= 6).length;
  p = 1 - (1 - p) * 0.7 ** more;
  return shielded(v) ? p * 0.2 : p;
}
const shielded = v => v.me.hand.some(c => c.k === 'shield') || (self(v).role === 'guard' && v.me.hUses > 0); // 毫髮無傷或格擋：能完全擋下 1 次撕咬
const dare = (v, z, pals = 0) => fit(v) && self(v).hp >= (shielded(v) ? 4 : 5) && peril(v, z, pals) < (v.me.mission === 10 ? 0.75 : 0.45); // 任務是打喪屍的人，願意多冒一點險
const fighters = (v, id) => v.players.filter(p => !p.out && p.ask && p.ask.fight && !p.ask.fight.no && p.ask.fight.id === id && v.turnNo <= p.ask.fight.turn + v.players.length * 2); // 說好要打他的人
// 不去打的原因
function scared(v, z) {
  const me = self(v), D = walk([z.pos], v.roped), n = shown(v).filter(o => steps(D, o.pos) <= 6).length;
  return me.poison ? '我感染了，沒辦法幫忙' : me.hp <= 5 ? `我只剩 ${me.hp} 滴血，過去會有危險` : n > 1 ? `那裡有 ${n} 隻喪屍，太危險了` : `${shielded(v) || v.me.hand.some(c => ['antidote', 'vest'].includes(c.k)) ? '' : '我沒有能保命的東西，'}${z.king ? '打喪屍王' : '現在過去'}太危險了`;
}
// 打得到 z 的格子：有槍就盡量站遠一點；散彈槍太遠沒有傷害，4 格以內才打
function posts(v, z) {
  const far = Math.max(2, ...v.me.hand.map(c => (c.k === 'shotgun' ? 4 : GUNS.includes(c.k) ? RANGE[c.k] : 0)));
  return gun(v) ? M.cells.flatMap((c, i) => (c.f === M.cells[z.pos].f && i !== z.pos && M.aimDist(i, z.pos, v.roped) <= far ? [i] : [])) : [...M.reach(z.pos, 2, { roped: v.roped }).keys()];
}
// 攻擊完還會被撕咬到、又沒有東西能保命：用剩下的步數退開。回傳要走去的格子，不用退就 null
function retreat(v, moves) {
  const me = self(v), Z = shown(v).filter(z => !z.skip), D = Z.map(z => [walk([z.pos], v.roped, v.traps), 6 + (z.role === 'messenger' ? 2 : 0) + (z.role === 'hunter' ? 1 : 0), z]), gap = c => Math.min(...D.map(([d, n]) => steps(d, c) - n)); // 大於 0 就撕咬不到
  const near = D.filter(([d, n]) => steps(d, me.pos) <= n);
  if (!near.length || !near.some(([, , z]) => peril(v, z) >= 0.3)) return null;
  const best = moves.filter(c => !v.traps.includes(c)).reduce((a, c) => (a === null || Math.min(1, gap(c)) > Math.min(1, gap(a)) || (gap(c) > 0 && gap(a) > 0 && v.me.legal.dist[c] < v.me.legal.dist[a]) ? c : a), null);
  return best !== null && gap(best) > gap(me.pos) ? best : null;
}
// 正在一起打的喪屍：最多追 2 輪
function fighting(v) {
  const a = self(v).ask && self(v).ask.fight, o = a && !a.no && v.players.find(p => p.id === a.id), w = o && a.with && v.players.find(p => p.id === a.with);
  return o && !o.out && o.revealed && v.turnNo <= a.turn + v.players.length * 2 && dare(v, o, fighters(v, o.id).filter(p => p.id !== v.me.id && p !== w).length + (w && !w.out && !w.revealed ? 1 : 0)) && v.me.hand.some(c => TOOLS.includes(c.k)) ? o : null;
}
// 附近現身的喪屍，這一輪還沒有人說過才通報
function sight(v) {
  const me = self(v), D = walk([me.pos], v.roped);
  return shown(v).filter(z => steps(D, z.pos) <= 12 && !(v.turnNo - v.spotted[z.id] < v.players.filter(p => !p.out).length)).sort((a, b) => steps(D, a.pos) - steps(D, b.pos))[0] || null;
}
// ---------- 號召：完成任務的電腦叫大家一起去出口 ----------
const place = at => (at === 'lab' ? '實驗室' : M.exits[at].name);
// 走到 goals 逃出的機會：{ p 機會, d 步數, near 路上有幾隻現身的喪屍（離要走的路 3 步以內）}。機會是用電腦對局量出來的：[路上沒有喪屍, 1 隻, 2 隻以上]
const ODDS = [[0.98, 0.98, 0.98], [0.99, 0.86, 0.6], [0.95, 0.84, 0.47], [0.85, 0.72, 0.34]];
function odds(v, who, goals, D = route(v, goals, who.pos)) {
  const d = steps(D, who.pos), T = Math.ceil(d / 6), path = [who.pos], lift = M.openLifts(goals), Z = v.players.filter(z => z.id !== who.id && z.revealed && !z.out && !z.skip);
  if (d >= 99) return { p: 0, d, near: 0 };
  if (Z.length) for (let c = who.pos, n = d; n > 0; path.push(c), n--) { c = [...M.into(c, v.roped, lift), ...(M.stairTo.has(c) ? [M.stairTo.get(c)] : [])].find(x => steps(D, x) === n - 1); if (c === undefined) break; }
  const W = Z.length && walk(path, v.roped), near = Z.filter(z => steps(W, z.pos) <= 3).length;
  return { p: v.round + Math.max(0, T - 1) > 15 ? 0 : ODDS[Math.min(3, T)][Math.min(2, near)], d, near };
}
// 完成任務了，但往出口的路上有喪屍：改跟別的完成任務的人一起逃，比較逃得掉。回傳 { o 跟誰, near 自己的路上有幾隻喪屍, at 本來要去的出口 }，不用就 null
const rides = new WeakMap();
function ride(v) { if (!rides.has(v)) rides.set(v, ride0(v)); return rides.get(v); }
function ride0(v) {
  const g = bad(v) || v.me.mission === 12 || v.round < 4 || (v.me.legal && v.me.legal.mission) ? null : exitGoals(v);
  if (!g) return null;
  const me = self(v), kept = me.ask && me.ask.join, mine = v.claims[v.me.id] || {}, [at, own] = g.exits.map(k => [k, odds(v, me, M.exits[k].cells)]).sort((a, b) => b[1].p - a[1].p || a[1].d - b[1].d)[0];
  if (!own.near && !kept) return null;
  const G = guess(v), alone = own.p * (nth(v) + team(v));
  const best = v.players.filter(o => o.id !== me.id && !o.out && !o.revealed && !v.me.know[o.id] && G[o.id] < 0.5 && o.ask && o.ask.rally && !(mine[o.id] && mine[o.id].as === 'zombie')).map(o => {
    const r = o.ask.rally, a = odds(v, me, meet(v, o)), late = v.round + Math.max(0, Math.ceil(a.d / 6) - 1) > r.by + STAY;
    const b = r.at === 'lab' ? { p: 0.9, d: 6 * Math.max(0, r.by - v.round) } : odds(v, o, M.exits[r.at].cells), lag = Math.ceil(a.d / 6) - Math.max(Math.ceil(b.d / 6), 5 - v.round); // lag 他要在出口多等我幾輪，等越久越可能先走
    return { o, near: own.near, at, p: late ? 0 : a.p * b.p * (1 - G[o.id]) * (lag <= 0 ? 1 : lag === 1 ? 0.8 : 0.55) };
  }).filter(x => { const pay = x.p * (3 + team(v, [x.o.id])); return x.o.id === kept && own.near ? x.p > own.p - 0.1 : own.near && x.p > own.p && (pay >= alone || (own.near > 1 && x.p > own.p + 0.1)); }).sort((a, b) => b.p - a.p || (b.o.id === kept) - (a.o.id === kept));
  return best[0] || null;
}
// 自己完成任務後要大家去哪裡：{ at 出口（任務 12 是 lab）, by 第幾輪能逃出 }。說過的地方還能用就不改
function rally(v) {
  const me = self(v), said = me.ask && me.ask.rally;
  if (bad(v)) return said || null; // 號召過才變成喪屍：不改口，免得被看出來
  if (v.me.mission === 12) return !v.me.lab ? null : said || { at: 'lab', by: Math.max(5, v.round + MISSIONS[12].stay - v.me.lab - 1) };
  const g = exitGoals(v);
  if (!g) return null;
  if (ride(v)) return null; // 改跟別人一起逃
  const way = new Map(g.exits.map(k => [k, odds(v, me, M.exits[k].cells)])), top = Math.max(...[...way.values()].map(x => x.p));
  if (said && g.exits.includes(said.at) && !(way.get(said.at).near > 1 && top > way.get(said.at).p + 0.1)) return said; // 路上有好幾隻喪屍，別的出口比較安全就換
  const far = k => steps(route(v, M.exits[k].cells, me.pos), me.pos), at = [...g.exits].sort((a, b) => way.get(b).p - way.get(a).p || far(a) - far(b))[0];
  return { at, by: Math.max(opens(v), v.round + Math.ceil(Math.min(far(at), 60) / 6) - 1) };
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
  if (!calls.length || me.revealed || doomed(v) || (z ? v.round < 4 || v.round > 6 : rally(v) || (!ride(v) && !follow(v)))) return null;
  const G = z ? {} : guess(v), R = z ? null : ride(v);
  if (R) return R.o;
  return calls.filter(o => z || G[o.id] < 0.5).map(o => ({ o, d: steps(route(v, meet(v, o), me.pos), me.pos) }))
    .filter(x => v.round + Math.max(0, Math.ceil(x.d / 6) - 1) <= x.o.ask.rally.by + STAY).sort((a, b) => a.d - b.d).map(x => x.o)[0] || null;
}
// 某個人號召時的回答：[要說的話, 要不要跟]。判斷和 leader 一樣，不跟就說原因
function tag(v, o) {
  const me = self(v), r = o.ask && o.ask.rally, z = v.me.zombie, mine = v.claims[v.me.id] || {}, alone = ['我想靠自己逃出，先不跟你走'];
  if (!r) return ['你要去哪個出口？'];
  if (mine[o.id] && mine[o.id].as === 'zombie') return ['我覺得你是喪屍，不跟你走'];
  if (doomed(v)) return ['我快變成喪屍了，趕不上'];
  if (z && !(me.ask && me.ask.join === o.id) && (v.round < 4 || v.round > 6 || Math.random() < 0.5)) return alone; // 躲著的喪屍有時假裝要跟
  if (!z && guess(v)[o.id] >= 0.5) return ['我還不確定你是不是人類，先不跟你走'];
  const own = z ? null : rally(v), D = route(v, meet(v, o), me.pos), d = steps(D, me.pos), n = Math.ceil(d / 6);
  const R = z ? null : ride(v);
  if (R && R.o.id !== o.id) return [`我要跟${call(R.o)}去${place(R.o.ask.rally.at)}`];
  if (own) return [`我的任務也完成了，我要去${place(own.at)}逃出`];
  if (!z && !R && !follow(v, o.id)) return alone;
  if (d >= 99) return ['路被封住了，過不去'];
  if (v.round + Math.max(0, n - 1) > r.by + STAY) return ['我離太遠了，趕不上'];
  return [`我跟你去${place(r.at)}，${n ? `大約 ${n} 回合到` : '我就在附近等你'}`, true];
}
// 回答「星野，一起走」「帶我走」「等等我」：[要說的話, 他之後算是跟誰走]。自己能逃出就看值不值得帶他；自己正要跟別人走就叫他一起來
function carry(v, o, { both, wait }) {
  const me = self(v), own = rally(v), L = own ? null : leader(v), m = me.ask && me.ask.meet, pact = wait && m && m.id === o.id && m.turn >= live(v);
  if (!own && pact) return [`好，我等你${m.at === null ? '' : `，在${spot(m.at)}碰面`}`];
  if (!own && L && L.id === o.id) return tag(v, o).slice(0, 1); // 他在號召，自己本來就要跟他
  if (!own && doomed(v)) return ['我快變成喪屍了，沒辦法帶你走'];
  if (!own && L && me.ask && me.ask.join === L.id) return [`我要跟${call(L)}去${place(L.ask.rally.at)}，你也一起來`, L.id];
  if (!own) return [both ? '我還不能逃出，你要去哪個出口？' : wait ? '我還不能逃出，不會先走' : '我還不能逃出，沒辦法帶你走'];
  if (!bad(v) && !bring(v, [o.id]).length) return ['我還不確定你是不是人類，不能帶你走'];
  const at = { ...me, ask: { ...(me.ask || {}), rally: own } }, n = Math.ceil(steps(route(v, meet(v, at), o.pos), o.pos) / 6), from = opens(v), where = place(own.at);
  if (n > 16) return [`你到${where}的路被封住了，過不來`];
  if (v.round + Math.max(0, n - 1) > own.by + STAY) return [`你離${where}太遠了，我可能等不到你`];
  const rush = me.poison ? '我被感染了，不能等太久，' : me.hp < 4 ? `我只剩 ${me.hp} 滴血，不能等太久，` : '';
  return [`好，${rush}${n ? `快到${where}${wait && !rush ? '，我會盡量等你' : ''}，你大約 ${n} 回合到` : `你在${where}附近等我`}${v.round < from ? `，第 ${from} 輪起一起逃出` : n ? '' : '，一起逃出'}`, me.id];
}
// 回答「你要去停機坪嗎」「你要去哪個出口」：at 是對方說的出口
function goalOf(v, at) {
  const own = rally(v), L = leader(v), to = own ? own.at : L && self(v).ask && self(v).ask.join === L.id ? L.ask.rally.at : null;
  if (!to) return at ? `我還沒有要去${place(at)}` : '我還沒有要去出口';
  const text = own ? `我要去${place(to)}逃出` : `我要跟${call(L)}去${place(to)}`;
  return !at ? text : at === to ? `對，${text}` : `不是，${text}`;
}
// 站在出口上了，停下來等人划不划算。好處：多帶 1 個人多 2 分，人類隊也更容易獲勝（他越可疑就越不值得）；壞處：喪屍可能追上來、別人先逃出名次就往後
// 答應要來的人多半會來；還沒回答的真人，剛號召的那一輪值得等一下；沒答應的電腦多半不會來。有人請他讓開、感染了、快死了，或已經沒有其他活著的人類就不等
function waits(v) {
  const me = self(v), r = me.ask && me.ask.rally;
  if (!r || r.at === 'lab' || (me.ask.clear && v.turnNo <= me.ask.clear.turn + v.players.length * 2) || v.round >= Math.min(13, r.by + STAY) || me.poison || me.hp < 4) return false;
  const others = mates(v);
  if (!others.length) return false; // 沒有其他活著的人類了
  const G = guess(v), D = walk(meet(v, me), v.roped, v.traps), own = nth(v) + team(v), worth = o => Math.max(0, (1 - G[o.id]) * (nth(v) + 2 + team(v, [o.id])) + G[o.id] * team(v) - own); // 帶他一起逃多得的分數
  const here = v.me.legal.invite, now = own + others.filter(o => here.includes(o.id)).reduce((s, o) => s + worth(o), 0);
  const come = o => (o.ask && o.ask.join === me.id ? 0.9 : /\(AI\)$/.test(o.name) || v.round > r.by ? 0.05 : 0.35);
  const near = Math.min(99, ...chasers(v, me, 18).map(j => j[2])), safe = (near <= 8 ? 0.7 : near <= 12 ? 0.9 : 0.97) ** (me.hp <= 4 ? 2 : 1); // 再等 1 輪還逃得掉的機會
  const left = Math.min(13, r.by + STAY) - v.round; // 還能等幾輪
  return [1, 2].some(t => t <= left && safe ** t * (now - 0.15 * t + others.filter(o => !here.includes(o.id) && steps(D, o.pos) <= 6 * t).reduce((s, o) => s + come(o) * worth(o), 0)) > now);
}
// 號召過大家，卻決定不等、自己先逃出：回傳要說的話，原因照 waits 不等的理由。要帶人一起走、還要等，或還沒要逃出就回傳 ''
function farewell(v) {
  const me = self(v), r = me.ask && me.ask.rally;
  if (!r || r.bye === v.turnNo || bad(v) || !v.me.legal.mission) return '';
  const a = decide(v);
  if (!a || a.type !== 'mission' || a.invite) return '';
  const G = guess(v), D = walk(r.at === 'lab' ? [me.pos] : meet(v, me), v.roped, v.traps), z = chasers(v, me, 12).sort((x, y) => x[2] - y[2])[0], c = me.ask.clear && v.turnNo <= me.ask.clear.turn + v.players.length * 2 && v.players.find(p => p.id === me.ask.clear.id && !p.out);
  const come = mates(v).filter(o => o.ask && o.ask.join === me.id), odd = come.find(o => G[o.id] >= 0.3), far = come.find(o => steps(D, o.pos) > 6);
  const why = z ? `喪屍${call(z[0])}${z[2] <= 6 ? '快追上來了' : '就在附近'}` : me.poison ? '我被感染了，不能再等' : me.hp < 4 ? `我只剩 ${me.hp} 滴血` : c ? `${call(c)}在等我讓出出口` : v.round >= 13 ? `已經第 ${v.round} 輪，時間不多了` : odd ? `我不確定${call(odd)}是不是人類` : v.round >= r.by + STAY ? '我已經等很久了' : far ? `${call(far)}離我還很遠` : come.length ? '再等下去太危險' : v.turnNo - r.since < v.players.filter(p => !p.out).length ? (mates(v).every(o => steps(D, o.pos) > 12) ? '大家離我都還很遠' : '現在不走可能就沒機會了') : '沒有人說要跟我走'; // since 號召的那個回合：還沒輪完 1 輪，大家來不及回答
  return `${why}，我只能先逃走了，抱歉`;
}
// ---------- 出口被佔住：請對方讓開，被請的人也真的走開 ----------
const exitAt = c => Object.keys(M.exits).find(k => M.exits[k].cells.includes(c)) || null;
// 可以逃出、離出口 12 步以內，能走的出口格卻都有人站著：回傳 { at 出口, who 站在上面、還沒現身的人 }，沒被擋住就 null
function jam(v) {
  const me = self(v), g = bad(v) ? null : exitGoals(v);
  if (!g || v.round < opens(v) - 1 || ride(v)) return null;
  const D = walk([me.pos], v.roped), on = c => v.players.find(p => p.id !== me.id && !p.out && p.pos === c), far = k => Math.min(...M.exits[k].cells.map(c => steps(D, c)));
  const near = [...new Set(g.exits)].filter(k => far(k) <= 12).sort((a, b) => far(a) - far(b));
  if (!near.length || near.some(k => M.exits[k].cells.some(c => !on(c)))) return null;
  return { at: near[0], who: M.exits[near[0]].cells.map(on).filter(p => !p.revealed) };
}
// 請其中 1 位讓開。已經有人答應要讓、還沒輪到他時先不催；現身的喪屍不會讓，就不問。回傳 { id, at, text }
function blocked(v) {
  const j = jam(v);
  if (!j) return null;
  const { at, who } = j, n = v.players.filter(p => !p.out).length;
  if (!who.length || who.some(p => p.ask && p.ask.clear && p.ask.clear.at === at && v.turnNo - p.ask.clear.turn < n)) return null;
  const o = who.sort((a, b) => !!(a.ask && a.ask.rally) - !!(b.ask && b.ask.rally) || balks(v, a.id) - balks(v, b.id))[0]; // 自己也要逃出的人、請過卻不讓的人最後才請
  return { id: o.id, at, text: balks(v, o.id) ? `${call(o)}，請馬上離開${M.exits[at].name}，我已經請過你了` : `${call(o)}，請離開${M.exits[at].name}一下，我要從那裡逃出` };
}
// 答應過要讓開的格子：2 輪內不站上去。自己也能從那裡逃出就不算
function clearing(v) {
  const c = self(v).ask && self(v).ask.clear, g = bad(v) ? null : exitGoals(v);
  return !c || v.turnNo > c.turn + v.players.length * 2 || (g && v.round >= opens(v) - 1 && g.exits.includes(c.at)) ? [] : c.at ? M.exits[c.at].cells : [c.cell];
}
// 別人說「你擋住我了」：回傳 [要說的話, 要記住的事]
function yieldTo(v, o, place) {
  const me = self(v), at = exitAt(me.pos), g = bad(v) ? null : exitGoals(v), ok = { clear: { id: o.id, at, cell: me.pos } };
  if (!at && ((place && place.exit) || steps(walk([o.pos], v.roped), me.pos) > 6)) return [`我沒有擋住${place && place.exit ? '出口' : '你'}，我在${spot(me.pos)}`];
  if (at && g && g.exits.includes(at) && v.round >= opens(v) - 1) return [`我也要從這裡逃出，${v.round < opens(v) ? `第 ${opens(v)} 輪` : ''}輪到我就走，馬上空出來`, ok];
  if (at && bad(v) && v.round >= 4 && Math.random() < 0.5) return ['我也要從這裡逃出，等我一下']; // 躲著的喪屍有時會賴著不走
  return [me.skip || me.next.stun ? '我下一回合不能移動，之後就讓開' : '好，輪到我就讓開', ok];
}
// 在約好的地方或出口等人，對方還沒到就問一聲：不同樓問在哪裡，同樓還遠就問快到了嗎，很近就叫他快過來。回傳 { id, text }
function nudge(v) {
  const b = blocked(v);
  if (b) return b;
  const me = self(v), a = me.ask && me.ask.meet, m = meeting(v), r = me.ask && rally(v), hurry = (o, d) => ({ id: o.id, text: call(o) + (M.cells[o.pos].f !== M.cells[me.pos].f ? '你在哪裡？' : d > 6 ? '你快到了嗎？' : '快過來') });
  if (m && a.at === me.pos && a.turn < v.turnNo) { const d = steps(walk([me.pos], v.roped), m.o.pos); if (d > 1) return hurry(m.o, d); }
  if (!r || v.round < r.by - 1 || (r.at !== 'lab' && steps(walk(M.exits[r.at].cells, v.roped), me.pos) > 1) || (v.me.legal.mission && !waits(v))) return null; // 不等人、要直接逃出時就不問
  const D = walk(meet(v, { ...me, ask: { ...me.ask, rally: r } }), v.roped, v.traps);
  const o = v.players.filter(p => p.id !== me.id && p.ask && p.ask.join === me.id && !p.out && !p.revealed && !v.me.know[p.id] && steps(D, p.pos) > 0).sort((x, y) => steps(D, x.pos) - steps(D, y.pos))[0];
  return o ? hurry(o, steps(D, o.pos)) : null;
}
// 回合開頭要說的話；和上次說的一樣就不說。喪屍也會說，但不承認有多的任務物品。剛完成任務時，回合中也會馬上號召大家
function talk(v) {
  const me = v.players.find(p => p.id === v.me.id), old = me.ask;
  if (!v.me.legal || me.revealed || alone(v)) return null; // 只剩自己：不提醒喪屍在哪、不號召、不求救，也不說要換什麼
  const to0 = rally(v), was = old && old.rally, fresh = to0 && !(was && was.at === to0.at), go = fresh ? { ...to0, since: v.turnNo } : to0, mid = v.me.moved || v.me.acted || (old && old.turn === v.turnNo);
  // 站在出口上決定再等 1 輪：說一聲，1 個回合說 1 次（走到出口的那個回合也會說）
  const after = go && { ...v, players: v.players.map(p => (p.id === me.id ? { ...p, ask: { ...(old || {}), rally: go } } : p)) };
  const hang = go && go.at !== 'lab' && v.me.legal.mission && !(was && was.wait === v.turnNo) && waits(after);
  const wait = `我在${go && go.at !== 'lab' ? place(go.at) : ''}再等 1 輪，要一起逃出的人快過來`, goes = hang ? { ...go, wait: v.turnNo } : go;
  const sorry = go && !hang ? farewell(after) : '', bye = sorry && fresh ? `我的任務完成了，但${sorry}` : sorry; // 剛完成就要馬上走：不號召，直接道歉
  const same0 = { want: [], hold: [], have: [], to: null, heard: 0, join: null, ...(old && { want: old.want, hold: old.hold, have: old.have, to: old.to, heard: old.heard, join: old.join }) };
  if (mid && (!fresh || bye)) return hang ? { ...same0, rally: goes, text: wait } : bye ? { ...same0, rally: { ...go, bye: v.turnNo }, text: bye } : null;
  if (bye) { const [claims, words, heard] = accuse(v, old); return { ...same0, heard, claims, rally: { ...go, bye: v.turnNo }, text: [...words, bye].join('。') }; } // 逃出前把知道的喪屍說出來，再道歉
  const shout = !fresh ? '' : go.at === 'lab' ? `我在實驗室再停留 ${MISSIONS[12].stay - v.me.lab} 回合就能逃出，要一起走的人來找我` : v.me.mission === 5 && v.round < opens(v) ? `第 ${opens(v)} 輪起我就能逃出，大家到${place(go.at)}集合，一起逃出` : v.round < 5 ? `我的任務完成了！大家到${place(go.at)}集合，第 5 輪起一起逃出` : `我的任務完成了！大家跟我去${place(go.at)}，一起逃出`;
  if (mid) return { want: [], hold: [], have: old ? old.have : [], to: old ? old.to : null, heard: old ? old.heard : 0, rally: goes, text: hang ? `${shout}。${wait}` : shout };
  const p = plan(v), want = p.want, hold = told(v, p), have = bad(v) ? [] : uniq(p.spare.map(c => c.k)), one = choose(v), d = partners(v, one && one.keep)[0], to = d && !(old && old.to === d.id) ? d : null;
  const beg = p.arm && !(old && old.arm === p.arm) && (p.arm === 'gun' ? '我需要槍，誰有多的可以給我' : '我沒有武器，誰有多的可以給我'); // 說過就不重複
  const plain = a => a.filter(k => !isArm(k) && !isGear(k) && k !== 'medkit').sort().join(), eq = k => plain(old[k]) === plain({ want, hold, have }[k]), all = old ? ['want', 'hold', 'have'].every(eq) : !want.length && !have.length;
  const hush = !all && v.me.mission === 9 && !!old && eq('have') && [old.want, want].every(a => a.filter(isTask).length > 5), same = all || hush; // 任務 9 多拿到 1 種：說過「哪一種都可以」就不再說，只悄悄更新，別人才不會發現
  const [claims, words, heard] = accuse(v, old), kept = old && old.join, ld = leader(v), L = ld && !claims.some(c => c.id === ld.id && c.as === 'zombie') ? ld : null;
  const lead = L && (!v.me.zombie || kept === L.id || Math.random() < 0.4) ? L : null, join = lead && lead.id; // 喪屍不是每次都說要跟，才不會一說就被認出來
  const ache = hurt(v) && !(old && old.want.includes('medkit')) && `我受傷了，剩 ${me.hp} 滴血，誰有急救箱可以給我`; // 說過就不重複
  if (old && old.want.includes('medkit') && !want.includes('medkit') && !me.poison) words.push(v.me.hand.some(c => c.k === 'medkit') ? '我有急救箱了' : '我不用急救箱了');
  if (old && old.arm && !p.arm && v.me.hand.some(c => RANGE[c.k])) words.push('我有武器了');
  const R = v.me.zombie || (old && old.join === join) ? null : ride(v);
  if (fresh) words.push(shout); else if (R && lead) words.push(`${was ? '' : v.round < opens(v) && v.me.mission === 5 ? '我可以逃出了，但' : '我的任務完成了，但'}去${place(R.at)}的路上有${R.near > 1 ? ` ${R.near} 隻` : ''}喪屍${was ? '，我不去了' : ''}`); else if (was && !go) words.push(`先別去${place(was.at)}，我現在還不能逃出`);
  if (lead && !(old && old.join === join)) words.push(`${call(lead)}，我跟你去${place(lead.ask.rally.at)}`);
  const help = need(v) && !doomed(v) ? { turn: old && old.help ? old.help.turn : v.turnNo, left: left(v) } : old && old.help && need(v) ? old.help : null, sos = help && !doomed(v) && !(old && old.help && old.help.left === help.left);
  const nag = nudge(v);
  if (nag) words.unshift(nag.text);
  else if (hang) words.unshift(wait);
  if (sos) words.unshift(plea(v));
  // 通報喪屍；有槍就號召大家一起打。別人號召、自己幫得上就跟著去（最多 3 個人）
  const z = sight(v), now = fighting(v), team = id => fighters(v, id);
  const G = v.me.zombie ? {} : guess(v), mine = me.ask && me.ask.fight, can = v.me.hand.some(c => TOOLS.includes(c.k));
  // 號召的人和他要打的喪屍：自己離得不遠、人還沒湊滿，也還沒回答過
  const calls = now || me.revealed ? [] : v.players.filter(p => p.id !== me.id && !p.out && !p.revealed && p.ask && p.ask.fight && p.ask.fight.lead && fighters(v, p.ask.fight.id).includes(p) && team(p.ask.fight.id).length < 3).map(p => [p, shown(v).find(o => o.id === p.ask.fight.id)]).filter(([, o]) => o && steps(walk([o.pos], v.roped), me.pos) <= 18);
  const yes = v.me.zombie || !can ? null : calls.find(([p, o]) => G[p.id] < 0.5 && dare(v, o, team(o.id).filter(x => x.id !== me.id).length)), boss = yes ? yes[0] : null;
  const pass = boss || doomed(v) ? null : calls.find(([p, o]) => !(mine && mine.id === o.id && v.turnNo <= mine.turn + v.players.length * 2) && !v.me.know[p.id]);
  const lead2 = z && !now && !boss && !pass && gun(v) && dare(v, z, 1) && !team(z.id).length;
  let fight;
  if (z) words.push(`${spot(z.pos)}有喪屍${call(z)}，${lead2 ? '我有槍，誰要跟我一起去打' : '大家小心'}`);
  if (lead2) fight = { id: z.id, lead: true };
  if (boss) { fight = { id: boss.ask.fight.id }; words.push(`${call(boss)}，我跟你一起去打${call(v.players.find(p => p.id === fight.id))}`); }
  if (pass) { fight = { id: pass[1].id, no: true }; words.push(`${call(pass[0])}，抱歉，${v.me.zombie || !can ? '我沒有能打喪屍的武器' : G[pass[0].id] >= 0.5 ? '我還不確定你是不是人類，不能跟你去' : busy(v) ? `我要去${M.exits[busy(v).exits[0]].name}逃出了，幫不上忙` : scared(v, pass[1])}`); } // 不去也說一聲；喪屍說的跟沒有武器的人一樣
  const arms = same ? have.filter(k => (isArm(k) || isGear(k) || k === 'medkit') && !old?.have.includes(k) && !(to && to.give.some(c => c.k === k))) : []; // 有人要武器或急救箱，才說自己有多的；不必把缺什麼再說一次
  const first = one && one.fresh && !(to && to.id === one.d.id && to.give.length && !to.get.length); // 說不進「等等拿給你」那一句，就另外說
  if (same && !hush && !to && !first && !words.length && !beg && !ache && !arms.length) return null;
  const out = [...words];
  if (first) out.push(`${names(one.keep.ks)}我只有 1 張，先給${call(one.d)}${one.near ? `，${call(one.d)}${one.near}` : ''}`);
  if (to) out.push(to.yield.length ? `${call(to)}，${names(to.yield.map(c => c.k))}先給你，你先逃，我再去撿` : to.get.length ? `${call(to)}，我需要你多的${names(to.get)}，等等找你換` : `${call(to)}，我有你要的${names(uniq(to.give.map(c => c.k)))}，${one && one.fresh && !first && one.near ? `你${one.near}，` : ''}等等拿給你`);
  if (!same) { // 號召過大家的人，多的牌換掉後可能沒有話要說：text 是空的，只更新記的事
    const lack = want.filter(k => !(sos ? LIFE.includes(k) : k === 'medkit' && !me.poison)); // 剛求救過，不重複說缺病毒血清和急救箱；受傷要急救箱另外說
    if (lack.length) out.push(`${hold.length ? `我有${names(hold)}，還缺` : '我在找'}${lack.length > 5 ? '任務物品，哪一種都可以' : names(lack, true)}`);
    const more = have.filter(k => !(to && to.give.some(c => c.k === k)) && !(one && one.keep.ks.includes(k))); // 剛說要拿給人的就不重複
    if (more.length) out.push(`我有多的${names(more)}，可以換`);
    if (!want.length && !have.length && !go) out.push('我東西蒐集好了');
  }
  if (arms.length) out.push(`我有多的${names(arms)}，可以換`);
  if (ache) out.push(ache);
  if (beg) out.push(beg);
  return { want, hold, have, arm: p.arm, to: d ? d.id : old ? old.to : null, heard, claims, rally: goes, join, help, fight, keep: one && one.keep, spot: z ? z.id : null, nag, text: out.join('。').replace(/？。/g, '？') };
}
// 真人問電腦的話。offer「你有什麼東西可以跟我換」、where「我們要在哪裡交易」、come「你能來找我嗎」、go「我去找你嗎」、serum「我被感染了」「誰有病毒血清」
// swap「我有多的鐵鎚，你要用什麼跟我換」、card「我想要身分查驗」「有人有多的功能卡嗎」、drop「我不用繩索了」（這 3 種的 place 是 { cards 說到的牌 }）
// who「誰是人類」「你覺得誰是喪屍」「小楓是人類嗎」（place 是 { as, ids, you }）
// take「星野，一起走」「帶我走」「等等我」（place 是 { both, wait }）
// goal「你要去停機坪嗎」「你要去哪個出口」（place 是出口）；「你要來停機坪嗎」是 rally，「你要來廚房嗎」是 come
// heal「我需要急救箱」「我受傷了」、arm「我需要武器」「我想要槍」、eta「你在哪裡」「你快到了嗎」、scan「哪裡有喪屍」、report「2樓有喪屍」、fight「誰能幫忙打喪屍」、aid「誰可以來救我」、rally「要去停機坪的一起來」、off 取消號召、clear「不要擋住出口」「你擋住我了」
// 回傳 { kind, who 要回答的電腦 }，沒在問就回傳 null。有叫名字就那幾位；沒有的話，offer 最多 2 位、有東西可以換的先說；serum、fight、aid、arm、heal 是所有人（幫得上的人先答）；report 是離那裡最近的；其他是剛和他說過話的那一位，都沒說過就最近的
// 「僵屍」「殭屍」「活屍」都當作喪屍
const SERUM = /(誰|有人|有沒有|你們?)(?!.{0,2}(要|缺)).{0,8}血清|血清.{0,4}(給|借)我|(給|借)我.{0,6}血清|我(還|也|就|只|很|好|急)?(缺|要|需要|少(?![拿用給])|差(?!一?點|不多)).{0,6}血清/;
const Z = '([喪殭僵活][屍尸])', FIGHT = new RegExp(`(幫|一起|誰|來|去|要不要).{0,8}(打|殺|攻擊|對付|解決|擊退)(死|掉)?.{0,4}${Z}|(打|殺).{0,2}${Z}.{0,6}(嗎|吧|誰|幫)`);
const SCAN = new RegExp(`(哪裡?|哪邊|哪兒|哪個房間|哪一?層?樓|什麼地方).{0,5}${Z}|${Z}.{0,5}(哪|什麼地方)`), SEEN = new RegExp(`(有|出現|來了|跑到|看到).{0,6}${Z}|${Z}.{0,4}(在|跑到|出現|去|到)`);
// 話裡說到的地方：房間或樓層，回傳 { name, cells }；沒說就回傳 null
const ROOMS = uniq(M.cells.map(c => c.room)).sort((a, b) => b.length - a.length);
const LEVELS = [/B ?2 ?樓?|(地下|負) ?([二2] ?樓?|實驗室)|-2 ?樓/i, /B ?1 ?樓?|(地下|負) ?([一1] ?樓?|車庫)|-1 ?樓/i, /(別墅)?[1一] ?(樓|F)/i, /(別墅)?[2二] ?(樓|F)/i, /(別墅)?[3三頂] ?(樓|F)/i];
const level = f => M.FLOORS[f].short; // 說話時說「1F」「B1」
const flat = t => t.normalize('NFKC'); // 「１樓」當作「1樓」
const bare = t => [...LEVELS, ...ROOMS].reduce((s, x) => s.replace(x, ''), flat(t)).replace(/(來|去|在|到)的/g, '$1'); // 拿掉地方：「來2F的大廳找我」變成「來找我」
function placeIn(text) {
  const t = flat(text);
  const n = LEVELS.findIndex(x => x.test(t)), room = ROOMS.find(r => t.includes(r) && !t.includes('地下' + r));
  if (!room && n < 0) return null;
  return { name: room || level(4 - n), cells: new Set(M.cells.flatMap((c, i) => ((room ? c.room === room : c.f === 4 - n) ? [i] : []))) };
}
const PLACE = '(哪裡?|哪邊|哪兒|什麼地方|甚麼地方|哪個房間)', DEAL = '(交易|換|碰面|見面|會合)';
const WHERE = new RegExp(`${PLACE}.{0,6}${DEAL}|${DEAL}.{0,6}${PLACE}`), COME = /(來|過來)找我|過來(我這|一下|吧|嗎|[?？!！]|$)|快點?來([吧啊!！]|$)|來我(這|旁邊)/, GO = /我.{0,8}(去|過去)(找你|你那)|我過去(找你|嗎|吧|[?？]|$)/;
const OFFER = /(什麼|甚麼|啥|哪些).{0,8}(換|交易|給我)|(什麼|甚麼|啥|哪些)多的|(換|交易)(什麼|甚麼|啥|哪些)|有(沒有)?(東西|物品|牌)?(可以|能)(跟我|和我)?(換|交易)[嗎嘛]/;
const ETA = /你們?(現在|目前|人)?(在|到)哪(?!.{0,4}(找|拿|撿|看))|到了[嗎沒]|到哪裡?了|多久.{0,3}到/, NOTETA = /[喪殭僵活][屍尸]|[他她誰]|輪|回合|時間/; // 「你在哪裡」「你快到了嗎」
// 「不要擋住出口」「請離開出口一下」「你擋住我了」「讓一下」。一句一句看，說的是喪屍、別人或自己就不算
const CLEAR = /擋(住|到|路|著|了?我)|讓(開|一下|一讓|路|位|出)|讓我(過|走|出|進)|借過|(請|麻煩|拜託).{0,6}(離開|走開|移開|挪|讓)|(離開|走開|移開|挪開|挪動?).{0,8}(出口|密道|大門|一下|[嗎吧])|(別|不要|不准|不可以).{0,4}(站|佔|占|卡|堵).{0,8}(出口|大門|密道|這|那)|(佔|占|卡|堵)(住|到|著)?了?.{0,5}(出口|大門|密道)|(出口|大門|密道).{0,5}(空出|佔住|占住|堵住|卡住)/;
const NOCLEAR = /[喪殭僵活][屍尸]|鐵鍊|[他她]|(?<!讓)我(們|會|要|先|就|也|來|已經|這就|馬上|剛剛?|有|沒有?|是不是)*(讓|離開|走開|移開|擋|佔|占)|不(用|必|會|能|想|需要)(讓|離開|走開)|不要(讓|離開|走開)/;
const wantClear = t => flat(t).split(/[，。！,.!；;\n]+/).some(s => CLEAR.test(s) && !NOCLEAR.test(s));
const GATES = [['heli', /停機坪/], ['duct', /管道間/], ['gate', /大門|玄關/], ['garage', /車庫/], ['sewer', /下水道/], ['attic', /閣樓/], ['cellar', /酒窖/]];
function blockers(text, players, me) { // 要請誰讓開：有叫名字就是他；不然是站在說到的（或離他最近的）那個出口上的電腦；都沒有就是擋在他旁邊的 1 位
  const key = (GATES.find(x => x[1].test(text)) || [])[0], exit = !!key || /出口|密道/.test(text), D = walk([me.pos], []), place = { exit };
  const at = p => text.indexOf(nick(p)), named = players.filter(p => at(p) >= 0).sort((a, b) => at(a) - at(b));
  if (named.length) return { kind: 'clear', place, who: named };
  const on = players.filter(p => (key ? exitAt(p.pos) === key : exitAt(p.pos))).sort((a, b) => steps(D, a.pos) - steps(D, b.pos)), who = on.filter(p => exitAt(p.pos) === exitAt(on[0].pos));
  if (who.length && (exit || steps(D, who[0].pos) <= 12)) return { kind: 'clear', place, all: true, who };
  const by = exit ? [] : players.filter(p => !p.revealed && steps(D, p.pos) <= 3).sort((a, b) => steps(D, a.pos) - steps(D, b.pos)).slice(0, 1);
  return by.length ? { kind: 'clear', place, who: by } : null;
}
// 真人號召大家去出口：「我任務好了，要去停機坪的一起來」「要走的人到閣樓密道等我」。回傳 { at }，沒說去哪個出口時 at 是 null；不是號召就回傳 null
const INVITE = /(一起|跟我|跟著我|跟上|陪我).{0,8}(去|走|逃|來|到)|(去|走|逃|來|到).{0,10}(一起|跟我|跟著我|跟上)|(要|想|能)(去|走|逃|跟|來|一起).{0,12}的|(大家|各位|你們|所有人).{0,6}(到|去|來|往|過來)|(到|去|在|來).{0,10}(集合|會合|等我)|(集合|會合)[吧啊喔]*$|(誰|有人)要去|誰.{0,3}(跟我|一起)/;
const NOINVITE = new RegExp(`打|殺|攻擊|${Z}|換|交易|找(?!我)|拿|撿|跟著?你|帶我|我也|我們?在.*等你|[他她]|叫|說|別(?!墅)|(?<!要)不要|(?<!能)不能|不(用|想|會)|借|給|見面|碰面|哪`), ESCAPE = /逃|走|出口|密道|任務|完成|好了/;
const DOORS = [['lab', /實驗室/], ['heli', /停機坪|屋頂|頂樓/], ...GATES.slice(1), ['sewer', LEVELS[0]], ['heli', /[3三] ?(樓|F)/i, true], ['gate', /(?<!B ?|地下|負|-)[1一] ?(樓|F)/i, true]]; // true：只說樓層，有提到逃出才當成那一層的出口
const exitIn = (t, floor = true) => (DOORS.find(x => (floor || !x[2]) && x[1].test(flat(t))) || [null])[0];
function rallyIn(text) {
  const cs = flat(text).split(/[，。！,.!；;？?\s]+/).filter(c => INVITE.test(c) && !NOINVITE.test(c)); // 一句一句看
  if (!cs.length) return null;
  const at = exitIn(cs.join('，'), ESCAPE.test(text)) || (ESCAPE.test(text) ? exitIn(text) : null);
  return at || ESCAPE.test(text) ? { at } : null;
}
// 邀對方過來：「你要來停機坪嗎」「要不要來廚房」「來車庫吧」。回傳 { at }，說的地方不是出口時 at 是 null；不是在邀就回傳 null
const SPOTS = GATES.map(x => x[1]), HERE = /(?<![看本原後未將過])來(?!過|了|的|自)(到|去)?(這裡|這邊|我們?這)?的?＠/;
const NOHERE = new RegExp(`我(?!們?這)|[他她]|${Z}|交易|換|找|拿|撿|打|殺|剛|已經|上次|(?<![要能會想可願])不|別|說|聽|沒|有人來|有(?!人).{0,4}[嗎嘛]?$|了$`);
function hereIn(text) {
  for (const c of flat(text).split(/[，。！,.!；;？?\s]+/)) {
    const t = [...LEVELS, ...SPOTS, ...ROOMS].reduce((s, x) => s.replace(x, '＠'), c).replace(/＠(的?＠)+/g, '＠');
    if (HERE.test(t) && !NOHERE.test(t)) return { at: (/實驗室/.test(c) ? ['lab'] : GATES.find(x => x[1].test(c)) || [null])[0] };
  }
  return null;
}
const COMEQ = /(要|會|能|可以|想|願意)(一起)?(過)?來[嗎嘛]|(要不要|能不能|會不會|想不想|可不可以|願不願意)(一起)?(過)?來[呢啊]?\s*[?？]?$/; // 「你要來嗎」：沒說去哪
// 問對方要去哪裡：「你要去停機坪嗎」「你要去哪個出口」。回傳 { at }，沒說是哪個出口時 at 是 null
const GOALQ = /(要|會|想|打算|準備)(不要|不會|不想)?去/, NOGOAL = new RegExp(`我|[他她]|誰|有人|大家|${Z}|交易|換|碰面|見面|會合|找|拿|撿|打|殺|救|(?<![要會想])不|別(?!墅)|說|沒`);
function goalIn(text) {
  for (const c of flat(text).split(/[，。！,.!；;\s]+|(?<=[？?])/)) {
    if (!GOALQ.test(c) || NOGOAL.test(c)) continue;
    if (/去(哪|什麼地方|甚麼地方)/.test(c)) return { at: null };
    const at = exitIn(c, false);
    if (at && /[嗎嘛?？]|要不要|會不會|想不想/.test(c)) return { at };
  }
  return null;
}
// 請對方帶自己逃出：「星野，一起走」「星野帶我走」「讓我上車」「星野等等我」。回傳 { both 說的是「一起走」, wait 請對方等 }；說的是別人、去拿東西或打喪屍就回傳 null
const TAKE = /(帶|載|捎|算)(上|著)?我(們)?(一起)?(走|逃|離開|出去|回家|一程|一個|一份|[吧嗎嘛啊喔哦呀好可行]|$)|[讓給](我|我們)(也)?(一起|跟著?|搭|坐)?(你的?)?(上車|搭車|坐車|搭便車|便車|同行|一起(走|逃|離開))|我(也)?(要|想|能|可以|可不可以|能不能)(一起)?(上車|搭車|坐車|搭便車)|(別|不要)(丟下|拋下|留下|忘了)我|跟著?你們?(一起)?(走|逃)/;
const HOLD = /等一?等我|等一?下我|等我(一下|一會兒?|一等|[吧嗎嘛啊喔哦呀好]|$)/, BOTH = /一起(走|逃|離開|出去|跑)/, NOTAKE = new RegExp(`打|殺|攻擊|${Z}|換|交易|拿|撿|找|[他她誰]|叫|說|大家|各位|所有人|(?<![要能可])不(?!要(丟|拋|留|忘))|沒`);
function takeIn(text, players = []) {
  for (const c of players.reduce((s, p) => s.split(p.name).join('，').split(nick(p)).join('，'), flat(text)).split(/[，。！,.!；;？?\s…~～]+/)) {
    if (NOTAKE.test(c)) continue;
    if (HOLD.test(c)) return { wait: true };
    if (TAKE.test(c)) return {};
    if (BOTH.test(c) && !exitIn(c)) return { both: true };
  }
  return null;
}
const FIRM = /大家|各位|你們|所有人|誰|有人|(要|想|能).{0,12}的|跟我|跟著我|集合|完成|好了/; // 別人也在號召時，只說「一起去停機坪」是要跟他，不是自己號召
const OFF = /(別|不用|不要)(再)?(來|去|過來|等|跟)|取消|(不能|沒辦法|不行|無法).{0,3}(逃|走|去)|逃不(了|掉)/;
// 這句話對號召的影響：{ kind: go 去某個出口、where 沒說去哪、off 取消, at }；old 是他之前說過的，others 有沒有別人在號召
function callIn(text, old, others) {
  const was = old && old.called && old.called.kind === 'where', c = rallyIn(text);
  if (c && !c.at && old && old.rally && !FIRM.test(text)) return { kind: 'go', at: old.rally.at }; // 已經號召過，再說「一起走」就是同一個出口
  const h = c ? null : hereIn(text);
  if (h && h.at) return { kind: 'go', at: h.at };
  if (c && (!others || FIRM.test(text))) return { kind: c.at ? 'go' : 'where', at: c.at };
  if (was && exitIn(text) && !flat(text).replace(/停機坪|屋頂|頂樓|管道間|大門|玄關|車庫|下水道|閣樓|酒窖|實驗室|[B負地下別墅\d一二三 ]+[樓F]/g, '').replace(/出口|密道|那邊|那裡|集合|[我要去到在是的吧啊喔哦呀。！!，, ]/g, '')) return { kind: 'go', at: exitIn(text) }; // 回答「你要去哪個出口」
  return old && (old.rally || was) && OFF.test(text) && !/嗎|[?？]/.test(text) ? { kind: 'off' } : null;
}
const gearIn = (t, ps) => { const r = hear(t, null, ps); return r ? r.want.filter(isGear) : []; };
const bidIn = (t, ps) => { const r = SWAP.test(t) && hear(t, null, ps); return r ? r.have : []; }; // 要拿來換的牌
// 說有牌可以給人：「我有多的運動鞋」「誰要情報交流」「用運動鞋換手套」。只說「我有運動鞋」不算
const SPARE = new RegExp(`多|[2-9兩二三]\\s*張|用不到|給你|(可以|能)(給|換)|換|(誰|有人|你們?|大家).{0,3}(要|缺|需要)|(要|缺|需要)的(人)?.{0,4}(說|來|找|跟)`);
const offerIn = (t, ps) => { const r = (SPARE.test(t) || t.split(/[，。！,.!；;…\n]+/).some(s => mineIs(s, ps))) && !/了[。！!]*$/.test(t) && hear(t, null, ps); return r ? r.have : []; };
const seekIn = (t, ps) => { const r = /(跟|和|找|向)你們?.{0,2}換|換你們?的/.test(t) && !/不|了[。！!]*$/.test(t.replace(/能不能|可不可以|要不要/, '')) && hear(t, null, ps); return r ? r.want : []; }; // 「我能跟你換手套嗎」：只說想要的，沒說拿什麼換
const dropIn = (s, ps) => { const t = s.replace(/用[^，,換]*換到/, '換到'), got = /[拿找換撿抽]到|有.{1,8}了[。！!]*$/.test(t) && !/多|沒|想|就|還/.test(t), ks = (got || /不(用|要|缺|需要|必)/.test(t)) && !/[嗎嘛?？]/.test(t) ? cardsIn(t) : [], r = ks.length && hear(t, { want: ks, hold: [], have: [] }, ps); return r ? ks.filter(k => !r.want.includes(k) && (got || !r.have.includes(k))) : []; }; // 說不用了，或已經拿到了的牌
// 「星野，我的地圖給小葵了」：叫到的人回答；沒叫別人就是拿到牌的電腦回答，不然就缺這張牌、離他最近的 1 位
function handed(g, text, players, me, all) {
  const at = p => text.indexOf(nick(p)), last = p => (p.ask && p.ask.chat && p.ask.chat.id === me.id ? p.ask.chat.no : 0), called = all.filter(p => p.id !== me.id && at(p) >= 0 && p.id !== g.to).sort((a, b) => at(a) - at(b));
  const you = g.you ? called[0] || [...players].filter(p => !p.revealed && last(p)).sort((a, b) => last(b) - last(a))[0] : null, to = you ? you.id : g.to, rest = called.filter(p => p.id !== to), D = walk([me.pos], []);
  const lack = players.filter(p => !p.revealed && p.id !== to && p.ask && g.list.some(k => p.ask.want.includes(k))).sort((a, b) => steps(D, a.pos) - steps(D, b.pos));
  const back = g.again ? players.filter(p => !p.revealed && p.id !== to && last(p)).sort((a, b) => last(b) - last(a)).slice(0, 1) : []; // 剛問他幾號的人
  const who = rest.length ? players.filter(p => rest.includes(p)) : back.length ? back : players.some(p => p.id === to) ? players.filter(p => p.id === to) : lack.slice(0, 1);
  return { kind: 'gave', place: { cards: g.ks, list: g.list, word: g.word, to }, who };
}
function asked(text, players, me, all = players) { // players 是還在場上的電腦，me 是說話的人，all 是所有玩家
  if (me.ask && me.ask.gave && me.ask.gave.text === text) return handed(me.ask.gave, text, players, me, all);
  if (wantClear(text)) return blockers(text, players, me);
  const take = takeIn(text, all);
  if (take && !(take.both && (exitIn(text) || (me.ask && me.ask.rally)))) { // 自己在號召時說「一起走」是在邀對方，照號召回答
    const at = p => text.indexOf(nick(p)), called = all.filter(p => p.id !== me.id && at(p) >= 0), who = players.filter(p => called.includes(p)), free = players.filter(p => !p.revealed), ld = free.filter(p => me.ask && me.ask.join === p.id && p.ask && p.ask.rally);
    if (called.length) return who.length ? { kind: 'take', place: take, who } : null; // 叫的是真人或已經離開的人，電腦不搶答
    if (ld.length) return { kind: 'take', place: take, who: ld };
    if (!take.wait && !take.both) return { kind: 'take', place: take, all: true, who: free }; // 沒叫名字：能帶他走的人回答
    if (take.wait) { const m = free.filter(p => p.ask && p.ask.meet && p.ask.meet.id === me.id); return m.length ? { kind: 'take', place: take, who: m.slice(0, 1) } : null; }
  }
  let heard = me.ask ? (me.ask.called && me.ask.called.text === text ? { kind: me.ask.called.kind, at: me.ask.rally && me.ask.rally.at } : null) : callIn(text, null, false);
  const goal = heard ? null : goalIn(text), mine = me.ask && me.ask.rally;
  if (!heard && mine && (COMEQ.test(text) || (goal && goal.at === mine.at)) && !/我(?!這)|[他她]/.test(text)) heard = { kind: 'go', at: mine.at }; // 他正在號召大家去出口，再問一次「你要來嗎」
  if (heard && heard.kind !== 'map') {
    const at = p => text.indexOf(nick(p)), named = players.filter(p => at(p) >= 0), D = walk([me.pos], []), free = players.filter(p => !p.revealed).sort((a, b) => steps(D, a.pos) - steps(D, b.pos));
    if (heard.kind === 'off') return { kind: 'off', all: true, who: free.filter(p => p.ask && p.ask.join === me.id) };
    if (named.length || heard.kind === 'where') return { kind: 'rally', place: heard.at, who: named.length ? named : free.slice(0, 1) };
    return { kind: 'rally', place: heard.at, all: true, who: free };
  }
  const at0 = placeIn(text), said = at0 ? bare(text) : text, no = /不用|不要|別(?!墅)|[喪殭僵活][屍尸]|誰|他|她|了[。！!]*$/.test(text), kind = SERUM.test(text) || (/血清/.test(text) && begs(text, players) && !no) || (SICK.test(text) && !/[嗎嘛?？]/.test(text)) ? 'serum' : FIGHT.test(text) ? 'fight' : SAVE.test(text) ? (me.poison ? 'serum' : 'aid') : SCAN.test(text) ? 'scan' : at0 && SEEN.test(text) && !/(是|沒有?)[喪殭僵活][屍尸]/.test(text) ? (/[嗎嘛?？]/.test(text) ? 'scan' : 'report') : wantKit(text, players) ? 'heal' : wantArm(text, players) ? 'arm' : bidIn(text, players).length ? 'swap' : gearIn(text, players).length ? 'card' : goal ? 'goal' : WHERE.test(text) ? 'where' : (ETA.test(text) || (at0 && /你.{0,3}在/.test(text) && /[嗎嘛?？]/.test(text))) && !NOTETA.test(text) ? 'eta' : (COME.test(said) && !no) || (at0 && hereIn(text)) || (COMEQ.test(text) && !/我(?!這)|[他她誰]|[喪殭僵活][屍尸]/.test(text)) ? 'come' : GO.test(said) && !no ? 'go' : at0 && /交易|碰面|見面|會合|見[吧嗎!！?？]*$/.test(said) && !no && !/大家|沒/.test(text) ? 'where' : OFFER.test(text) && !cardsIn(text).length ? 'offer' : dropIn(text, players).length ? 'drop' : heard ? 'map' : offerIn(text, players).length || seekIn(text, players).length ? 'swap' : ''; // map：他說有地圖殘頁，但沒說幾號
  const q = kind || !players.length ? null : identIn(text, all.filter(p => p.id !== me.id));
  if (q) {
    const to = players.filter(p => q.to.includes(p.id)), place = { as: q.as, you: q.you, ids: q.ids && q.ids.map(id => (id === 'me' ? me.id : id)) }, D = walk([me.pos], []), last = p => (p.ask && p.ask.chat && p.ask.chat.id === me.id ? p.ask.chat.no : 0);
    if (q.to.length) return to.length ? { kind: 'who', place, who: to } : null; // 問的是真人，電腦不搶答
    const hid = players.filter(p => !p.revealed).sort((a, b) => last(b) - last(a) || steps(D, a.pos) - steps(D, b.pos)), others = hid.filter(p => !place.ids || !place.ids.includes(p.id)), free = others.length ? others : hid;
    if (!free.length) return null;
    return q.you || (/你(?!們)/.test(text) && last(free[0])) ? { kind: 'who', place, who: free.slice(0, 1) } : { kind: 'who', place, all: true, who: free };
  }
  if (!kind || !players.length) return null;
  const at = p => text.indexOf(nick(p)), named = players.filter(p => at(p) >= 0).sort((a, b) => at(a) - at(b));
  const cards = kind === 'swap' ? [bidIn(text, players), offerIn(text, players)].find(a => a.length) || [] : kind === 'card' ? gearIn(text, players) : kind === 'drop' ? dropIn(text, players) : null;
  if (cards) { // 沒叫名字：要換、要牌是問所有人（幫得上的先答）；說不用了，正要拿給他的人都會回答
    const w = armIn(text), place = { cards, any: anyFunc(text), want: kind === 'swap' ? hear(text, null, players).want : [], word: w && !/刀|手槍|狙擊|散彈|霰彈/.test(text) ? (/武器/.test(text) ? '武器' : '槍') : '' }, free = players.filter(p => !p.revealed);
    if (named.length) return { kind, place, who: named };
    if (kind !== 'drop') return { kind, place, all: true, who: free };
    const who = free.filter(p => coming(p, me.id, cards));
    return who.length ? { kind, place, who } : null;
  }
  if (named.length && kind !== 'report') return { kind, place: kind === 'goal' ? goal.at : at0, who: named };
  if (kind !== 'offer') {
    if (kind === 'scan' || kind === 'report') { const D = walk(at0 ? [...at0.cells] : [me.pos], []); return { kind, place: at0, who: players.filter(p => !p.revealed && !(kind === 'report' && named.includes(p))).sort((a, b) => steps(D, a.pos) - steps(D, b.pos)).slice(0, 1) }; }
    if (['serum', 'fight', 'aid', 'arm', 'heal'].includes(kind)) return { kind, place: at0, all: true, who: players.filter(p => !p.revealed) };
    if (kind === 'map') { const D = walk([me.pos], []), need = p => (p.ask && p.ask.want.some(k => MAP_SPOTS[k]) ? 0 : 1); return { kind, who: players.filter(p => !p.revealed).sort((a, b) => need(a) - need(b) || steps(D, a.pos) - steps(D, b.pos)).slice(0, 1) }; } // 缺地圖殘頁的人先問，再來是最近的人
    const D = walk([me.pos], []), last = p => (p.ask && p.ask.chat && p.ask.chat.id === me.id ? p.ask.chat.no : 0);
    return { kind, place: kind === 'goal' ? goal.at : at0, who: players.filter(p => !p.revealed).sort((a, b) => last(b) - last(a) || steps(D, a.pos) - steps(D, b.pos)).slice(0, 1) };
  }
  const n = p => (p.ask && !p.revealed ? p.ask.have.length * 2 + p.ask.want.length : 0);
  return { kind, who: players.filter(p => !p.revealed).map(p => [n(p), Math.random(), p]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 2).map(x => x[2]) };
}
const spot = c => `${level(M.cells[c].f)}的${M.cells[c].room}`;
const FAR = 18; // 走超過 3 回合就太遠
// 他缺的牌已經答應先給別人了：回傳要說的話，沒有就是 null
function owed(v, o) {
  const k = vowed(v, self(v)), ks = k && k.id !== o.id && o.ask ? k.ks.filter(x => o.ask.want.includes(x)) : [];
  return ks.length ? `${names(ks)}我只有 1 張，先答應給${call(v.players.find(p => p.id === k.id))}了` : null;
}
// 約碰面：回傳 [要說的話, 約定]。約定 at：在哪一格等；沒有 at 就是走去找對方
function date(v, o, kind, p, where = null) { // where：對方說好要在哪裡碰面
  if (kind === 'come' && where && !where.cells.has(o.pos)) kind = 'where'; // 「來2F找我」，但他還沒到：約在那裡
  const me = self(v), z = v.me.zombie, g = z ? null : exitGoals(v), x = match(v, o, p), path = walk([o.pos], v.roped, v.traps), d = steps(path, me.pos);
  if (!z && guess(v)[o.id] >= 0.6) return ['我還不確定你是不是人類，先不要碰面'];
  const his = z ? null : owed(v, o); if (his && !x.get.length && !x.give.length) return [his];
  if (!z && o.ask && o.ask.want.length + o.ask.have.length && !x.get.length && !x.give.length && !x.yield.length) return ['我們沒有可以換的東西，先不用碰面'];
  if (g && v.round >= 4) return [`我要去${M.exits[g.exits[0]].name}逃出了，不能等你`];
  if (!z && kind === 'come' && x.get.length && d - 1 > reach(v, { id: o.id, ...x })) return [`我在${spot(me.pos)}，為了${names(x.get)}跑過去太遠了，先不用`];
  if (d <= 1) return ['我就在你旁邊，輪到我們時就能交易', { at: me.pos }];
  const here = { at: me.pos }, stay = !z && v.me.mission === 12 && v.me.lab > 0;
  if (kind === 'go') return [`好，我在${spot(me.pos)}等你`, here];
  if (stay) return [`我要留在${spot(me.pos)}，你來找我`, here];
  if (kind === 'come') return d > FAR ? [`太遠了，我在${spot(me.pos)}，我們各走一半比較快`] : [`好，我去${spot(o.pos)}找你，大約 ${Math.ceil(d / 6)} 回合`, { at: null }];
  const mine = walk([me.pos], v.roped, v.traps), mid = M.cells.map((c, i) => [where && !where.cells.has(i) ? 999 : Math.max(steps(mine, i), steps(path, i)) + (steps(mine, i) + steps(path, i)) / 1000, i]).sort((a, b) => a[0] - b[0])[0];
  if (where && mid[0] < 99 && steps(mine, mid[1]) > FAR) return [`太遠了，我在${spot(me.pos)}，換近一點的地方`];
  return mid[0] >= 99 ? ['路被封住了，現在碰不到面'] : [`${where ? '好，' : ''}在${spot(mid[1])}碰面，我會在那裡等你`, { at: mid[1] }];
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
// 對方要武器或急救箱（kind 是 heal）。武器只給多的，自己留 1 把；急救箱自己沒受傷才給。躲著的喪屍有時會騙人說有。yes：說了要給
function lend(v, o, p, kind) {
  const heal = kind === 'heal', c = bad(v) ? null : p.spare.find(c => (heal ? c.k === 'medkit' : o.ask && fits(o.ask.arm, c.k))), lie = bad(v) && Math.random() < 0.3, gun = o.ask && o.ask.arm === 'gun';
  if (!c && !lie && heal) return [v.me.hand.some(x => x.k === 'medkit') && !bad(v) ? '我的急救箱自己要用' : '我沒有急救箱'];
  if (!c && !lie) return [v.me.hand.some(x => fits(gun ? 'gun' : 'weapon', x.k)) && !bad(v) ? `我只有 1 把${gun ? '槍' : '武器'}，自己要用` : `我沒有多的${gun ? '槍' : '武器'}`];
  if (c && guess(v)[o.id] >= 0.4) return ['我還不確定你是不是人類，先不給你'];
  let [text, meet] = date(v, o, 'come', p);
  if (!meet && text.startsWith('太遠了')) [text, meet] = date(v, o, 'where', p);
  const what = heal ? '我有急救箱' : `我有多的${c ? CARDS[c.k][0] : '手槍'}`;
  return meet ? [`${what}可以給你，${text.replace(/^好，/, '')}`, { ...meet, kit: !!c && c.k === 'knife' }] : [`${what}，不過${text}`]; // kit：有槍的人先答
}
// 走去找他，太遠就約在中間。回傳 [要說的話, 約定]
function near(v, o, p) {
  let [text, meet] = date(v, o, 'come', p);
  if (!meet && text.startsWith('太遠了')) [text, meet] = date(v, o, 'where', p);
  return [meet ? text.replace(/^好，/, '') : `不過${text}`, meet ? { meet: { ...meet, id: o.id } } : {}];
}
const some = (v, k) => v.me.hand.some(c => c.k === k), dying = v => bad(v) && !v.me.zombie;
// 任務 9 只看種類：對方拿自己沒有的任務物品來，就可以給他要的那一種，種類不會變少。ks 是對方要給的牌，回傳要給他的牌
const swappable = (v, ks) => v.me.mission === 9 && !bad(v) && ks.some(k => isTask(k) && !some(v, k));
const even = (v, ks, want) => (swappable(v, ks) ? v.me.hand.find(c => isTask(c.k) && want.includes(c.k) && !ks.includes(c.k)) : undefined);
// 「我有多的鐵鎚，你要用什麼跟我換」：缺這樣的人說要拿哪張牌換，交易時就真的先放那張（deal）
// 功能卡、道具和補給平常不會開口要，別人說有多的，自己又沒有，就想換。word：他只說「武器」，沒說是哪一種
function swap(v, o, p, { cards: ks, want = [], word }) {
  const must = k => p.want.includes(k) || fits(p.arm, k), same = even(v, ks, want), lack = dying(v) ? [] : ks.filter(k => must(k) || (same && isTask(k) && !some(v, k)) || ((isGear(k) || LIFE.includes(k)) && !some(v, k))), say = a => word || names(a), x = match(v, o, p), arms = v.me.hand.filter(c => isArm(c.k)).length;
  // 他指定要哪張牌：給得出來就給那張，不行就說原因
  const real = want.filter(k => k in CARDS), hit = [...x.give, ...x.yield].find(c => real.includes(c.k)) || same, more = hit && p.spare.includes(hit) ? '多的' : '', mine = real.filter(k => some(v, k));
  const sorry = !real.length || hit ? '' : !mine.length ? `我沒有${names(real)}` : bad(v) || mine.some(k => mum(v, k)) ? `我沒有多的${names(real)}` : `我的${names(mine)}自己要用`;
  if (!lack.length && !x.give.length && !hit) return real.length ? [sorry] : [`我不缺${say(ks)}`, { mute: true }]; // mute：問的是所有人（「誰要繩索」）時，不需要就不用回答
  if (!v.me.zombie && guess(v)[o.id] >= 0.4) return ['我還不確定你是不是人類，先不換'];
  if (!lack.length) { const k = (hit || x.give[0]).k, [text, meet] = near(v, o, p); return [`${sorry ? `${sorry}，但` : ks.length ? `我不缺${say(ks)}，但` : ''}我有${hit ? more : '多的'}${names([k])}可以給你，${text}`, { ...meet, deal: { id: o.id, k }, yes: 2 }]; }
  const need = `我${lack.some(must) ? '缺' : '想要'}${say(lack)}`, c = bad(v) ? null : hit || [...x.give, ...x.yield][0] || left1(p.spare, vowed(v, self(v)), o.id).find(c => !lack.includes(c.k)), k = c ? c.k : JUNK.find(k => some(v, k) && !(isArm(k) && arms < 2) && k !== 'medkit' && loan(v, { k }));
  if (!k) return [`${need}，但${sorry || '沒有多的牌可以跟你換'}`, { yes: 1 }];
  const [text, meet] = near(v, o, { ...p, want: uniq([...p.want, ...lack]) });
  return [`${need}，${sorry ? `但${sorry}，` : ''}可以${sorry ? '改' : ''}用${names([k])}跟你換，${text}`, { ...meet, deal: { id: o.id, k, get: lack }, yes: 2 }];
}
// 「我想要身分查驗」「有人有多的功能卡嗎」。any：沒說是哪一張功能卡
function share(v, o, p, { cards, any }) {
  const mine = dying(v) ? [] : v.me.hand.filter(c => cards.includes(c.k)), ok = mine.filter(c => loan(v, c)), said = a => names(uniq(a.map(c => c.k)));
  if (!mine.length) return [`我沒有${any ? '功能卡' : names(cards)}`];
  if (!ok.length) return [`我的${said(mine)}自己要用`];
  if (!v.me.zombie && guess(v)[o.id] >= 0.4) return ['我還不確定你是不是人類，先不換'];
  const [text, meet] = near(v, o, p);
  return [`我有${said(ok)}，可以跟你換，${text}`, { ...meet, deal: { id: o.id, k: ok[0].k }, yes: 2 }];
}
// 「星野，我不用繩索了」：不用再拿給他；沒有別的可以換，就不去找他了
function spareIt(v, o, p, ks) {
  const old = self(v).ask || {}, x = match(v, o, p), has = bad(v) ? [] : ks.filter(k => some(v, k) && !mum(v, k)), stop = old.meet && old.meet.id === o.id && ![x.get, x.give, x.yield].some(a => a.length);
  return [`好，${has.length ? `${names(has)}我先留著` : '我知道了'}${stop ? (old.meet.at === null ? '，先不去找你了' : '，先不用碰面了') : ''}`, { ...(stop && { meet: null }), ...(old.deal && old.deal.id === o.id && ks.includes(old.deal.k) && { deal: null }), yes: 1 }];
}
// 他說把牌給了別人（或給了我）：我缺的話，就改去找拿到的人；本來要去找他換這張的，就不去了
function moved(v, o, p, { cards, list, word, to }) {
  const old = self(v).ask || {}, mine = list.filter(k => (word || cards.includes(k)) && some(v, k)), what = word || names(cards), R = v.players.find(x => x.id === to);
  if (to === v.me.id && mine.some(k => mum(v, k))) return ['好，我知道了', { yes: 1 }];
  if (to === v.me.id) return !mine.length ? [`我沒有拿到你的${what}`] : [`對，${names(mine).replace(/\d$/, '$& ')}在我這裡${bad(v) ? '' : p.spare.some(c => mine.includes(c.k)) ? '，我用不到，誰缺可以跟我換' : '，我自己要用'}`, { yes: 1 }];
  const x = match(v, o, p), stop = old.meet && old.meet.id === o.id && ![x.get, x.give, x.yield].some(a => a.length), need = list.filter(k => (word || cards.includes(k)) && (p.want.includes(k) || fits(p.arm, k))), able = R && !R.out && !R.revealed && !v.me.know[to] && need.length;
  const his = able && R.ask && need.every(k => [...R.ask.want, ...R.ask.hold].includes(k));
  return [`好，我知道了${R ? `，${what.replace(/\d$/, '$& ')}在${call(R)}那裡` : ''}${stop ? (old.meet.at === null ? '，先不去找你了' : '，先不用碰面了') : ''}${!able ? '' : his ? '，他也要用，我再找別的' : word ? (word === '地圖殘頁' ? '。是幾號？' : '') : '，我去找他換'}`, { ...(stop && { meet: null }), ...(old.deal && old.deal.id === o.id && [old.deal.k, ...(old.deal.get || [])].some(k => list.includes(k)) && { deal: null }), yes: 1 }];
}
// 說過缺的任務物品到手了：剛換到的，或有人正要拿來時，馬上說不缺了，不等輪到自己。自己正要去找的人沒有別的可以換，也取消。沒有要說的就回傳 null
function settled(v) {
  const me = self(v), old = me.ask, p = old && !me.out && !me.revealed && !alone(v) ? plan(v) : null, ks = p ? old.want.filter(k => isTask(k) && some(v, k) && !p.want.includes(k)) : [];
  if (!ks.length) return null;
  const got = v.me.got && v.turnNo - v.me.got.turn < v.players.length ? v.me.got.ks : [], swapped = ks.some(k => got.includes(k));
  const due = v.players.filter(o => o.id !== me.id && coming(o, me.id, ks, live(v))), shy = ks.some(k => mum(v, k));
  if (!due.length && (!swapped || shy)) return null;
  const lack = p.want.filter(isTask), o = old.meet && old.meet.turn >= live(v) && v.players.find(x => x.id === old.meet.id && !x.out), x = o && match(v, o, p), stop = o && ![x.get, x.give, x.yield].some(a => a.length);
  return { ...old, chat: undefined, meet: stop ? null : undefined, fight: undefined, clear: undefined, deal: undefined, spot: null, called: null, want: p.want, hold: told(v, p), ks,
    text: shy ? `${due.map(call).join('、')}，先不用拿牌給我了` : `我${swapped ? '換到' : '拿到'}${names(ks)}了，不缺了${lack.length ? `。我還缺${lack.length > 5 ? '任務物品，哪一種都可以' : names(lack, true)}` : ''}${stop ? `。${call(o)}，先不用碰面了` : ''}` };
}
// 這個人是不是正要拿 ks 裡的牌給 id：約好碰面、說好要換，或說過「等等拿給你」
const live = v => v.turnNo - v.players.length * 2; // 約定只維持 2 輪，比這更早的不算
const coming = (o, id, ks, from = -1e9) => !o.out && !o.revealed && !!o.ask && ([o.ask.meet, o.ask.deal].some(x => x && x.id === id && !(x.turn < from)) || (o.ask.to === id && ks.some(k => o.ask.have.includes(k))));
// 別人說 ks 不缺了：正要拿給他的人說一聲，沒有別的可以換就取消碰面。跟自己無關就回傳 null
function calloff(v, by, ks) {
  if (!self(v).ask) return null;
  const has = ks.some(k => some(v, k)), t = coming({ ...self(v), ask: has ? self(v).ask : { ...self(v).ask, to: null } }, by, ks, live(v)) ? reply(v, by, 'drop', { cards: ks }) : null;
  return t && !has && v.me.got && v.me.got.turn === v.turnNo ? { ...t, text: '' } : t; // 剛把牌給他的人：約定取消，但不用再說
}
// 要不要去幫忙打喪屍。回傳 [要說的話, 要記住的事]；躲著的喪屍有時假裝要幫忙，其實是去找他
function assist(v, o, kind, place) {
  const me = self(v), D = walk([o.pos], v.roped), there = kind === 'fight' && place, z = shown(v).filter(x => x.id !== o.id && (!there || there.cells.has(x.pos))).sort((a, b) => steps(D, a.pos) - steps(D, b.pos))[0];
  if (!z) return [`${there ? place.name : ''}現在沒有現身的喪屍`];
  if (kind === 'aid' && steps(D, z.pos) > 12) return [`現身的喪屍離你還很遠，最近的是在${spot(z.pos)}的${call(z)}`];
  const d = steps(walk([z.pos], v.roped), me.pos), g = busy(v), can = v.me.hand.some(c => TOOLS.includes(c.k)), go = `好，我去${spot(z.pos)}打${call(z)}，大約 ${Math.max(1, Math.ceil((d - 2) / 6))} 回合`;
  if (bad(v)) return Math.random() < 0.4 && steps(D, me.pos) <= FAR ? [`好，我去${spot(o.pos)}幫你`, { meet: { at: null, id: o.id } }] : ['抱歉，我沒有能打喪屍的武器'];
  if (guess(v)[o.id] >= 0.6) return ['抱歉，我還不確定你是不是人類，不能過去'];
  if (g) return [`抱歉，我要去${M.exits[g.exits[0]].name}逃出了，幫不上忙`];
  if (!can) return ['抱歉，我沒有能打喪屍的武器'];
  if (d > FAR) return ['抱歉，我離太遠了，趕不到'];
  return dare(v, z, 1 + fighters(v, z.id).filter(p => p.id !== me.id && p.id !== o.id).length) ? [go, { fight: { id: z.id, with: o.id } }] : [`抱歉，${scared(v, z)}`];
}
// 回答哪裡有喪屍。place 是他說的地方，沒說就是整棟房子
function scan(v, o, kind, place) {
  const me = self(v), all = shown(v), here = place ? all.filter(z => place.cells.has(z.pos)) : all, list = a => a.map(z => `${call(z)}在${spot(z.pos)}`).join('，');
  if (kind === 'scan') return [here.length ? `有，${list(here)}` : `${place ? place.name : ''}現在沒有現身的喪屍`];
  if (here.length) {
    const z = here[0], d = steps(walk([z.pos], v.roped), me.pos);
    if (gun(v) && dare(v, z) && d <= FAR && guess(v)[o.id] < 0.6) return [`對，${list(here)}，我有槍，我去打`, { fight: { id: z.id }, spot: z.id }];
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
// 回答「你在哪裡」「你快到了嗎」：說自己在哪裡；正要過去的話，再說還要幾回合
function eta(v, o) {
  const me = self(v), m = meeting(v), at = `我在${spot(me.pos)}`, ld = me.ask && me.ask.join === o.id && leader(v), goals = m && m.o.id === o.id ? m.goals : ld && ld.id === o.id ? meet(v, o) : null;
  if (!goals) return at;
  const d = steps(route(v, goals, me.pos), me.pos);
  return d >= 99 ? `${at}，路被封住了，過不去` : d ? `${at}，大約 ${Math.ceil(d / 6)} 回合到` : `我到了，${at}`;
}
// 電腦的回答，開頭說「回覆某某」。by 是問的人；躲著的喪屍不承認有多的任務物品。說出來的缺和有會記下來，其他電腦也聽得到
function reply(v, by, kind = 'offer', place = null) {
  const me = self(v), o = v.players.find(p => p.id === by), old = me.ask, n = `回覆${call(o)}`;
  if (me.out || o.out) return null;
  if (kind === 'come' && old && old.join === by && (leader(v) || {}).id === by) kind = 'eta'; // 已經要跟他去出口了
  if (['scan', 'report', 'fight', 'aid', 'eta', 'goal', 'clear'].includes(kind)) {
    if (me.revealed) return { text: `${n}，我就是喪屍${kind === 'clear' ? '，不會讓開' : ''}` };
    if (kind !== 'scan' && !v.me.zombie && (o.revealed || v.me.know[by])) return { text: `${n}，你是喪屍，我不幫你` };
    const [text, x = {}] = kind === 'clear' ? yieldTo(v, o, place) : kind === 'eta' ? [eta(v, o)] : kind === 'goal' ? [goalOf(v, place)] : kind === 'scan' || kind === 'report' ? scan(v, o, kind, place) : assist(v, o, kind, place);
    return { ...(old || { want: [], hold: [], have: [] }), chat: by, meet: undefined, fight: undefined, clear: undefined, spot: null, ...x, yes: !!(x.fight || x.meet || x.clear), text: `${n}，${text}` };
  }
  if (kind === 'who') { // 問誰是人類、誰是喪屍
    if (me.revealed) return { text: `${n}，我就是喪屍` };
    if (!v.me.zombie && (o.revealed || v.me.know[by])) return { text: `${n}，你是喪屍，我不告訴你` };
    const [text, x] = opinion(v, by, place);
    return { ...(old || { want: [], hold: [], have: [] }), chat: by, meet: undefined, fight: undefined, clear: undefined, deal: undefined, spot: null, called: null, ...x, text: `${n}，${text}` };
  }
  if (kind === 'take') {
    if (me.revealed) return { text: `${n}，我就是喪屍` };
    if (!v.me.zombie && (o.revealed || v.me.know[by])) return { text: `${n}，你是喪屍，我不帶你走` };
    const [text, to = null] = carry(v, o, place || {});
    return { ...(old || { want: [], hold: [], have: [] }), chat: by, meet: undefined, fight: undefined, clear: undefined, spot: null, called: null, yes: to ? 1 : 0, follow: to, text: `${n}，${text}` };
  }
  if (kind === 'rally' || kind === 'off') {
    if (me.revealed) return { text: `${n}，我就是喪屍` };
    if (!v.me.zombie && (o.revealed || v.me.know[by])) return { text: `${n}，你是喪屍，我不跟你走` };
    const keep = { ...(old || { want: [], hold: [], have: [] }), chat: by, meet: undefined, fight: undefined, clear: undefined, spot: null, called: null };
    if (kind === 'off') return old && old.join === by ? { ...keep, join: null, yes: true, text: `${n}，好，我先不去了` } : null;
    const [text, yes = false] = tag(v, o);
    return { ...keep, join: yes ? by : old && old.join !== by ? old.join : null, yes, text: `${n}，${text}` };
  }
  if (me.revealed) return { text: `${n}，我是喪屍，不能交易` };
  if (!v.me.zombie && (o.revealed || v.me.know[by])) return { text: `${n}，我不跟喪屍換` };
  if (kind === 'map') return { ...(old || { want: [], hold: [], have: [] }), chat: by, meet: undefined, fight: undefined, clear: undefined, spot: null, called: null, text: `${n}，你的地圖殘頁是幾號？` };
  const p = plan(v), have = bad(v) ? [] : uniq(p.spare.map(c => c.k)), want = p.want, hold = told(v, p);
  if (['swap', 'card', 'drop', 'gave'].includes(kind)) {
    const [text, x = {}] = kind === 'swap' ? swap(v, o, p, place) : kind === 'card' ? share(v, o, p, place) : kind === 'gave' ? moved(v, o, p, place) : spareIt(v, o, p, place.cards);
    return { ...(old || { want: [], hold: [], have: [] }), chat: by, meet: undefined, fight: undefined, clear: undefined, deal: undefined, spot: null, called: null, yes: 0, ...x, text: `${n}，${text}` };
  }
  const base = { want, hold, have, to: old ? old.to : null, heard: old ? old.heard : 0, rally: old ? old.rally : null, join: old ? old.join : null, chat: by };
  if (kind !== 'offer') { const [text, meet] = kind === 'serum' ? serum(v, o, p) : ['arm', 'heal'].includes(kind) ? lend(v, o, p, kind) : date(v, o, kind, p, place); return { ...base, want: old ? old.want : [], hold: old ? old.hold : [], have: ['serum', 'arm', 'heal'].includes(kind) ? have : old ? old.have : [], meet: meet ? { ...meet, id: by } : null, yes: meet ? (meet.kit ? 1 : 2) : 0, text: `${n}，${text}` }; } // 約碰面時沒說到牌，缺和有照舊
  const no = owed(v, o), can = no ? have.filter(k => !vowed(v, self(v)).ks.includes(k)) : have;
  const a = no ? `${no}${can.length ? `，我還有多的${names(can)}可以換` : ''}` : have.length ? `我有多的${names(have)}可以換` : '我沒有多的任務物品可以換', b = !want.length ? (have.length ? '我沒有缺東西' : '也沒有缺東西') : `我缺${want.length > 5 ? '任務物品，哪一種都可以' : names(want, true)}`;
  return { ...base, text: `${n}，${a}，${b}` };
}
// 聽懂真人說的「我缺繩索」「我有多的手套」「手套換鐵鎚」「我都缺」「我跟你去」，回傳更新後的 want、hold、have、join；都無關就回傳 null
const TASKS = Object.keys(CARDS).filter(isTask);
const GIVE = /給我(?!的).*(?<!了)$/; // 「有多的繩索可以給我」是缺，不是有
const ANY = /(都|全部?|通通|統統)(還|很)?(缺|少|需要|想?要)[了啊喔哦的啦]*\s*$|任務(物品|用品|道具).*給我|多的(牌|物品|東西|道具)?.{0,6}給我|(缺|需要|想要|在找)(所有|全部)?(的)?任務(物品|用品|道具)/; // 沒說是哪一種：有多的任務物品都可以給我
const SICK = /我(已經|也|剛剛?|又|好像)?(被.{0,6}(感染|咬)|感染)/, SAVE = /救(救)?我|救命/; // 說自己感染了：缺病毒血清和急救箱。只說救我，要看他有沒有感染
const JOIN = /跟著?你們?(一起)?(去|走|逃|過去|[啊喔哦]?\s*$)|等我|我也去|一起(去|走|逃)|帶我/, STAYS = /(不|別)(用|要)?(跟|等|去)|自己(走|逃|去)|你先(走|逃)/;
// 「我少繩子」「我還差車鑰匙」＝缺；「至少」「多少」「不少」「少拿」「差點」「差不多」「差 3 步」不算
const FEW = '(?:(?<![至多不很減太])少(?![拿用給來說講管跟去數])|(?<![很太相出時誤偏最])差(?!一?點|不多|很|勁|異|別|遠|太多|[一二兩三四五六七八九十幾\\d ]+(?:步|格|滴|輪|回合|樓|分|秒)))', OFFERS = new RegExp(`用不到|(誰|有人|你們?).{0,2}(要|缺|${FEW})`);
const WORDS = [['medkit', /急救(箱|包)|醫(藥|療)(箱|包)|藥箱|補血|回血|補品|藥品/], ['hook', /安全[扣釦鉤勾]|[扣釦]子|[扣釦]環/], ['rope', /繩/], ['gold', /直升機|飛機/], ['silver', /汽車|車子?的?鑰匙/], ['circle', /獸夾|夾子/], ['hammer', /[鎚槌錘]|[榔鎯]頭/], ['gloves', /手套/], ['antidote', /血清/],
  ['viewer', /身[分份]查驗|查驗[卡牌]/], ['inspect', /情報交流|交流情報/], ['steal', /牽羊/], ['shield', /毫髮無[傷損]/], ['shoes', /運動鞋|球鞋|跑鞋/], ['energy', /能量飲料|飲料/], ['scroll', /磁[扣釦卡]/], ['trap', /狗(便便|大便|屎)/], ['web', /麻醉槍/], ['needle', /電擊?槍/], ['chain', /鐵[鍊鏈]/], ['vest', /防彈(衣|背心)/]];
const anyFunc = t => /功能[卡牌]/.test(t) && !WORDS.some(([k, re]) => FUNCS.includes(k) && re.test(t)); // 只說「功能卡」：哪一張都可以
const DOING = /(?<!不)用(?!不到|不上|得到|得上|什麼|甚麼|啥)|踩|小心|注意|拆|封|鎖|擋|被|中了|丟|放/; // 「我要用身分查驗」「小心狗便便」是在說用牌，不是想要
// 「你要用什麼跟我換」「誰要換」
const BID = /(用|拿)(什麼|甚麼|啥|哪).{0,8}換/, SWAP = new RegExp(`${BID.source}|換(什麼|甚麼|啥)|(誰|有人|你們?|大家).{0,3}(要|想|能|可以|願意).{0,6}換|(要|想)(不要|跟我|和我)?換[嗎嘛?？]|跟我換[嗎嘛?？]`);
// 改口：「搞錯了」「說錯了」「不對，」。說別人搞錯，或「沒說錯」不算
const FIX = /(剛剛?|剛才)?(搞|說|講|打|記|弄|寫|看)錯了?|口誤|更正(一下)?|(?<=^|[，。！,.!；;…\s])[啊喔欸]*不對(?=[，。！,.!；;…\s我])/g;
const fixes = (text, players) => text.replace(FIX, (m, ...a) => { const pre = text.slice(0, a[a.length - 2]).trimEnd().replace(/\(AI\)$/, ''); return /([你妳他她們誰別]|沒有?|不要|不會|是不是|有人)$/.test(pre) || players.some(p => pre.endsWith(nick(p))) ? m : '，\u0001，'; });
const LACK = new RegExp(`誰|有沒有|缺|要|找|求|[嗎嘛]|${FEW}`);
const anyKey = t => /鑰匙/.test(t) && !/汽車|車子?的?鑰匙|直升機|飛機/.test(t); // 只說「鑰匙」：不知道是哪一種，兩種都當作缺；說有的話就不猜
// 說到地圖殘頁的幾號：「地圖殘頁 1、3」「2號地圖」「殘頁」；沒說到就回傳 null，沒說幾號是空的陣列，「3種都有」是全部
const digits = t => t.replace(/[１-３]/g, c => '123'['１２３'.indexOf(c)]).replace(/[一二三](?=\s*號)/g, c => '123'['一二三'.indexOf(c)]);
function mapNos(s) {
  const t = digits(s), m = t.match(/((?:[1-3]\s*號?\s*[、和或跟]\s*)*[1-3]\s*號\s*的?\s*)?(?:地圖(?:殘頁|碎片)?|殘頁|碎片)(?:\s*(?:是|為|[:：])(?=\s*[1-3]))?((?:\s*[1-3](?!\s*[張個種樓fF層輪步])號?)?(?:\s*[、和或跟]\s*[1-3](?!\s*[張個種樓fF層輪步])號?)*)/);
  return !m ? null : ((m[1] || '') + m[2]).match(/[1-3]/g) || (/[3三]\s*[種張]|每[一1]?種|都有|全部?有|全都/.test(t) ? ['1', '2', '3'] : []);
}
// 「我的地圖是3號」「我的是3號地圖」「地圖3號在我這」：說自己有哪幾張；「小葵的地圖是3號」不算
const mineIs = (s, players) => { const t = digits(s), i = t.lastIndexOf('我'), r = t.slice(i + 1); return i >= 0 && !/[缺要找想你妳他她誰嗎嘛?？]|不是|需要/.test(r) && !players.some(p => r.includes(nick(p))) && (mapNos(t) || []).length > 0 && (/(是|為|[:：])\s*(地圖|殘頁)?\s*[1-3]/.test(r) || /在我(這|手|身)/.test(t)); };
// 「我的地圖給小葵了」「我把繩索交給小葵了」「我的地圖被小葵拿走了」：牌已經不在他手上。回傳 { to 給了誰, you 給了「你」, list 說到的牌, word 沒說清楚是哪一種 }
// 還沒給、沒有給、問句，或別人給別人的，回傳 'skip'（這句話不算）；不是在說給人就回傳 null
function gaveIn(s, players) {
  const by = players.map((p, i) => [nick(p), String.fromCharCode(0xE000 + i), p.id]).filter(x => x[0]).sort((a, b) => b[0].length - a[0].length), t = by.reduce((x, [n, c]) => x.split(n + '(AI)').join(c).split(n).join(c), s).trim();
  const m = t.match(new RegExp(`^(.*?)(?:[交換送拿讓分]?給(了?)|被)\\s*(${NAME}|[你妳他她](?!們)|別人|人家|出去)\\s*(.*)$`)) || t.match(new RegExp(`^(.*?)[跟和與]()(${NAME}|[你妳他她](?!們)|別人)\\s*(換[掉走]?了.*)$`));
  if (!m) return null;
  const [, pre, le, to, tail] = m, lost = t[m[1].length] === '被', swap = /^[跟和與]/.test(t.slice(pre.length)), end = tail.replace(/[嗎嘛?？啊喔哦囉啦呀~～\s]+$/, ''), spoken = x => [...cardsIn(x), ...(armIn(x) ? armIn(x).keys : [])];
  const in1 = spoken(pre), src = in1.length ? pre : !lost && !swap && !/^過|[換看補用治打說講問修]/.test(tail) && spoken(tail).length ? tail : null;
  if (!src || !(lost ? /^(順手牽羊|[拿換搶偷牽摸借]走?)(走|掉|去)?了?$/.test(end) : swap ? /^換[掉走]?了$/.test(end) : src === tail || /^(保管|拿著?|帶著?|用|收著?)?了?$/.test(end))) return null;
  if (/[嗎嘛?？]/.test(s)) return 'skip';
  const i = Math.max(...[...pre].map((c, j) => (new RegExp(`${NAME}|[你妳他她誰]`).test(c) ? j : -1)), -1), other = i >= 0 && !pre.slice(i).includes('我'); // 「小葵把地圖給星野了」是別人的牌；「星野我的地圖給小葵了」是自己的
  if (/(沒有?|還沒|不|別)(把.*|先|再)?$/.test(pre)) return 'skip';
  if (/(要|想|會|打算|準備|應該)(把.*|先|再)?$/.test(pre)) return /[你妳]/.test(to) ? null : 'skip';
  if (/(可以|能)(把.*|先|再)?$/.test(pre) || !(lost || le || /了$/.test(end) || /已經|剛剛?|早就/.test(pre))) return null;
  if (other) return 'skip';
  const who = by.find(x => x[1] === to), w = armIn(src), ks = cardsIn(src), word = (mapNos(src) || [1]).length === 0 ? '地圖殘頁' : anyKey(src) ? '鑰匙' : anyFunc(src) ? '功能卡' : w && !/刀|手槍|狙擊|散彈|霰彈/.test(src) ? (/武器/.test(src) ? '武器' : '槍') : '';
  return { to: who ? who[2] : null, you: /[你妳]/.test(to), list: uniq([...ks, ...(!w ? [] : word === '武器' ? ARMS : word === '槍' ? ARMS.filter(k => fits('gun', k)) : w.keys)]), word };
}
// 回答「你的地圖殘頁是幾號」：「1號」「是2和3」「3種都有」；整句只有號碼才算
function mapReply(s) {
  const t = digits(s).replace(/一/g, '1').replace(/二/g, '2').replace(/三/g, '3'), r = t.replace(/地圖|殘頁|碎片|編號|還有|都有|全部|[我的是有第號種張和跟與、了啊喔哦呀吧。.！!，, ]/g, '');
  return /3\s*[種張]|全部|^\s*我?都有/.test(t) && !/號/.test(t) ? ['1', '2', '3'] : /^[1-3]+$/.test(r) && !/[12]\s*[張種]/.test(t) ? [...new Set(r)] : null;
}
function cardsIn(t) {
  const ns = mapNos(t);
  return [...WORDS.filter(([, re]) => re.test(t)).map(([k]) => k), ...(anyKey(t) ? ['gold', 'silver'] : []), ...(anyFunc(t) ? FUNCS : []), ...(ns ? (ns.length ? ns : ['1', '2', '3']).map(n => 'map' + n) : [])];
}
// 話裡說到的武器：{ arm 槍或武器, keys 說到的牌 }；「槍械室」「開槍」「中槍」不算
function armIn(s) {
  const t = s.replace(/槍械室|麻醉槍|電擊?槍|(開|用|中|朝|拿著)了?槍|槍(殺|斃|打|擊)/g, ''), keys = [['sniper', /狙擊/], ['shotgun', /散彈|霰彈/], ['pistol', /手槍/], ['knife', /刀/]].filter(x => x[1].test(t)).map(x => x[0]);
  return !/武器|槍|刀|狙擊|散彈|霰彈/.test(t) ? null : { arm: /武器|刀/.test(t) ? 'weapon' : 'gun', keys: keys.length ? keys : [/武器/.test(t) ? 'knife' : 'pistol'] };
}
// 跟人要東西：「我能跟你拿刀嗎」「想跟星野借槍」「可以拿你的刀嗎」；「我跟你去拿刀」「星野跟小楓拿刀」「跟你拿到刀了」不算
function begs(s, players = []) {
  const t = players.reduce((x, p) => x.split(nick(p)).join('你'), s).replace(/\(AI\)/g, '').replace(/^你\s*(?=[我可能想])/, '');
  return /^[^你他她]*(跟|向|找|和)你們?(這邊|那邊|這裡|那裡)?(拿|借|要|討)(?!到|了|過|走|的)/.test(t) || /^[^你他她]*(能|可以|想|要).*(拿|借|用)你們?的/.test(t);
}
// 這句話是要武器、有多的武器，還是不要了；都不是就回傳 ''（「我有槍，誰要一起去打」不是要給人）
function armCue(s, players) {
  if (/不(缺|要|用|需要|想要)|別(?!墅)|拿到|找到|有.{0,3}了$/.test(s)) return 'none';
  if (begs(s, players)) return 'want';
  if (/(誰|有人|你們?|大家).{0,3}(要|缺|需要)(?!.{0,3}給我)|給你|(武器|槍|刀)?用不到/.test(s)) return 'have';
  if (/[他她]/.test(s)) return '';
  if (/給我|借我|誰.{0,3}有|有沒有|(你|你們|大家|有人).{0,3}有|缺|要|想|求|(^|[^有])沒有?(?!多)/.test(s) || new RegExp(FEW).test(s)) return 'want';
  return /多的?|可以(給|換)|能換/.test(s) ? (/[嗎嘛?？]/.test(s) ? 'want' : 'have') : /[嗎嘛]/.test(s) && !/我/.test(s) ? 'want' : '';
}
const HURT = /我.{0,3}(受傷|受了傷|快死|快沒血|沒(什麼)?血了|血(量)?.{0,2}(不夠|不足|不多|很少|太少|快沒))|(幫|替)我.{0,4}(補血|回血|治療|急救)/; // 說自己受傷：缺急救箱
// 說誰是好人或壞人：回傳 [名字要在哪個字之前找, 'zombie' 或 'human']，不是在說就 null。「壞人」「狼人」「可疑」當作喪屍；「我不相信他是好人」「我不覺得他是壞人」意思相反
const EVIL = /[喪殭僵活][屍尸]|壞(人|蛋)|狼人(?!殺)|是(隻|匹|個)?狼|是壞的|可疑|怪怪的|有問題[啊喔的]*$/, GOOD = /人類|好人|是好的/, FLIP = /不(太|是很)?(相信|信|覺得|認為|懷疑)/;
function verdict(s) {
  const e = s.search(EVIL), g = s.search(GOOD), at = e < 0 ? g : g < 0 ? e : Math.min(e, g);
  if (at < 0) return null;
  const no = /不(是|像|太|會是|可能是)?(一個|個|隻)?$|沒有?(什麼|很)?$|(不是|不像).{0,3}$/.test(s.slice(0, at)); // 「不是壞人」「不可疑」「沒有問題」
  return [at, (at === e) !== (no !== FLIP.test(s.slice(0, at))) ? 'zombie' : 'human'];
}
// 並列的人：「星野和小楓」「星野、小楓跟阿岩」。從 s 的結尾往前找，回傳 { ids, rest 前面剩下的話 }；「星野跟我說小楓」只算小楓
const AND = /(?:[和跟與及、]|以及|還有|或(?:者|是)?)\s*$/;
const ONEOF = /其中|之一|有[一1]個|至少[一1]個|或/; // 「星野和小楓其中一個是壞人」：每個人都算，但懷疑只有一半
function group(s, players) {
  const ids = [], by = [...players].sort((a, b) => nick(b).length - nick(a).length);
  let rest = s;
  for (;;) {
    const t = (ids.length ? rest.replace(AND, '') : rest).replace(/\s*(\(AI\))?\s*$/, ''), p = (!ids.length || AND.test(rest)) && by.find(p => !ids.includes(p.id) && t.endsWith(nick(p)));
    if (!p) return { ids, rest };
    ids.unshift(p.id); rest = t.slice(0, -nick(p).length);
  }
}
// 「我懷疑星野」「我相信星野和小楓」「我不信星野」：名字在後面，說完就結束；「星野懷疑小楓」「相信我」不算
function feel(s, players) {
  const m = s.match(/^(.*?)(不(太|是很)?)?(懷疑|相信|信任|(?<!相)信)(.+)$/), g = m && group(m[5].replace(/[了的啊喔哦啦吧呢\s]*$/, '').replace(/(其中|裡面|中)?(的|之)?[一1](個|位)?(人)?$/, ''), players);
  return !g || !g.ids.length || g.rest.trim() || /[你他她]|誰|大家|別|不要/.test(m[1]) || players.some(o => m[1].includes(nick(o))) ? null : { ids: g.ids, as: (m[4] === '懷疑') !== !!m[2] ? 'zombie' : 'human', ...(g.ids.length > 1 && ONEOF.test(m[5]) && { half: true }) };
}
// 聽懂在問身分：回傳 { as } 問誰是人類或喪屍、{ ids } 問某幾個人（'me' 是說話的人）、{ you } 問對方自己；to 是叫到的人。不是在問就回傳 null
const NAME = '[\\uE000-\\uF8FF]', WHO = '(?:誰|哪些人|哪[一1]?[個位]|有人)', KIN = '(?:可以相信|可以信任|能相信|能信任|值得相信|可信|信得過)', MAYBE = '(?:應該|可能|會不會|會|才|最|比較|很|更|看起來|感覺|到底|真的|現在|已經|還|也|都|不|好像|一定|其實|是不是)*';
const WHOIS = new RegExp(`${WHO}${MAYBE}(是(?!被)|像|變|可疑|怪怪的|有問題|${KIN})`), WHOFEEL = new RegExp(`(不)?(懷疑|相信|信任)${WHO}`);
const ONES = `((?:${NAME}[和跟與及、]?)+|你(?!們)|我(?!們))`, ISIT = new RegExp(`${ONES}${MAYBE}(是(?!被)|像|變|可疑|怪怪的|${KIN})`), FEELS = new RegExp(`(懷疑|相信|信任|(?<!相)信)${ONES}`), WHATIS = new RegExp(`${ONES}(的身[分份]|是?(什麼|哪一?種)身[分份]|是(什麼|哪種)人|是?好(的|人)?(還是|是)壞)`), CHECKED = new RegExp(`(?:查|驗|查驗|看|看穿)過((?:${NAME}[和跟與及、]?)+|我(?!們))`); // 「你查驗過小葵嗎」也是在問小葵的身分
const ASKS = /[嗎嘛?？]|是不是|會不會|可不可以|能不能|[類人屍尸]還是|為什麼|為何|怎麼(會|知道)|什麼身[分份]|哪一?種身[分份]|好(的|人)?(還是|是)壞|身[分份](是什麼|呢)/, TELLS = /我(已經|早就|剛剛?)?(知道|看過|查過|查到|猜|覺得|認為|發現)(?!.*[嗎嘛?？])|不管|不論|誰(說|講)/;
function identIn(text, all) {
  const by = all.map((p, i) => [nick(p), String.fromCharCode(0xE000 + i)]).filter(x => x[0]).sort((a, b) => b[0].length - a[0].length), id = c => all[c.charCodeAt(0) - 0xE000].id;
  const t = by.length ? flat(text).replace(/\(AI\)/g, '').replace(new RegExp(by.map(x => flat(x[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g'), m => by.find(x => flat(x[0]) === m)[1]) : flat(text), called = [...new Set(t.match(new RegExp(NAME, 'g')) || [])].map(id);
  for (const c of t.split(/[，。！,.!；;\s]+|(?<=[？?])/)) {
    if (TELLS.test(c)) continue;
    let m = c.match(WHOFEEL);
    if (m) return { as: (m[2] === '懷疑') !== !!m[1] ? 'zombie' : 'human', to: called };
    if ((m = c.match(WHOIS)) && (!m[0].startsWith('有人') || ASKS.test(c))) {
      const s = c.slice(m.index), w = verdict(s), kin = new RegExp(KIN).test(s);
      if (w || kin || /有問題/.test(s)) return { as: kin ? (/不(可以|能|值得|可信)/.test(s) ? 'zombie' : 'human') : w ? w[1] : 'zombie', to: called };
      continue;
    }
    if (!ASKS.test(c)) continue;
    const w = c.match(WHATIS) || c.match(CHECKED) || ((m = c.match(ISIT)) && (verdict(c.slice(m.index)) || new RegExp(KIN).test(m[0])) ? m : null), f = w ? null : c.match(FEELS), who = (w ? w[1] : (f && f[2]) || '').replace(new RegExp(`^${NAME}(?=${NAME}$)`), ''); // 「星野小葵是什麼身分」：前面那個是在叫他
    if (!who) continue;
    if (who === '你') return { you: true, to: called };
    const ids = who === '我' ? ['me'] : [...who].filter(x => new RegExp(NAME).test(x)).map(id);
    return { ids, to: called.filter(x => !ids.includes(x)) };
  }
  return null;
}
const wantKit = (t, ps) => { const r = hear(t, null, ps); return !!(r && r.want.includes('medkit')); };
const wantArm = (t, ps) => { const r = hear(t, null, ps); return !!(r && r.arm); };
function hear(text, old, players = [], asks = {}, poison = false, now = {}) { // poison：說話的人感染了；now：現在第幾輪 round、他在哪一格 pos、封住的門 roped
  const want = new Set(old ? old.want : []), have = new Set(old ? [...old.have, ...old.hold] : []);
  const claims = [], same = (a, b) => a.length === b.size && a.every(k => b.has(k));
  let undo = { want: [...want], have: [...have], arm: old ? old.arm || null : null }; // 這句話之前的樣子，改口時退回去
  let team = [], bare = []; // team 正在說的人；bare 前面只喊了名字的人：「星野，小楓，都是壞人」
  let arm = old ? old.arm || null : null, lose = null, how = '', hit = false, who = null, loose = [], join = old ? old.join : null; // loose：說了牌名、還沒說是缺還是有
  const calls = players.filter(p => !p.out && !p.revealed && asks[p.id] && asks[p.id].rally).sort((a, b) => asks[b.id].no - asks[a.id].no); // 正在號召的人，最近說話的在前面
  let gave = null, page = false; // gave 他把牌給了誰；page 上一句在說自己的地圖是幾號
  let vague = false, func = false, blur = false, which = false; // vague 這句話只說「鑰匙」；blur 說到地圖殘頁但沒說幾號；which 要反問他是幾號
  // 號召大家去出口：by 是他大約第幾輪能逃出
  const c = callIn(text, old, calls.length > 0), far = c && c.kind === 'go' && now.pos !== undefined ? (c.at === 'lab' ? 24 : Math.min(60, steps(walk(M.exits[c.at].cells, now.roped || []), now.pos))) : 0;
  const rally = !c ? (old && old.rally) || null : c.kind === 'go' ? { at: c.at, by: Math.max(5, (now.round || 5) + Math.ceil(far / 6) - (far ? 1 : 0)) } : null;
  if (c) { hit = true; if (c.kind !== 'off') join = null; }
  const put = (ks, h) => { for (const k of ks) { if (vague && h === 'have' && ['gold', 'silver'].includes(k)) continue; if (func && h === 'have' && FUNCS.includes(k)) continue; hit = true; if (blur && h === 'have' && MAP_SPOTS[k]) { which = true; continue; } want.delete(k); if (h !== 'none') have.delete(k); if (h === 'want') want.add(k); if (h === 'have') have.add(k); } };
  const which1 = old && old.gave && old.gave.word === '地圖殘頁' && mapReply(String(text)); // 剛說把地圖給了別人，再說是幾號
  if (which1) { const ks = which1.map(n => 'map' + n); gave = { ...old.gave, text, ks, list: ks, word: '', again: true }; hit = true; text = ''; }
  const nos = !which1 && old && old.called && old.called.kind === 'map' && mapReply(String(text));
  if (nos) { put(nos.map(n => 'map' + n), 'have'); text = ''; }
  for (let s of fixes(String(text), players).split(/[，。！,.!；;…\n]+|(?<=[？?])/)) {
    if (/換到/.test(s) && !/[想要能沒]/.test(s)) s = s.replace(/用[^換]*換到|換到/g, '拿到'); // 「我換到繩索了」是拿到了，不是想換
    if (s.includes('\u0001')) { // 剛剛說的不算。這則訊息還沒說別的，就是在改上一則
      if (same(undo.want, want) && same(undo.have, have) && undo.arm === arm && old && old.was) undo = old.was;
      const plus = (a, b) => [...a].some(k => !b.includes(k));
      how = plus(want, undo.want) || (arm && arm !== undo.arm) ? 'want' : plus(have, undo.have) ? 'have' : '';
      if (how || claims.length) hit = true;
      want.clear(); have.clear(); undo.want.forEach(k => want.add(k)); undo.have.forEach(k => have.add(k)); arm = undo.arm; claims.length = 0; loose = [];
      continue;
    }
    const gone = gaveIn(s, players);
    if (gone === 'skip') { how = ''; continue; }
    if (gone) { const ks = gone.word ? gone.list.filter(k => have.has(k)) : gone.list; gave = { text, to: gone.to, you: gone.you, ks, list: gone.list, word: ks.length ? '' : gone.word }; for (const k of gone.list) have.delete(k); hit = true; loose = []; how = ''; page = false; continue; }
    if (mineIs(s, players)) { vague = func = blur = false; put(cardsIn(s), 'have'); loose = []; how = 'have'; page = true; continue; }
    if (page && /缺|少|還?要/.test(s) && mapReply(s.replace(/缺|少|還?要/, ''))) { put(mapReply(s.replace(/缺|少|還?要/, '')).map(n => 'map' + n), 'want'); how = ''; continue; } // 「我的地圖是3號，我缺1號」
    if (page && mapReply(s)) { put(mapReply(s).map(n => 'map' + n), 'have'); continue; } // 「我的地圖是3號，還有1號」
    page = false;
    // 「小明是喪屍」「我查過小明，是人類」；問句不算
    const sick = (SICK.test(s) || (poison && SAVE.test(s))) && !/[嗎嘛?？]/.test(s); // 「我被喪屍咬了」不是在說誰是喪屍
    if (sick) put(LIFE, 'want');
    if (!sick && HURT.test(s) && !/不|別|沒受|沒有受/.test(s.replace(/不(夠|足|多)/g, ''))) { put(['medkit'], 'want'); continue; }
    const vow = sick || /[嗎嘛?？]|為什麼|為何/.test(s) ? null : feel(s, players);
    if (vow) { for (const id of vow.ids) claims.push({ id, as: vow.as, ...(vow.half && { half: true }) }); team = vow.ids; who = team[team.length - 1]; continue; }
    const word = sick ? null : verdict(s), at = word ? word[0] : -1, said = players.map(p => [s.slice(0, at < 0 ? undefined : at).lastIndexOf(nick(p)), p.id]).filter(y => y[0] >= 0).sort((a, b) => b[0] - a[0])[0];
    if (said) {
      who = said[1];
      const g = group(s.slice(0, said[0]) + nick(players.find(p => p.id === who)), players), more = g.ids.length === 1 && (/都/.test(s) || ONEOF.test(s)) && !AND.test(g.rest) ? bare : []; // 「星野，小楓都是壞人」兩個都算；「星野，小楓是壞人」是在跟星野說話
      team = [...more.filter(id => !g.ids.includes(id)), ...g.ids];
      bare = g.rest.trim() || !/^\s*(\(AI\))?\s*$/.test(s.slice(said[0] + nick(players.find(p => p.id === who)).length)) ? [] : [...bare, ...g.ids];
    }
    if (at >= 0) {
      const one = ONEOF.test(s), ids = !said && bare.length > 1 && (one || /都/.test(s)) ? bare : team, half = one && ids.length > 1;
      if (!/我(不)?是|[嗎嘛?？]|是不是|會不會|誰|為什麼|為何|[類人屍尸]還是/.test(s) && (!one || half || (said && /是其中|之一/.test(s)))) for (const id of ids) claims.push({ id, as: word[1], ...(half && { half: true }) }); // 「星野說有一個是壞人」不知道是誰，不算
      continue;
    }
    if (calls.length && !c && !/[嗎嘛?？]/.test(s)) { // 答應跟號召的人去；有叫名字就是那個人
      if (STAYS.test(s)) { if (join) hit = true; join = null; } else if ((JOIN.test(s) || takeIn(s, players)) && !/大家|誰/.test(s) && !(who && takeIn(s, players) && !calls.some(p => p.id === who))) { join = (calls.find(p => p.id === who) || calls[0]).id; hit = true; } // 叫的人沒有在號召：等他回答再決定跟誰
    }
    if (/差一?點/.test(s)) continue; // 「差點拿到繩子」是沒拿到
    vague = anyKey(s); blur = (mapNos(s) || [1]).length === 0;
    const not = /[嗎嘛?？]/.test(s) ? null : s.match(/(?<!是)不是(.+?)(?:而?是(.+))?$/), wrong = not ? (mapNos(s) && mapReply(not[1]) || []).map(n => 'map' + n).concat(cardsIn(not[1])) : [];
    if (wrong.length) { // 「不是繩索，是安全扣」
      how = wrong.some(k => want.has(k)) ? 'want' : wrong.some(k => have.has(k)) ? 'have' : /缺|要/.test(s) ? 'want' : /有/.test(s) ? 'have' : how;
      for (const k of wrong) { if (want.delete(k)) hit = true; if (have.delete(k)) hit = true; }
      loose = []; if (how && not[2]) blur = blur && !mapReply(not[2]), put(mapNos(s) && mapReply(not[2]) ? mapReply(not[2]).map(n => 'map' + n) : cardsIn(not[2]), how);
      continue;
    }
    if (/[拿找]到/.test(s) && !/我/.test(s) && (/[你妳他她誰]|有人/.test(s) || players.some(p => s.includes(nick(p))))) { how = ''; continue; } // 別人拿到了
    func = anyFunc(s);
    const all = cardsIn(s), ks = DOING.test(s) ? all.filter(k => !isGear(k)) : all, x = s.match(/^(.*?)換(.+)$/), after = x ? cardsIn(x[2]) : [];
    const w = armIn(s), w2 = x && armIn(x[2]);
    if (all.length && !ks.length && !after.length && !w) { how = ''; continue; }
    if (all.length && BID.test(s) && !/你們?的/.test(s)) { put(all, 'have'); how = ''; continue; } // 「你要用什麼換我的鐵鎚」
    if (w2) { arm = w2.arm; hit = true; const w1 = armIn(x[1]); put([...cardsIn(x[1]), ...(w1 ? w1.keys : [])], 'have'); how = ''; continue; } // 「手套換槍」
    if (w) {
      const c = after.length ? 'have' : armCue(s, players);
      if (c === 'want') { arm = w.arm; hit = true; for (const k of ARMS) have.delete(k); } else if (c === 'none') { arm = null; hit = true; } else if (c === 'have') put(w.keys, 'have'); else lose = w.arm;
      if (!ks.length) continue;
    } else if (lose && !ks.length && /我.{0,3}(都|也)?.{0,2}(缺|需要|想?要)/.test(s) && !/不/.test(s)) { arm = lose; lose = null; hit = true; continue; } // 「武器，我需要」
    if (!ks.length && ANY.test(s) && !/不(?!管)|別給|(你|(?<!其)他|她|誰|大家)們?都(?!有)/.test(s)) { // 「繩索和安全扣，我都缺」只算說到的那幾樣
      const rest = /其他|其它|其餘|剩下|什麼|任務/.test(s);
      put(loose.length && !rest ? loose : TASKS.filter(k => !have.has(k)), 'want'); loose = []; how = ''; continue;
    }
    if (/(都有|齊|不缺)了?/.test(s) && !ks.length) { if (want.size) hit = true; want.clear(); continue; }
    if (after.length) { // 「電擊槍換手套」：前面是他要給的；「你的手套可以跟我換電擊槍嗎」「你能用手套換我的電擊槍嗎」：前面是他想要的
      const yours = /你們?的|你.{0,4}[用拿]/.test(x[1]) && !/我.{0,4}[用拿]|我的/.test(x[1]);
      put(cardsIn(x[1]), yours ? 'want' : 'have'); put(after, yours ? 'have' : 'want'); how = ''; continue;
    }
    const cue = (GIVE.test(s) && !/(?<!要)不(用|必|需要|要)|別(?!人)/.test(s)) || (begs(s, players) && !/不|別/.test(s.replace(/能不能|可不可以/, ''))) ? 'want' : OFFERS.test(s) ? 'have' : /沒有?[拿找]到/.test(s) ? 'want' : /不[缺要用]|不需要|拿到|找到/.test(s) ? 'none' : /(^|[^有])沒有?/.test(s) ? 'gone'
      : LACK.test(s) ? 'want' : /有|給|多|可以換/.test(s) ? 'have' : '';
    if (!cue) loose.push(...ks); else if (ks.length) loose = [];
    if (cue === 'have' && placeIn(s) && !/我|給|換|多/.test(s)) { loose = []; how = ''; continue; } // 「2樓有繩索」是說地點，不是他有
    how = cue || how;
    if (how) put(ks, how);
  }
  return hit || claims.length ? { was: undo, want: [...want], hold: [], have: [...have], claims, join, arm, rally, gave, called: c ? { text, kind: c.kind } : which && ![...have].some(k => MAP_SPOTS[k]) ? { text, kind: 'map' } : null } : null;
}
const opens = v => MISSIONS[v.me.mission].from || 5; // 自己從第幾輪起能逃出
function exitGoals(v) { // 現在可以前往的出口
  const m = v.me.mission, has = k => v.me.hand.some(c => c.k === k), D = MISSIONS[m];
  if (D.need) { const n = D.need.filter(has).length; return n === D.need.length ? { exits: D.exits } : null; }
  const maps = Object.keys(MAP_SPOTS).filter(has);
  if (m === 4 && maps.length > 1) { const s = maps.flatMap(k => MAP_SPOTS[k]); return { exits: s.filter((x, i) => s.indexOf(x) !== i) }; }
  if (m === 5) return v.round >= opens(v) - 2 ? { exits: ['gate'] } : null; // 不用找東西，提早 2 輪去大門集合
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
// 人類：最短的路上有現身的喪屍，繞路多走 8 步以內、又比較安全就繞過去
function detour(v, goals, me) {
  const D = route(v, goals, me.pos);
  if (steps(D, me.pos) <= 6 || !v.players.some(z => z.revealed && !z.out && !z.skip)) return D;
  const was = odds(v, me, goals, D);
  if (!was.near) return D;
  const own = walk([me.pos], v.roped), zone = walk(v.players.filter(z => z.revealed && !z.out && !z.skip).map(z => z.pos), v.roped), avoid = [...zone].filter(([c, n]) => n <= 3 && steps(own, c) > 2 && !goals.includes(c)).map(x => x[0]);
  const E = walk(goals, v.roped, [...v.traps, ...avoid]), now = odds(v, me, goals, E);
  return now.d <= was.d + 8 && now.near < was.near && now.p > was.p ? E : D;
}
function moveToward(v, goals, moves) {
  const me = v.players.find(p => p.id === v.me.id);
  if (!goals.length) return null;
  const D = v.me.zombie ? route(v, goals, me.pos) : detour(v, goals, me);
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

// ---------- 喪屍分工圍堵 ----------
// 每隻喪屍都用同樣的方法把全部的隊友分配一次，再照自己分到的去做，所以不用說話也不會搶同一個人。
// 隊友只算自己知道的喪屍；人類要去哪裡，只看他說過的話和站的位置，不偷看手牌和任務
function heading(v, h) { // 這個人看起來要從哪個出口逃出：自己號召的、說好要跟去的，或第 4 輪起離他 6 步以內的
  const o = h.ask && h.ask.join && v.players.find(p => p.id === h.ask.join), r = h.ask && h.ask.rally || (o && !o.out && !o.revealed && o.ask && o.ask.rally);
  if (r && M.exits[r.at]) return r.at;
  if (r || v.round < 4) return null;
  const D = walk([h.pos], v.roped), far = k => Math.min(...M.exits[k].cells.map(c => steps(D, c))), k = Object.keys(M.exits).sort((a, b) => far(a) - far(b))[0];
  return far(k) <= 6 ? k : null;
}
// 要去的格子；只有自己 1 隻，或沒有人類了，就是 null
function squad(v) {
  const me = self(v), L = v.me.legal, adj = c => M.neighbors(c, v.roped);
  const pack = v.players.filter(p => !p.out && (p.id === me.id || p.revealed || (v.me.know[p.id] && v.round >= 5))), men = v.players.filter(p => !p.out && !p.revealed && p.id !== me.id && !v.me.know[p.id]);
  if (pack.length < 2 || !men.length) return null;
  const turns = (D, p) => Math.ceil(steps(D, p.pos) / (p.revealed ? 5 : 6)) + (p.skip || p.next.stun ? 1 : 0); // 還要幾個回合才走得到
  const jobs = men.map(h => {
    const at = heading(v, h), gate = at && walk(M.exits[at].cells, v.roped, v.traps);
    return { h, at, gate, D: walk(adj(h.pos), v.roped, v.traps), left: at ? Math.max(turns(gate, h), 5 - v.round) : 99, who: [], worth: (at ? 1 : 0) + (h.hp <= 4 ? 0.4 : 0) };
  });
  // 這回合就咬得到：先咬快要逃出的、血少的，並站在他和出口（或房門）中間
  for (const near of jobs.filter(j => steps(j.D, me.pos) <= L.max).sort((a, b) => b.worth - a.worth || steps(a.D, me.pos) - steps(b.D, me.pos))) {
    const to = near.gate || walk(ways(v, near.h), v.roped), can = adj(near.h.pos).filter(c => c === me.pos || L.moves.includes(c));
    if (can.length) return [can.reduce((a, b) => (steps(to, b) < steps(to, a) ? b : a))];
  }
  // 分配：每次挑最快到的那一對，已經有隊友去追的人排後面（多 1 個隊友，當作遠 4 個回合），所以人類夠多時會分頭追不同的人
  for (const free = [...pack]; free.length;) {
    let best = null;
    for (const z of free) for (const j of jobs) { const s = turns(j.D, z) + j.who.length * 4 - j.worth + steps(j.D, z.pos) / 100; if (!best || s < best.s) best = { s, z, j }; }
    best.j.who.push(best.z); free.splice(free.indexOf(best.z), 1);
  }
  const j = jobs.find(j => j.who.includes(me));
  if (j.at) { // 趕得到出口的隊友裡，離出口最近的去守；其他人從後面追
    const guard = j.who.filter(z => turns(j.gate, z) <= j.left).sort((a, b) => steps(j.gate, a.pos) - steps(j.gate, b.pos))[0];
    if (guard === me) return M.exits[j.at].cells;
  } else if (j.who[0] !== me) { // 第 1 隻去追，後面的去守他房間的其他出入口
    const from = walk([j.who[0].pos], v.roped), D = walk([me.pos], v.roped), all = ways(v, j.h).sort((a, b) => steps(from, b) - steps(from, a)), to = all[(j.who.indexOf(me) - 1) % all.length];
    if (to !== undefined && steps(D, to) < 99) return [to];
  }
  return adj(j.h.pos);
}
// 他所在房間的出入口：門外的那 1 格，和樓梯另一頭
const ways = (v, h) => M.cells.flatMap((c, i) => (c.room === M.cells[h.pos].room ? [...M.neighbors(i, v.roped).filter(b => M.cells[b].room !== c.room), ...(M.stairTo.has(i) ? [M.stairTo.get(i)] : [])] : []));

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
    // 擋住自己要走的出口、請了又不讓開的人，懷疑到 6 成就打；可能會打死的話，要 8 成才打
    const j = jam(v), pests = j ? j.who.map(p => p.id).filter(id => balks(v, id)) : [], plus = me.now.aim || (me.role === 'hunter' && L.ability) ? 2 : 0;
    let shot = null;
    for (const c of v.me.hand) for (const id of L.weapons[c.id] || []) {
      const s = { knife: 4, hammer: 2, pistol: 3.3, shotgun: 6, sniper: 7 }[c.k];
      const most = { knife: 4, hammer: 2, pistol: 6, shotgun: 7, sniper: 7 }[c.k] + plus; // 最多扣幾滴
      if (!foe(id) && sus[id] < (!pests.includes(id) ? 0.9 : P(id).hp > most ? 0.6 : 0.8)) continue;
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
  const deals = partners(v), spare = z || ally || g ? null : plan(v).spare[0], off = clearing(v), moves = L.moves.filter(c => !off.includes(c)); // 答應要讓開的格子不再站上去
  // 要去哪裡。sure：不是亂走，值得為它用牌
  const adj = c => M.neighbors(c, v.roped);
  const people = v.players.filter(p => !p.out && p.id !== me.id);
  let goals = [], sure = false;
  if (z && (me.revealed || v.round >= 5)) goals = squad(v) || people.filter(p => !foe(p.id)).flatMap(p => adj(p.pos));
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
  if (prey2) goals = posts(v, prey2); // 說好要打的喪屍
  if (ally) goals = people.filter(p => !foe(p.id) && !p.revealed && sus[p.id] < 0.6).flatMap(p => adj(p.pos)); // 變成喪屍後，下一回合就能下手
  if (dear && !v.me.acted) {
    if (L.trade.includes(dear.id)) return { type: 'trade', target: dear.id };
    const c = v.me.hand.length && !dear.next.lock ? M.neighbors(dear.pos, v.roped).filter(c => moves.includes(c)).sort((a, b) => L.dist[a] - L.dist[b])[0] : undefined;
    if (c !== undefined && !M.neighbors(me.pos, v.roped).includes(dear.pos)) return { type: 'move', cell: c };
  }
  if (pal && !ally) goals = pal.goals;
  sure = goals.length > 0;
  // 缺任務物品就去找得到的房間；中控室和槍械室有好槍，前 4 輪最近的 2 個人會先去拿，要打喪屍的人（任務 10）拿到槍為止都想去
  const hunter = !z && v.me.mission === 10;
  const inside = rooms => inRooms(v, rooms), has = k => v.me.hand.some(c => c.k === k);
  let aim = z || ally || g || me.revealed ? [] : inside(plan(v).want.filter(isTask).flatMap(homeOf));
  if (!aim.length && !me.revealed) {
    const guns = inside(homeOf('sniper')), D = walk(guns, v.roped);
    if (hunter ? !has('sniper') && !has('shotgun') : v.round <= 4 && people.filter(p => !p.revealed && steps(D, p.pos) < steps(D, me.pos)).length < 2) aim = guns;
  }
  // 任務 10：手上有槍就去追現身的喪屍，不等標誌拿完
  if (!goals.length && hunter && ['pistol', 'shotgun', 'sniper'].some(has)) goals = people.filter(p => p.revealed && (v.round >= 12 || dare(v, p, fighters(v, p.id).filter(o => o.id !== me.id).length))).flatMap(p => posts(v, p));
  if (!goals.length) goals = [...aim, ...deals.filter(d => d.get.some(k => !isArm(k) && (k !== 'medkit' || need(v))) || (d.get.length && steps(walk(adj(d.pos), v.roped), me.pos) <= 12)).flatMap(d => adj(d.pos))]; // 去房間找，或去找有多的人換，看哪個近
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
    const back = !z && !g && !lead && me.now.shot ? retreat(v, moves) : null; // 打完就退開
    if (back !== null) return { type: 'move', cell: back };
    const c = !z && !g && !lead && me.now.shot && shown(v).length ? null : moveToward(v, goals, moves);
    if (c !== null) return { type: 'move', cell: c };
    const rude = c => (exitAt(c) ? 20 : 0) + (v.traps.includes(c) ? 20 : 0) + (M.stairTo.has(c) ? 10 : 0) + L.dist[c]; // 沒有要去哪裡，也要走開：不踩狗便便，也不擋別的出口和樓梯
    if (off.includes(me.pos) && moves.length) return { type: 'move', cell: moves.reduce((a, b) => (rude(b) < rude(a) ? b : a)) };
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
  const said = self(v).ask && self(v).ask.deal, vow = said && said.id === d.with && !v.me.know[d.with] && hand.find(c => c.k === said.k); // 說好要給的那張
  // 任務 9：對方放了幾種自己沒有的任務物品，就最多給幾種自己要用的
  const lent = v.me.mission === 9 && !bad(v) ? v.me.hand.filter(c => d.mine.includes(c.id) && isTask(c.k) && !p.spare.includes(c)) : [], fresh = uniq(d.theirs.map(c => c.k)).filter(k => isTask(k) && !some(v, k)).length;
  const swapIt = lent.length < fresh && o.ask ? v.me.hand.filter(free).find(c => c === even(v, d.theirs.map(t => t.k), o.ask.want.filter(k => !lent.some(m => m.k === k)))) : undefined;
  const gift = bad(v) ? undefined : [...x.give, ...x.yield].find(free) || swapIt; // 對方說他缺的，先給
  const spare = bad(v) || o.ask ? undefined : left1(p.spare, vowed(v, self(v)), d.with).find(free); // 不知道他缺什麼，才拿多的任務物品去問；喪屍不會給出任務物品
  const junk = v.me.hand.filter(c => isArm(c.k)).length < 2 ? [...JUNK].sort((a, b) => isArm(a) - isArm(b)) : JUNK; // 只有 1 把武器時，先拿別的牌去換
  if (d.first) {
    if (!d.mine.length && !d.locked) { const c = d.last === 'back' ? null : vow || gift || spare || junk.map(k => hand.find(c => c.k === k && !(k === 'medkit' && self(v).poison))).find(Boolean); return c ? put(c) : { cancel: true }; }
    if (!d.locked && gift && d.last !== 'back') return put(gift);
    // 是來換自己缺的：對方確認了卻沒有放，就收回不換
    if (!d.locked && x.get.length && !x.give.length && !d.theirs.some(c => p.want.includes(c.k) || x.get.includes(c.k) || fits(p.arm, c.k))) return d.okOther ? { back: d.mine[0] } : null;
  } else if (!d.locked) {
    if (!d.theirs.length) return d.mine.length ? { back: d.mine[0] } : null; // 對方還沒放牌：先不給
    const early = v.me.mission === 9 && !bad(v) && vow && isTask(vow.k) && !p.spare.includes(vow) && !fresh; // 說好用不同種的任務物品換，對方還沒放那一種：先不給
    if (vow && !early && !d.mine.length && d.last !== 'back') return put(vow);
    if (gift) return put(gift);
    const knife = hand.find(c => c.k === 'knife'), give = spare || (knife && junk.filter(k => k !== 'medkit').map(k => hand.find(c => c.k === k)).find(Boolean));
    if (!d.mine.length && give && (d.last === 'back' || (!d.last && Math.random() < 0.7))) return put(give);
  }
  if (!d.locked && lent.length > fresh) return d.okOther ? { back: lent[0].id } : null; // 對方沒有放自己缺的那種，就收回
  // 最後再算一次：給的比拿的多太多就不換（放了病毒就不能取消）
  const risk = v.me.zombie ? 0 : guess(v)[d.with], worth = k => (p.want.includes(k) ? 3 : fits(p.arm, k) ? 1.5 : isTask(k) ? 0 : k === 'knife' ? 0.5 : 1), kind = id => v.me.hand.find(c => c.id === id).k;
  const net = d.theirs.reduce((s, c) => s + worth(c.k), 0) + d.mine.reduce((s, id) => s + (asks(o, kind(id)) ? 1.5 - 3 * risk : 0) - worth(kind(id)), 0);
  if (!v.me.zombie && !d.locked && (d.okOther || d.theirs.length) && net < -1) return { cancel: true };
  return d.ok ? null : { ok: true, v: d.v, antidote: true };
}
// 人類隊獲勝時，每位人類再加 2 分，出局的也有。hope：自己和 gone 這些人逃出後，剩下的人類也全部逃出的機會；留在屋裡的人類越少、時間越多，機會越大
const TEAM = 2;
function hope(v, gone = []) {
  const G = guess(v), n = v.players.filter(o => o.id !== v.me.id && !o.out && !o.revealed && !v.me.know[o.id] && !gone.includes(o.id)).reduce((s, o) => s + 1 - G[o.id], 0);
  return (0.85 * Math.min(1, (16 - v.round) / 5)) ** n;
}
const team = (v, gone) => TEAM * hope(v, gone);
// 逃出時要帶誰：每帶 1 人多 2 分，留在屋裡的人也變少，人類隊更容易獲勝；但只要有 1 個喪屍同意，自己就出局。從最不可疑的開始，期望的分數變高才帶
const nth = v => Math.max(3, 7 - new Set(v.players.filter(p => p.escaped).map(p => p.escaped)).size) + ([4, 12].includes(v.me.mission) ? 1 : 0); // 下一個逃出的分數，任務 4、12 再多 1 分
function bring(v, ids) {
  const G = guess(v), own = nth(v), to = [];
  let best = own + team(v), risk = 0;
  for (const id of ids.filter(id => !v.me.know[id]).sort((a, b) => G[a] - G[b])) {
    const x = (1 - risk - G[id]) * (own + 2 * (to.length + 1) + team(v, [...to, id])) + (risk + G[id]) * team(v);
    if (x <= best) break;
    best = x; risk += G[id]; to.push(id);
  }
  return to;
}
// 要不要跟著逃：喪屍一定同意（對方出局，自己得 3 分）；人類跟著逃得 3 分，覺得靠自己逃得到更多分才拒絕。by：帶頭的人
function follow(v, by) {
  if (bad(v)) return true; // 快變成喪屍的人，跟著逃是唯一的活路
  const me = v.players.find(p => p.id === v.me.id), left = 16 - v.round, g = exitGoals(v), own = g ? Math.max(...g.exits.map(k => odds(v, me, M.exits[k].cells)).map(x => (x.near ? x.p : 1))) : 1; // 往出口的路上有喪屍，就比較願意跟別人走
  return Math.min(own, v.me.done || (v.me.mission === 5 && v.round >= 6) ? Math.min(0.85, left * 0.25) : Math.min(0.6, left * 0.055)) * (me.poison ? 0.5 : 1) * (nth(v) + team(v)) < 3 + team(v, by ? [by] : []);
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
    case 'invite': return { agree: follow(v, d.by) };
    case 'leave': { const to = bring(v, d.ids); return to.length ? { invite: to } : {}; }
  }
  return {};
}
const see = f => (v, ...x) => f(wise(v), ...x);
module.exports = { decide: see(decide), answer: see(answer), talk: see(talk), hear, asked, reply: see(reply), cry: see(cry), settled: see(settled), calloff: see(calloff), guess: see(guess), squad: see(squad) };
