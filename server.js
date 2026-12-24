'use strict';
const http = require('http');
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
const io = new Server(server, { maxHttpBufferSize: 2e4 });
const BOT_MS = Number(process.env.BOT_MS || 1100);

app.disable('x-powered-by');
app.get('/health', (_, res) => res.send('ok'));
// 前端畫圖需要的公開資料（牌名、地圖），不含任何牌局內容
app.get('/data.js', (_, res) => res.type('js').send(`window.DATA=${JSON.stringify({
  floors: M.FLOORS, cells: M.cells, doors: M.doors, spots: M.spots, exits: M.exits, roles: D.ROLES,
  cards: Object.fromEntries(Object.entries(D.CARDS).map(([k, v]) => [k, v[0]])),
  types: Object.fromEntries(Object.entries(D.CARDS).map(([k, v]) => [k, v[2]])),
  missions: Object.fromEntries(Object.entries(D.MISSIONS).map(([k, v]) => [k, v.name])),
})}`));
app.use('/img', express.static(path.join(__dirname, 'public/img'), { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map();
const LIMITS = [0, 90, 120, 180, 300];
const BOT_NAMES = ['阿呆', '小骨', '夜貓', '老墓', '蝙蝠', '烏鴉'];
const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim().slice(0, 10);

function newCode() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  let c;
  do c = Array.from({ length: 4 }, () => abc[crypto.randomInt(abc.length)]).join(''); while (rooms.has(c));
  return c;
}
const rng = () => crypto.randomInt(2 ** 32) / 2 ** 32;

class Room {
  constructor(code) {
    Object.assign(this, { code, members: [], host: null, turnSec: 180, game: null, gameNo: 0, chat: [], chatId: 1, key: '', deadline: 0, left: 0, seen: Date.now(), scored: false });
  }
  add(name, isBot) {
    if (this.members.length >= 7) throw new RuleError('房間已滿（最多 7 人）');
    if (this.game && !this.game.over) throw new RuleError('遊戲進行中，請等這一場結束');
    if (this.members.some(m => m.name === name)) throw new RuleError('這個暱稱已經有人用了');
    const m = { id: crypto.randomBytes(6).toString('hex'), token: crypto.randomBytes(18).toString('hex'), name, bot: isBot, sock: null, total: 0, offAt: 0 };
    this.members.push(m);
    if (!this.host && !isBot) this.host = m.id;
    return m;
  }
  remove(id) {
    this.members = this.members.filter(m => m.id !== id);
    this.fixHost();
  }
  fixHost() {
    const h = this.members.find(m => m.id === this.host);
    if (h && (h.sock || Date.now() - h.offAt < 30000)) return;
    const o = this.members.find(m => !m.bot && m.sock);
    if (o) this.host = o.id; else if (!h) this.host = null;
  }
  say(name, text, sys) { this.chat.push({ id: this.chatId++, name, text, sys }); if (this.chat.length > 200) this.chat.shift(); }
  start() {
    if (this.game && !this.game.over) throw new RuleError('遊戲已經開始');
    if (this.members.length < 4) throw new RuleError('至少要 4 人（可以加入電腦玩家）');
    this.game = new Game(this.members, rng);
    this.gameNo++; this.scored = false; this.key = '';
  }
  // 時限：回合中等別人回應時，回合的時間會暫停
  clock() {
    const g = this.game;
    if (!g || g.over) { this.deadline = 0; return; }
    const q = g.pending, key = `${this.gameNo}:${g.turnNo}:${q ? q.id : ''}`;
    if (key === this.key) return;
    const now = Date.now(), turn = `${this.gameNo}:${g.turnNo}`;
    if (this.turnKey !== turn) { this.turnKey = turn; this.left = this.turnSec * 1000; }
    else if (this.key.endsWith(':') && this.deadline) this.left = Math.max(20000, this.deadline - now);
    this.key = key; this.keyAt = now;
    this.deadline = !this.turnSec ? 0 : now + (q ? (q.kind === 'offer' ? 60000 : 30000) : this.left);
  }
  actor() { const g = this.game; return this.members.find(m => m.id === (g.pending ? g.pending.pid : g.cur.id)); }
  tick(now) {
    const g = this.game;
    if (!g || g.over) return;
    const m = this.actor();
    // 離線超過 60 秒的人自動用預設行動，避免卡住（不限時的房間也一樣）
    const away = !m || (!m.bot && !m.sock && now - Math.max(m.offAt, this.keyAt || 0) > (now - m.offAt > 60000 ? 5000 : 60000));
    if (away || (this.deadline && now > this.deadline + 500 && !(m && m.bot))) { g.timeout(); this.push(); return; }
    if (m && m.bot && now - (this.botAt || 0) >= BOT_MS) {
      this.botAt = now;
      const v = g.view(m.id);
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
    this.seen = Date.now();
    const g = this.game;
    if (g && g.over && !this.scored) {
      this.scored = true;
      for (const r of g.over.rows) { const m = this.members.find(m => m.id === r.id); if (m) m.total += r.score; }
    }
    this.clock();
    for (const m of this.members) if (m.sock) m.sock.emit('state', this.view(m));
  }
  view(m) {
    return {
      code: this.code, you: m.id, host: this.host, turnSec: this.turnSec, gameNo: this.gameNo,
      members: this.members.map(x => ({ id: x.id, name: x.name, bot: !!x.bot, on: x.bot || !!x.sock, total: x.total })),
      left: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      chat: this.chat.slice(-100), game: this.game ? this.game.view(m.id) : null,
    };
  }
}

io.on('connection', sock => {
  let room = null, me = null, tokens = 20, last = Date.now();
  const attach = (r, m) => {
    if (m.sock && m.sock !== sock) { m.sock.emit('replaced'); m.sock.disconnect(true); }
    room = r; me = m; m.sock = sock; m.offAt = 0;
    r.fixHost(); r.push();
    return { code: r.code, token: m.token };
  };
  const need = () => { if (!room || !me || me.sock !== sock) throw new RuleError('請先加入房間'); };
  const host = () => { need(); if (room.host !== me.id) throw new RuleError('只有房主可以操作'); };
  const idle = () => { if (room.game && !room.game.over) throw new RuleError('遊戲進行中'); };
  const on = (ev, fn) => sock.on(ev, (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const now = Date.now(); tokens = Math.min(20, tokens + (now - last) / 150); last = now;
    if (--tokens < 0) return reply({ error: '操作太快了' });
    try { reply({ ok: fn(data && typeof data === 'object' ? data : {}) || true }); } catch (e) {
      if (!(e instanceof RuleError)) console.error(ev, e);
      reply({ error: e instanceof RuleError ? e.message : '發生錯誤，請再試一次' });
    }
  });
  const name = d => cleanName(d.name) || (() => { throw new RuleError('請輸入暱稱'); })();

  on('create', d => {
    if (room) throw new RuleError('你已經在房間裡');
    if (rooms.size >= 200) throw new RuleError('房間太多了，請稍後再試');
    const n = name(d), r = new Room(newCode());
    rooms.set(r.code, r);
    return attach(r, r.add(n));
  });
  on('join', d => {
    if (room) throw new RuleError('你已經在房間裡');
    const r = rooms.get(String(d.code || '').trim().toUpperCase());
    if (!r) throw new RuleError('找不到這個房間');
    const m = r.add(name(d));
    r.say('', `${m.name} 加入房間`, 1);
    return attach(r, m);
  });
  on('resume', d => {
    const r = rooms.get(String(d.code || '').toUpperCase()), m = r && r.members.find(x => !x.bot && x.token === d.token);
    if (!m) throw new RuleError('房間已經不存在');
    return attach(r, m);
  });
  on('leave', () => {
    need(); idle();
    const r = room, m = me;
    room = me = null; m.sock = null;
    r.remove(m.id); r.say('', `${m.name} 離開房間`, 1);
    r.push();
  });
  on('bot', () => {
    host(); idle();
    const n = BOT_NAMES.map(x => '電腦' + x).find(x => !room.members.some(m => m.name === x));
    if (!n) throw new RuleError('電腦玩家已達上限');
    room.add(n, true); room.push();
  });
  on('kick', d => {
    host(); idle();
    const m = room.members.find(x => x.id === d.id);
    if (!m || m === me) throw new RuleError('不能移除這個人');
    if (m.sock) { m.sock.emit('kicked'); m.sock.disconnect(true); }
    room.remove(m.id); room.push();
  });
  on('opts', d => { host(); idle(); if (LIMITS.includes(d.turnSec)) room.turnSec = d.turnSec; room.push(); });
  on('start', () => { host(); room.start(); room.push(); });
  on('act', d => { need(); if (!room.game) throw new RuleError('遊戲還沒開始'); room.game.act(me.id, d); room.push(); });
  on('respond', d => { need(); if (!room.game) throw new RuleError('遊戲還沒開始'); room.game.respond(me.id, d.id, d.r); room.push(); });
  on('chat', d => { need(); const t = String(d.text || '').trim().slice(0, 200); if (t) { room.say(me.name, t); room.push(); } });
  sock.on('disconnect', () => {
    if (me && me.sock === sock) { me.sock = null; me.offAt = Date.now(); room.push(); }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    try { r.tick(now); } catch (e) { console.error('tick', e); }
    const h = r.host; r.fixHost(); if (h !== r.host) r.push();
    // 等待房間離線 2 分鐘就移除；全員離線 15 分鐘關閉房間
    if (!r.game || r.game.over) for (const m of [...r.members]) if (!m.bot && !m.sock && now - m.offAt > 120000) { r.remove(m.id); r.push(); }
    const humans = r.members.filter(m => !m.bot);
    if (!humans.length || humans.every(m => !m.sock && now - m.offAt > 900000)) rooms.delete(r.code);
  }
}, 250).unref();

if (require.main === module) server.listen(process.env.PORT || 3000, () => console.log(`病毒殭屍 http://localhost:${server.address().port}`));
module.exports = { server, rooms, io };
