'use strict';
const M = require('./map');
const { HOMES, ROLES, CARDS, SETUP, MISSIONS, MAP_SPOTS, RANGE } = require('./data');

class RuleError extends Error {}
const fail = msg => { throw new RuleError(msg); };
const LAST_ROUND = 10;
const isTask = k => CARDS[k][2] === 'task';
// 取消移動：只能退回走路。做了別的事（用牌、能力、拆除、抽牌、攻擊、交易……）之後，之前走的步就不能再退回
const UNDO_STATE = ['traps', 'piles']; // 走路會動到的東西

class Game {
  constructor(players, rng = Math.random) {
    this.rng = rng;
    this.n = players.length;
    const cfg = SETUP[this.n];
    if (!cfg) fail('人數必須是 4～7 人');
    this.nextCard = 1; this.nextLog = 1; this.nextPending = 1;
    this.logs = []; this.undos = []; this.trails = []; this.pending = null; this.over = null;
    this.round = 1; this.turnNo = 0;
    this.traps = new Set(); this.piles = new Map(); this.circles = [];
    this.roped = []; this.ropeCards = []; // roped 被封住的門（最多 2 扇），ropeCards 是同順序的鐵鍊
    this.removedVirus = 0;

    const mk = k => ({ id: this.nextCard++, k });
    const many = (k, n) => Array.from({ length: n }, () => mk(k));
    const cards = [...many('knife', 4), ...many('pistol', 4)], fixed = { sniper: mk('sniper'), shotgun: mk('shotgun') }; // cards 開局會發的牌：刀子、手槍、其他物品和功能卡混在一起
    for (const [k, [, n, type]] of Object.entries(CARDS)) {
      if (type === 'tool' || type === 'func') cards.push(...many(k, n));
      if (type === 'task') fixed[k] = mk(k); // 任務物品各只有 1 張
    }
    this.shuffle(cards);
    const roles = this.shuffle(Object.keys(ROLES));
    const pool = Object.keys(MISSIONS).map(Number).filter(m => m !== 2 && (this.n >= 6 || (m !== 5 && m !== 12)));
    const missions = this.shuffle([2, ...this.shuffle(pool).slice(0, this.n - 1)]);
    const cellsAt = this.shuffle([...M.starts]);
    this.players = players.map((p, i) => ({
      id: p.id, name: p.name, seat: i, role: roles[i], mission: missions[i], king: missions[i] === 2,
      zombie: missions[i] === 2, revealed: false, out: false, hp: 7, maxHp: 7, pos: cellsAt[i],
      hand: cards.splice(0, cfg.deal), poison: null, infectedBy: null,
      hUses: ROLES[roles[i]].h[1], zUses: ROLES[roles[i]].z[1],
      now: fx(), next: fx(), skipNext: false, trapped: 0, shieldTurn: -1,
      kills: 0, kingKills: 0, slayer: false, cages: 0, lab: 0, done: false, flipUsed: false, found: [], // found 自己在哪些房間找到指定房間的牌：[代號, 房間]
      moved: false, steps: 0, halt: '', boxed: false, acted: false, extra: 0, // boxed 這回合走進電梯，不能再走出來；steps 這回合走了幾步；halt 不能再走的原因（trap 踩到狗便便、act 走過之後攻擊）；extra 粉絲應援：這回合拿取標誌時多抽幾張
      bites: 0, know: {},
    }));
    this.deck = this.shuffle([...cards, ...many('virus', cfg.virus)]); // 牌堆只有 1 疊：沒發完的牌加上病毒
    this.markers = this.placeMarkers(fixed);

    // 擲骰最大的人先開始，同點重擲
    let cand = [...this.players];
    while (cand.length > 1) {
      const rolls = cand.map(() => this.d6()), top = Math.max(...rolls);
      this.log(`擲骰決定先後：${cand.map((p, i) => `${p.name} ${rolls[i]}`).join('、')}`);
      cand = cand.filter((_, i) => rolls[i] === top);
    }
    this.first = cand[0].seat; this.turnIdx = 0;
    this.log(`${cand[0].name} 先開始，順時針輪流`);
    this.startRoundLog();
    this.startTurn();
  }

