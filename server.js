'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const { Game, RuleError } = require('./game');
const bot = require('./bot');
const M = require('./map');
const D = require('./data');

const app = express();
const server = http.createServer(app);
// Node 預設閒置 5 秒就關閉連線，主機商（Render）的代理還在重複使用時會變成 502，所以延長
server.keepAliveTimeout = 120000;
server.headersTimeout = 125000; // 要比 keepAliveTimeout 長
// 每次更新都送整份畫面，和上一份幾乎一樣，壓縮後很小。網路短暫不穩時多等一下，不要太快當成斷線
const io = new Server(server, { maxHttpBufferSize: 2e4, perMessageDeflate: { threshold: 512 }, pingInterval: 20000, pingTimeout: 40000 });
const BOT_MS = Number(process.env.BOT_MS || 1100);

app.disable('x-powered-by');
app.get('/health', (_, res) => res.send('ok'));
// 前端畫圖需要的公開資料（牌名、地圖），不含任何牌局內容
// 網頁版本：更新網站後，還開著舊網頁的人重新連上時會自動重新整理
const VERSION = crypto.createHash('sha1').update(['app.js', 'words.js', 'voice.js', 'map-art.js', 'style.css', 'index.html'].map(f => fs.readFileSync(path.join(__dirname, 'public', f), 'utf8')).join('') + fs.readdirSync(path.join(__dirname, 'public/img')).map(f => f + crypto.createHash('sha1').update(fs.readFileSync(path.join(__dirname, 'public/img', f))).digest('hex')).join()).digest('hex').slice(0, 10);
app.get('/data.js', (_, res) => res.type('js').send(`window.DATA=${JSON.stringify({
  v: VERSION,
  floors: M.FLOORS, cells: M.cells, doors: M.doors, stairs: M.stairs, lifts: M.lifts, spots: M.spots, exits: M.exits, roles: D.ROLES,
  modes: D.MODES, copies: Object.fromEntries(Object.keys(D.MODES).map(m => [m, Object.fromEntries(D.HOMES.flatMap(o => o.cards).map(k => [k, D.copies(k, m)]))])),
  homes: D.HOMES, needs: Object.fromEntries(Object.entries(D.MISSIONS).map(([k, v]) => [k, v.look || v.need || []])),
  cards: Object.fromEntries(Object.entries(D.CARDS).map(([k, v]) => [k, v[0]])),
  types: Object.fromEntries(Object.entries(D.CARDS).map(([k, v]) => [k, v[2]])),
  range: D.RANGE, games: GAMES, missions: Object.fromEntries(Object.entries(D.MISSIONS).map(([k, v]) => [k, v.name])),
})}`));
app.use('/img', express.static(path.join(__dirname, 'public/img'), { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public')));

const LIMITS = [0, 90, 120, 180, 300];
const BOT_NAMES = ['小光', '阿月', '星野', '小雪', '阿樹', '晴天', '小葵', '阿瀾', '雲雀', '小楓', '阿岩', '若草'].map(n => n + '(AI)'); // 和狼人殺的 AI 玩家同名
const WAIT_OFF_MS = Number(process.env.WAIT_OFF_MS) || 120000; // 等待房間離線多久移出
const TRADE_MS = 90000; // 交易視窗的時限
const AWAY_MS = Number(process.env.AWAY_MS) || 60000; // 遊戲中離線多久由電腦代打
const GAME_OFF_MS = Number(process.env.GAME_OFF_MS) || 300000; // 遊戲中全員離線多久關閉房間
const MAX_PEOPLE = 30; // 一個房間最多幾人（含觀戰）
const VOICE_MAX = 12; // 房間語音同時說話的人數上限
// 語音連線用的 STUN／TURN：ICE_SERVERS（JSON 陣列）優先；否則 TURN_URL＋TURN_USER＋TURN_PASS；都沒有就只用公開 STUN（和狼人殺相同）
const ICE = (() => {
  const e = process.env;
  if (e.ICE_SERVERS) try { const a = JSON.parse(e.ICE_SERVERS); if (Array.isArray(a)) return a; } catch { console.error('ICE_SERVERS 不是合法的 JSON'); }
  return [{ urls: 'stun:stun.l.google.com:19302' }, ...(e.TURN_URL ? [{ urls: e.TURN_URL.split(',').map(x => x.trim()), username: e.TURN_USER || '', credential: e.TURN_PASS || '' }] : [])];
})();
let voiceSeq = 0;
const clean = (t, n) => String(t || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').trim().slice(0, n);
const fail = msg => { throw new RuleError(msg); };
const rng = () => crypto.randomInt(2 ** 32) / 2 ** 32;

// 之後要加新遊戲：在這裡加一筆，並讓 Room.start 建立對應的牌局
const GAMES = [{ id: 'zombie', name: '喪屍病毒', icon: '🧟', desc: '逃出淪陷的城市，小心身邊的喪屍', min: 4, max: 7 }];

// ---------- 帳號（只在記憶體，伺服器重啟就清空） ----------
const pickOne = a => a[crypto.randomInt(a.length)];
const users = new Map(); // 暱稱 -> { name, salt, hash, token, sock, room, seen }
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32);
function checkName(v) {
  if (typeof v !== 'string' || !v) fail('請輸入暱稱');
  if (/\s/.test(v) || clean(v, 99) !== v) fail('暱稱不能包含空白字元');
  if ([...v].length > 10) fail('暱稱最多 10 個字');
  if (v.startsWith('電腦')) fail('暱稱不能用「電腦」開頭');
  if (/[(（]AI[)）]$/i.test(v)) fail('暱稱不能用「(AI)」結尾');
  return v;
}

class Room {
  constructor(id, game, defName) { Object.assign(this, { id, kind: game, defName, chatId: 1, gameNo: 0 }); this.reset(); }
  reset() {
    for (const m of [...this.members || [], ...this.specs || []]) if (m.sock) out(m);
    Object.assign(this, { name: this.defName, members: [], specs: [], watchOpen: false, host: null, pw: null, capacity: this.kind.max, turnSec: 180, mode: 'normal', game: null, chat: [], talk: [], key: '', turnKey: '', deadline: 0, left: 0, scored: false, voice: new Map() });
  }
  get playing() { return !!this.game && !this.game.over; }
  get stage() { return !this.members.length ? 'empty' : this.playing ? 'game' : this.game ? 'over' : 'waiting'; }
  summary() {
    const h = this.members.find(m => m.id === this.host);
    return { id: this.id, game: this.kind.id, name: this.name, stage: this.stage, count: this.members.length, capacity: this.capacity, locked: !!this.pw, watch: this.watchOpen, watchers: this.specs.length, host: h ? h.name : null, players: this.members.filter(m => !m.bot).map(m => m.name) };
  }
  setPw(pw) { const v = typeof pw === 'string' ? pw.slice(0, 32) : ''; const salt = crypto.randomBytes(8); this.pw = v ? { salt, hash: hashPw(v, salt) } : null; }
  checkPw(pw) { if (this.pw && !crypto.timingSafeEqual(hashPw(String(pw || '').slice(0, 32), this.pw.salt), this.pw.hash)) fail('房間密碼錯誤'); }
  add(name, isBot) {
    if (this.playing) fail('遊戲進行中，無法加入');
    if (this.members.length >= this.capacity) fail('房間人數已滿');
    const twin = !isBot && this.members.find(b => b.bot && b.name === name + '(AI)'); // 真人叫「星野」時，「星野(AI)」換 1 個名字，說「星野」才知道是誰
    if (twin) twin.name = pickOne(this.botNames([name]));
    const m = { id: crypto.randomBytes(6).toString('hex'), name, bot: !!isBot, sock: null, total: 0, offAt: Date.now() };
    this.members.push(m);
    if (!this.host && !isBot) this.host = m.id;
    return m;
  }
  // 觀戰者（specs）沒有座位：不參加這局，只收得到公開資訊，下一局可以坐下
  addSpec(name) {
    if (this.members.length + this.specs.length >= MAX_PEOPLE) fail('房間人數已滿');
    const m = { id: crypto.randomBytes(6).toString('hex'), name, spec: true, bot: false, sock: null, total: 0, offAt: Date.now() };
    this.specs.push(m);
    return m;
  }
  seat(m, at = this.members.length) { this.specs = this.specs.filter(x => x !== m); m.spec = false; this.members.splice(at, 0, m); }
  unseat(m) { this.members = this.members.filter(x => x !== m); m.spec = true; m.proxy = false; this.specs.push(m); }
  remove(m) {
    if (m.spec) { this.specs = this.specs.filter(x => x !== m); return; }
    this.members = this.members.filter(x => x !== m);
    if (!this.members.some(x => !x.bot)) {
      const o = !this.playing && this.specs.find(x => x.sock); // 玩家都走了、還有人在觀戰：由觀戰者坐下當房主
      if (!o) return this.reset();
      if (this.members.length >= this.capacity) this.members.pop();
      this.seat(o, 0); this.say('', `${o.name} 坐下參加遊戲`, 1);
    }
    this.fixHost(true);
  }
  fixHost(now) {
    const h = this.members.find(m => m.id === this.host);
    if (h && (h.sock || (!now && Date.now() - h.offAt < 30000))) return;
    const o = this.members.find(m => !m.bot && m.sock);
    if (o) { this.host = o.id; this.say('', `房主轉移給 ${o.name}`, 1); } else if (!h) this.host = (this.members.find(m => !m.bot) || {}).id || null;
  }
  // 兩個互不相通的頻道：chat 是等待房間的「房間聊天」，talk 是遊戲畫面的公開發言（每場重新開始）。系統訊息照當下是不是在遊戲中決定
  // 電腦只更新自己記的事、沒有要說的話時，text 是空的，不送出訊息
  say(name, text, sys, inGame = this.playing) { if (!text || !text.trim()) return; const a = inGame ? this.talk : this.chat; a.push({ id: this.chatId++, name, text, sys }); if (a.length > 200) a.shift(); }
  // 上一場按了離開、到現在都沒回來的人：下一場不算他，他可能已經在別的房間
  dropGone() { const gone = this.members.filter(m => !m.bot && !m.sock && m.left); for (const m of gone) { this.say('', `${m.name} 離開房間`, 1); this.remove(m); } if (gone.length) this.push(); }
  start() {
    if (this.game && !this.game.over) throw new RuleError('遊戲已經開始');
    if (this.members.length < this.kind.min) fail(`至少要 ${this.kind.min} 人（可以加入 AI 玩家）`);
    if (!this.watchOpen && this.specs.length) {
      for (const m of this.specs) if (m.sock) { m.sock.emit('notice', '房主沒有開放觀戰，遊戲開始後已回到大廳'); out(m); }
      this.specs = [];
    }
    this.game = new Game(this.members, rng, this.mode);
    this.voice.clear(); // 等待房間的語音到此結束，遊戲中要說話再開麥克風
    this.replies = [];
    this.gameNo++; this.talk = []; this.scored = false; this.key = ''; this.idleAt = 0;
    for (const m of this.members) m.proxy = false;
  }
  // 時限：回合中等別人回應時，回合的時間會暫停
  clock() {
    const g = this.game;
    if (!g || g.over) { this.deadline = 0; return; }
    // 抽到病毒的詢問不能讓別人發現：時間照原本的回合繼續倒數，不另外計時
    const q = g.pending && g.pending.kind !== 'antidote' ? g.pending : null, key = `${this.gameNo}:${g.turnNo}:${q ? q.id : ''}`;
    if (key === this.key) return;
    const now = Date.now(), turn = `${this.gameNo}:${g.turnNo}`;
    if (this.turnKey !== turn) { this.turnKey = turn; this.left = this.turnSec * 1000; }
    else if (this.key.endsWith(':') && this.deadline) this.left = Math.max(20000, this.deadline - now);
    this.key = key;
    // 交易視窗在不限時的房間也有時限，才不會放了病毒後一直不確認
    this.deadline = q && q.kind === 'trade' ? now + TRADE_MS : !this.turnSec ? 0 : now + (q ? 30000 : this.left);
  }
  // 這個座位現在由電腦操作嗎：電腦玩家、自己開啟代打、按了離開、或離線太久
  auto(m) { return m.bot || m.proxy || (!m.sock && (m.left || Date.now() - m.offAt > AWAY_MS)); }
  botNames(no = []) { const ns = [...no, ...this.members.map(m => m.name)], free = BOT_NAMES.filter(x => !ns.includes(x) && !ns.includes(x.slice(0, -4))); return free; }
  setBots(n) {
    const bots = this.members.filter(m => m.bot);
    if (!Number.isInteger(n) || n < 0 || n > BOT_NAMES.length) fail('AI 玩家人數不正確');
    if (this.members.length - bots.length + n > this.capacity) fail('房間人數已滿');
    for (const b of bots.slice(n)) this.remove(b);
    for (let i = bots.length; i < n; i++) this.add(pickOne(this.botNames()), true);
    if (n !== bots.length) this.say('', n ? `房主設定 AI 玩家：${n} 位` : '房主移除了所有 AI 玩家', 1);
  }
  // 現在要動作的人。邀請逃出時好幾個人同時要回答，電腦操作的先答
  actor() {
    const g = this.game, q = g.pending, ids = q ? q.left || [q.pid] : [g.cur.id], ms = this.members.filter(m => ids.includes(m.id));
    return ms.find(m => this.auto(m)) || ms[0];
  }
  // 真人問「有什麼可以跟我換」「在哪裡交易」「你能來找我嗎」：電腦玩家過一下就回答，不必等輪到自己
  hearAsk(m, text) {
    const g = this.game, bots = this.members.filter(x => x.bot && x.id !== m.id), all = g.view(m.id).players, q = g.byId(m.id).out ? null : bot.asked(text, all.filter(p => !p.out && bots.some(b => b.id === p.id)), all.find(p => p.id === m.id), all);
    if (!q) return;
    // 叫的是真人（「小明你在哪裡」），電腦不搶著回答
    const named = x => text.includes(x.name.replace(/\(AI\)$/, ''));
    if (['offer', 'where', 'come', 'go', 'eta', 'goal', 'clear', 'rally', 'take', 'map', 'swap', 'card', 'drop'].includes(q.kind) && !q.who.some(named) && this.members.some(x => !x.bot && !x.spec && x.id !== m.id && named(x))) return;
    if (q.kind === 'drop' && !q.who.some(named)) return this.calloff(m.id, q.place.cards);
    if (q.kind === 'gave') this.calloff(m.id, q.place.list, q.who.map(p => p.id)); // 正要去找他拿的人不去了
    if (q.kind === 'report') g.report(m.id, q.place.cells);
    // 找病毒血清、找人幫忙：各自看自己的手牌決定，能幫的人回答（最多 2 位）；都沒有就 1 位說沒有。問「誰要繩索」時，都不需要就沒有人回答
    if (q.all) { const a = q.who.map(p => [p, bot.reply(g.view(p.id), m.id, q.kind, q.place)]) /* mute：問大家要不要，自己不需要就不出聲 */.filter(x => x[1] && !x[1].mute), yes = a.filter(x => x[1].yes).sort((x, y) => y[1].yes - x[1].yes); // 有血清的先說，再來是有急救箱的
      q.who = (['rally', 'off'].includes(q.kind) ? [...yes, ...a.filter(x => !x[1].yes)] : yes.length ? yes.slice(0, 2) : a.slice(0, 1)) /* 號召去出口：每一位都回答要不要跟，要跟的先說 */.map(([p, t]) => ({ ...p, t })); }
    for (const p of q.who) { this.replies = this.replies.filter(r => r.id !== p.id || r.by !== m.id); this.replies.push({ id: p.id, by: m.id, kind: q.kind, place: q.place, t: p.t }); }
    this.replyAt = Date.now() + BOT_MS;
  }
  tickReply(now) {
    if (!this.replies || !this.replies.length || now < this.replyAt) return;
    const { id, by, kind, place, t: ready } = this.replies.shift(), g = this.game, m = this.members.find(x => x.id === id), old = g.asks[id];
    this.replyAt = now + BOT_MS;
    const t = m && m.bot && this.members.some(x => x.id === by) && !g.byId(id).out && !g.byId(by).out && (ready || bot.reply(g.view(id), by, kind, place));
    if (!t) return;
    if (t.want) g.speak(id, { ...t, turn: old ? old.turn : -1 });
    if (t.follow) g.follow(by, t.follow); // 答應帶他走，就知道他會來
    this.say(m.name, t.text); this.push();
  }
  // 電腦換到缺的東西，馬上說不缺了；正要拿來給他的電腦取消碰面，也說一聲
  tickSettled(now) {
    const g = this.game;
    if (g.pending || now - (this.botAt || 0) < BOT_MS) return;
    for (const p of g.players) {
      const old = g.asks[p.id], m = old && !p.out && old.want.some(k => p.hand.some(c => c.k === k)) && this.members.find(x => x.id === p.id), t = m && m.bot && bot.settled(g.view(p.id));
      if (!t) continue;
      this.botAt = now; g.speak(p.id, { ...t, turn: old.turn }); this.say(m.name, t.text); this.calloff(p.id, t.ks); return this.push();
    }
  }
  // 約定馬上取消，才不會又往那裡走；話過一下再說
  calloff(by, ks, skip = []) {
    const g = this.game;
    for (const x of this.members) {
      const t = x.bot && x.id !== by && !skip.includes(x.id) && !g.byId(x.id).out && bot.calloff(g.view(x.id), by, ks), old = g.asks[x.id];
      if (!t) continue;
      if (t.want) g.speak(x.id, { ...t, turn: old ? old.turn : -1 });
      if (t.text) this.replies.push({ id: x.id, by, kind: 'drop', t: { text: t.text } }); this.replyAt = Date.now() + BOT_MS;
    }
  }
  // 剛被感染的電腦玩家馬上求救，不等輪到自己
  tickCry(now) {
    const g = this.game;
    if (g.pending || now - (this.botAt || 0) < BOT_MS) return;
    for (const p of g.players) {
      const m = p.poison && !p.out && this.members.find(x => x.id === p.id), t = m && m.bot && bot.cry(g.view(p.id)), old = g.asks[p.id];
      if (!t) continue;
      this.botAt = now; g.speak(p.id, { ...t, turn: old ? old.turn : -1 }); this.say(m.name, t.text); return this.push();
    }
  }
  // 交易視窗：兩個人都能動作，電腦操作的那一邊輪流做一個動作
  tickTrade(now) {
    const g = this.game, q = g.pending;
    if (this.deadline && now > this.deadline + 500) { g.timeout(); return this.push(); }
    if (now - (this.botAt || 0) < BOT_MS) return;
    for (const id of q.pids) {
      const m = this.members.find(x => x.id === id);
      if (m && !this.auto(m)) continue;
      const r = bot.answer(g.view(id));
      if (!r) continue;
      this.botAt = now;
      try { g.respond(id, q.id, r); } catch (e) { console.error('bot', e.message); g.timeout(); }
      return this.push();
    }
  }
  tick(now) {
    const g = this.game;
    if (!g || g.over) return;
    // 沒有任何真人在線：整局暫停（電腦也不動），有人回來再繼續
    if (!this.members.some(m => m.sock)) { this.idleAt = this.idleAt || now; return; }
    if (this.idleAt) { if (this.deadline) this.deadline += now - this.idleAt; this.idleAt = 0; this.push(); }
    this.tickReply(now); this.tickSettled(now); this.tickCry(now);
    const autos = this.members.filter(m => !m.bot && this.auto(m)).map(m => m.id).join();
    if (autos !== this.autos) { this.autos = autos; this.push(); }
    if (g.pending && g.pending.pids) return this.tickTrade(now);
    const m = this.actor(), ai = m && this.auto(m);
    if (!m || (!ai && this.deadline && now > this.deadline + 500)) { g.timeout(); this.push(); return; }
    if (ai && now - (this.botAt || 0) >= BOT_MS) {
      this.botAt = now;
      const v = g.view(m.id), t = m.bot && !g.pending && bot.talk(v); // 電腦玩家在回合開頭用聊天商量要換什麼；幫真人代打時不替他說話
      if (t) { g.speak(m.id, t); if (t.text) { this.say(m.name, t.text); if (t.nag) this.hearAsk(m, t.nag.text); this.push(); return; } } // 問的是電腦玩家，對方也會回答
      try {
        if (g.pending) g.respond(m.id, g.pending.id, bot.answer(v)); else g.act(m.id, bot.decide(v) || { type: 'end' });
      } catch (e) {
        console.error('bot', e.message);
        try { g.timeout(); } catch (e2) { console.error('bot timeout', e2.message); }
      }
      this.push();
    }
  }
  push() {
    const g = this.game;
    if (g && g.over && !this.scored) {
      this.scored = true;
      for (const r of g.over.rows) { const m = this.members.find(m => m.id === r.id); if (m) m.total += r.score; }
      this.keep();
    }
    this.clock();
    for (const id of this.voice.keys()) if (!this.canTalk(this.voicer(id))) this.voice.delete(id); // 離開、斷線、電腦代打：語音結束
    for (const m of [...this.members, ...this.specs]) if (m.sock) m.sock.emit('state', this.view(m));
    roomsChanged();
  }
  // 對戰紀錄（和狼人殺相同）：遊戲結束時替這局的每位真人存一份結算，人已經去了別的房間也看得到。只在記憶體，登出就清除，最多 5 局
  keep() {
    const g = this.game, players = g.players.map(p => ({ id: p.id, name: p.name, mission: p.mission, king: p.king, zombie: p.zombie, infectedBy: p.infectedBy, out: p.out, led: p.led, escaped: p.escaped }));
    const x = { id: `${this.id}:${this.gameNo}`, at: Date.now(), room: this.id, game: this.kind.id, name: this.name, over: g.over, players, totals: Object.fromEntries(this.members.map(m => [m.id, m.total])) };
    for (const m of this.members) {
      const u = !m.bot && users.get(m.name);
      if (u) { u.results = [{ ...x, you: m.id }, ...u.results || []].slice(0, 5); if (u.sock) u.sock.emit('results', u.results); }
    }
  }
  voicer(id) { return [...this.members, ...this.specs].find(x => x.id === id && !x.bot && x.sock); } // 能收聽語音的人：在線的真人和觀戰者
  canTalk(m) { return !!m && (!this.playing || (!m.spec && !m.proxy)); } // 遊戲中觀戰者只能聽，電腦代打中不能說
  view(m) {
    const game = this.game ? this.game.view(m.id) : null;
    if (m.proxy && game && game.me) { game.pending = null; game.me.legal = null; } // 代打中：不能操作，也不跳詢問
    return {
      id: this.id, name: this.name, locked: !!this.pw, capacity: this.capacity, min: this.kind.min, max: this.kind.max, you: m.id, host: this.host, turnSec: this.turnSec, mode: this.mode, gameNo: this.gameNo,
      members: this.members.map(x => ({ id: x.id, name: x.name, bot: !!x.bot, on: x.bot || !!x.sock, ai: this.playing && !x.bot && !!this.auto(x), total: x.total })),
      left: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      watchOpen: this.watchOpen, spec: !!m.spec, watchers: this.specs.map(x => ({ id: x.id, name: x.name, on: !!x.sock })),
      voice: { ice: ICE, speakers: [...this.voice].map(([id, vid]) => ({ id, vid, name: this.voicer(id).name })) }, // push 會先清掉不在線的人
      chat: this.chat.slice(-100), talk: this.talk.slice(-100), proxy: !!m.proxy, game,
    };
  }
}

const rooms = new Map(GAMES.flatMap(g => ['一號房', '二號房', '三號房'].map((n, i) => { const r = new Room(`${g.id}${i + 1}`, g, n); return [r.id, r]; })));
function out(m) { const u = users.get(m.name), k = m.sock; if (u && k) u.room = null; m.sock = null; if (k) k.emit('state', null); }
let lastRooms = '', roomsTimer = null;
const roomList = () => [...rooms.values()].map(r => r.summary());
function roomsChanged() {
  if (roomsTimer) return;
  roomsTimer = setImmediate(() => { roomsTimer = null; const j = JSON.stringify(roomList()); if (j !== lastRooms) { lastRooms = j; io.to('in').emit('rooms', JSON.parse(j)); } });
}
// 這個人在這個房間的座位（遊戲中按離開的人仍是那局的玩家），和他在每個房間的座位
const seatIn = (r, name) => { const m = r && [...r.members, ...r.specs].find(x => !x.bot && x.name === name); return m ? { r, m } : null; };
const seatsOf = name => [...rooms.values()].map(r => seatIn(r, name)).filter(Boolean);
// 登入時要回到哪裡（和狼人殺相同）：斷線前待的房間；沒有的話，就是最後加入、還在進行的那一局
const backTo = u => seatIn(rooms.get(u.room), u.name) || seatsOf(u.name).filter(s => s.r.playing && !s.m.spec).sort((a, b) => b.m.inAt - a.m.inAt)[0] || null;

io.on('connection', sock => {
  let me = null, tokens = 20, last = Date.now(), tries = 0;
  sock.emit('ver', VERSION);
  sock.on('hi', (_, ack) => { if (typeof ack === 'function') ack(); }); // 網頁切回來時問一聲，確認連線還在
  const user = () => { const u = me && users.get(me); if (!u || u.sock !== sock) fail('請重新登入'); return u; };
  const here = () => { const u = user(), r = u.room && rooms.get(u.room), m = r && [...r.members, ...r.specs].find(x => !x.bot && x.name === me); if (!m || m.sock !== sock) fail('你不在房間裡'); return { u, r, m }; };
  const host = () => { const x = here(); if (x.r.host !== x.m.id) fail('只有房主可以操作'); if (x.r.playing) fail('遊戲進行中'); return x; };
  const seated = () => { const x = here(); if (x.m.spec) fail('你正在觀戰，不能操作'); return x; };
  const target = (r, id) => [...r.members, ...r.specs].find(x => x.id === id) || fail('找不到這個人');
  const sit = (u, r, m) => { if (m.left && r.playing) r.say('', `${m.name} 重新加入遊戲`, 1); u.room = r.id; m.sock = sock; m.offAt = 0; m.left = false; m.inAt = Date.now(); r.fixHost(); r.push(); };
  const on = (ev, fn) => sock.on(ev, (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const now = Date.now(); tokens = Math.min(20, tokens + (now - last) / 150); last = now;
    if (tokens < 1) return reply({ error: '操作太快了' }); // 被擋的不扣額度，不然一直按會越鎖越久
    tokens--;
    try { reply({ ok: fn(data && typeof data === 'object' ? data : {}) || true }); } catch (e) {
      if (!(e instanceof RuleError)) console.error(ev, e);
      reply({ error: e instanceof RuleError ? e.message : '發生錯誤，請再試一次' });
    }
  });
  const enter = u => {
    if (me && me !== u.name) fail('請先登出');
    if (u.sock && u.sock !== sock) { const o = u.sock; u.sock = null; o.emit('kicked', '你的帳號已在其他裝置或分頁登入'); o.disconnect(true); }
    u.sock = sock; u.seen = Date.now(); me = u.name;
    sock.join('in');
    sock.emit('rooms', roomList());
    sock.emit('results', u.results || []);
    const s = backTo(u);
    if (s) sit(u, s.r, s.m); else { u.room = null; sock.emit('state', null); }
    return { name: me, token: u.token, room: s ? s.r.id : null, game: s ? s.r.kind.id : null };
  };

  on('login', d => {
    const n = checkName(d.name), pw = d.password;
    if (typeof pw !== 'string' || !pw) fail('請輸入斷線重連密碼');
    if (pw.length > 32) fail('密碼最多 32 個字元');
    if (++tries > 10) fail('嘗試太多次了，請重新整理頁面再試');
    let u = users.get(n);
    if (u) { if (!crypto.timingSafeEqual(hashPw(pw, u.salt), u.hash)) fail('這個暱稱有人使用了，或密碼錯誤'); } else {
      if (users.size >= 2000) fail('目前人數太多，請稍後再試');
      const salt = crypto.randomBytes(8);
      u = { name: n, salt, hash: hashPw(pw, salt), token: crypto.randomBytes(24).toString('hex'), sock: null, room: null, seen: Date.now() };
      users.set(n, u);
    }
    const r = enter(u); tries = 0; return r;
  });
  // 重新整理或斷線後自動登入。soft：新分頁沿用舊登入，若原分頁還開著就不搶
  on('auto', d => {
    const u = users.get(String(d.name));
    if (!u || typeof d.token !== 'string' || d.token !== u.token) fail('請重新登入');
    if (d.soft && u.sock && u.sock !== sock) fail('busy');
    return enter(u);
  });
  on('logout', () => {
    const u = user(), all = seatsOf(me);
    if (all.some(s => s.r.playing && !s.m.spec)) fail('你還有一局遊戲在進行，結束後才能登出');
    for (const s of all) { out(s.m); s.r.say('', `${me} 離開房間`, 1); s.r.remove(s.m); s.r.push(); }
    users.delete(u.name); sock.leave('in'); me = null;
  });
  on('create', d => {
    const u = user(), r = rooms.get(d.room) || fail('找不到房間');
    if (seatIn(rooms.get(u.room), me)) fail('你還在另一個房間裡，請先離開那個房間'); // 離開了的遊戲不算，可以再去別的房間
    if (r.members.length) fail('這個房間已經有人建立了');
    r.reset(); r.name = clean(d.name, 16) || r.defName; r.setPw(d.password);
    const m = r.add(me); r.say('', `${me} 建立了房間`, 1); sit(u, r, m);
  });
  on('join', d => {
    const u = user(), r = rooms.get(d.room) || fail('找不到房間'), s = seatIn(r, me);
    if (u.room !== r.id && seatIn(rooms.get(u.room), me)) fail('你還在另一個房間裡，請先離開那個房間');
    if (s) return void sit(u, r, s.m); // 回到自己原本的座位
    if (!r.members.length) fail('房間尚未建立');
    if (r.playing && !r.watchOpen) fail('遊戲進行中，房主沒有開放觀戰');
    r.checkPw(d.password);
    if (r.playing || r.members.length >= r.capacity) { // 遊戲中或座位已滿：成為觀戰者
      const m = r.addSpec(me); r.say('', `${me} 加入觀戰`, 1);
      if (r.playing) for (const x of r.members) if (x.sock) x.sock.emit('notice', `${me} 加入觀戰`, true);
      return void sit(u, r, m);
    }
    const m = r.add(me); r.say('', `${me} 加入房間`, 1); sit(u, r, m);
  });
  on('leave', () => {
    const { r, m } = here();
    out(m); m.offAt = Date.now();
    if (r.playing && !m.spec) { m.left = true; r.say('', `${me} 離開了遊戲畫面，先由電腦代打`, 1); r.fixHost(true); } else { r.say('', `${me} 離開房間`, 1); r.remove(m); }
    r.push();
  });
  on('spectate', d => { // 等待時選擇觀戰或坐下
    const { r, m } = here(), want = !!d.on;
    if (r.playing) fail('遊戲進行中不能更換');
    if (want === !!m.spec) return;
    if (want) { if (r.host === m.id) fail('房主要參加遊戲，請先轉移房主'); r.unseat(m); } else { if (r.members.length >= r.capacity) fail('座位已滿'); r.seat(m); }
    r.say('', want ? `${me} 改為觀戰` : `${me} 坐下參加遊戲`, 1); r.push();
  });
  on('watch', d => { const { r } = host(), want = !!d.on; if (want === r.watchOpen) return; r.watchOpen = want; r.say('', want ? '房主開放觀戰' : '房主關閉觀戰', 1); r.push(); });
  on('bots', d => { const { r } = host(); r.setBots(d.count); r.push(); });
  on('proxy', d => {
    const { r, m } = seated(), want = !!d.on;
    if (!r.playing) fail('遊戲進行中才能使用電腦代打');
    if (want === !!m.proxy) return;
    m.proxy = want;
    if (!want && r.deadline) r.deadline = Math.max(r.deadline, Date.now() + 20000); // 接回來時至少有 20 秒
    r.say('', want ? `${me} 開啟電腦代打` : `${me} 取消電腦代打，自己操作`, 1); r.push();
  });
  on('kick', d => {
    const { r, m } = here(), t = target(r, d.id);
    if (r.host !== m.id) fail('只有房主可以操作');
    if (r.playing && !t.spec) fail('遊戲進行中只能移除觀戰者');
    if (t === m) fail('不能移除自己');
    if (t.sock) { t.sock.emit('notice', '你被房主移出房間'); out(t); }
    r.say('', `${t.name} 被移出房間`, 1); r.remove(t); r.push();
  });
  on('transfer', d => { const { r, m } = host(), t = target(r, d.id); if (t.bot || !t.sock) fail('只能轉移給在線的玩家');
    if (t.spec) { const at = r.members.indexOf(m); if (r.members.length >= r.capacity) { r.unseat(m); r.seat(t, at); } else r.seat(t); } // 房主一定要參加遊戲：座位滿了就互換
    r.host = t.id; r.say('', `房主轉移給 ${t.name}`, 1); r.push(); });
  on('opts', d => {
    const { r } = host();
    if (LIMITS.includes(d.turnSec)) r.turnSec = d.turnSec;
    if (typeof d.mode === 'string' && Object.hasOwn(D.MODES, d.mode)) r.mode = d.mode;
    if (Number.isInteger(d.capacity)) { if (d.capacity < Math.max(r.kind.min, r.members.length) || d.capacity > r.kind.max) fail('人數上限不能低於目前人數'); r.capacity = d.capacity; }
    if (typeof d.name === 'string') r.name = clean(d.name, 16) || r.defName;
    if (typeof d.password === 'string') r.setPw(d.password);
    r.push();
  });
  on('start', () => { const { r } = host(); r.dropGone(); r.start(); r.push(); });
  on('act', d => { const { r, m } = seated(); if (!r.game) fail('遊戲還沒開始'); if (m.proxy) fail('電腦代打中，請先取消代打'); r.game.act(m.id, d); r.push(); });
  on('respond', d => { const { r, m } = seated(); if (!r.game) fail('遊戲還沒開始'); if (m.proxy) fail('電腦代打中，請先取消代打'); r.game.respond(m.id, d.id, d.r); r.push(); });
  on('chat', d => { const { r, m } = here(); if (m.spec && r.playing) fail('觀戰中不能發言'); const t = String(d.text || '').trim().slice(0, 200); if (t) { if (r.playing) { const h = bot.hear(t, r.game.asks[m.id], r.game.players.filter(p => p.id !== m.id), r.game.asks, !!r.game.byId(m.id).poison, { round: r.game.round, pos: r.game.byId(m.id).pos, roped: r.game.roped }); if (h) r.game.speak(m.id, h); } r.say(me, t, 0, r.playing || (!!r.game && d.game === true)); if (r.playing) r.hearAsk(m, t); r.push(); } });
  // 語音：等待房間、遊戲中、遊戲結束後都能開／關麥克風。聲音在玩家之間直接傳，這裡只轉送連線協調訊息
  on('voice', d => {
    const { r, m } = here(), want = !!d.on;
    if (want === r.voice.has(m.id)) return;
    if (want) {
      if (!r.canTalk(m)) fail(m.spec ? '觀戰中只能收聽' : '電腦代打中不能說話，請先取消代打');
      if (r.voice.size >= VOICE_MAX) fail(`同時說話的人數已滿（最多 ${VOICE_MAX} 人），請稍後再試`);
      r.voice.set(m.id, ++voiceSeq);
    } else r.voice.delete(m.id);
    r.push();
  });
  let rtcN = 0, rtcAt = 0;
  sock.on('rtc', d => { // 訊息又多又急，另外限流：每秒最多 200 則
    const now = Date.now(); if (now - rtcAt > 1000) { rtcAt = now; rtcN = 0; }
    if (++rtcN > 200 || !d || typeof d.to !== 'string' || !d.data || typeof d.data !== 'object') return;
    let x; try { x = here(); } catch { return; }
    const { r, m } = x, t = d.to !== m.id && r.voicer(d.to), vid = r.voice.get(d.data.toSpk ? d.to : m.id); // 只在說話的人和收聽的人之間轉送
    if (t && vid) t.sock.emit('rtc', { from: m.id, vid, data: d.data });
  });
  sock.on('disconnect', () => {
    const u = me && users.get(me);
    if (!u || (u.sock && u.sock !== sock)) return;
    u.sock = null; u.seen = Date.now();
    const s = seatIn(rooms.get(u.room), me);
    if (s && s.m.sock === sock) { s.m.sock = null; s.m.offAt = Date.now(); s.r.push(); }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (!r.members.length) continue;
    try { r.tick(now); } catch (e) { console.error('tick', e); }
    const h = r.host; r.fixHost(); if (h !== r.host) r.push();
    if (!r.playing) for (const m of [...r.members]) if (!m.bot && !m.sock && now - m.offAt > WAIT_OFF_MS) { r.remove(m); r.push(); }
    for (const m of [...r.specs]) if (!m.sock && now - m.offAt > WAIT_OFF_MS) { r.remove(m); r.push(); }
    if (r.members.length && r.members.every(m => m.bot || (!m.sock && now - m.offAt > GAME_OFF_MS))) { r.reset(); roomsChanged(); }
  }
  for (const [n, u] of users) if (!u.sock && now - u.seen > 1800000 && !seatsOf(n).length) users.delete(n);
}, 250).unref();

if (require.main === module) server.listen(process.env.PORT || 3000, () => console.log(`喪屍病毒 http://localhost:${server.address().port}`));
module.exports = { server, rooms, users, io };
