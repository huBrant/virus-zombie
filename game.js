'use strict';
const M = require('./map');
const { MODES, copies, HOMES, ROLES, CARDS, SETUP, MISSIONS, MAP_SPOTS, RANGE } = require('./data');

// 「誰攻擊誰」改寫成被攻擊的人看的：誰攻擊你
const toYou = (what, t) => what.slice(0, -t.name.length - 1) + '你';
class RuleError extends Error {}
const fail = msg => { throw new RuleError(msg); };
const LAST_ROUND = 15;
const tough = p => (p.king ? 7 : 2); // 喪屍現身時加幾滴血
const isTask = k => CARDS[k][2] === 'task';
// 取消移動：只能退回走路。做了別的事（用牌、能力、拆除、抽牌、攻擊、交易……）之後，之前走的步就不能再退回
const UNDO_STATE = ['traps', 'piles']; // 走路會動到的東西

class Game {
  constructor(players, rng = Math.random, mode = 'crazy') { // mode 見 data.js 的 MODES
    this.rng = rng; this.mode = mode;
    if (!Object.hasOwn(MODES, mode)) fail('沒有這種遊戲模式');
    this.n = players.length;
    const cfg = SETUP[this.n];
    if (!cfg) fail('人數必須是 4～7 人');
    this.nextCard = 1; this.nextLog = 1; this.nextPending = 1;
    this.logs = []; this.undos = []; this.trails = []; this.pending = null; this.over = null;
    this.round = 1; this.turnNo = 0;
    this.traps = new Set(); this.piles = new Map(); this.circles = [];
    this.roped = []; this.ropeCards = []; // roped 被封住的門（最多 2 扇），ropeCards 是同順序的鐵鍊
    this.removedVirus = 0;
    this.asks = {}; this.askNo = 0; this.tried = {}; this.spotted = {}; this.stuck = {}; // stuck 被請離開出口的人：at 哪個出口、n 請了幾次都沒讓開； spotted 誰在第幾個回合被通報過；asks 每個人在聊天中說過自己缺什麼、有什麼；tried 找誰提過交易
    this.caught = {}; // 交易後對方當場用病毒血清抵銷：大家都看得到，給病毒的一定是喪屍。by 誰抵銷的、no 那時說到第幾則
    this.claims = {}; this.checks = {}; this.proof = {}; this.deed = {}; // deed 那次用了什麼（紀錄都看得到）；claims 誰說過誰是人類或喪屍；checks 大家都看到誰查過誰；proof 上次用牌或人類能力的輪數（喪屍不能用牌，那時一定是人類）

    const mk = k => ({ id: this.nextCard++, k });
    const many = (k, n) => Array.from({ length: n }, () => mk(k));
    const cards = [...many('knife', 4), ...many('pistol', 4)], fixed = { sniper: many('sniper', 1), shotgun: many('shotgun', 1) }; // cards 開局會發的牌：刀子、手槍、其他物品和功能卡混在一起
    for (const [k, [, , type]] of Object.entries(CARDS)) {
      if (type === 'tool' || type === 'func') cards.push(...many(k, k === 'antidote' && cfg.antidote || copies(k, this.mode)));
      if (type === 'task') fixed[k] = many(k, copies(k, this.mode));
    }
    this.shuffle(cards);
    const roles = this.shuffle(Object.keys(ROLES));
    const pool = Object.keys(MISSIONS).map(Number).filter(m => m !== 2);
    const missions = this.shuffle([2, ...this.shuffle(pool).slice(0, this.n - 1)]);
    const cellsAt = this.shuffle([...M.starts]);
    this.players = players.map((p, i) => ({
      id: p.id, name: p.name, seat: i, role: roles[i], mission: missions[i], king: missions[i] === 2,
      zombie: missions[i] === 2, revealed: false, out: false, escaped: 0, led: null, guided: 0, lured: 0, // led 被誰帶出去；guided 帶了幾位人類逃出；lured 喪屍受邀時同意，讓幾個人出局
      hp: 7, maxHp: 7, pos: cellsAt[i],
      hand: cards.splice(0, cfg.deal), poison: null, infectedBy: null,
      hUses: ROLES[roles[i]].h[1], zUses: ROLES[roles[i]].z[1],
      now: fx(), next: fx(), skipNext: false, trapped: 0, shieldTurn: -1,
      kills: 0, kingKills: 0, slayer: false, cages: 0, lab: 0, done: false, flipUsed: false, found: [], // found 自己在哪些房間找到指定房間的牌：[代號, 房間]
      moved: false, steps: 0, halt: '', boxed: false, acted: false, extra: 0, // boxed 這回合走進電梯，不能再走出來；steps 這回合走了幾步；halt 不能再走的原因（trap 踩到狗便便、act 走過之後攻擊）；extra 粉絲應援：這回合拿取標誌時多抽幾張
      bites: 0, know: {},
    }));
    this.deck = this.shuffle([...cards, ...many('virus', this.mode === 'crazy' ? cfg.virus : 0)]); // 牌堆只有 1 疊：沒發完的牌加上病毒
    this.markers = this.placeMarkers(fixed);

    // 開頭幾行和狼人殺一樣：本局設定、本局角色（照角色表的順序，不是座位順序）
    this.log(`本局設定：${MODES[mode]}`);
    this.log(`本局角色：${Object.keys(ROLES).filter(k => roles.slice(0, this.n).includes(k)).map(k => ROLES[k].name).join('、')}`);
    this.log('所有玩家確認身分與任務，遊戲開始！');
    // 擲骰最大的人先開始，同點重擲
    let cand = [...this.players];
    while (cand.length > 1) {
      const rolls = cand.map(() => this.d6()), top = Math.max(...rolls);
      this.log(`擲骰決定先後：${cand.map((p, i) => `${p.name} ${rolls[i]}點`).join('、')}`);
      cand = cand.filter((_, i) => rolls[i] === top);
    }
    this.first = cand[0].seat; this.turnIdx = 0;
    this.log(`由 ${cand[0].name} 開始順時針行動`);
    this.startRoundLog();
    this.startTurn();
  }

  // ---------- 工具 ----------
  d6() { return 1 + Math.floor(this.rng() * 6); }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // text 是遊戲紀錄的完整內容；pop 是畫面下方短暫顯示的精簡文字，只能放公開的內容。tip：{ 玩家 id: 文字 } 這些人改看自己的文字，用來告訴他別人對他做了什麼（畫面會特別標出來）；空字串是不顯示（自己另外有通知）
  // up：地圖上頭像上面浮起的字 [玩家, 文字, 顏色]，每個人都看得到，只能放公開的內容。r 紅（受傷、被限制）、o 橘（動作）、b 藍（牌、步數）、g 綠（回復）、w 白（沒效果）
  log(text, kind = '', tip, pop, up) { this.logs.push({ id: this.nextLog++, text, kind, ...(tip && { tip }), ...(pop && { pop }), ...(up && { up: up.map(([p, t, c]) => [p.id, t, c, p.pos]) }) }); }
  // 只告訴 1 個人。畫面下方顯示 extra.pop，沒有就顯示 text；extra.mine 是別人對他做的事
  tell(p, text, extra) { if (extra && extra.peek) extra.peek.round = this.round; this.logs.push({ id: this.nextLog++, text, kind: 'private', to: p.id, ...extra }); }
  get cur() { return this.players[(this.first + this.turnIdx) % this.n]; }
  byId(id) { return this.players.find(p => p.id === id); }
  has(p, k) { return p.hand.find(c => c.k === k); }
  human(p) { return !p.zombie && !p.out; }
  // 手牌是否有作用：喪屍（不管現身了沒）的牌只能持有，都沒有作用
  holds(p, k) { return p.zombie ? undefined : this.has(p, k); }
  dist(a, b) { return M.aimDist(a.pos, b.pos, this.roped); }
  adj(a, b) { return this.dist(a, b) === 1; }
  others(p) { return this.players.filter(o => o !== p && !o.out); }
  within(p, n, f = () => true) { return this.others(p).filter(o => this.dist(p, o) <= n && f(o)).map(o => o.id); }
  occupied(cell) { return this.players.some(p => !p.out && p.pos === cell); }
  take(p, id) {
    const i = p.hand.findIndex(c => c.id === id);
    if (i < 0) fail('你沒有這張牌');
    return p.hand.splice(i, 1)[0];
  }
  drop(cell, cards) { if (cards.length) this.piles.set(cell, [...(this.piles.get(cell) || []), ...cards]); }
  // 只知道對方是喪屍，不知道是不是喪屍王（和實體的紅藍查驗牌一樣）；看到任務牌（seen）或他已經現身，才知道是喪屍王
  learn(a, b, seen) { if (b.zombie && a !== b) a.know[b.id] = b.king && (seen || b.revealed) ? 'king' : (a.know[b.id] || 'zombie'); }
  ask(p, kind, data, def, cb) { this.pending = { id: this.nextPending++, pid: p.id, kind, data, def, cb }; }

  // 標誌的內容：指定房間的牌（HOMES）是那張牌本身，其他是 'card'（從牌堆抽 1 張）
  placeMarkers(fixed) {
    const free = this.shuffle([...M.spots]), out = new Map();
    for (const { cards, rooms } of HOMES) {
      const at = this.shuffle([...rooms]);
      // 同一種的 2 張一定在不同房間
      cards.forEach((k, i) => fixed[k].forEach((c, j) => { const r = at[(i + j) % at.length]; out.set(free.splice(free.findIndex(x => M.cells[x].room === r), 1)[0], c); }));
    }
    for (const c of free) out.set(c, 'card');
    return out;
  }