  // ---------- 工具 ----------
  d6() { return 1 + Math.floor(this.rng() * 6); }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // text 是遊戲紀錄的完整內容；pop 是畫面下方短暫顯示的精簡文字，只能放公開的內容。tip：{ 玩家 id: 文字 } 這些人改看自己的文字，空字串是不顯示（自己另外有通知）
  // up：地圖上頭像上面浮起的字 [玩家, 文字, 顏色]，每個人都看得到，只能放公開的內容。r 紅（受傷、被限制）、o 橘（動作）、b 藍（牌、步數）、g 綠（回復）、w 白（沒效果）
  log(text, kind = '', tip, pop, up) { this.logs.push({ id: this.nextLog++, text, kind, ...(tip && { tip }), ...(pop && { pop }), ...(up && { up: up.map(([p, t, c]) => [p.id, t, c, p.pos]) }) }); }
  // 只告訴 1 個人。畫面下方顯示 extra.pop，沒有就顯示 text
  tell(p, text, extra) { if (extra && extra.peek) extra.peek.round = this.round; this.logs.push({ id: this.nextLog++, text, kind: 'private', to: p.id, ...extra }); }
  get cur() { return this.players[(this.first + this.turnIdx) % this.n]; }
  byId(id) { return this.players.find(p => p.id === id); }
  has(p, k) { return p.hand.find(c => c.k === k); }
  human(p) { return !p.zombie && !p.out; }
  // 手牌是否有作用：喪屍（不管現身了沒）的牌只能持有，都沒有作用
  holds(p, k) { return p.zombie ? undefined : this.has(p, k); }
  dist(a, b) { return M.lineDist(a.pos, b.pos, this.roped); }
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
  learn(a, b) { if (b.zombie && a !== b) a.know[b.id] = b.king ? 'king' : (a.know[b.id] || 'zombie'); }
  ask(p, kind, data, def, cb) { this.pending = { id: this.nextPending++, pid: p.id, kind, data, def, cb }; }

  // 標誌的內容：指定房間的牌（HOMES）是那張牌本身，其他是 'card'（從牌堆抽 1 張）
  placeMarkers(fixed) {
    const free = this.shuffle([...M.spots]), out = new Map();
    for (const { cards, rooms } of HOMES) {
      const at = this.shuffle([...rooms]);
      cards.forEach((k, i) => out.set(free.splice(free.findIndex(c => M.cells[c].room === at[i]), 1)[0], fixed[k]));
    }
    for (const c of free) out.set(c, 'card');
    return out;
  }