  // ---------- 回合 ----------
  startRoundLog() {
    this.log(`第 ${this.round} 輪開始${{ 3: `：喪屍王可以撕咬了${this.mode === 'crazy' ? '，情報交流也能使用了' : ''}`, 5: '：出口開啟，可以逃出了', [LAST_ROUND]: '：最後一輪，結束時實驗室自爆' }[this.round] || ''}`, 'round');
  }
  startTurn() {
    const p = this.cur;
    this.turnNo++; this.undos = [];
    this.trails = [...this.trails.slice(-1), { id: p.id, ev: [] }]; // 這回合和上一回合的公開動作，給畫面畫路線
    p.now = p.next; p.next = fx();
    p.moved = p.acted = p.boxed = false; p.halt = ''; p.steps = p.bites = p.extra = 0;
    this.log(`輪到 ${p.name}`, 'turn');
    if (p.skipNext) {
      p.skipNext = false;
      this.log(`${p.name} 被困住，跳過這個回合`);
      this.releaseCircles(p);
      return this.nextTurn();
    }
  }
  // 任務 10 打死 1 隻喪屍、任務 11 用捕獸夾困住喪屍 1 次，或是現身的喪屍都出局，算是做到了
  shownDead() { const z = this.players.filter(o => o.revealed); return z.length > 0 && z.every(o => o.out); } // 至少要 1 隻；打死的喪屍一定現身，還沒現身的不算
  hunted(p) { return this.human(p) && [10, 11].includes(p.mission) && ((p.mission === 10 ? p.slayer : p.cages >= 1) || this.shownDead()); }
  labReady(p) { return p.mission === 12 && this.human(p) && !!this.has(p, 'antidote') && M.cells[p.pos].room === '實驗室'; }
  // 任務要求都做到了沒有，不看輪數和出口。東西被抽走或交易掉，就又變成沒完成
  goal(p) {
    if (!this.human(p)) return false;
    const m = MISSIONS[p.mission], kinds = f => new Set(p.hand.map(c => c.k).filter(f)).size;
    switch (p.mission) {
      case 4: return kinds(k => MAP_SPOTS[k]) >= 2;
      case 5: return this.round >= MISSIONS[5].from;
      case 9: return kinds(isTask) >= 3;
      case 10: case 11: return this.hunted(p);
      case 12: return p.lab >= m.stay;
    }
    return !!m.need && m.need.every(k => this.has(p, k));
  }
  // 每次動作之後：離開實驗室或失去病毒血清，停留的回合就重新算；剛做到任務的人會收到通知
  checkTasks() {
    for (const p of this.players) {
      if (p.escaped) continue;
      if (p.lab && !this.labReady(p)) p.lab = 0;
      const was = p.done; p.done = this.goal(p);
      if (p.done && !was && !this.over) this.tell(p, '你完成任務了');
    }
  }
  releaseCircles(p) {
    for (const c of this.circles.filter(c => c.victim === p.id)) this.drop(c.cell, [c.card]);
    this.circles = this.circles.filter(c => c.victim !== p.id);
  }
  nextTurn() {
    if (this.over) return;
    do {
      this.turnIdx++;
      if (this.turnIdx >= this.n) {
        this.turnIdx = 0;
        if (this.round >= LAST_ROUND) return this.finish('zombie', `第 ${LAST_ROUND} 輪結束，實驗室自爆，還有人類沒逃出`);
        this.round++;
        this.startRoundLog();
      }
    } while (this.cur.out);
    this.startTurn();
  }
  // 被請離開出口的人，這回合走得開卻還站在上面：記 1 次。第 5 輪前不算（在等出口開啟），被困住、暈眩、封殺也不算；走開就一筆勾銷
  settle(p) {
    const s = this.stuck[p.id];
    if (!s) return;
    if (p.out || !M.onExit(p.pos, s.at)) { delete this.stuck[p.id]; return; }
    const free = !p.now.lock && this.moveMax(p) > 0 && [...M.reach(p.pos, this.moveMax(p), { roped: this.roped, stop: this.traps, boxed: p.boxed })].some(([c]) => c !== p.pos && !this.occupied(c));
    if (s.asked && this.round >= 5 && free) s.n++;
    s.asked = false;
  }
  endTurn(p) {
    this.settle(p);
    if (p.poison && !p.out) {
      const n = p.poison.toxic ? 3 : 2;
      p.hp -= n;
      this.log(`${p.name} 感染中，扣 ${n} 滴血${p.hp > 0 ? '，存活' : ''}`, 'hit', null, '', [[p, `-${n}🩸`, 'r']]);
      if (p.hp <= 0) {
        if (p.zombie) { this.log(`${p.name} 的血量歸零`); p.hp = 0; this.reveal(p, true); }
        else this.turnByBite(p, this.byId(p.poison.by), '感染，血扣到 0');
      }
    }
    if (this.labReady(p)) { // 任務 12：在實驗室結束自己的回合才算停留 1 回合，連續 5 回合就逃出
      p.lab++;
      if (p.lab >= MISSIONS[12].stay && this.round >= 5 && !p.now.lock) {
        const ids = this.guests(p);
        return ids.length ? this.ask(p, 'leave', { ids }, {}, r => (r.invite === undefined ? this.escape(p) : this.invite(p, r.invite))) : this.escape(p);
      }
      this.tell(p, `你帶著病毒血清在實驗室停留了 ${p.lab} 回合`, { pop: `已在實驗室停留 ${p.lab} 回合` });
    }
    this.nextTurn();
  }