  // ---------- 回合 ----------
  startRoundLog() {
    this.log(`第 ${this.round} 輪開始${{ 3: '：喪屍王可以撕咬了，情報交流也能使用了', 5: '：出口開啟，可以逃出了', 10: '：最後一輪，結束時實驗室自爆' }[this.round] || ''}`, 'round');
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
    this.instantEscape(p);
  }
  // 任務 10 打死 1 隻喪屍、任務 11 用捕獸夾困住喪屍 1 次，算是做到了
  hunted(p) { return this.human(p) && ((p.mission === 10 && p.slayer) || (p.mission === 11 && p.cages >= 1)); }
  labReady(p) { return p.mission === 12 && this.human(p) && !!this.has(p, 'antidote') && M.cells[p.pos].room === '實驗室'; }
  // 任務要求都做到了沒有，不看輪數和出口。東西被抽走或交易掉，就又變成沒完成
  goal(p) {
    if (!this.human(p)) return false;
    const m = MISSIONS[p.mission], kinds = f => new Set(p.hand.map(c => c.k).filter(f)).size;
    switch (p.mission) {
      case 4: return kinds(k => MAP_SPOTS[k]) >= 2;
      case 5: { const z = this.players.filter(o => o.revealed); return z.length > 0 && z.every(o => o.out); } // 打死的喪屍一定現身；還沒現身的不算
      case 9: return kinds(isTask) >= 3;
      case 10: case 11: return this.hunted(p);
      case 12: return p.lab >= m.stay;
    }
    return !!m.need && m.need.every(k => this.has(p, k));
  }
  // 每次動作之後：離開實驗室或失去病毒血清，停留的回合就重新算；剛做到任務的人會收到通知
  checkTasks() {
    for (const p of this.players) {
      if (p.lab && !this.labReady(p)) p.lab = 0;
      const was = p.done; p.done = this.goal(p);
      if (p.done && !was && !this.over) this.tell(p, '你完成任務了');
    }
  }
  // 4～5 人局的任務 10：做到就立刻逃出，不用走到出口
  instantEscape(p) { if (this.n <= 5 && p.mission === 10 && this.round >= 5 && !p.now.lock && this.hunted(p)) this.escape(p); }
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
        if (this.round >= LAST_ROUND) return this.finish('zombie', '第 10 輪結束，實驗室自爆，沒有人逃出');
        this.round++;
        this.startRoundLog();
      }
    } while (this.cur.out);
    this.startTurn();
  }
  endTurn(p) {
    if (p.poison && !p.out) {
      const n = p.poison.toxic ? 3 : 2;
      p.hp -= n;
      this.log(`${p.name} 感染中，扣 ${n} 滴血`, 'hit', null, '', [[p, `-${n}🩸`, 'r']]);
      if (p.hp <= 0) {
        if (p.zombie) { this.log(`${p.name} 的血量歸零`); p.hp = 0; this.reveal(p, true); }
        else this.turnByBite(p, this.byId(p.poison.by), '感染，血扣到 0');
      }
    }
    if (this.labReady(p)) { // 任務 12：在實驗室結束自己的回合才算停留 1 回合，連續 5 回合就逃出
      p.lab++;
      if (p.lab >= MISSIONS[12].stay && this.round >= 5 && !p.now.lock) return this.escape(p);
      this.tell(p, `你帶著病毒血清在實驗室停留了 ${p.lab} 回合`, { pop: `已在實驗室停留 ${p.lab} 回合` });
    }
    this.nextTurn();
  }

  // ---------- 狀態變化 ----------
  reveal(p, forced7 = false) {
    if (p.revealed) return;
    p.revealed = true; p.poison = null; p.extra = 0;
    if (forced7) p.hp = 7;
    if (p.king) { p.hp += 7; p.maxHp = 14; }
    this.log(`${p.name} 現身了！${p.king ? '他就是喪屍王，血量 +7' : '他是喪屍'}`, 'zombie', null, `${p.name} 現身，是${p.king ? '喪屍王，血量 +7' : '喪屍'}`, p.king ? [[p, '現身', 'r'], [p, '+7🩸', 'g']] : forced7 ? null : [[p, '現身', 'r']]);
    const gone = p.hand.filter(c => isTask(c.k)), virus = p.hand.filter(c => c.k === 'virus');
    p.hand = p.hand.filter(c => !gone.includes(c) && !virus.includes(c));
    if (gone.length) { this.drop(p.pos, gone); this.log(`${p.name} 腳下掉落 ${gone.length} 張任務物品`); }
    this.discardVirus(virus.length);
  }
  discardVirus(n) { if (n) { this.removedVirus += n; this.log(`${n} 張病毒牌公開移到地圖旁邊，不再使用`); } }
  turnByBite(t, by, how) {
    t.zombie = true; t.infectedBy = { by: by.id, how: 'bite' };
    this.log(`${t.name} ${how}，變成喪屍了！`, 'zombie', null, `${t.name} 變成喪屍`, [...(how === '被撕咬' ? [[by, '撕咬', 'r']] : []), [t, '變成喪屍', 'r']]);
    this.reveal(t, true);
    this.checkEnd();
  }
  infect(t, by) {
    t.zombie = true; t.infectedBy = { by: by ? by.id : null, how: 'infect' };
    if (by) { this.learn(t, by); this.learn(by, t); }
    this.tell(t, by ? `你被 ${by.name} 轉化，現在是未現身的喪屍。原本的任務作廢，手牌只能持有、不能用` : '竟然是病毒！你現在是未現身的喪屍。原本的任務作廢，手牌只能持有、不能用', { alert: 1 });
    this.checkEnd();
  }
  // 拿到病毒牌。useAntidote 已由玩家決定
  gainVirus(p, card, from, useAntidote) {
    const anti = this.has(p, 'antidote');
    if (from && from.zombie) this.learn(p, from);
    if (this.human(p) && useAntidote && anti) {
      this.take(p, anti.id);
      this.log(`${p.name} 公開打出病毒血清，抵銷了病毒`, 'good', null, `${p.name} 用病毒血清抵銷病毒`, [[p, '使用', 'o'], [p, '抵銷病毒', 'g']]);
      return this.discardVirus(1);
    }
    card.got = this.round; p.hand.push(card);
    if (this.human(p)) this.infect(p, from);
    else if (from) this.learn(from, p);
  }
  kill(p) {
    p.out = true; p.poison = null;
    const virus = p.hand.filter(c => c.k === 'virus'), items = p.hand.filter(c => c.k !== 'virus');
    p.hand = [];
    this.log(`${p.name} 出局`, 'dead', null, '', [[p, '出局', 'r']]);
    if (items.length) { this.drop(p.pos, items); this.log(`${p.name} 的 ${items.length} 張牌留在原地`); }
    this.discardVirus(virus.length);
    this.releaseCircles(p);
  }
  checkEnd() {
    if (!this.over && !this.players.some(p => this.human(p))) this.finish('zombie', '屋裡已經沒有人類了');
  }
  // 一定要載人的任務：4 步內、角色牌還是人類面的其他玩家（可能是躲著的喪屍，要自己判斷）
  riders(p) {
    const near = M.reach(p.pos, 4, { roped: this.roped });
    return this.others(p).filter(o => !o.revealed && near.has(o.pos));
  }
  // 載人逃出：附近有人類就成功；沒有的話，躲著的喪屍立刻現身，鑰匙留著可以再試
  ride(p, m) {
    const near = this.riders(p);
    this.log(`${p.name} 出示${CARDS[m.need[0]][0]}，宣告${m.ride}`, 'good');
    if (near.some(o => this.human(o))) return this.escape(p);
    this.log('4 步以內沒有其他人類，逃出失敗，躲著的喪屍要立刻現身', 'hit');
    for (const o of near) this.reveal(o);
  }
  escape(p) {
    const ex = `完成任務「${MISSIONS[p.mission].name}」`;
    const near = M.reach(p.pos, 4, { roped: this.roped });
    const follow = this.players.filter(o => o !== p && this.human(o) && near.has(o.pos));
    this.log(`${p.name} ${ex}，逃出屋子！${follow.length ? `一起逃出：${follow.map(f => f.name).join('、')}` : ''}`, 'good');
    this.finish('human', `${p.name} ${ex}，逃出屋子`, p, follow);
  }
  finish(winner, reason, leader, follow = []) {
    if (this.over) return;
    this.pending = null;
    const rows = this.players.map(p => {
      const items = [];
      const add = (t, n) => { if (n) items.push([t, n]); };
      if (p.zombie) {
        const v = this.players.filter(o => o.infectedBy && o.infectedBy.by === p.id);
        const b = v.filter(o => o.infectedBy.how === 'bite').length, i = v.length - b;
        add(`撕咬成喪屍 ${b} 人`, b * 3); add(`轉化 ${i} 人`, i * 2);
        if (winner === 'zombie' && !p.out) { add('喪屍族獲勝', p.king ? 3 : 4); }
      } else if (!p.out) {
        if (p === leader) { add('完成任務，帶頭逃出', 9); add(`帶走 ${follow.length} 人`, follow.length); }
        else if (follow.includes(p)) add('跟著逃出', 4);
        else if (winner === 'human') add('人類隊獲勝，沒逃出', 2);
        add(`打死喪屍 ${p.kills} 隻`, p.kills * 3); add('打死喪屍王', p.kingKills * 5);
      }
      return { id: p.id, items, score: items.reduce((s, x) => s + x[1], 0), titles: [] };
    });
    if (leader) rows[leader.seat].titles.push('逃脫王');
    if (winner === 'zombie') {
      const king = this.players.find(p => p.king);
      const rivals = this.players.filter(p => p.zombie && !p.king && rows[p.seat].score > rows[king.seat].score);
      const top = Math.max(...rivals.map(p => rows[p.seat].score));
      for (const p of rivals.length ? rivals.filter(p => rows[p.seat].score === top) : [king]) rows[p.seat].titles.push('喪屍王');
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
      n = (p.revealed ? 5 : 6) + e.bonus;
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
      this.log(`${p.name} 踩到狗便便！`, 'hit');
      if (ownTurn) p.halt = 'trap'; else p.next.stun = true;
    }
  }

  // ---------- 合法行動 ----------
  legal(p) {
    if (this.over || this.pending || p !== this.cur || p.out) return null;
    const L = { moves: [], takes: [], piles: [], weapons: {}, bite: [], trade: [], cards: {}, unrope: false, flip: p.zombie && !p.revealed, kingFlip: [], ability: null, mission: null, max: p.halt ? 0 : Math.max(0, this.moveMax(p) - p.steps), used: p.steps, halt: p.halt, boxed: p.boxed, extra: p.extra, dist: {} }; // max 還能走幾步；dist 走到各格要幾步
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
      L.mission = this.missionReady(p);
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
      case 'locksmith': return T(this.within(p, 3, o => this.dist(p, o) >= 2 && !this.occupied(this.pullPath(p, o).pop())));
    }
    return null;
  }
  // 誘惑：從對方到自己旁邊，沿直線經過的格子
  pullPath(p, t) {
    const path = [];
    for (let c = t.pos, d = this.dist(p, t); d > 1; d--) path.push(c = M.neighbors(c, this.roped).find(x => M.lineDist(p.pos, x, this.roped) === d - 1));
    return path;
  }
  missionReady(p) {
    if (!this.human(p) || this.round < 5) return null;
    const near = k => M.nearExit(p.pos, k, this.roped), has = k => !!this.has(p, k), m = MISSIONS[p.mission];
    const maps = Object.keys(MAP_SPOTS).filter(has);
    const E = p.now.lock ? null : { label: '完成任務，逃出屋子', escape: 1 }; // 被「封殺」的回合不能帶頭逃出
    switch (p.mission) {
      case 4: {
        for (const k of ['sewer', 'attic', 'cellar']) if (near(k) && maps.filter(x => MAP_SPOTS[x].includes(k)).length === 2) return E;
        return null;
      }
      case 5: return near('gate') && this.goal(p) ? E : null;
      case 9: return near('duct') && this.goal(p) ? E : null;
      case 10: return this.n >= 6 && this.hunted(p) && near('gate') ? E : null;
      case 11: return this.hunted(p) && near('gate') ? E : null;
    }
    if (!m.need || !this.goal(p) || !m.exits.some(near)) return null;
    if (!m.ride || !E) return E;
    const riders = this.riders(p).map(o => o.id); // 沒有人可以載時不能宣告，no 是給畫面顯示的原因
    return riders.length ? { label: m.ride, riders } : { no: '4 步以內要有還沒現身的玩家，才能逃出' };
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
    this.run(p, a);
    this.checkTasks();
    if (p.pos !== from) trail.ev.push({ k: 'move', a: from, b: p.pos });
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
    // 攻擊、撕咬、執行任務：可以在移動前或移動後做，但走過之後做了就不能再走
    const stay = () => { if (p.moved && !p.halt) p.halt = 'act'; };
    switch (a.type) {
      case 'end': this.endTurn(p); return;
      case 'move': {
        inside(L.moves, a.cell, '走不到那一格');
        p.moved = true; p.steps += L.dist[a.cell]; if (p.acted) p.bites = 0;
        const from = M.cells[p.pos], to = M.cells[a.cell]; if (M.isLift(a.cell) && !(M.isLift(p.pos) && from.f === to.f)) p.boxed = true;
        this.log(from.room === to.room ? `${p.name} 在${to.room}移動` : `${p.name} 從${from.room}走到${to.room}`);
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
        spend(); stay();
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
        const m = L.mission || fail('現在還不能執行任務');
        if (m.no) fail(m.no);
        spend(); stay();
        return m.riders ? this.ride(p, MISSIONS[p.mission]) : this.escape(p);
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
        this.log(`${p.name} 翻開「喪屍王」任務牌，轉化 ${t.name}！`, 'zombie', null, `${p.name} 轉化 ${t.name}`, [[p, '轉化', 'r'], [t, '被轉化', 'r']]);
        this.reveal(p);
        if (t.zombie) this.reveal(t);
        else { t.zombie = true; t.infectedBy = { by: p.id, how: 'infect' }; this.reveal(t, true); this.checkEnd(); }
        return;
      }
      case 'use': return this.useCard(p, a, L.cards[a.card] || fail('現在不能用這張牌'));
      case 'ability': return this.useAbility(p, a, L.ability || fail('現在不能用能力'));
      default: fail('無效的指令');
    }
  }
  // 拿取標誌：指定房間的牌直接拿到那張；狙擊槍、散彈槍也只說是任務物品，不讓別人知道。其他從牌堆抽；牌堆抽完後，剩下的標誌是空的
  draw(p, kind, n) {
    if (kind.k) {
      this.log(`${p.name} 拿取標誌，找到 1 張任務物品`, '', { [p.id]: '' }, `${p.name} 拿取 1 張任務物品`, [[p, '拿取', 'o'], [p, '+1🃏', 'b']]);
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
    const d = this.dist(p, t);
    // 瞄準：一定命中、傷害 +2；只有手槍還要擲骰，用來算傷害
    const what = `${p.name} 用${CARDS[w.k][0]}攻擊 ${t.name}`; // 精簡文字等結果出來才顯示：造成幾點傷害、失敗或被擋下
    const aim = p.now.aim, plus = aim ? 2 : 0; p.now.aim = false;
    const hit = roll => {
      const base = { knife: 4, hammer: 2, pistol: roll, shotgun: 8 - d, sniper: 99 }[w.k] + plus;
      this.defend(t, what, { by: p.name, text: w.k === 'sniper' ? `狙擊槍：一擊斃命（喪屍王扣 ${10 + plus} 滴）` : `${CARDS[w.k][0]}：基本傷害 ${base}` }, false, def => {
        if (def === 'shield') return;
        let dmg = base;
        if (w.k === 'sniper') dmg = t.king ? 10 + plus : t.hp;
        else {
          if (this.holds(t, 'vest')) dmg = Math.max(0, dmg - 2);
          if (t.revealed && t.role === 'guard') dmg = Math.max(1, dmg - 1);
        }
        this.weaponDamage(p, t, dmg, what);
      });
    };
    const roll = aim && w.k !== 'pistol' ? 0 : this.d6(), miss = !aim && roll <= (w.k === 'sniper' ? 2 : 1);
    this.log(`${what}${roll ? `，擲出 ${roll}` : ''}${miss ? '，失敗' : '，命中'}`, 'hit', null, miss ? `${what}，失敗` : '', miss && [[p, '攻擊', 'r'], [t, '沒打中', 'w']]);
    if (!miss) hit(roll);
  }
  weaponDamage(p, t, dmg, what) {
    t.hp -= dmg;
    this.log(`${t.name} 扣 ${dmg} 滴血`, 'hit', null, `${what}，造成 ${dmg} 點傷害`, [[p, '攻擊', 'r'], [t, `-${dmg}🩸`, 'r']]);
    if (t.hp > 0) return;
    if (t.king && !t.revealed) { this.reveal(t); if (t.hp > 0) return; }
    t.hp = 0;
    if (t.zombie) {
      this.reveal(t); this.kill(t);
      if (t.king) p.kingKills++; else p.kills++;
      p.slayer = true;
      return this.instantEscape(p);
    }
    this.log(`${t.name} 是人類！攻擊者也要一起出局`, 'dead');
    this.kill(t); this.kill(p);
    this.checkEnd();
    if (!this.over) this.nextTurn();
  }
  // 被攻擊者決定是否防禦。沒有防禦手段也會詢問，避免洩漏手牌
  // what：精簡文字的前半句（誰攻擊誰）；bite：被撕咬才能用武術家的格擋
  defend(t, what, info, bite, cb) {
    if (t.shieldTurn === this.turnNo) { this.log(`${t.name} 的「毫髮無傷」擋下了傷害`, '', null, `${what}，被擋下`, [[this.cur, bite ? '撕咬' : '攻擊', 'r'], [t, '擋下', 'g']]); return cb('shield'); }
    if (t.revealed) return cb('');
    const block = bite && t.role === 'guard' && this.human(t) && t.hUses > 0;
    this.ask(t, 'defend', { ...info, shield: !!this.holds(t, 'shield'), block }, {}, r => {
      const s = this.holds(t, 'shield');
      if (r.use === 'shield' && s) {
        this.take(t, s.id); t.shieldTurn = this.turnNo;
        this.log(`${t.name} 打出「毫髮無傷」，擋下全部傷害`, 'good', null, `${what}，被擋下`, [[this.cur, bite ? '撕咬' : '攻擊', 'r'], [t, '擋下', 'g']]);
        return cb('shield');
      }
      if (r.use === 'block' && block) { t.hUses--; this.log(`${t.name} 使用格擋，完全擋下這次撕咬`, 'good', null, `${what}，被擋下`, [[this.cur, bite ? '撕咬' : '攻擊', 'r'], [t, '擋下', 'g']]); return cb('block'); }
      cb('');
    });
  }
  bite(p, t) {
    const roll = this.d6(), what = `${p.name} 撕咬 ${t.name}`;
    this.log(`${p.name} 撕咬 ${t.name}，擲出 ${roll}${roll === 1 ? '，失敗' : ''}`, 'hit', null, roll === 1 && !t.zombie ? `${what}，失敗` : '', roll === 1 && !t.zombie && [[p, '撕咬', 'r'], [t, '沒撕咬到', 'w']]);
    if (t.zombie) { this.log(`${t.name} 其實也是喪屍，撕咬無效`, '', null, `${what}，無效`, [[p, '撕咬', 'r'], [t, '無效', 'w']]); return this.reveal(t); } // 擲出 1 也要現身
    if (roll === 1) return;
    const direct = roll === 6 || (roll === 5 && p.role === 'mage');
    const base = p.king && this.round >= 5 ? 7 : 4;
    this.defend(t, what, { by: p.name, text: direct ? '會直接變成喪屍' : `撕咬：基本傷害 ${base}，並且感染` }, true, def => {
      if (def) return;
      if (p.role === 'detective' && t.hand.length) {
        const c = t.hand[Math.floor(this.rng() * t.hand.length)];
        if (c.k !== 'virus') { this.drop(t.pos, [this.take(t, c.id)]); this.log(`搜刮：${t.name} 掉了 1 張手牌在腳下`); }
      }
      if (direct) return this.turnByBite(t, p, '被撕咬');
      const dmg = Math.max(0, base - (this.holds(t, 'vest') ? 2 : 0));
      this.log(`${t.name} 扣 ${dmg} 滴血`, 'hit', null, `${what}，造成 ${dmg} 點傷害`, [[p, '撕咬', 'r'], [t, `-${dmg}🩸`, 'r']]);
      if (!dmg) return;
      t.hp -= dmg;
      if (t.hp <= 0) return this.turnByBite(t, p, '被撕咬到血量歸零');
      if (p.role === 'alchemist') { t.next.slow += 3; this.log(`消極：${t.name} 下一回合移動 −3`, 'hit'); }
      if (!t.poison) this.log(`${t.name} 感染了，每次自己的回合結束都會扣血`, 'hit');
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
  // 先問對方要不要交易（看不到牌）。同意後雙方各有物品格，放上去的牌對方才看得到；雙方都確認才交換
  trade(p, t) {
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
      to.hand.push(...cards.filter(c => c.k !== 'virus'));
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
      energy: '這回合和下一回合移動 +5', medkit: `回復 ${Math.min(2, p.maxHp - p.hp)} 點血量`, antidote: '解除感染', scroll: k === 'scroll' && `到${M.FLOORS[M.cells[a.cell].f].name}的電梯`, trap: '放在地上',
      web: '使其下一回合最多走 2 步', needle: '使其下一回合不能移動', circle: '使其跳過下一回合', viewer: '查看其身分、手牌和任務', inspect: '查看其身分，並互看任務', steal: '抽走 1 張牌',
    }[k], up = [[p, '使用', 'o'], ...({
      energy: [[p, '+5👟', 'b']], medkit: [[p, `+${Math.min(2, p.maxHp - p.hp)}🩸`, 'g']], antidote: [[p, '解除感染', 'g']], web: [[t, '最多 2👟', 'r']], needle: [[t, '不能移動', 'r']],
      circle: [[t, '跳過回合', 'r']], viewer: [[t, '被查驗', 'b']], inspect: [[t, '被查身分', 'b']], steal: [[p, '+1🃏', 'b'], [t, '-1🃏', 'r']],
    }[k] || [])];
    if (t) this.log(`${p.name} 對 ${t.name} 使用${name}`, '', null, `${p.name} 對 ${t.name} 使用${name}，${fx}`, up); else if (k !== 'chain') this.log(`${p.name} 使用${name}`, '', null, `${p.name} 用${name}，${fx}`, up);
    switch (k) {
      case 'energy': p.now.bonus += 5; p.next.bonus += 5; return;
      case 'medkit': p.hp = Math.min(p.maxHp, p.hp + 2); return;
      case 'antidote': p.poison = null; return;
      case 'scroll': p.pos = a.cell; p.boxed = false; return;
      case 'trap': this.traps.add(a.cell); return;
      case 'chain': this.roped.push(a.door); this.ropeCards.push(card); this.log(`${p.name} 用鐵鍊封住${M.doors[a.door].name}`, '', null, `${p.name} 用鐵鍊封住${M.doors[a.door].name}`, up); return;
      case 'web': t.next.web = true; return;
      case 'needle': t.next.stun = true; return;
      case 'circle':
        t.skipNext = true; t.trapped++; this.circles.push({ cell: t.pos, victim: t.id, card });
        p.cages++;
        return;
      case 'viewer': return this.peek(p, t, { hand: t.hand.map(c => c.k), mission: t.mission });
      case 'steal': {
        const c = t.hand[Math.floor(this.rng() * t.hand.length)];
        this.take(t, c.id);
        this.tell(t, `${p.name} 抽走了你的「${CARDS[c.k][0]}」`, { pop: `${p.name} 抽走你的${CARDS[c.k][0]}` });
        if (c.k !== 'virus') { p.hand.push(c); this.tell(p, `你抽到「${CARDS[c.k][0]}」`, { pop: `抽到${CARDS[c.k][0]}` }); return; }
        this.learn(p, t);
        return this.drawn(p, c);
      }
      case 'inspect': return this.inspect(p, t);
    }
  }
  peek(p, t, extra = {}) {
    this.learn(p, t);
    this.tell(p, `${t.name} 是${t.zombie ? '喪屍' : '人類'}`, { peek: { id: t.id, name: t.name, zombie: t.zombie, ...extra } });
  }
  // 只有人類能用：查對方的身分、互看任務牌，對方是還沒現身的喪屍就要現身。用得出這張牌就代表是人類，所以對方也會知道
  inspect(p, t) {
    this.peek(p, t, { mission: t.mission });
    this.tell(t, `${p.name} 是人類，任務是「${MISSIONS[p.mission].name}」`, { peek: { id: p.id, name: p.name, zombie: false, mission: p.mission } });
    if (t.zombie) this.reveal(t);
  }
  useAbility(p, a, u) {
    if (u.players && !u.players.includes(a.target)) fail('不能選這個人');
    const t = u.players && this.byId(a.target), z = p.zombie, name = ROLES[p.role][z ? 'z' : 'h'][0];
    this.log(`${p.name} ${t ? `對 ${t === p ? '自己' : t.name} ` : ''}使用${name}`, '', null, '', [[p, name, 'o'], ...({
      doctor: [[t, `+${t && t.maxHp - t.hp}🩸`, 'g']], messenger: [[p, '+6👟', 'b']], alchemist: [[t, '不能移動', 'r']], merchant: [[t, '不能交易', 'r']], detective: [[t, '被查驗', 'b']],
      priest: [[t, z ? '最多 3👟' : '跳過回合', 'r']], mage: [[p, '解除感染', 'g']],
    }[p.role] || [])]);
    if (z) p.zUses--; else p.hUses--;
    switch (p.role) {
      case 'doctor': t.hp = t.maxHp; return;
      case 'hunter': p.now.aim = true; return;
      case 'alchemist': t.next.stun = true; return;
      case 'messenger': p.now.bonus += 6; return;
      case 'merchant': t.next.lock = true; return;
      case 'detective': return this.peek(p, t);
      case 'priest': if (z) t.next.curse = true; else { t.skipNext = true; t.trapped++; } return;
      case 'mage': this.take(p, this.has(p, 'medkit').id); p.poison = null; return;
      case 'locksmith': if (!z) { p.extra = 1; return; } { const path = this.pullPath(p, t); return this.enter(t, path.find(c => this.traps.has(c)) ?? path.pop(), false); } // 中間有狗便便就停在那裡
    }
  }

  respond(pid, id, r) {
    const q = this.pending;
    if (!q || !(q.pids || [q.pid]).includes(pid) || q.id !== id) fail('這個詢問已經結束');
    if (q.pids) { this.tradeStep(q, pid, r && typeof r === 'object' ? r : {}); this.checkTasks(); return; }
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
    } else if (this.pending) { const q = this.pending; this.respond(q.pid, q.id, q.def); }
    else { this.log(`${this.cur.name} 時間到，自動結束回合`); this.endTurn(this.cur); this.checkTasks(); }
  }

  // ---------- 每位玩家看到的畫面 ----------
  view(pid) {
    const me = this.byId(pid), end = !!this.over;
    const q = this.pending, deal = q && q.pids, mineQ = q && me && (deal || [q.pid]).includes(pid);
    return {
      trails: this.trails, round: this.round, turnNo: this.turnNo, current: this.cur.id,
      waiting: deal ? (mineQ ? (q.sides[pid].ok ? deal.find(id => id !== pid) : pid) : deal[0]) : q ? q.pid : this.cur.id,
      trading: deal || null, // 正在交易的 2 個人；放了什麼、確認了沒有，別人都看不到
      pending: mineQ ? { id: q.id, kind: q.kind, data: deal ? this.tradeView(q, me) : q.data } : null,
      markers: [...this.markers.keys()], piles: [...this.piles].map(([c, a]) => [c, a.length]),
      traps: [...this.traps], circles: this.circles.map(c => c.cell), roped: [...this.roped],
      players: this.players.map(p => ({
        id: p.id, name: p.name, seat: p.seat, role: p.role, revealed: p.revealed, out: p.out, hp: p.hp, maxHp: p.maxHp,
        pos: p.out ? null : p.pos, cards: p.hand.length + (q && q.kind === 'antidote' && q.pid === p.id ? 1 : 0), poison: p.poison ? (p.poison.toxic ? 3 : 2) : 0,
        skip: p.skipNext, trapped: p.trapped, now: p.now, next: p.next, king: (p.king && p.revealed) || end ? p.king : undefined,
        ...(end ? { zombie: p.zombie, mission: p.mission, infectedBy: p.infectedBy, hand: p.hand.map(c => c.k) } : {}),
      })),
      me: me && {
        id: me.id, hand: me.hand, mission: me.mission, zombie: me.zombie, king: me.king, know: me.know,
        slayer: me.slayer, cages: me.cages, lab: me.lab, done: me.done, found: me.found, hUses: me.hUses, zUses: me.zUses, moved: me.moved, acted: me.acted, bites: me.bites,
        peeks: this.logs.filter(l => l.peek && l.to === pid).map(l => l.peek),
        legal: this.legal(me),
        undo: me === this.cur && !q && !end && this.undos.length > 0,
      },
      logs: this.logs.filter(l => !l.to || l.to === pid).slice(-200).map(({ to, tip, ...l }) => (tip && pid in tip ? { ...l, pop: tip[pid] } : l)),
      over: this.over,
    };
  }
}
function fx() { return { bonus: 0, slow: 0, web: false, stun: false, curse: false, lock: false, aim: false }; }
module.exports = { Game, RuleError };