  // ---------- 狀態變化 ----------
  reveal(p, forced7 = false) {
    if (p.revealed) return;
    p.revealed = true; p.poison = null; p.extra = 0; p.now.bonus = p.next.bonus = 0;
    if (forced7) p.hp = 7;
    const up = tough(p); p.hp += up; p.maxHp = 7 + up; // 喪屍王 14 滴，其他喪屍 9 滴
    this.log(`${p.name} 現身了！${p.king ? '他就是喪屍王' : '他是喪屍'}，血量 ${forced7 ? `${p.hp} 滴` : `+${up}`}`, 'zombie', null, `${p.name} 現身，是${p.king ? '喪屍王' : '喪屍'}，血量 ${forced7 ? `${p.hp} 滴` : `+${up}`}`, forced7 && !p.king ? null : [[p, '現身', 'r'], [p, `+${up}🩸`, 'g']]);
    const gone = p.hand.filter(c => isTask(c.k)), virus = p.hand.filter(c => c.k === 'virus');
    p.hand = p.hand.filter(c => !gone.includes(c) && !virus.includes(c));
    if (gone.length) { this.drop(p.pos, gone); this.log(`${p.name} 腳下掉落 ${gone.length} 張任務物品`); }
    this.discardVirus(virus.length);
  }
  discardVirus(n) { if (n) { this.removedVirus += n; this.log(`${n} 張病毒牌公開移到地圖旁邊，不再使用`); } }
  turnByBite(t, by, how) {
    t.zombie = true; t.infectedBy = { by: by.id, how: 'bite' };
    this.log(`${t.name} ${how}，變成喪屍了！`, 'zombie', { [t.id]: how === '被撕咬' ? `${by.name} 撕咬你，你變成喪屍了` : `你${how}，變成喪屍了` }, `${t.name} 變成喪屍`, [...(how === '被撕咬' ? [[by, '撕咬', 'r']] : []), [t, '變成喪屍', 'r']]);
    this.reveal(t, true);
    this.checkEnd();
  }
  infect(t, by) {
    t.zombie = true; t.infectedBy = { by: by ? by.id : null, how: 'infect' };
    if (by) { this.learn(t, by); this.learn(by, t); }
    this.tell(t, by ? `你被 ${by.name} 轉化，現在是未現身的喪屍。原本的任務作廢，手牌不能用，但還能交易` : '竟然是病毒！你現在是未現身的喪屍。原本的任務作廢，手牌不能用，但還能交易', { alert: 1 });
    this.checkEnd();
  }
  // 拿到病毒牌。useAntidote 已由玩家決定
  gainVirus(p, card, from, useAntidote) {
    const anti = this.has(p, 'antidote');
    if (from && anti && useAntidote && this.human(p)) this.checked(p, from);
    if (anti && useAntidote) this.prove(p, true, '病毒血清');
    if (from && from.zombie) this.learn(p, from);
    if (this.human(p) && useAntidote && anti) {
      this.take(p, anti.id);
      this.log(`${p.name} 公開打出病毒血清，抵銷了病毒`, 'use', null, `${p.name} 用病毒血清抵銷病毒`, [[p, '使用', 'o'], [p, '抵銷病毒', 'g']]);
      if (from) this.caught[from.id] = { by: p.id, no: this.askNo };
      return this.discardVirus(1);
    }
    card.got = this.round; p.hand.push(card);
    if (this.human(p)) this.infect(p, from);
    else if (from) this.learn(from, p);
  }
  kill(p, told = false) { // told：扣血那一行已經寫了出局，紀錄不再多 1 行，飛字照樣有
    p.out = true; p.poison = null;
    const virus = p.hand.filter(c => c.k === 'virus'), items = p.hand.filter(c => c.k !== 'virus');
    p.hand = [];
    if (told) (this.logs.filter(l => !l.to).pop().up ||= []).push([p.id, '出局', 'r', p.pos]);
    else this.log(`${p.name} 出局`, 'dead', null, '', [[p, '出局', 'r']]);
    if (items.length) { this.drop(p.pos, items); this.log(`${p.name} 的 ${items.length} 張牌留在原地`); }
    this.discardVirus(virus.length);
    this.releaseCircles(p);
  }
  // 屋裡沒有人類了：喪屍族獲勝。還有活著的人類，而且喪屍（包含還沒現身的）全部出局：人類隊獲勝
  checkEnd() {
    if (this.over) return;
    const z = this.players.filter(p => p.zombie);
    if (this.players.some(p => this.human(p))) { if (z.length && z.every(p => p.out)) this.finish('human', '喪屍全部出局'); return; }
    this.finish('zombie', this.players.some(p => p.escaped) ? '留在屋裡的人類都沒能逃出' : '屋裡已經沒有人類了');
  }
  // 帶人逃出：距離 4 以內、還沒現身的人都能邀請；被封殺的人不能逃出，所以不能邀請
  guests(p) { return this.within(p, 4, o => !o.revealed && !o.next.lock); }
  // 被邀請的人同時決定（left 還沒回答的人），全部回答後才公布。有喪屍同意，邀請的人就出局，其他同意的人類留在原地；沒有人同意就自己逃出
  invite(p, to) {
    const can = this.guests(p);
    if (!Array.isArray(to) || !to.length || new Set(to).size !== to.length || !to.every(id => can.includes(id))) fail('不能邀請這些人');
    const who = to.map(id => this.byId(id)), yes = [];
    this.log(`${p.name} 邀請 ${who.map(o => o.name).join('、')} 一起逃出`, '', null, `${p.name} 邀請 ${who.length} 人逃出`, [[p, '邀請逃出', 'o']]);
    this.pending = { id: this.nextPending++, kind: 'invite', pid: to[0], left: [...to], yes, data: { from: p.name, by: p.id, all: to }, def: {}, cb: () => this.together(p, who, yes) };
  }
  together(p, who, said) {
    const yes = who.filter(o => said.includes(o.id)), no = who.filter(o => !yes.includes(o)), bad = yes.filter(o => o.zombie), names = a => a.map(o => o.name).join('、');
    this.log([yes.length && `${names(yes)} 同意`, no.length && `${names(no)} 拒絕`].filter(Boolean).join('，'), '', null, '', who.map(o => [o, yes.includes(o) ? '同意邀請' : '拒絕邀請', 'o']));
    if (!bad.length) return this.escape(p, yes);
    this.log(`${names(bad)} 是喪屍，${p.name} 逃出失敗`, 'zombie', null, `${names(bad)} 是喪屍，${p.name} 出局`);
    for (const o of bad) { o.lured++; this.reveal(o); }
    this.kill(p);
    this.checkEnd(); this.nextTurn();
  }
  // 逃出：手牌全部留在原地，離開遊戲；屋裡還有人類就換下一位，全部逃出人類隊才獲勝。escaped 是第幾個逃出的，被帶出去的人（led）不算名次
  escape(p, guests = []) {
    const cards = p.hand;
    this.log(`${p.name} 完成任務「${MISSIONS[p.mission].name}」，逃出屋子！`, 'good', null, guests.length ? `${p.name} 帶 ${guests.length} 人逃出` : `${p.name} 逃出屋子`, [[p, '逃出', 'o']]);
    p.out = p.done = true; p.escaped = 1 + this.players.filter(o => o.escaped && !o.led).length; p.poison = null; p.hand = []; p.guided = guests.length;
    if (cards.length) { this.drop(p.pos, cards); this.log(`${p.name} 的 ${cards.length} 張牌留在原地`); }
    for (const o of guests) {
      const left = o.hand;
      o.out = true; o.escaped = p.escaped; o.led = p.id; o.poison = null; o.hand = [];
      this.log(`${o.name} 跟著 ${p.name} 逃出屋子！`, 'good', null, '', [[o, '逃出', 'o']]);
      if (left.length) { this.drop(o.pos, left); this.log(`${o.name} 的 ${left.length} 張牌留在原地`); }
    }
    if (this.players.some(o => this.human(o))) return this.nextTurn();
    this.finish('human', '活著的人類全部逃出');
  }
  finish(winner, reason) {
    if (this.over) return;
    this.pending = null;
    const rows = this.players.map(p => {
      const items = [];
      const add = (t, n) => { if (n) items.push([t, n]); };
      if (p.zombie) {
        const v = this.players.filter(o => o.infectedBy && o.infectedBy.by === p.id);
        const b = v.filter(o => o.infectedBy.how === 'bite').length, i = v.length - b;
        add(`撕咬成喪屍 ${b} 人`, b * 3); add(`轉化 ${i} 人`, i * 2); add(`騙 ${p.lured} 人邀請逃出`, p.lured * 3);
        if (winner === 'zombie') add('喪屍族獲勝', p.king ? 2 : 4); // 出局的喪屍也有
      } else { // 出局的人類也留著打死喪屍的分數
        if (p.led) add('受邀逃出', 3);
        else if (p.escaped) add(`第 ${p.escaped} 個逃出`, Math.max(3, 8 - p.escaped)); // 7、6、5、4、3，之後都是 3
        if (p.escaped && !p.led) add(`任務 ${p.mission} 逃出`, [4, 12].includes(p.mission) ? 1 : 0); // 比較難的任務多 1 分
        add(`帶 ${p.guided} 人逃出`, p.guided * 2);
        add(`打死喪屍 ${p.kills} 隻`, p.kills * 2); add('打死喪屍王', p.kingKills * 4);
      }
      if (winner === 'human' && !p.zombie) add('人類隊獲勝', 2); // 受邀逃出和出局的人類也有
      return { id: p.id, items, score: items.reduce((s, x) => s + x[1], 0), titles: [] };
    });
    const lead = this.players.find(p => p.escaped === 1 && !p.led); if (lead) rows[lead.seat].titles.push('逃脫王');
    if (winner === 'zombie') {
      const king = this.players.find(p => p.king);
      const rivals = this.players.filter(p => p.zombie && !p.king && rows[p.seat].score > rows[king.seat].score);
      const top = Math.max(...rivals.map(p => rows[p.seat].score));
      for (const p of rivals.length ? rivals.filter(p => rows[p.seat].score === top) : [king]) rows[p.seat].titles.push('最強喪屍');
    }
    const max = Math.max(...rows.map(r => r.score));
    for (const r of rows) r.rank = 1 + rows.filter(o => o.score > r.score).length;
    for (const r of rows) if (r.score === max) r.titles.unshift('第 1 名');
    this.over = { winner, reason, rows };
    this.log(`遊戲結束：${winner === 'human' ? '人類隊' : '喪屍族'}獲勝。${reason}`, 'round');
  }

  // ---------- 移動 ----------
  moveMax(p) {
    const e = p.now;
    if (e.stun) return 0;
    let n;
    if (e.web) n = 2;
    else {
      n = p.revealed ? 5 : 6;
      if (e.dash) n += e.dash;
      if (!p.zombie) n += e.bonus; // 能量飲料對喪屍無效，變成喪屍前喝的也一樣
      if (this.holds(p, 'shoes')) n += 2;
      if (p.revealed && p.role === 'messenger') n += 2;
    }
    n -= e.slow;
    if (e.curse) n = Math.min(n, 3);
    return Math.max(0, n);
  }
  enter(p, cell, ownTurn) {
    p.pos = cell;
    if (this.traps.delete(cell)) {
      this.log(`${p.name} 踩到狗便便！`, 'use', !ownTurn && { [p.id]: '你踩到狗便便，下一回合不能移動' });
      if (ownTurn) p.halt = 'trap'; else p.next.stun = true;
    }
  }

  // ---------- 合法行動 ----------
  legal(p) {
    if (this.over || this.pending || p !== this.cur || p.out) return null;
    const L = { moves: [], takes: [], piles: [], weapons: {}, bite: [], trade: [], cards: {}, unrope: false, flip: p.zombie && !p.revealed, kingFlip: [], ability: null, mission: null, invite: [], byExit: false, max: p.halt ? 0 : Math.max(0, this.moveMax(p) - p.steps), used: p.steps, halt: p.halt, boxed: p.boxed, extra: p.extra, dist: {} }; // max 還能走幾步；dist 走到各格要幾步
    const act = !p.acted, hid = !p.revealed;
    if (L.max) {
      for (const [c, o] of M.reach(p.pos, L.max, { roped: this.roped, stop: this.traps, boxed: p.boxed }))
        if (c !== p.pos && !this.occupied(c)) { L.moves.push(c); L.dist[c] = o.d; }
    }
    const here = [p.pos, ...M.neighbors(p.pos, this.roped)];
    if (act && hid) {
      // 牌堆抽完、指定房間的牌也都被找到（紀錄都看得到），剩下的標誌一定是空的，不用浪費行動
      L.bare = !this.deck.length && ![...this.markers.values()].some(k => k.k);
      L.takes = L.bare ? [] : here.filter(c => this.markers.has(c));
      L.piles = here.filter(c => this.piles.has(c));
    }
    if (act && hid) {
      if (!p.zombie) for (const c of p.hand) if (RANGE[c.k]) { const t = this.within(p, RANGE[c.k]); if (t.length) L.weapons[c.id] = t; }
      // 提出的人至少要放 1 張，手上只有還不能傳的病毒時不能交易
      if (p.hand.some(c => this.canGive(c)) && !p.now.lock) L.trade = this.within(p, p.role === 'merchant' && !p.zombie ? 3 : 1, o => !o.revealed && !o.next.lock); // 被封殺的人，到他下一回合結束前別人也不能找他交易
      if (p.king && this.round >= 5 && !p.flipUsed) L.kingFlip = this.within(p, 2, o => !o.revealed);
      L.mission = this.missionReady(p); if (L.mission) L.invite = this.guests(p); else L.byExit = M.neighbors(p.pos, this.roped).some(c => this.missionReady(p, c)); // 就在出口旁邊，再走 1 步就能逃出
    }
    if (p.zombie && (act || p.bites > 0) && !(p.king && this.round < 3))
      L.bite = this.within(p, p.revealed && p.role === 'hunter' ? 2 : 1, o => !o.revealed);
    if (act) { const near = this.roped.filter(d => M.doors[d].edges.some(e => e.includes(p.pos))); if (near.length) L.unrope = near; }
    for (const c of p.hand) { const u = this.cardUse(p, c.k); if (u) L.cards[c.id] = u; }
    L.ability = this.abilityUse(p, L);
    return L;
  }
  cardUse(p, k) {
    if (p.zombie) return null; // 喪屍的牌只能持有
    const T = a => (a.length ? { players: a } : null);
    switch (k) {
      case 'energy': return { self: 1 };
      case 'medkit': return p.hp < p.maxHp ? { self: 1 } : null;
      case 'antidote': return p.poison ? { self: 1 } : null;
      case 'viewer': return T(this.within(p, 4));
      case 'inspect': return this.round >= 3 ? T(this.within(p, 1)) : null;
      case 'web': return T(this.within(p, 4));
      case 'needle': return T(this.within(p, 3));
      case 'steal': return T(this.within(p, 1, o => o.hand.length > 0));
      case 'circle': return T(this.within(p, 1, o => o.revealed && !o.skipNext && o.trapped < 2)); // 同一隻整場最多被困 2 次
      case 'scroll': { const c = M.lifts.flat().filter(c => !this.occupied(c)); return c.length ? { cells: c } : null; }
      case 'trap': {
        const c = M.neighbors(p.pos, this.roped).filter(c => !this.occupied(c) && !M.stairTo.has(c) && !M.isLift(c) && !this.traps.has(c));
        return c.length ? { cells: c } : null;
      }
      case 'chain': {
        const d = M.doors.filter(d => !this.roped.includes(d.id) && d.edges.some(e => e.includes(p.pos))).map(d => d.id);
        return this.roped.length < 2 && d.length ? { doors: d } : null;
      }
    }
    return null;
  }
  abilityUse(p, L) {
    const T = a => (a.length ? { players: a } : null);
    if (this.human(p) && p.hUses > 0) switch (p.role) {
      case 'doctor': return T([p, ...this.others(p).filter(o => this.adj(p, o))].filter(o => o.hp < o.maxHp).map(o => o.id));
      case 'messenger': return p.halt ? null : { self: 1 };
      case 'locksmith': return p.extra || !L.takes.length ? null : { self: 1 }; // 旁邊有標誌可以拿時才能用，不會白白浪費
      case 'hunter': return p.now.aim || !Object.keys(L.weapons).length ? null : { self: 1 }; // 打得到人時才能用
      case 'detective': return T(this.within(p, 4));
      case 'priest': return T(this.within(p, 1, o => o.revealed && !o.trapped));
      case 'mage': return p.poison && this.has(p, 'medkit') ? { self: 1 } : null;
      case 'alchemist': return T(this.within(p, 3, o => !o.next.stun));
    }
    if (p.revealed && p.zUses > 0) switch (p.role) {
      case 'priest': return T(this.within(p, 3));
      case 'merchant': return T(this.within(p, 3, o => !o.revealed));
      case 'locksmith': return T(this.within(p, 3, o => this.dist(p, o) >= 2 && M.lineDist(p.pos, o.pos, this.roped) <= 3 && !this.occupied(this.pullPath(p, o).pop())));
    }
    return null;
  }
  // 誘惑：從對方到自己旁邊，沿直線經過的格子
  pullPath(p, t) {
    const path = [];
    for (let c = t.pos, d = this.dist(p, t); d > 1; d--) path.push(c = M.neighbors(c, this.roped).find(x => M.lineDist(p.pos, x, this.roped) === d - 1));
    return path;
  }
  missionReady(p, pos = p.pos) {
    if (!this.human(p) || this.round < 5) return null;
    const on = k => M.onExit(pos, k), has = k => !!this.has(p, k), m = MISSIONS[p.mission];
    const maps = Object.keys(MAP_SPOTS).filter(has);
    const E = p.now.lock ? null : { label: '完成任務，逃出屋子', escape: 1 }; // 被「封殺」的回合不能逃出
    switch (p.mission) {
      case 4: {
        for (const k of ['sewer', 'attic', 'cellar']) if (on(k) && maps.filter(x => MAP_SPOTS[x].includes(k)).length === 2) return E;
        return null;
      }
      case 5: return on('gate') && this.goal(p) ? E : null;
      case 9: return on('duct') && this.goal(p) ? E : null;
      case 10: case 11: return this.hunted(p) && on('gate') ? E : null;
    }
    return m.need && this.goal(p) && m.exits.some(on) ? E : null;
  }

  // ---------- 玩家指令 ----------
  act(pid, a) {
    const p = this.byId(pid);
    if (this.over) fail('遊戲已經結束');
    if (!p || p !== this.cur) fail('還沒輪到你');
    if (this.pending) fail('正在等待回應');
    if (!a || typeof a !== 'object') fail('無效的指令');
    if (a.type === 'undo') return this.undo(p);
    const snap = a.type === 'move' && this.snapshot(), turn = this.turnNo;
    const trail = this.trails[this.trails.length - 1], from = p.pos, t = a.target !== undefined && this.byId(a.target), tp = t && t !== p ? t.pos : null;
    const path = a.type === 'move' && M.way(from, a.cell, this.moveMax(p), { roped: this.roped, stop: this.traps, boxed: p.boxed });
    this.run(p, a);
    this.checkTasks();
    if (p.pos !== from) trail.ev.push({ k: 'move', a: from, b: p.pos, ...(path && { path }) }); // 搭電梯沒有 path
    else if (tp !== null) trail.ev.push({ k: 'to', a: from, b: tp });
    else if (Number.isInteger(a.cell)) trail.ev.push({ k: 'at', b: a.cell });
    if (snap && turn === this.turnNo && !this.pending && !this.over) this.undos.push(snap); else this.undos = [];
  }
  snapshot() {
    const copy = v => (v instanceof Map ? new Map([...v].map(([k, x]) => [k, copy(x)])) : v instanceof Set ? new Set(v) : Array.isArray(v) ? [...v] : v && typeof v === 'object' ? { ...v } : v); // 只複製會變動的那一層，牌本身不會變
    return { log: this.nextLog, trail: this.trails[this.trails.length - 1].ev.length, data: {
      players: this.players.map(p => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, copy(v)]))), ...Object.fromEntries(UNDO_STATE.map(k => [k, copy(this[k])])) } };
  }
  undo(p) {
    const u = this.undos.pop() || fail('沒有可以取消的移動');
    this.players.forEach((x, i) => Object.assign(x, u.data.players[i]));
    for (const k of UNDO_STATE) this[k] = u.data[k];
    this.trails[this.trails.length - 1].ev.length = u.trail;
    this.logs = this.logs.filter(l => l.id < u.log);
    this.log(`${p.name} 取消了移動`);
  }
  run(p, a) {
    const L = this.legal(p);
    const inside = (list, x, msg) => (list && list.includes(x)) || fail(msg);
    const target = () => this.byId(a.target);
    const spend = () => { p.acted = true; p.bites = 0; };
    // 攻擊、撕咬、同類轉化：可以在移動前或移動後做，但走過之後做了就不能再走
    const stay = () => { if (p.moved && !p.halt) p.halt = 'act'; };
    switch (a.type) {
      case 'end': this.endTurn(p); return;
      case 'move': {
        inside(L.moves, a.cell, '走不到那一格');
        const base = p.revealed && p.role === 'messenger' && !p.now.web && !p.now.curse ? this.moveMax(p) - 2 : Infinity, run = p.steps <= base; // 狂奔：這回合第 1 次走超過沒有加成時的步數才寫
        p.moved = true; p.steps += L.dist[a.cell]; if (p.acted) p.bites = 0;
        const from = M.cells[p.pos], to = M.cells[a.cell]; if (M.isLift(a.cell) && !(M.isLift(p.pos) && from.f === to.f)) p.boxed = true;
        this.log(from.room === to.room ? `${p.name} 在${to.room}移動` : `${p.name} 從${from.room}走到${to.room}`);
        if (run && p.steps > base) this.power(p, '這回合移動 +2');
        this.enter(p, a.cell, true);
        return;
      }
      case 'take': {
        inside(L.takes, a.cell, '拿不到那個標誌');
        const kind = this.markers.get(a.cell);
        const n = 1 + p.extra;
        this.markers.delete(a.cell); spend(); p.extra = 0; if (kind.k) p.found.push([kind.k, M.cells[a.cell].room]);
        return this.draw(p, kind, n);
      }
      case 'pickup': {
        inside(L.piles, a.cell, '撿不到那裡的牌');
        const cards = this.piles.get(a.cell);
        this.piles.delete(a.cell); spend(); p.hand.push(...cards);
        this.log(`${p.name} 撿起 ${cards.length} 張掉落的牌`, '', { [p.id]: '' }, `${p.name} 撿取地上的 ${cards.length} 張物品/功能卡`, [[p, '撿取', 'o'], [p, `+${cards.length}🃏`, 'b']]);
        this.tell(p, `你撿到：${cards.map(c => CARDS[c.k][0]).join('、')}`, { pop: `撿到${cards.map(c => CARDS[c.k][0]).join('、')}` });
        return;
      }
      case 'attack': {
        inside(L.weapons[a.card], a.target, '這個目標不在攻擊距離內');
        spend(); stay(); this.prove(p, true, this.cardName(p, a.card));
        return this.shoot(p, target(), p.hand.find(c => c.id === a.card));
      }
      case 'bite': {
        inside(L.bite, a.target, '不能撕咬這個人');
        if (p.acted) p.bites--; else { p.acted = true; p.bites = p.king && this.round >= 5 ? 1 : 0; }
        stay(); this.reveal(p);
        return this.bite(p, target());
      }
      case 'trade': {
        inside(L.trade, a.target, '不能和這個人交易');
        spend();
        return this.trade(p, target());
      }
      case 'mission': {
        if (!L.mission) fail('現在還不能逃出');
        if (a.invite !== undefined && (!Array.isArray(a.invite) || !a.invite.length || new Set(a.invite).size !== a.invite.length || !a.invite.every(id => L.invite.includes(id)))) fail('不能邀請這些人');
        spend();
        return a.invite === undefined ? this.escape(p) : this.invite(p, a.invite);
      }
      case 'unrope': {
        if (!L.unrope) fail('這裡沒有可以拆除的鐵鍊');
        const door = a.door ?? L.unrope[0]; inside(L.unrope, door, '這扇門不能拆');
        spend();
        const i = this.roped.indexOf(door), name = M.doors[door].name, [card] = this.ropeCards.splice(i, 1); this.roped.splice(i, 1);
        if (p.revealed) this.drop(p.pos, [card]); else p.hand.push(card);
        this.log(p.revealed ? `${p.name} 破開${name}，鐵鍊掉在他腳下` : `${p.name} 拆除了${name}的鐵鍊並收走`);
        return;
      }
      case 'reveal': if (!L.flip) fail('不能現身'); this.reveal(p); return;
      case 'kingFlip': {
        inside(L.kingFlip, a.target, '不在轉化距離內');
        spend(); stay(); p.flipUsed = true;
        const t = target();
        this.log(`${p.name} 翻開「喪屍之王」任務牌，轉化 ${t.name}！`, 'zombie', null, `${p.name} 轉化 ${t.name}`, [[p, '轉化', 'r'], [t, '被轉化', 'r']]);
        this.reveal(p);
        if (t.zombie) this.reveal(t);
        else { t.zombie = true; t.infectedBy = { by: p.id, how: 'infect' }; this.reveal(t, true); this.checkEnd(); }
        return;
      }
      case 'use': this.prove(p, L.cards[a.card], this.cardName(p, a.card)); return this.useCard(p, a, L.cards[a.card] || fail('現在不能用這張牌'));
      case 'ability': this.prove(p, L.ability, `「${ROLES[p.role].h[0]}」能力`); return this.useAbility(p, a, L.ability || fail('現在不能用能力'));
      default: fail('無效的指令');
    }
  }
  // 拿取標誌：指定房間的牌直接拿到那張；狙擊槍、散彈槍也只說是任務物品，不讓別人知道。其他從牌堆抽；牌堆抽完後，剩下的標誌是空的
  draw(p, kind, n) {
    if (kind.k) {
      this.log(`${p.name} 拿取標誌，找到 1 張任務物品`, 'found', { [p.id]: '' }, `${p.name} 拿取 1 張任務物品`, [[p, '拿取', 'o'], [p, '+1🃏', 'b']]);
      this.drawn(p, kind); n--;
      if (!n || !this.deck.length) return;
    } else if (!this.deck.length) { this.log(`${p.name} 拿取標誌，裡面沒有牌`, '', null, `${p.name} 沒拿到牌`, [[p, '拿取', 'o'], [p, '沒有牌', 'w']]); return; }
    // 一起抽到的牌先收進手裡，最後才處理病毒，同時抽到的病毒血清也能用
    const all = this.deck.splice(-n).reverse(), what = `${all.length} 張物品/功能卡`; // 大家只知道張數，不說是哪一種
    this.log(`${p.name} 拿取標誌，抽了 ${what}`, '', { [p.id]: '' }, `${p.name} 拿取 ${what}`, [[p, '拿取', 'o'], [p, `+${all.length}🃏`, 'b']]);
    const virus = all.filter(c => c.k === 'virus');
    for (const c of all) if (c.k !== 'virus') this.drawn(p, c);
    const next = () => { if (virus.length && !this.over) this.drawn(p, virus.shift(), next); };
    next();
  }
  drawn(p, c, done = () => {}) {
    if (c.k !== 'virus') { p.hand.push(c); this.tell(p, `你拿到「${CARDS[c.k][0]}」`, { pop: `拿到${CARDS[c.k][0]}` }); return; }
    if (this.human(p) && this.has(p, 'antidote'))
      return this.ask(p, 'antidote', { why: '你抽到了病毒' }, { use: true }, r => { this.gainVirus(p, c, null, !!r.use); done(); });
    if (p.zombie) this.tell(p, '你拿到「病毒」，隔 1 輪後可以交易給別人', { pop: '拿到病毒' });
    this.gainVirus(p, c, null, false); done();
  }

  // ---------- 攻擊 ----------
  shoot(p, t, w) {
    p.now.shot = true; // 這回合攻擊過了
    const d = this.dist(p, t);
    // 瞄準：一定命中、傷害 +2；只有手槍還要擲骰，用來算傷害
    const what = `${p.name} 用${CARDS[w.k][0]}攻擊 ${t.name}`; // 精簡文字等結果出來才顯示：對方扣幾滴血、失敗或被擋下
    const aim = p.now.aim, plus = aim ? 2 : 0; p.now.aim = false;
    const hit = roll => {
      const base = { knife: 4, hammer: 2, pistol: roll, shotgun: 8 - d, sniper: 7 }[w.k] + plus;
      this.defend(t, what, { by: p.name, text: `${CARDS[w.k][0]}：基本傷害 ${base}` }, false, def => {
        if (def === 'shield') return;
        let dmg = base;
        if (this.holds(t, 'vest')) dmg = Math.max(0, dmg - 2);
        if (t.revealed && t.role === 'guard' && dmg > 1) { dmg--; this.power(t, '武器傷害 −1'); }
        this.weaponDamage(p, t, dmg, what);
      });
    };
    const roll = aim && w.k !== 'pistol' ? 0 : this.d6(), miss = !aim && roll <= (w.k === 'sniper' ? 2 : 1);
    this.log(`${what}${roll ? `，擲出 ${roll}點` : ''}${miss ? '，失敗' : '，命中'}`, 'hit', miss && { [t.id]: `${toYou(what, t)}，沒打中` }, miss ? `${what}，失敗` : '', miss && [[p, '攻擊', 'r'], [t, '沒打中', 'w']]);
    if (!miss) hit(roll);
  }
  weaponDamage(p, t, dmg, what) {
    t.hp -= dmg;
    const dead = t.hp + (t.zombie && !t.revealed ? tough(t) : 0) <= 0; // 還沒現身的喪屍現身時會加血，可能還活著
    this.log(`${t.name} 扣 ${dmg} 滴血，${dead ? '出局' : '存活'}`, dead ? 'dead' : 'hit', { [t.id]: `${toYou(what, t)}，你扣 ${dmg} 滴血${dead ? '，出局了' : ''}` }, `${what}，對方扣 ${dmg} 滴血`, [[p, '攻擊', 'r'], [t, `-${dmg}🩸`, 'r']]);
    if (t.hp > 0) return;
    if (t.zombie && !t.revealed) { this.reveal(t); if (t.hp > 0) return; }
    t.hp = 0;
    if (t.zombie) {
      this.reveal(t); this.kill(t, true);
      if (t.king) p.kingKills++; else p.kills++;
      p.slayer = true;
      return this.checkEnd();
    }
    this.log(`${t.name} 是人類！攻擊者也要一起出局`, 'dead');
    this.kill(t, true); this.kill(p);
    this.checkEnd();
    if (!this.over) this.nextTurn();
  }
  // 被攻擊者決定是否防禦。沒有防禦手段也會詢問，避免洩漏手牌
  // what：精簡文字的前半句（誰攻擊誰）；bite：被撕咬才能用武術家的格擋
  defend(t, what, info, bite, cb) {
    if (t.shieldTurn === this.turnNo) { this.log(`${t.name} 的「毫髮無傷」擋下了傷害`, '', { [t.id]: `${toYou(what, t)}，被你擋下` }, `${what}，被擋下`, [[this.cur, bite ? '撕咬' : '攻擊', 'r'], [t, '擋下', 'g']]); return cb('shield'); }
    if (t.revealed) return cb('');
    const block = bite && t.role === 'guard' && this.human(t) && t.hUses > 0;
    if (!block && !copies('shield', this.mode)) return cb(''); // 一般模式沒有毫髮無傷，擋不了就不用問
    this.ask(t, 'defend', { ...info, shield: !!this.holds(t, 'shield'), block }, {}, r => {
      const s = this.holds(t, 'shield');
      if (r.use === 'shield' && s) {
        this.take(t, s.id); t.shieldTurn = this.turnNo;
        this.log(`${t.name} 打出「毫髮無傷」，擋下全部傷害`, 'use', { [t.id]: `${toYou(what, t)}，被你擋下` }, `${what}，被擋下`, [[this.cur, bite ? '撕咬' : '攻擊', 'r'], [t, '擋下', 'g']]);
        return cb('shield');
      }
      if (r.use === 'block' && block) { t.hUses--; this.log(`${t.name} 使用格擋，完全擋下這次撕咬`, 'skill', { [t.id]: `${toYou(what, t)}，被你擋下` }, `${what}，被擋下`, [[this.cur, bite ? '撕咬' : '攻擊', 'r'], [t, '擋下', 'g']]); return cb('block'); }
      cb('');
    });
  }
  // 喪屍一直有效的能力（不用按按鈕）發揮作用時，也寫進遊戲紀錄
  // t、mine：對 t 有影響時，畫面下方告訴他
  power(p, text, t, mine) { const by = `${p.name} 的${ROLES[p.role].z[0]}：`; this.log(by + text, 'skill', t && { [t.id]: by + mine }); }
  bite(p, t) {
    const roll = this.d6(), what = `${p.name} 撕咬 ${t.name}`, direct = !t.zombie && (roll === 6 || (roll === 5 && p.role === 'mage'));
    if (p.role === 'hunter' && this.dist(p, t) > 1) this.power(p, `從距離 2 撕咬 ${t.name}`);
    this.log(`${p.name} 撕咬 ${t.name}，擲出 ${roll}點${roll === 1 ? '，失敗' : direct ? '，直接變喪屍' : ''}`, 'hit', roll === 1 && !t.zombie && { [t.id]: `${toYou(what, t)}，沒撕咬到` }, roll === 1 && !t.zombie ? `${what}，失敗` : '', roll === 1 && !t.zombie && [[p, '撕咬', 'r'], [t, '沒撕咬到', 'w']]);
    if (t.zombie) { this.log(`${t.name} 其實也是喪屍，撕咬無效`, '', { [t.id]: `${toYou(what, t)}，無效` }, `${what}，無效`, [[p, '撕咬', 'r'], [t, '無效', 'w']]); return this.reveal(t); } // 擲出 1 也要現身
    if (roll === 1) return;
    if (direct && roll === 5) this.power(p, '擲出 5點也會直接變成喪屍');
    const base = p.king && this.round >= 5 ? 7 : 4;
    this.defend(t, what, { by: p.name, text: direct ? '會直接變成喪屍' : `撕咬：基本傷害 ${base}，並且感染` }, true, def => {
      if (def) return;
      if (p.role === 'detective' && t.hand.length) {
        const c = t.hand[Math.floor(this.rng() * t.hand.length)];
        if (c.k !== 'virus') { this.drop(t.pos, [this.take(t, c.id)]); this.power(p, `${t.name} 掉了 1 張手牌在腳下`, t, `你的${CARDS[c.k][0]}掉在腳下`); }
      }
      if (direct) return this.turnByBite(t, p, '被撕咬');
      const dmg = Math.max(0, base - (this.holds(t, 'vest') ? 2 : 0));
      this.log(`${t.name} 扣 ${dmg} 滴血${t.hp > dmg ? '，存活' : ''}`, 'hit', { [t.id]: `${toYou(what, t)}，你扣 ${dmg} 滴血${dmg && t.hp > dmg && !t.poison ? '，感染了' : ''}` }, `${what}，對方扣 ${dmg} 滴血`, [[p, '撕咬', 'r'], [t, `-${dmg}🩸`, 'r']]);
      if (!dmg) return;
      t.hp -= dmg;
      if (t.hp <= 0) return this.turnByBite(t, p, '被撕咬到血量歸零');
      if (p.role === 'alchemist') { t.next.slow += 3; this.power(p, `${t.name} 下一回合移動 −3`, t, '你下一回合移動 −3'); }
      if (!t.poison) this.log(`${t.name} 感染了，每次自己的回合結束都會扣血`, 'hit');
      if (p.role === 'doctor' && !(t.poison && t.poison.toxic)) this.power(p, `${t.name} 每回合改扣 3 滴血`, t, '你每回合改扣 3 滴血');
      t.poison = { by: p.id, toxic: p.role === 'doctor' || !!(t.poison && t.poison.toxic) };
    });
  }

  // ---------- 交易 ----------
  checkGive(p, ids) {
    if (!Array.isArray(ids)) return [];
    const u = [...new Set(ids)];
    for (const id of u) {
      const c = p.hand.find(c => c.id === id) || fail('你沒有這張牌');
      if (!this.canGive(c)) fail(`病毒第 ${c.got + 2} 輪起才能傳`);
    }
    return u;
  }
  canGive(c) { return c.k !== 'virus' || this.round >= c.got + 2; } // 病毒拿到後隔 1 輪才能傳
  // 號召的人答應帶 pid 走：記成 pid 要跟 to 去
  follow(pid, to) { if (this.asks[pid]) this.asks[pid].join = to; else this.speak(pid, { join: to, turn: -1 }); }
  // 聊天中公開說的：want 缺的、hold 有但自己也要用的、have 多的；rally 完成任務後號召大家去哪個出口、第幾輪能逃出，join 答應跟誰去。電腦玩家靠這個商量交換，說的不一定是真的
  // turn：這是第幾個回合說的。只是回答別人時照舊，才不會讓他在自己的回合開頭不說話
  speak(pid, { want = [], hold = [], have = [], to = null, arm, heard = 0, claims = [], rally = null, join = null, turn = this.turnNo, meet, chat, help, fight, clear, nag, called = null, spot = null, was = null, deal, keep, gave = null }) { // was 說這句話之前的缺和有，改口「搞錯了」時退回去；deal 說好要拿哪張牌跟誰換；keep 只有 1 張的牌說好先給誰；gave 他剛說把牌給了誰
    // called 真人剛說的號召：{ text, kind }，go 去某個出口、where 沒說去哪、off 取消、map 有地圖殘頁但沒說幾號； nag 在催誰，有 at 就是請他離開那個出口； clear 答應誰要讓開哪個出口或哪一格； arm 要武器（gun 要槍、weapon 什麼都可以）；meet 和誰約好碰面、在哪一格；chat 剛回答過誰；help 感染後從第幾個回合開始求救；fight 說好要去打哪個喪屍（lead 是他號召的）；spot 這次通報了哪個喪屍。沒提到就照舊
    const old = this.asks[pid] || {};
    if (spot) this.spotted[spot] = this.turnNo;
    if (nag && nag.at) { const s = this.stuck[nag.id]; this.stuck[nag.id] = { at: nag.at, n: s && s.at === nag.at ? s.n : 0, asked: true }; }
    this.asks[pid] = { called, want, hold, have, to, arm: arm === undefined ? old.arm || null : arm, heard, rally, join, meet: meet === undefined ? old.meet || null : meet && { ...meet, turn: this.turnNo }, was, deal: deal === undefined ? old.deal || null : deal, keep: keep === undefined ? old.keep || null : keep, gave, chat: chat ? { id: chat, no: this.askNo + 1 } : old.chat || null, help: help === undefined ? old.help || null : help, fight: fight === undefined ? old.fight || null : fight && { ...fight, turn: this.turnNo }, clear: clear === undefined ? old.clear || null : clear && { ...clear, turn: this.turnNo }, turn, no: ++this.askNo };
    // 牌換到別人手上了：大家改去找他。他說過自己缺或要用的就不算；電腦下次說話時會照實更正
    const got = gave && this.byId(gave.to), its = got && !got.out && !got.revealed ? this.asks[got.id] : undefined, add = got && !got.out && !got.revealed ? gave.ks.filter(k => !its || ![...its.want, ...its.hold, ...its.have].includes(k)) : [];
    if (add.length) { if (its) { its.have = [...its.have, ...add]; its.no = ++this.askNo; } else this.speak(got.id, { have: add, turn: -1 }); }
    for (const { id, as, half } of claims) if (half) { // half：「其中一個是壞人」，懷疑只算一半，也不會蓋掉說得更確定的話
      const mine = this.claims[pid] ||= {};
      if (!mine[id] || mine[id].half) mine[id] = { as, half: true, seen: false, no: this.askNo };
    } else (this.claims[pid] ||= {})[id] = { as, seen: !!(this.checks[pid] && this.checks[pid][id]), no: this.askNo };
  }
  // 真人說「儲藏室有喪屍」：那裡有現身的喪屍就當作通報過；只有 1 個還沒現身的人，就當作說他是喪屍
  report(pid, cells) {
    const at = this.others(this.byId(pid)).filter(p => cells.has(p.pos)), z = at.filter(p => p.revealed);
    for (const p of z) this.spotted[p.id] = this.turnNo;
    if (!z.length && at.length === 1) (this.claims[pid] ||= {})[at[0].id] = { as: 'zombie', seen: !!(this.checks[pid] && this.checks[pid][at[0].id]), no: ++this.askNo };
  }
  prove(p, ok, what) { if (ok && this.human(p)) { this.proof[p.id] = this.round; this.deed[p.id] = what; } }
  cardName(p, id) { const c = p.hand.find(x => x.id === id); return c && CARDS[c.k][0]; }
  checked(a, b) { (this.checks[a.id] ||= {})[b.id] = true; }
  // 先問對方要不要交易（看不到牌）。同意後雙方各有物品格，放上去的牌對方才看得到；雙方都確認才交換
  trade(p, t) {
    for (const [a, b] of [[p, t], [t, p]]) if (this.asks[a.id] && this.asks[a.id].meet && this.asks[a.id].meet.id === b.id) this.asks[a.id].meet = null; // 碰到面了
    (this.tried[p.id] ||= {})[t.id] = { turn: this.turnNo, no: this.askNo };
    this.log(`${p.name} 想和 ${t.name} 交易`, '', null, `${p.name} 想和 ${t.name} 交易`, [[p, '交易', 'o']]);
    this.ask(t, 'tradeAsk', { from: p.name, by: p.id }, { agree: false }, r => {
      if (!r.agree) return this.log(`${t.name} 不同意和 ${p.name} 交易`, '', null, `${t.name} 不同意交易`, [[t, '拒絕', 'w']]);
      this.log(`${t.name} 同意交易`);
      const side = () => ({ cards: [], ok: false, last: '', anti: true });
      this.pending = { id: this.nextPending++, kind: 'trade', pids: [p.id, t.id], v: 0, sides: { [p.id]: side(), [t.id]: side() } };
    });
  }
  // 放上病毒就鎖住：病毒不能收回，這次交易誰都不能取消
  tradeLocked(q) { return q.pids.some(id => this.byId(id).hand.some(c => c.k === 'virus' && q.sides[id].cards.includes(c.id))); }
  tradeStep(q, pid, r) {
    const me = this.byId(pid), other = this.byId(q.pids.find(id => id !== pid)), s = q.sides[pid], locked = this.tradeLocked(q);
    const changed = last => { s.last = last; q.v++; for (const id of q.pids) q.sides[id].ok = false; }; // 有人換牌，雙方都要重新確認
    if (r.put !== undefined) {
      const [id] = this.checkGive(me, [r.put]);
      if (s.cards.includes(id)) fail('這張牌已經放上去了');
      s.cards.push(id); return changed('put');
    }
    if (r.back !== undefined) {
      if (!s.cards.includes(r.back)) fail('這張牌沒有放上去');
      if (me.hand.find(c => c.id === r.back).k === 'virus') fail('病毒放上去就不能收回');
      s.cards = s.cards.filter(id => id !== r.back); return changed('back');
    }
    if (r.cancel) {
      if (locked) fail('已經放上病毒，這次交易不能取消');
      this.pending = null;
      return this.log(`${me.name} 取消了和 ${other.name} 的交易`, '', null, `${me.name} 取消交易`);
    }
    if (r.ok === false) { s.ok = false; return; }
    if (r.ok !== true) fail('無效的指令');
    if (r.v !== q.v) fail('對方剛剛換了牌，請再看一次');
    if (!q.sides[q.pids[0]].cards.length && !locked) fail('提出交易的人至少要放 1 張牌');
    s.ok = true; s.last = 'ok'; s.anti = r.antidote !== false;
    if (q.sides[other.id].ok) this.finishTrade(q);
  }
  finishTrade(q) {
    this.pending = null;
    const [p, t] = q.pids.map(id => this.byId(id)), n = x => q.sides[x.id].cards.length;
    const moves = [[p, t], [t, p]].map(([from, to]) => ({ from, to, cards: q.sides[from.id].cards.map(id => this.take(from, id)) }));
    this.log(`${p.name} 和 ${t.name} 完成交易：${p.name} 給 ${n(p)} 張，${t.name} 給 ${n(t)} 張`, '', { [p.id]: '', [t.id]: '' }, `${p.name} 和 ${t.name} 交易，${n(p)} 張換 ${n(t)} 張`, [[p, `+${n(t)}🃏`, 'b']]);
    for (const { to, cards } of moves) {
      to.hand.push(...cards.filter(c => c.k !== 'virus')); to.got = { ks: cards.map(c => c.k), turn: this.turnNo }; // 剛換到的牌，只有自己知道
      const a = this.asks[to.id]; if (a && a.arm && cards.some(c => (a.arm === 'gun' ? RANGE[c.k] >= 5 : CARDS[c.k][2] === 'weapon'))) a.arm = null; // 要的武器拿到了
      if (a && cards.some(c => c.k === 'medkit')) a.want = a.want.filter(k => k !== 'medkit');
      const func = cards.some(c => CARDS[c.k][2] === 'func'); // 要的功能卡或道具拿到了；只說要功能卡的，拿到 1 張就夠
      if (a) a.want = a.want.filter(k => isTask(k) || k === 'antidote' || !(cards.some(c => c.k === k) || (func && CARDS[k][2] === 'func')));
      for (const x of [this.asks[p.id], this.asks[t.id]]) if (x && x.deal && [p.id, t.id].includes(x.deal.id)) x.deal = null; // 換完了
      this.tell(to, cards.length ? `交易完成，對方給你${cards.map(c => `「${CARDS[c.k][0]}」`).join('')}` : '交易完成，對方沒有給你牌', { pop: `交易完成，${cards.length ? `拿到${cards.map(c => CARDS[c.k][0]).join('、')}` : '沒拿到牌'}` });
    }
    for (const { from, to, cards } of moves) for (const c of cards) if (c.k === 'virus') this.gainVirus(to, c, from, q.sides[to.id].anti);
  }
  // 交易視窗裡自己看到的內容
  tradeView(q, me) {
    const other = this.byId(q.pids.find(id => id !== me.id)), s = q.sides[me.id], o = q.sides[other.id];
    const theirs = o.cards.map(id => { const { k } = other.hand.find(c => c.id === id); return { id, k }; });
    return { with: other.id, name: other.name, first: q.pids[0] === me.id, v: q.v, mine: s.cards, theirs, ok: s.ok, okOther: o.ok, last: s.last, locked: this.tradeLocked(q),
      antidote: this.human(me) && theirs.some(c => c.k === 'virus') && (theirs.some(c => c.k === 'antidote') || me.hand.some(c => c.k === 'antidote' && !s.cards.includes(c.id))) };
  }

  // ---------- 用牌與能力 ----------
  useCard(p, a, u) {
    const card = p.hand.find(c => c.id === a.card), k = card.k, t = u.players && this.byId(a.target);
    if (u.players && !u.players.includes(a.target)) fail('不能選這個人');
    if (u.cells && !u.cells.includes(a.cell)) fail('不能選這一格');
    if (u.doors && !u.doors.includes(a.door)) fail('不能選這扇門');
    this.take(p, card.id);
    // fx：精簡文字的後半句，寫出這張牌的效果
    const name = CARDS[k][0], fx = {
      energy: '這回合和下一回合移動 +5', medkit: `回復 ${Math.min(2, p.maxHp - p.hp)} 滴血`, antidote: '解除感染', scroll: k === 'scroll' && `到${M.FLOORS[M.cells[a.cell].f].name}的電梯`, trap: '放在地上',
      web: '使其下一回合最多走 2 步', needle: '使其下一回合不能移動', circle: '使其跳過下一回合', viewer: '查看其身分、手牌和任務', inspect: '查看其身分，並互看任務', steal: '抽走 1 張牌',
    }[k], up = [[p, '使用', 'o'], ...({
      energy: [[p, '+5👟', 'b']], medkit: [[p, `+${Math.min(2, p.maxHp - p.hp)}🩸`, 'g']], antidote: [[p, '解除感染', 'g']], web: [[t, '最多 2👟', 'r']], needle: [[t, '不能移動', 'r']],
      circle: [[t, '跳過回合', 'r']], viewer: [[t, '被查驗', 'b']], inspect: [[t, '被查身分', 'b']], steal: [[p, '+1🃏', 'b'], [t, '-1🃏', 'r']],
    }[k] || [])];
    // 用牌和踩到狗便便的紀錄（use）是橘色字，職業能力（skill）是橘色粗體
    // 對方看到的寫「你」；查身分和抽牌另外有只給他看的通知
    const mine = { web: '你下一回合最多走 2 步', needle: '你下一回合不能移動', circle: '你跳過下一回合' }[k];
    if (t) this.log(`${p.name} 對 ${t.name} 使用${name}`, 'use', { [t.id]: mine ? `${p.name} 對你使用${name}，${mine}` : '' }, `${p.name} 對 ${t.name} 使用${name}，${fx}`, up); else if (k !== 'chain') this.log(`${p.name} 使用${name}`, 'use', null, `${p.name} 用${name}，${fx}`, up);
    switch (k) {
      case 'energy': p.now.bonus += 5; p.next.bonus += 5; return;
      case 'medkit': p.hp = Math.min(p.maxHp, p.hp + 2); return;
      case 'antidote': p.poison = null; return;
      case 'scroll': p.pos = a.cell; p.boxed = false; return;
      case 'trap': this.traps.add(a.cell); return;
      case 'chain': this.roped.push(a.door); this.ropeCards.push(card); this.log(`${p.name} 用鐵鍊封住${M.doors[a.door].name}`, 'use', null, `${p.name} 用鐵鍊封住${M.doors[a.door].name}`, up); return;
      case 'web': t.next.web = true; return;
      case 'needle': t.next.stun = true; return;
      case 'circle':
        t.skipNext = true; t.trapped++; this.circles.push({ cell: t.pos, victim: t.id, card });
        p.cages++;
        return;
      case 'viewer': return this.peek(p, t, '身分查驗', { hand: t.hand.map(c => c.k), mission: t.mission });
      case 'steal': {
        const c = t.hand[Math.floor(this.rng() * t.hand.length)];
        this.take(t, c.id);
        this.tell(t, `${p.name} 抽走了你的「${CARDS[c.k][0]}」`, { mine: 1, pop: `${p.name} 對你使用順手牽羊，抽走你的${CARDS[c.k][0]}` });
        if (c.k !== 'virus') { p.hand.push(c); this.tell(p, `你抽到「${CARDS[c.k][0]}」`, { pop: `抽到${CARDS[c.k][0]}` }); return; }
        this.learn(p, t);
        return this.drawn(p, c);
      }
      case 'inspect': return this.inspect(p, t);
    }
  }
  // how：用什麼查的。被查的人也會在遊戲紀錄看到對方知道了什麼
  peek(p, t, how, extra = {}) {
    this.checked(p, t);
    this.learn(p, t, !!extra.mission);
    this.tell(p, `${t.name} 是${t.zombie ? '喪屍' : '人類'}`, { peek: { id: t.id, name: t.name, zombie: t.zombie, ...extra } });
    const saw = extra.mission ? `，也看到任務「${MISSIONS[t.mission].name}」${extra.hand ? `和 ${extra.hand.length} 張手牌` : ''}` : '';
    this.tell(t, `${p.name} 對你使用${how}，知道你是${extra.mission === 2 ? '喪屍王' : t.zombie ? '喪屍' : '人類'}${saw}`, { mine: 1 });
  }
  // 只有人類能用：查對方的身分、互看任務牌，對方是喪屍也不用現身。用得出這張牌就代表是人類，所以對方也會知道
  inspect(p, t) {
    this.peek(p, t, '情報交流', { mission: t.mission }); this.checked(t, p);
    this.tell(t, `${p.name} 是人類，任務是「${MISSIONS[p.mission].name}」`, { peek: { id: p.id, name: p.name, zombie: false, mission: p.mission } });
  }
  useAbility(p, a, u) {
    if (u.players && !u.players.includes(a.target)) fail('不能選這個人');
    const t = u.players && this.byId(a.target), z = p.zombie, name = ROLES[p.role][z ? 'z' : 'h'][0];
    const mine = t && t !== p && { doctor: '你的血補滿了', alchemist: '你下一回合不能移動', merchant: '到你下一回合結束前，不能交易也不能逃出', priest: z ? '你下一回合最多走 3 步' : '你跳過下一回合', locksmith: '把你拉過去' }[p.role]; // 看穿另外有通知
    this.log(`${p.name} ${t ? `對 ${t === p ? '自己' : t.name} ` : ''}使用${name}`, 'skill', mine && { [t.id]: `${p.name} 對你使用${name}，${mine}` }, '', [[p, name, 'o'], ...({
      doctor: [[t, `+${t && t.maxHp - t.hp}🩸`, 'g']], messenger: [[p, '+6👟', 'b']], alchemist: [[t, '不能移動', 'r']], merchant: [[t, '不能交易', 'r']], detective: [[t, '被查驗', 'b']],
      priest: [[t, z ? '最多 3👟' : '跳過回合', 'r']], mage: [[p, '解除感染', 'g']],
    }[p.role] || [])]);
    if (z) p.zUses--; else p.hUses--;
    switch (p.role) {
      case 'doctor': t.hp = t.maxHp; return;
      case 'hunter': p.now.aim = true; return;
      case 'alchemist': t.next.stun = true; return;
      case 'messenger': p.now.dash = 6; return;
      case 'merchant': t.next.lock = true; return;
      case 'detective': return this.peek(p, t, name);
      case 'priest': if (z) t.next.curse = true; else { t.skipNext = true; t.trapped++; } return;
      case 'mage': this.take(p, this.has(p, 'medkit').id); p.poison = null; return;
      case 'locksmith': if (!z) { p.extra = 1; return; } { const path = this.pullPath(p, t); return this.enter(t, path.find(c => this.traps.has(c)) ?? path.pop(), false); } // 中間有狗便便就停在那裡
    }
  }

  respond(pid, id, r) {
    const q = this.pending;
    if (!q || !(q.pids || q.left || [q.pid]).includes(pid) || q.id !== id) fail('這個詢問已經結束');
    if (q.pids) { this.tradeStep(q, pid, r && typeof r === 'object' ? r : {}); this.checkTasks(); return; }
    if (q.left) { // 邀請逃出：每個人各自回答，全部回答完才公布
      q.left = q.left.filter(id => id !== pid); if (r && r.agree === true) q.yes.push(pid);
      if (q.left.length) { q.pid = q.left[0]; return; }
    }
    this.pending = null;
    try { q.cb(r && typeof r === 'object' ? r : {}); this.checkTasks(); } catch (e) { if (e instanceof RuleError) this.pending = q; throw e; }
  }
  // 逾時：套用預設回應或結束回合
  timeout() {
    if (this.over) return;
    if (this.pending && this.pending.pids) { // 交易時間到：放了病毒就直接完成，不然就取消
      const q = this.pending;
      if (this.tradeLocked(q)) this.finishTrade(q);
      else { this.pending = null; this.log('交易時間到，沒有完成', '', null, '交易時間到'); }
      this.checkTasks();
    } else if (this.pending && this.pending.left) { const q = this.pending; for (const id of [...q.left]) this.respond(id, q.id, {}); // 沒回答的人算拒絕
    } else if (this.pending) { const q = this.pending; this.respond(q.pid, q.id, q.def); }
    else { this.log(`${this.cur.name} 時間到，自動結束回合`); this.endTurn(this.cur); this.checkTasks(); }
  }

  // ---------- 每位玩家看到的畫面 ----------
  view(pid) {
    const me = this.byId(pid), end = !!this.over;
    const q = this.pending, deal = q && q.pids, mineQ = q && me && (deal || q.left || [q.pid]).includes(pid);
    return {
      mode: this.mode, trails: this.trails, round: this.round, last: LAST_ROUND, turnNo: this.turnNo, current: this.cur.id,
      waiting: deal ? (mineQ ? (q.sides[pid].ok ? deal.find(id => id !== pid) : pid) : deal[0]) : q ? (mineQ ? pid : q.pid) : this.cur.id,
      trading: deal || null, // 正在交易的 2 個人；放了什麼、確認了沒有，別人都看不到
      pending: mineQ ? { id: q.id, kind: q.kind, data: deal ? this.tradeView(q, me) : q.data } : null,
      markers: [...this.markers.keys()], piles: [...this.piles].map(([c, a]) => [c, a.length]),
      caught: this.caught, claims: this.claims, proof: this.proof, deed: this.deed, spotted: this.spotted, stuck: this.stuck, gone: this.removedVirus,
      traps: [...this.traps], circles: this.circles.map(c => c.cell), roped: [...this.roped],
      players: this.players.map(p => ({
        id: p.id, name: p.name, seat: p.seat, role: p.role, revealed: p.revealed, out: p.out, escaped: p.escaped, hp: p.hp, maxHp: p.maxHp,
        pos: p.out ? null : p.pos, cards: p.hand.length + (q && q.kind === 'antidote' && q.pid === p.id ? 1 : 0), poison: p.poison ? (p.poison.toxic ? 3 : 2) : 0,
        skip: p.skipNext, trapped: p.trapped, now: p.now, next: p.next, king: (p.king && p.revealed) || end ? p.king : undefined, ask: this.asks[p.id] || null,
        ...(end ? { zombie: p.zombie, mission: p.mission, infectedBy: p.infectedBy, led: p.led, hand: p.hand.map(c => c.k) } : {}),
      })),
      me: me && {
        id: me.id, hand: me.hand, mission: me.mission, zombie: me.zombie, king: me.king, know: me.know,
        slayer: me.slayer, cages: me.cages, lab: me.lab, done: me.done, found: me.found, got: me.got || null, tried: this.tried[me.id] || {}, checks: Object.keys(this.checks[me.id] || {}), hUses: me.hUses, zUses: me.zUses, moved: me.moved, acted: me.acted, bites: me.bites,
        peeks: this.logs.filter(l => l.peek && l.to === pid).map(l => l.peek),
        legal: this.legal(me),
        undo: me === this.cur && !q && !end && this.undos.length > 0,
      },
      logs: this.logs.filter(l => !l.to || l.to === pid).slice(-200).map(({ to, tip, ...l }) => (tip && pid in tip ? { ...l, pop: tip[pid], ...(tip[pid] && { mine: 1 }) } : l)),
      over: this.over,
    };
  }
}
function fx() { return { bonus: 0, dash: 0, slow: 0, web: false, stun: false, curse: false, lock: false, aim: false }; }
module.exports = { Game, RuleError };
