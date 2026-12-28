'use strict';
const D = window.DATA, $ = s => document.querySelector(s);
const sock = io({ reconnectionDelay: 500, reconnectionDelayMax: 3000, rememberUpgrade: true }); // rememberUpgrade：接回來時直接用上次成功的快速連線方式
let S = null, U = null, rooms = [], gameSel = null, backAt = '', mode = null, sel = null, place = null, // place 是手動切換去看的房間，null 表示跟著目前輪到的人
   got = 0, tapAt = null, // tapAt 上次點地圖的螢幕位置
  tab = null; // 遊戲中下方橫列打開的資訊：task 角色與任務、items 物品、map 地圖、people 遊戲玩家、log 遊戲紀錄
let seen = { game: 0, log: 0, pend: 0, over: 0, turn: '', chat: 0 }, busy = false, loginErr = '';
const seeGame = () => !!(S && S.game && (S.game.me || S.spec)); // 有遊戲畫面可看：玩家或觀戰者
const gid = () => `${S.id}:${S.gameNo}`;
const inPlay = () => seeGame() && !(S.game.over && backAt === gid()); // 正在看遊戲畫面；不是的話就在等待房間

function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className += ' ' + v; else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false).map(k => (k instanceof Node ? k : String(k))));
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
const s = (t, a, ...k) => { const e = document.createElementNS(NS, t); for (const x in a) if (a[x] !== undefined) x === 'onclick' ? e.addEventListener('click', a[x]) : e.setAttribute(x, a[x]); e.append(...k.filter(Boolean)); return e; };
const pic = n => `/img/${n}.webp?v=${D.v}`; // 帶版本：圖片更新後不會拿到瀏覽器存的舊圖
const img = (n, alt = '') => h('img', { src: pic(n), alt });
const cardImg = k => img('card-' + k, D.cards[k]);
const btn = (t, f, c = '', o = {}) => h('button', { onclick: f, class: c, type: 'button', ...o }, t);

// 通知：只有短短的文字。open：大家都看得到的事，最多同時 3 則，不擠掉自己的通知
// mine：別人對你做的事，用不同顏色，停留久一點；畫面沒開著（切到別的 App）就等回來才開始算時間
function toast(t, bad, open, mine) {
  const e = h('div.toast', { class: (bad ? 'bad ' : '') + (open ? 'pop' : mine ? 'mine' : '') }, t), old = document.querySelectorAll('#toasts .pop');
  if (open && old.length > 2) old[0].remove();
  $('#toasts').append(e); seatToasts();
  const go = () => setTimeout(() => e.remove(), mine ? 7000 : 4000);
  if (mine && document.hidden) document.addEventListener('visibilitychange', go, { once: true }); else go();
}
// 通知都在畫面下方。遊戲中放在下方橫列的上面；聊天橫跨畫面時（手機、平板）再往上，不蓋住聊天
function seatToasts() {
  const talk = $('.game .talk'), low = talk && (getComputedStyle(talk).position === 'absolute' ? $('.dock') : $('.game .lwrap'));
  $('#toasts').style.bottom = low ? Math.round(innerHeight - low.getBoundingClientRect().top) + 8 + 'px' : '';
}
function send(ev, data, ok) {
  if (busy) return;
  const wait = on => { busy = on; document.body.classList.toggle('wait', on); };
  wait(true); const free = setTimeout(() => wait(false), 5000);
  sock.emit(ev, data, r => { clearTimeout(free); wait(false); if (r.error) { if (U) toast(r.error, 1); if (ok) ok(null, r.error); } else if (ok) ok(r.ok); });
}
// 送出動作。走路先在自己的畫面走過去，不等伺服器；伺服器不同意時再退回來
function act(a) {
  if (busy) return;
  let old = null;
  mode = sel = place = null;
  if (a.type === 'move' && L()) {
    old = S; S = structuredClone(S);
    const g = G(), l = L(), n = l.dist[a.cell], p = me();
    startWalk(p.id, p.pos, a.cell); p.pos = a.cell; g.me.moved = true;
    g.me.legal = { ...l, moves: [], takes: [], piles: [], weapons: {}, bite: [], trade: [], cards: {}, unrope: false, kingFlip: [], ability: null, mission: null, invite: [], byExit: false, max: l.max - n, used: l.used + n, wait: true };
    render();
  }
  const mid = S;
  send('act', a, (r, e) => { if (e && old && S === mid) { S = old; render(); } });
}

// ---------- 對話框 ----------
let dlgKey = null, memOpen = true; // memOpen：等待房間的成員名單有沒有展開
function dialog(key, body, o = {}) {
  dlgKey = key;
  const d = h('div.dlg', { class: o.wide === 'result' ? 'result' : o.wide ? 'wide' : o.cls || '', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 }, body);
  const v = h('div.veil', { onclick: e => { if (e.target === v && !o.must) close(); } }, d);
  $('#layer').replaceChildren(v); d.focus({ preventScroll: true });
}
function close() { dlgKey = null; $('#layer').replaceChildren(); if (S && S.game) later(); }
addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (!dlgKey) { if (tab) openTab(null); } else if (!dlgKey.startsWith('must')) close(); });
const foot = (...b) => h('div.foot', {}, b);
const zoom = (pics, ...extra) => dialog('zoom', [h('div.cards.big', {}, pics.map(p => img(p))), extra, foot(btn('關閉', close))], { wide: pics.length > 1 });
function pickPlayers(title, ids, cb) {
  dialog('pick', [h('h2', {}, title), h('div.choice', {}, ids.map(id => { const p = P(id); return btn(`${p.name}（${D.roles[p.role].name}，${p.hp} 滴血）`, () => { close(); cb(id); }); })), foot(btn('取消', close))]);
}
function confirmBox(title, text, yes, f, cls = 'bad', o) { dialog('confirm', [h('h2', {}, title), h('p', { style: 'margin:0' }, text), foot(btn('取消', close), btn(yes, () => { close(); f(); }, cls))], o); }
// ---------- 登入 ----------
const store = (k, v) => { try { return v === undefined ? k.vz2 : v === null ? k.removeItem('vz2') : (k.vz2 = v); } catch { return null; } };
const saved = () => { try { return JSON.parse(store(sessionStorage) || store(localStorage) || 'null'); } catch { return null; } };
const save = x => { const j = JSON.stringify(x); store(sessionStorage, j); store(localStorage, j); };
const forget = () => { store(sessionStorage, null); store(localStorage, null); };
function entered(r) {
  U = { name: r.name }; loginErr = ''; save({ name: r.name, token: r.token });
  if (r.game) gameSel = r.game;
  if (seeGame()) { news(); render(); later(); } else render();
}
function signedOut(msg) { results = []; U = null; S = null; gameSel = null; loginErr = msg || ''; wipe(); render(); }
function wipe() { dlgKey = null; $('#layer').replaceChildren(); mode = sel = null; queue.length = 0; seen = { ...seen, game: '', over: '', pend: 0, turn: '', chat: 0 }; }
const cardArt = n => h('span.hero', { 'aria-hidden': 'true' }, img('card-' + n)); // 小卡上半部的圖：登入卡用 card-table，選擇遊戲卡和大廳橫幅用 card-遊戲id（加新遊戲時要多放一張）
const SITE = '桌遊俱樂部'; // 網站名稱（登入、選擇遊戲）；各遊戲的名稱在 server.js 的 GAMES
function loginView() {
  const nm = h('input', { id: 'nm', maxLength: 10, autocomplete: 'username', placeholder: '例如：小明', value: $('#nm') ? $('#nm').value : (saved() || {}).name || '' });
  const pw = h('input', { id: 'pw', type: 'password', maxLength: 32, autocomplete: 'current-password', placeholder: '例如：1234', value: $('#pw') ? $('#pw').value : '' });
  const err = h('div.err', { role: 'alert' }, loginErr);
  const go = e => {
    e.preventDefault(); err.textContent = '';
    if (!nm.value) { err.textContent = '請輸入暱稱'; return nm.focus(); }
    if (!pw.value) { err.textContent = '請輸入斷線重連密碼'; return pw.focus(); }
    if (!sock.connected) sock.connect();
    send('login', { name: nm.value, password: pw.value }, (r, e2) => { if (r) entered(r); else err.textContent = e2; });
  };
  $('#app').replaceChildren(h('main.v-login', {}, h('form.login-card', { onsubmit: go }, cardArt('table'), h('h1', {}, SITE), h('p', {}, '請輸入你的暱稱與密碼'),
    h('label', { htmlFor: 'nm' }, '暱稱'), nm, h('label', { htmlFor: 'pw' }, '斷線重連密碼'), pw, h('button.go', { type: 'submit' }, '進入遊戲'), err,
    h('p.tip', {}, '提示：玩家在遊戲中斷線或關閉網頁，使用相同的暱稱和密碼登入會自動接回遊戲。'))));
  document.title = SITE;
}
const chip = () => btn('👤 ' + U.name + (S && S.spec ? '・觀戰中' : ''), showHistory, 'chip', { title: '查看我的對戰紀錄' });
const topbar = (title, ...b) => h('header.topbar', {}, h('h1', {}, title), chip(), b); // 大廳：暱稱在按鈕左邊
const roombar = (...b) => h('header.topbar', {}, h('h1', {}, (S.locked ? '🔒 ' : '') + S.name), b, chip()); // 房間與遊戲：暱稱在最右邊
const logout = () => confirmBox('要登出嗎？', '登出後暱稱會釋放，別人就可以使用。', '登出', () => send('logout', {}, r => { if (r) { forget(); signedOut(); } }), 'go', { cls: 'wood' }); // 木桌配色，和登入頁一致

// ---------- 選擇遊戲、大廳 ----------
function pickView() {
  $('#app').replaceChildren(topbar('🎲 選擇遊戲', btn('登出', logout)), h('main.game-pick', {}, D.games.map(g => {
    const busyR = rooms.filter(r => r.game === g.id && r.count), mine = busyR.some(r => r.players.includes(U.name));
    return btn([cardArt(g.id), h('span.pick-icon', { 'aria-hidden': 'true' }, g.icon), h('span.pick-name', {}, g.name), h('span.pick-desc', {}, g.desc), h('span.pick-desc', {}, mine ? '你還有一局在進行，點進去重新加入' : `${g.min}～${g.max} 人${busyR.length ? `・${busyR.length} 個房間使用中` : ''}`)], () => { gameSel = g.id; render(); }, 'pick-card t-' + g.id);
  })));
  document.title = '選擇遊戲 - ' + SITE;
}
const STAGE = { empty: '空房間', waiting: '等待玩家中', game: '遊戲進行中', over: '等待下一場' };
// 單一欄位的彈窗：版面和狼人殺的彈窗相同
function ask(title, f, yes, cb) {
  const inp = h('input', { type: f.type || 'text', maxLength: f.max || 32, placeholder: f.ph || '', autocomplete: 'off' });
  dialog('form', h('form', { onsubmit: e => { e.preventDefault(); close(); cb(inp.value); } }, h('h2', {}, title), h('label', {}, f.label, inp), foot(btn('取消', close, 'ghost'), h('button.go', { type: 'submit' }, yes))), { cls: 'ask' });
  inp.focus();
}
function enterRoom(r) {
  if (r.players.includes(U.name)) return send('join', { room: r.id });
  if (r.stage === 'empty') return ask(`建立 ${r.name}`, { label: '房間密碼（空白則不上鎖）', type: 'password' }, '建立', password => send('create', { room: r.id, password }));
  if (r.stage === 'game' && !r.watch) return toast('遊戲進行中，房主沒有開放觀戰', 1);
  const yes = r.stage === 'game' || r.count >= r.capacity ? '觀戰' : '加入';
  if (r.locked) return ask(`${yes} ${r.name}`, { label: '請輸入房間密碼', type: 'password' }, yes, password => send('join', { room: r.id, password }));
  send('join', { room: r.id });
}
// 規則書：內容來自 rules.html，在同一頁用彈窗打開；每個 h2 一段，排版和狼人殺的遊戲規則相同
let rulesDoc = null;
async function showRules() {
  try {
    if (!rulesDoc) { const r = await fetch('/rules.html'); if (!r.ok) throw Error(r.status); rulesDoc = new DOMParser().parseFromString(await r.text(), 'text/html').body; }
  } catch { return toast('規則書載入失敗，請再試一次', 1); }
  if (dlgKey) return; // 載入時已經跳出別的視窗
  const body = h('div.info-body'); let box = h('div.rule', {}, h('h4', {}, '遊戲介紹'));
  for (const e of rulesDoc.children) {
    if (e.tagName === 'H1') continue;
    if (e.tagName === 'H2') { body.append(box); box = h('div.rule', {}, h('h4', {}, e.textContent)); } else box.append(e.cloneNode(true));
  }
  body.append(box);
  dialog('zoom', [h('h2', {}, '📖 遊戲規則'), body, foot(btn('我知道了', close, 'go'))], { cls: 'book' });
}
function showRoles() { dialog('zoom', [h('h2', {}, '角色介紹'), h('p', { style: 'margin:0' }, '每個角色左邊是人類能力，右邊是現身成喪屍後的能力。'), h('div.pairs', {}, Object.keys(D.roles).map(k => h('div', {}, img('role-' + k, D.roles[k].name), img(`role-${k}-z`, D.roles[k].name + '（喪屍）')))), foot(btn('關閉', close))], { wide: 1 }); }
// 觀戰的眼睛圖示（和狼人殺相同）：多一槓＝房主不開放觀戰
function eye(on) {
  const t = on ? '房主開放觀戰' : '房主禁止觀戰';
  return h('span.eye', { class: on ? '' : 'off', title: t, role: 'img', 'aria-label': t }, s('svg', { viewBox: '0 0 44 34', width: 18, height: 13.9, fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linejoin': 'round' },
    s('path', { d: 'M2 17 C 9 -1, 35 -1, 42 17 C 35 35, 9 35, 2 17 Z' }), s('circle', { cx: 22, cy: 17, r: 10 }), s('circle', { cx: 22, cy: 17, r: 4.5 })));
}
function lobbyView() {
  const g = D.games.find(x => x.id === gameSel), list = rooms.filter(r => r.game === g.id);
  $('#app').replaceChildren(topbar([h('span.ico', {}, g.icon + ' '), g.name, h('span.long', {}, '遊戲'), '大廳'], btn('切換遊戲', () => { gameSel = null; render(); }), btn('登出', logout)), h('main.wrap', {},
    h('div.banner', {}, cardArt(g.id), h('div.hero-text', {}, h('h2', {}, '城市已經淪陷', h('br'), '有人已經不是人類'), h('p', {}, '選擇建立房間或加入，房主可以設定密碼及房間名稱'))),
    h('div.rooms', {}, list.map(r => {
      const mine = r.players.includes(U.name), no = !mine && r.stage === 'game' && !r.watch; // 離開了的那一局可以重新加入，也可以去別的房間
      const t = mine ? '重新加入' : r.stage === 'empty' ? '建立房間' : r.stage === 'game' ? (r.watch ? '遊戲中，進去觀戰' : '遊戲中，無法加入') : r.count >= r.capacity ? '座位已滿，加入觀戰' : '加入房間';
      return h('div.panel.room', { class: 'st-' + r.stage }, h('h2', {}, r.name, r.locked && h('span', { title: '已上鎖', role: 'img', 'aria-label': '已上鎖' }, '🔒')), h('div.cnt', {}, r.stage === 'empty' ? '— / —' : `${r.count} / ${r.capacity}`, h('small', {}, ' 人'), r.stage !== 'empty' && eye(r.watch)),
        h('div.muted', {}, STAGE[r.stage], r.host && `・房主 ${r.host}`), btn(t, () => enterRoom(r), no ? '' : 'go', { disabled: !!no }));
    })),
    h('div.infos', {}, btn('📖 遊戲規則', showRules), btn('🃏 角色介紹', showRoles))));
  document.title = `${g.name}大廳`;
}

// ---------- 等待房間 ----------
// 左右移的開關（和狼人殺的警長競選一樣）：圓鈕在左＝off、在右＝on，文字顯示目前的設定。畫面每次重畫都是新的按鈕，所以剛改變時先畫舊位置再移過去，才看得到滑動
const swPrev = {};
function switchBtn(key, label, on, text, fn) {
  const b = btn([h('span.sw-t', {}, text), h('i.sw-k')], fn, 'sw', { role: 'switch', 'aria-checked': String(on), 'aria-label': `${label}：${text}` });
  const put = v => { b.classList.toggle('right', v); b.classList.toggle('sel', v); }, id = S.id + key, was = swPrev[id];
  swPrev[id] = on;
  if (was !== undefined && was !== on) { put(was); requestAnimationFrame(() => requestAnimationFrame(() => put(on))); } else put(on);
  return b;
}
const MODE_TIP = { normal: '沒有病毒牌和功能卡。', crazy: '加入病毒牌和功能卡，有人會偷偷變成喪屍。' };
function roomView() {
  const host = S.host === S.you, n = S.members.length, bots = S.members.filter(m => m.bot).length;
  const setPw = () => ask('設定房間密碼', { label: '新密碼（留空 = 取消上鎖）', type: 'password' }, '確定', password => send('opts', { password }));
  const rename = () => ask('更改房間名稱', { label: `目前名稱：${S.name}（最多 16 字）`, ph: '例如：週五殺喪屍', max: 16 }, '更改', v => { if (v.trim()) send('opts', { name: v.trim() }); });
  const lack = n < S.min, full = n >= S.capacity;
  const count = (v, set, lo, hi) => h('span.count', {}, host && btn('−', () => set(v - 1), '', { disabled: v <= lo, 'aria-label': '減少' }), h('b', {}, v), host && btn('＋', () => set(v + 1), '', { disabled: v >= hi, 'aria-label': '增加' }));
  const aiMax = S.capacity - (n - bots), setAI = v => send('bots', { count: v });
  // 成員一列：轉移房主、踢人／皇冠各自對齊在同一欄（隱藏的佔位按鈕撐出寬度）
  const all = [...S.members, ...S.watchers.map(m => ({ ...m, spec: true }))], others = all.filter(m => m.id !== S.you), canGive = m => !m.bot && m.on;
  const slot = (text, x) => h('span.mslot', {}, host && others.length > 0 && btn(text, null, 'ghost', { style: 'visibility:hidden', tabIndex: -1, 'aria-hidden': 'true' }), x);
  const give = m => confirmBox('請確認', `請確認是否要將房主移交給 ${m.name}${m.spec ? `（${m.name} 會坐下遊戲${n >= S.capacity ? '，你會成為觀戰玩家' : ''}）` : ''}`, '確定', () => send('transfer', { id: m.id }), 'go');
  const kick = m => confirmBox('請確認', `請確認是否要將 ${m.name} 踢出房間`, '確定', () => send('kick', { id: m.id }), 'go');
  const row = m => h('li', {}, h('i.dot', { class: m.on ? 'on' : '', title: m.on ? '在線' : '離線' }),
    h('span.name', { class: m.spec ? 'has-spec' : '', title: m.name }, h('span.nm', {}, m.name, m.id === S.you && '（你）'), m.spec && h('span.spec-tag', { title: S.watchOpen ? '' : '房主沒有開放觀戰，遊戲開始時會回到大廳' }, '觀戰')), m.total ? h('b', {}, `${m.total} 分`) : null,
    host && others.some(canGive) && slot('轉移房主', m.id !== S.you && canGive(m) && btn('轉移房主', () => give(m), 'ghost')),
    slot('踢人', host && m.id !== S.you ? btn('踢人', () => kick(m), 'ghost') : m.id === S.host && h('span.crown', { title: '房主', role: 'img', 'aria-label': '房主' }, '👑')));
  $('#app').replaceChildren(roombar(btn('離開', leave)), h('main.wrap.roomv', {}, h('div.col', {},
    // 最上面的按鈕：和狼人殺的等待房間相同，房主與玩家同高，轉移房主時下面不會跳動
    h('div.panel.start', {}, host
      ? h('div.actions', {}, btn('開始遊戲', () => send('start'), 'go big', { disabled: lack, title: lack ? `至少需要 ${S.min} 名玩家` : '' }),
        h('div.host-tools', {}, btn(S.locked ? '🔒 修改密碼' : '🔓 設定密碼', setPw), btn('✏️ 更改房名', rename), btn(S.watchOpen ? '🚫 禁止觀戰' : '👁 開放觀戰', () => send('watch', { on: !S.watchOpen }))))
      : [h('div.actions', {}, btn('👁 我要觀戰', () => send('spectate', { on: true }), S.spec ? '' : 'sel', { disabled: S.spec }), // 黃色是可以按的另一個選項
        btn('🪑 坐下遊戲', () => send('spectate', { on: false }), S.spec && !full ? 'sel' : '', { disabled: !S.spec || full, title: S.spec && full ? '遊戲人數已滿' : '' })),
      h('p.muted', {}, `等待房主 ${(S.members.find(m => m.id === S.host) || {}).name || ''} 設定並開始遊戲…`)]),
    h('details.panel.mem', { open: memOpen, ontoggle: e => { memOpen = e.target.open; } }, h('summary', {}, `👥 遊戲成員 ${S.members.filter(m => m.on).length} / ${S.capacity}（房主：${(S.members.find(m => m.id === S.host) || {}).name || ''}）`),
      h('div.cap', {}, h('span', {}, '遊戲人數'), count(S.capacity, v => send('opts', { capacity: v }), Math.max(S.min, n), S.max)),
      h('div.cap', {}, h('span', {}, 'AI 玩家'), host ? h('span.capctl', {}, btn(bots ? '移除AI' : '點選加入', () => setAI(bots ? 0 : 1), bots ? 'sel' : '', { disabled: !bots && aiMax < 1, title: !bots && aiMax < 1 ? '遊戲人數已滿，請先調高遊戲人數' : '' }), bots > 0 && count(bots, setAI, 0, aiMax)) : h('b', {}, bots ? `${bots} 位` : '無')),
      h('ul.members', {}, all.map(row))),
    h('div.panel', {}, h('h2', {}, '遊戲設定'), lack && h('p.err', {}, `⚠️ 至少需要 ${S.min} 名玩家`),
      h('div.set', {}, h('span', {}, '遊戲模式'), host ? switchBtn('mode', '遊戲模式', S.mode === 'crazy', D.modes[S.mode], () => send('opts', { mode: S.mode === 'crazy' ? 'normal' : 'crazy' })) : h('b', {}, D.modes[S.mode])), h('p.muted.modetip', {}, MODE_TIP[S.mode]),
      h('label.set', {}, h('span', {}, '每回合時限'), h('select', { disabled: !host, onchange: e => send('opts', { turnSec: +e.target.value }) }, [[90, '90 秒'], [120, '2 分鐘'], [180, '3 分鐘'], [300, '5 分鐘'], [0, '不限時']].map(([v, t]) => h('option', { value: v, selected: v === S.turnSec }, t)))), h('p.muted', { style: 'margin:0' }, '交易固定最多 1 分 30 秒，選「不限時」也一樣。'),
      h('div.infos', {}, btn('📖 遊戲規則', showRules), btn('🃏 角色介紹', showRoles)))),
  h('div.panel.chatp', {}, talk(true))));
  document.title = S.name + ' - 喪屍病毒';
  scrollTalk();
}
function leave() {
  if (S.spec) return send('leave');
  const on = S.game && !S.game.over;
  confirmBox(on ? '要離開這局遊戲嗎？' : '要離開房間嗎？', on ? '離開後由電腦代打，遊戲結束前都可以從大廳回來，也可以先去別的房間。真人全部離開 5 分鐘後，遊戲會關閉。' : '會回到遊戲大廳。', '離開', () => send('leave'));
}

// ---------- 遊戲畫面 ----------
function proxy(on) {
  if (!on) return send('proxy', { on: false });
  confirmBox('要讓電腦幫你玩嗎？', '電腦會幫你玩，直到你按「取消代打」。其他人看得到你在代打。', '開始代打', () => send('proxy', { on: true }), 'go');
}
const G = () => S.game, P = id => G().players.find(p => p.id === id), me = () => P(S.you), L = () => G().me && G().me.legal;
const { ORG, C } = MapArt;
let org = ORG; // 現在畫的地圖，每層樓的左上角在哪裡；只有畫全部樓層時才換成別的排法
const xy = c => { const q = D.cells[c]; return [org[q.f][0] + q.c * C, org[q.f][1] + q.r * C]; };
const ROOMS = D.floors.flatMap((F, f) => F.rooms.map(([name, a, b, c, d]) => ({ name, f, get x() { return org[f][0] + a * C; }, get y() { return org[f][1] + b * C; }, w: (c - a + 1) * C, h: (d - b + 1) * C })));
const FBOX = D.floors.map((F, f) => [ORG[f][0] - 14, ORG[f][1] - 14, F.w * C + 28, F.h * C + 28]); // 每層樓的範圍
const zoomOf = (p, w, h) => Math.min(w / p.box[2], h / p.box[3]), planFor = (w, h) => MapArt.PLANS.reduce((a, b) => { const k = zoomOf(b, w, h); return k > zoomOf(a, w, h) && b.cap[0] * k >= 12 ? b : a; }); // 全部樓層：哪種排法放得比較大就用哪種，但樓層名稱不能小於 12
const roomOf = c => ROOMS.find(r => r.name === D.cells[c].room);
const STAIR = new Map(D.stairs.flatMap(([, a, b]) => [[a, b], [b, a]])); // 樓梯格 → 另一頭
const LIFT = new Set(D.lifts.flat()); // 電梯只有右邊是開口；可以走進去，但這回合不能再走出來
const EXIT = Object.values(D.exits); // 逃生出口只能逃出，不通往別的樓層
const up = c => (D.cells[STAIR.get(c)].f < D.cells[c].f ? '↑' : '↓'); // 樓層由上往下編號
const at = c => `${D.cells[c].room}（${D.floors[D.cells[c].f].name}）`;
// 相通的房間：門或樓梯。[自己這側的格子, 對面的格子, 是不是樓梯]
// 走路：相鄰的格子（同房間、沒被封住的門、樓梯），用來畫走過去的路線和找最近的站位
const NB = D.cells.map((q, c) => D.cells.flatMap((o, d) => (o.room === q.room && Math.abs(o.c - q.c) + Math.abs(o.r - q.r) === 1 && (LIFT.has(c) === LIFT.has(d) || o.r === q.r) ? [d] : [])));
const GATES = D.doors.flatMap(d => d.edges.flatMap(([a, b]) => [[a, b, d.id], [b, a, d.id]]));
const beside = c => [...NB[c], ...GATES.filter(([a, , id]) => a === c && !G().roped.includes(id)).map(x => x[1])];
// traps：會停下的狗便便，路線不穿過去。找路的順序和 map.js 的 reach 一樣（上、右、下、左、樓梯），走路動畫才會和箭頭走同一條
const turn = (a, b) => { const A = D.cells[a], B = D.cells[b]; return B.r < A.r ? 0 : B.c > A.c ? 1 : B.r > A.r ? 2 : 3; };
function route(from, to, traps = []) {
  const prev = new Map([[from, null]]);
  for (const c of prev.keys()) { if (c === to) break; if (c !== from && traps.includes(c)) continue; for (const n of [...beside(c).sort((x, y) => turn(c, x) - turn(c, y)), ...(STAIR.has(c) ? [STAIR.get(c)] : [])]) if (!prev.has(n) && !(LIFT.has(c) && !LIFT.has(n) && !(LIFT.has(from) && D.cells[c].f === D.cells[from].f))) prev.set(n, c); }
  if (!prev.has(to)) return [from, to];
  const p = []; for (let c = to; c !== null; c = prev.get(c)) p.unshift(c);
  return p;
}
const walks = new Map(), calm = matchMedia('(prefers-reduced-motion:reduce)'); // 正在走的棋子
function startWalk(id, from, to, way) { const path = way || route(from, to, G().traps); walks.set(id, { path, t: performance.now(), ms: path.length > 14 ? 500 : 150 + 55 * path.length }); }
function walkOn(id, pos, el) { // 畫面重畫時，從走到一半的地方接著走
  const w = walks.get(id); if (!w) return;
  const now = performance.now() - w.t, n = w.path.length - 1;
  if (now >= w.ms || w.path[n] !== pos || calm.matches) { walks.delete(id); return; }
  const [X, Y] = xy(pos), at2 = (c, i) => { const [x, y] = xy(c); return { transform: `translate(${x - X}px,${y - Y}px)`, offset: i / n }; };
  el.animate(w.path.flatMap((c, i) => (i && STAIR.get(c) === w.path[i - 1] ? [at2(w.path[i - 1], i), at2(c, i)] : [at2(c, i)])), { duration: w.ms }).currentTime = now;
}
const HALL = D.cells.findIndex(q => q.room === '大廳');
// 開始在地圖上選格子：現在的畫面已經看得到所有選項（移動只要看得到其中一格）就不動，看不到才切回目前輪到的人（選格子的就是他）
const setMode = m => {
  const { lv, room } = look(), cells = m.cells || (m.doors || []).flatMap(d => D.doors[d].edges.flat());
  if (lv !== 'all' && !cells[m.move ? 'some' : 'every'](c => D.cells[c].f === room.f)) place = null;
  cam = null; mode = m; tab = null; render();
};
const follow = () => { const f = !mode && floats.find(f => f.hold); if (f) return f.hold.at; const p = P(G().current); return p.pos === null ? HALL : p.pos; }; // 中間的地圖跟著目前輪到的人
// 目前看的地方：lv 是大小（all 全部、floor 樓層），room 是看的房間。要在地圖上選格子時，自動換成看得到所有選項的大小
function look() {
  const room = place ? ROOMS.find(r => r.name === place) : roomOf(follow());
  let lv = 'floor';
  if (mode && mode.cells && !mode.near && mode.cells.some(c => D.cells[c].f !== room.f)) lv = 'all'; // near：已經從全部地圖點進其中一個房間
  return { lv, room };
}
const goRoom = n => { place = n; cam = tab = null; render(); };
// ---------- 手機的地圖：1 格固定大小，1 指滑動，2 指放大縮小 ----------
// cam 是自己滑過的畫面 { at 當時的 place, x, y 畫面中心, u 1 像素是幾個地圖單位 }，place 變了就不算數；view 是現在畫的範圍，電腦和全部地圖不用，是 null
let cam = null, view = null;
const CELL = 36, CELL_MAX = 90, AREA = FBOX.map(([x, y, w, h]) => [x, y - 40, w, h + 40]); // 1 格平常、最大是幾像素；AREA 是能滑的範圍，上面多留樓層名稱的位置
function aim(room, wide, tall) {
  const [, , W, H] = AREA[room.f], fit = Math.max(W / wide, H / tall), own = place && cam && cam.at === place ? cam : null;
  const u = own ? own.u : mode && (mode.cells || mode.doors) ? fit : C / CELL; // 選格子時整層都看得到
  const [x, y] = own ? [own.x, own.y] : place ? [room.x + room.w / 2, room.y + room.h / 2] : xy(follow()).map(v => v + C / 2);
  view = { room, wide, tall, fit }; return pan(x, y, u, own);
}
function pan(x, y, u, own) { // 不滑出這層樓；放得下時左右置中、靠上。自己滑時下面多留一段，被聊天文字蓋住的格子才滑得出來
  const [X, Y, W, H] = AREA[view.room.f]; u = Math.min(view.fit, Math.max(C / CELL_MAX, u));
  const w = view.wide * u, h = view.tall * u, left = w >= W ? X - (w - W) / 2 : Math.max(X, Math.min(x - w / 2, X + W - w)), top = Math.max(Y, Math.min(y - h / 2, Y + H + (own ? innerHeight * 0.19 * u : 0) - h));
  return Object.assign(view, { u, x: left + w / 2, y: top + h / 2, box: [left, top, w, h] }).box;
}
const inView = c => { if (!view) return true; const [x, y] = xy(c), [X, Y, w, h] = view.box; return D.cells[c].f === view.room.f && x + C / 2 > X && x + C / 2 < X + w && y + C / 2 > Y && y + C / 2 < Y + h; };
const keep = () => { place ||= view.room.name; cam = { at: place, x: view.x, y: view.y, u: view.u }; }; // 畫面停在這裡，不再跟著人
function slidable(el) {
  const on = new Map(); let from = null, moved = false, ended = 0;
  const spot = () => { const p = [...on.values()], n = p.length, x = p.reduce((s, q) => s + q[0], 0) / n, y = p.reduce((s, q) => s + q[1], 0) / n; return { x, y, d: n > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 }; };
  const start = () => { from = on.size && view ? { ...spot(), v: { ...view } } : null; }; // 手指數變了就從現在的畫面重新算
  el.addEventListener('pointerdown', e => { if (e.isPrimary) on.clear(); if (!view || on.size > 1) return; if (!on.size) moved = false; on.set(e.pointerId, [e.clientX, e.clientY]); start(); });
  el.addEventListener('pointermove', e => {
    if (!on.has(e.pointerId)) return;
    on.set(e.pointerId, [e.clientX, e.clientY]);
    if (!view || !from) return;
    const now = spot(), { v } = from, r = el.getBoundingClientRect();
    if (!moved) { if (on.size < 2 && Math.hypot(now.x - from.x, now.y - from.y) < 8) return; moved = true; for (const id of on.keys()) try { el.setPointerCapture(id); } catch { /* 手指已經放開 */ } }
    const u = Math.min(view.fit, Math.max(C / CELL_MAX, from.d && now.d ? v.u * from.d / now.d : v.u));
    // 手指按住的那一點一直在手指下面
    pan(v.box[0] + (from.x - r.left) * v.u - (now.x - r.left) * u + v.wide * u / 2, v.box[1] + (from.y - r.top) * v.u - (now.y - r.top) * u + v.tall * u / 2, u, true);
    keep(); el.querySelector('svg.map').setAttribute('viewBox', view.box.join(' '));
  });
  const end = e => { if (!on.delete(e.pointerId)) return; start(); if (moved && !on.size) { ended = performance.now(); stale = true; setTimeout(flush, 80); } }; // 放開後重畫，字的大小才會照新的比例
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('click', e => { if (moved && performance.now() - ended < 400) { e.stopPropagation(); e.preventDefault(); } }, true); // 滑動放開時不算點格子
  return el;
}

// 「地圖」打開後的全部地圖有多大：盡量放大到不用捲動
function wholeSize() {
  const st = $('.stage'), W = Math.min(680, st.clientWidth) - 18, H = Math.max(240, st.clientHeight - $('.turnbox').offsetHeight - 58), p = planFor(W, H), k = zoomOf(p, W, H);
  return [p.box[2] * k, p.box[3] * k];
}
// 從頭像中間往上飛的字：做了什麼、扣幾滴血、多幾張牌。同一個人有好幾個字時隔半秒飛一個，才不會疊在一起，也不會寬到蓋住隔壁的人。地圖重畫時接著播
const floats = [], FLOAT = 1500, INK = { r: '#d81f1f', o: '#d96a00', b: '#0b62d6', g: '#14823a', w: '#5a6468' };
// 逃出和回答邀請的字：鏡頭先留在原地讓大家看完，再換到下一位。逃出的人等「逃出」飛完才從地圖上消失
const leaving = p => (p.pos === null ? floats.find(f => f.id === p.id && f.text === '逃出') : undefined), HOLD = ['逃出', '同意邀請', '拒絕邀請'];
function floatUp(ups) {
  for (const [id, text, ink, at] of ups) {
    const gap = calm.matches ? FLOAT : at !== null && D.cells[at].r === 0 ? 1100 : 500; // 最上面一排往上飛的空間小，等前一個快消失再飛
    const said = text === '逃出' ? floats.filter(o => HOLD.indexOf(o.text) > 0).map(o => o.t + 1000) : []; // 大家的回答先飛，再一起逃出
    const f = { id, text, ink, at, t: Math.max(performance.now(), ...said, ...floats.filter(o => o.id === id).map(o => o.t + gap)) }; if (HOLD.includes(text) && Number.isInteger(seen.pos)) f.hold = { at: seen.pos }; f.key = `${id}-${f.t}`; floats.push(f);
    setTimeout(() => { floats.splice(floats.indexOf(f), 1); document.querySelectorAll(`[data-fl="${f.key}"]`).forEach(e => e.remove()); if (HOLD.includes(text) && !floats.some(o => HOLD.includes(o.text)) && U && S && S.game && seeGame()) { paint(); later(); } }, f.t - performance.now() + FLOAT);
  }
}
function drawFloats(svg, box, R, px) {
  const size = px(17, 25), lh = size * 1.25;
  for (const id of new Set(floats.map(f => f.id))) {
    const all = floats.filter(f => f.id === id), p = P(id), pos = p && p.pos !== null ? p.pos : all[0].at; if (!p || pos === null) continue;
    const [x, y] = xy(pos), cx = x + C / 2, cy = y + C / 2; if (cx < box[0] || cx > box[0] + box[2] || cy < box[1] || cy > box[1] + box[3]) continue;
    const from = cy + size * 0.35, rise = Math.min(from - box[1] - size, Math.max(R + lh * 1.6, lh * 3));
    for (const f of all) {
      const w = [...f.text].length * size * 0.45, mid = Math.max(box[0] + w, Math.min(cx, box[0] + box[2] - w)), age = performance.now() - f.t;
      const line = s('text', { x: mid, y: from - rise, 'text-anchor': 'middle', 'font-size': size, 'font-weight': 900, stroke: '#fff', 'stroke-width': size / 4, 'stroke-linejoin': 'round', 'paint-order': 'stroke', fill: INK[f.ink] }, f.text);
      const g = s('g', { 'pointer-events': 'none', 'data-fl': f.key }, line);
      line.animate([{ opacity: 0, transform: `translateY(${calm.matches ? 0 : rise}px)` }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.75 }, { opacity: 0, transform: 'none' }], { duration: FLOAT, fill: 'both' }).currentTime = age;
      if (p.pos !== null) walkOn(id, p.pos, g);
      svg.append(g);
    }
  }
}
function mapView(whole) { try { return drawMap(whole); } finally { org = ORG; } }
function drawMap(whole) {
  const g = G(), l = L(), now = look(), { room } = now, lv = whole ? 'all' : now.lv, size = whole && wholeSize(), pre = whole ? 'w-' : '', gold = seek();
  let plan, box = lv === 'all' ? null : FBOX[room.f], area;
  // 地圖框實際的大小
  const m = $('.mapp'), wide = whole ? size[0] : m.clientWidth, chat = $('.game .talk'), over = getComputedStyle(chat).position === 'absolute';
  const replan = h => { if (lv === 'all') { plan = whole || innerWidth > 860 ? planFor(wide, h) : MapArt.MAIN; box = plan.box; org = plan.org; } }; replan(whole ? size[1] : m.clientHeight);
  // 寬螢幕的聊天疊在地圖左下的空白處；地圖太寬會碰到聊天時，才把聊天那一行的高度讓出來
  const hit = over && (wide - Math.min(wide, m.clientHeight * box[2] / box[3])) / 2 < chat.offsetWidth, tall = whole ? size[1] : m.clientHeight - (hit ? chat.offsetHeight : 0); replan(tall);
  if (!whole) { view = null; if (lv === 'floor' && innerWidth <= 860) { box = aim(room, wide, tall); area = AREA[room.f]; } }
  const u = Math.max(box[2] / wide, box[3] / tall), px = (n, min = 0) => Math.max(min, n * u); // 螢幕上的 n 像素換算成地圖單位，縮小時字才不會太小
  const svg = s('svg', { class: 'map lv-' + lv + (whole ? ' whole' : ''), viewBox: box.join(' '), preserveAspectRatio: innerWidth > 860 ? 'xMidYMid' : 'xMidYMin', style: `height:${tall}px` + (whole ? `;width:${wide}px` : ''), role: 'img', 'aria-label': whole ? '全部地圖，點房間切換' : '遊戲地圖' }, MapArt.node(plan, whole ? 'w' : ''));
  const sq = (c, cls, i = 3) => { const [x, y] = xy(c); return s('rect', { x: x + i, y: y + i, width: C - 2 * i, height: C - 2 * i, class: cls }); };
  const label = (x, y, t, size, a = {}) => s('text', { x, y, 'text-anchor': 'middle', 'font-size': size, 'font-weight': 700, stroke: '#fff', 'stroke-width': size / 3.6, 'paint-order': 'stroke', ...a }, t);
  for (const c of g.markers) { const [x, y] = xy(c); svg.append(s('circle', { cx: x + C / 2, cy: y + C / 2, r: 27, fill: '#9b3820', stroke: '#1f2623', 'stroke-width': 4 }), s('text', { x: x + C / 2, y: y + C / 2 + 12, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 700, fill: '#fff' }, '?')); }
  if (mode && mode.cells) for (const c of mode.cells) svg.append(sq(c, mode.move ? 'mv' : 'pickc')); // 能走的格子固定是綠色
  else if (l && !mode) { for (const c of l.moves) svg.append(sq(c, 'mv')); }
  // 金框：自己要找的物品可能在這個房間，只有自己看得到
  for (const r of ROOMS) if (gold.has(r.name)) for (const [cls, w] of [['seek0', px(6, 13)], ['seek', px(3, 7)]]) svg.append(s('rect', { x: r.x + 8, y: r.y + 8, width: r.w - 16, height: r.h - 16, rx: 6, class: cls, 'stroke-width': w }));
  for (const c of g.traps) { const [x, y] = xy(c); svg.append(s('image', { href: pic('card-trap'), x: x + 8, y: y + 8, width: 56, height: 56, preserveAspectRatio: 'xMidYMin slice' }), label(x + C / 2, y + 46, '便', 30, { fill: '#9b3820' })); }
  for (const c of g.circles) { const [x, y] = xy(c); svg.append(s('circle', { cx: x + C / 2, cy: y + C / 2, r: 33, fill: 'none', stroke: '#1f6b55', 'stroke-width': 7, 'stroke-dasharray': '9 5' })); }
  // 掉在地上的牌：黃色小牌上寫張數。空格畫在左下角；有人站著就畫在頭像右上角，最後才放，不被頭像和名字蓋住
  const pileMark = (c, n, R) => { const [x, y] = xy(c), w = Math.max(28, px(15)), h = w * 1.2, X = R ? x + C / 2 + R * 0.8 - w / 2 : x + 5, Y = R ? y + C / 2 - R * 0.8 - h / 2 : y + C - 5 - h; return s('g', { class: 'pile', 'pointer-events': 'none' }, s('rect', { x: X, y: Y, width: w, height: h, rx: w / 9, fill: '#fcd34d', stroke: '#1f2623', 'stroke-width': w / 9 }), s('text', { x: X + w / 2, y: Y + h * 0.77, 'text-anchor': 'middle', 'font-size': w * (n > 9 ? 0.72 : 0.88), 'font-weight': 900 }, String(n))); };
  const stood = new Set(g.players.map(p => { const f = leaving(p); return f ? f.at : p.pos; }).filter(c => c !== null));
  const doorMark = (id, cls, on) => { for (const [a, b] of D.doors[id].edges) { const [x, y] = xy(a), [X, Y] = xy(b), w = X > x; const r = { x: w ? X - 13 : X + 5, y: w ? Y + 5 : Y - 13, width: w ? 26 : C - 10, height: w ? C - 10 : 26 }; svg.append(s('rect', { ...r, fill: cls, stroke: '#1f2623', 'stroke-width': 3, onclick: on, style: on && 'cursor:pointer' })); } };
  for (const d of g.roped) doorMark(d, '#aeb6b8');
  // 房名放在房間正中央；閣樓中間是望遠鏡，改放左上
  if (lv === 'all') for (const r of ROOMS) svg.append(label(r.x + r.w * (r.name === '閣樓' ? 0.25 : 0.5), r.y + r.h * ({ 閣樓: 0.22, 停機坪: 0.09, 車庫: 0.7 }[r.name] || 0.5) + px(5), r.name, Math.min(px(12, 40), r.w / r.name.length), { 'stroke-width': px(3) }));
  for (const [a, b] of STAIR) { const [x, y] = xy(a), q = D.cells[a], z = lv === 'all' ? px(9, 24) : px(11, 22), r = q.c > D.floors[q.f].w / 2, low = !NB[a].some(n => D.cells[n].r > q.r), t = up(a) + (lv === 'all' ? D.floors[D.cells[b].f].short : D.cells[b].room); svg.append(label(r ? x + C - 4 : x + 4, low ? y - 4 : y + C + z - 4, t, z, { style: `text-anchor:${r ? 'end' : 'start'}`, fill: '#14608f' })); }
  // 空格上的牌畫在房名和樓梯文字上面，小房間才不會被蓋住；全部地圖的棋子比格子大，所以等棋子畫完再放
  for (const [c, n] of g.piles) if (lv !== 'all' && !stood.has(c)) svg.append(pileMark(c, n));
  // 棋子：全部地圖時畫大一點；先畫別人，自己和目前行動的人在最上面
  const R = lv === 'all' ? Math.max(33, Math.min(px(10), 56)) : 31, top = p => (p.id === S.you ? 2 : p.id === g.current ? 1 : 0);
  // 發光：藍光是自己，金光是目前輪到的人；輪到自己時兩種一起亮。光暈墊在所有棋子下面，不蓋住旁邊的人
  svg.append(s('defs', {}, ...[['me', '#0a84ff'], ['cur', '#ffa800']].map(([k, c]) => s('radialGradient', { id: pre + 'glow-' + k }, ...[[0.45, 1], [0.68, 0.75], [1, 0]].map(([o, v]) => s('stop', { offset: o, 'stop-color': c, 'stop-opacity': v }))))));
  const glow = (p, k, r) => { const [x, y] = xy(p.pos), e = s('g', { class: 'glow ' + k }, s('circle', { cx: x + C / 2, cy: y + C / 2, r, fill: `url(#${pre}glow-${k})` })); walkOn(p.id, p.pos, e); svg.append(e); };
  const lit = g.over ? null : P(g.current), self = me();
  if (lit && lit.pos !== null) glow(lit, 'cur', R * (lit === self ? 2.5 : 2.1));
  if (self && self.pos !== null) glow(self, 'me', R * (lit === self ? 1.7 : 2));
  const tags = [], bars = []; // 名字和血條最後才放，不被旁邊的人蓋住
  for (const p of [...g.players].sort((a, b) => top(a) - top(b))) if (p.pos !== null || leaving(p)) {
    const gone = leaving(p), [x, y] = xy(gone ? gone.at : p.pos), cx = x + C / 2, cy = y + C / 2, you = p.id === S.you, king = crowned(p);
    const pawn = s('g', { 'pointer-events': 'none' },
      s('clipPath', { id: pre + 'cp' + p.seat }, s('circle', { cx, cy, r: R })),
      s('image', { href: pic(`pawn-${p.role}${p.revealed ? '-z' : ''}`), x: cx - R, y: cy - R, width: 2 * R, height: 2 * R, 'clip-path': `url(#${pre}cp${p.seat})` }),
      s('circle', { cx, cy, r: R, fill: 'none', stroke: you ? '#0a84ff' : p === lit ? '#ffa800' : p.revealed ? '#4d6a3c' : '#1f2623', 'stroke-width': you || p === lit ? 7 : 4 }));
    const tag = s('g', { 'pointer-events': 'none' }, (you || king || lv !== 'all' || u < 3) && label(cx, cy + R + px(5, 6), (king ? '👑' : '') + (you ? '你' : lv !== 'all' || u < 3 ? p.name : ''), px(12, 20), you ? { fill: '#14608f' } : {}));
    const bar = s('g', { 'pointer-events': 'none' }, ...(lv === 'all' ? [] : hpBar(p, cx - R, cy + R + px(5, 6) + px(3, 5), 2 * R, px(7, 11))));
    for (const e of [pawn, tag, bar]) if (gone) e.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: FLOAT, fill: 'both' }).currentTime = performance.now() - gone.t; else walkOn(p.id, p.pos, e);
    svg.append(pawn); tags.push(tag); bars.push(bar);
  }
  svg.append(...tags, ...bars);
  for (const [c, n] of g.piles) if (lv === 'all' || stood.has(c)) svg.append(pileMark(c, n, stood.has(c) && R));
  // 選到的格子：橘框加圖釘，縮小時也看得到
  if (sel !== null) { const [x, y] = xy(sel), k = Math.max(1, u / 2); svg.append(sq(sel, 'sel', 5), s('path', { class: 'pin', d: `M${x + C / 2} ${y + 14}l${-15 * k} ${-24 * k}a${17 * k} ${17 * k} 0 1 1 ${30 * k} 0z` })); }
  drawTrail(svg, Math.max(1, u * 0.7));
  { const [bx, by, bw, bh] = area || box; svg.append(s('path', { d: `M-9000 -9000h20000v20000h-20000zM${bx} ${by}v${bh}h${bw}v${-bh}z`, class: 'mapout' })); } // 範圍外不露出別的樓層
  if (!whole) drawFloats(svg, box, R, px);
  const taps = s('g', {});
  D.cells.forEach((q, c) => {
    if (lv === 'all' || q.f === room.f) { const [x, y] = xy(c); taps.append(s('rect', { x, y, width: C, height: C, class: 'tap', 'data-c': c, onclick: e => tapCell(c, lv, room, e) })); }
  });
  svg.append(taps);
  if (mode && mode.doors) for (const d of mode.doors) doorMark(d, '#f0a020', () => { const m = mode; mode = null; m.cb(d); });

  return svg;
}
// 血條：1 格是 1 滴血；超過一半是綠色，再來是黃色，剩 2 滴以下（喪屍王 4 滴）是紅色
function hpBar(p, x, y, w, h) {
  const n = p.maxHp, hp = Math.max(0, Math.min(p.hp, n)), one = w / n, k = hp / n, r = { y, height: h, rx: 2 };
  return [s('rect', { ...r, x, width: w, class: 'hpbg' }), s('rect', { ...r, x, width: one * hp, class: 'hp ' + (k > 0.5 ? 'hi' : k > 0.3 ? 'mid' : 'low') }),
    s('path', { d: Array.from({ length: n - 1 }, (_, i) => `M${x + one * (i + 1)} ${y}v${h}`).join(''), class: 'hptick' }), s('rect', { ...r, x, width: w, class: 'hpline' })];
}
// 地圖切到別的地方時才出現的「回到」按鈕，和點到電梯、出口時的說明
function mapNote() {
  const { lv, room } = look(), home = roomOf(follow()); if (view && lv === 'floor') aim(room, view.wide, view.tall); // 地圖還沒重畫，先算出等一下的範圍
  const lift = sel !== null && LIFT.has(sel), exit = sel !== null && EXIT.find(e => e.cells.includes(sel));
  return [(lift || exit) && h('span.warn', {}, lift ? (L() && L().moves.includes(sel) && !(LIFT.has(me().pos) && D.cells[sel].f === D.cells[me().pos].f) ? '⚠ 走進電梯後，這回合不能再走出來' : '電梯：要用電梯磁扣才能搭') : `出口（${exit.name}）：要站在這裡才能逃出`),
    sel !== null && STAIR.has(sel) && !mode && btn(`看${D.cells[STAIR.get(sel)].room}`, () => { const to = STAIR.get(sel); sel = null; goRoom(D.cells[to].room); }, 'back'),
    lv !== 'all' && (home.f !== room.f || place && !inView(follow())) && btn(G().current === S.you ? '回到我的位置' : '回到輪到的人', () => { place = null; if (mode) mode.near = false; render(); }, 'back')];
}
// 這回合（還沒動作就用上一位）的路線：箭頭是走到哪裡，紅線是對誰做事，圓圈是拿取或放置的格子
function drawTrail(svg, k) {
  const ts = G().trails, t = ts[ts.length - 1].ev.length ? ts[ts.length - 1] : ts[0], mid = c => xy(c).map(v => v + C / 2);
  for (const e of t.ev) {
    const ring = c => { const [cx, cy] = mid(c); svg.append(s('circle', { cx, cy, r: 33, class: 'tr-at', 'stroke-width': 5 * k })); };
    if (e.path) { // 移動：沿著走過的格子轉彎。上下樓的地方斷開，兩層樓各畫一段；一開始就站在樓梯上時圈出樓梯
      const legs = [[]]; for (const c of e.path) { const g = legs[legs.length - 1]; if (g.length && D.cells[c].f !== D.cells[g[g.length - 1]].f) legs.push([c]); else g.push(c); }
      for (const g of legs) if (g.length > 1) svg.append(arrow(g.map(mid), 'tr-move', k)); else if (g === legs[0]) ring(g[0]);
    } else if (e.k === 'to') svg.append(arrow([mid(e.a), mid(e.b)], 'tr-to', k));
    else ring(e.b); // 拿取、放置、搭電梯到的格子
  }
}
// 經過這些點的箭頭，停在最後一格的邊上，不蓋住棋子
function arrow(ps, cls, k) {
  const [[x, y], [X, Y]] = ps.slice(-2), d = Math.hypot(X - x, Y - y) || 1, ux = (X - x) / d, uy = (Y - y) / d, w = 11 * k, ex = X - ux * 34, ey = Y - uy * 34;
  return s('path', { d: `M${ps.slice(0, -1).map(p => p.join(' ')).join('L')}L${ex} ${ey}M${ex - ux * w - uy * w} ${ey - uy * w + ux * w}L${ex} ${ey}L${ex - ux * w + uy * w} ${ey - uy * w - ux * w}`, class: cls, 'stroke-width': 5 * k });
}
function tapCell(c, lv, room, e) {
  // 同一個位置再點一下，一定算同一格
  const spot = e && e.detail ? { x: e.clientX, y: e.clientY, k: lv + room.name } : null;
  if (!mode && sel !== null && spot && tapAt && tapAt.k === spot.k && Math.hypot(tapAt.x - spot.x, tapAt.y - spot.y) < 5) c = sel;
  const name = D.cells[c].room;
  if (mode && mode.cells) {
    const same = mode.cells.filter(x => D.cells[x].room === name), hit = mode.cells.includes(c) ? c : lv === 'all' && same.length === 1 ? same[0] : null; // 全部地圖格子很小，點到那個房間就算
    if (hit !== null) { const m = mode; mode = tab = null; m.cb(hit); render(); } else if (lv === 'all' && same.length) { mode.near = true; goRoom(name); }
    return;
  }
  if (mode) return;
  if (lv === 'all') return goRoom(name);
  if (S.spec) return;
  if (!place && L()) { place = room.name; if (view) keep(); } // 自己的回合，畫面停在點的地方
  sel = sel === c ? null : c; tapAt = spot; render();
}
// 點了走不到的格子：說明原因
function whyNot(c) {
  const l = L(), from = me().pos, who = G().players.find(p => p.pos === c);
  if (c === from) return '你在這裡';
  if (!l.max) return '這回合不能再走';
  if (who) return `${who.name} 在那裡，不能停`;
  if (l.boxed && !LIFT.has(c)) return '這回合走進電梯，不能再走出來';
  const n = route(from, c).length - 1;
  if (n === 1 && !beside(from).includes(c) && STAIR.get(from) !== c) return '門被封住';
  return n > l.max ? `太遠，要走 ${n} 步` : '被狗便便擋住';
}
// 喪屍王名字前面的皇冠：現身後大家都看得到，還沒現身時只有自己看得到
const crowned = p => p.king || (p.id === S.you && G().me && G().me.king);
const status = p => [
  p.out && (p.escaped ? ['已逃出', 'g'] : ['出局', '']), p.revealed && !p.out && [p.king ? '喪屍王' : '喪屍', 'r'], p.poison && [`感染 −${p.poison}`, 'r'], p.skip && ['下一回合跳過', 'y'],
  ...['now', 'next'].filter(k => k === 'next' || p.id === G().current).flatMap(k => { const e = p[k], t = k === 'next' ? '下一回合' : ''; return [e.web && [t + '最多 2 步', 'y'], e.stun && [t + '不能移動', 'y'], e.curse && [t + '最多 3 步', 'y'], e.slow && [`${t}移動 −${e.slow}`, 'y'], e.lock && ['封殺：不能交易和逃出', 'y'], (e.bonus || e.dash) && [`${t}移動 +${e.bonus + e.dash}`, 'g'], e.aim && ['瞄準：攻擊必中、傷害 +2', 'g']]; }),
].filter(Boolean);
function players() {
  const g = G(), my = g.me && me() && !me().out && !g.over;
  return h('div.plp', {}, h('div.gp-title', {}, h('span.muted', {}, `在場 ${g.players.filter(p => !p.out).length} / ${g.players.length} 人`), my && btn(S.proxy ? '取消代打' : '🤖 電腦代打', () => proxy(!S.proxy), 'proxy')), h('div.pl', {}, g.players.map(p => {
    const m = S.members.find(x => x.id === p.id), k = g.me && g.me.know[p.id];
    return btn([img(`pawn-${p.role}${p.revealed ? '-z' : ''}`), h('b', {}, crowned(p) && h('span', { role: 'img', 'aria-label': '喪屍王', title: p.king ? '喪屍王' : '喪屍王（只有你看得到）' }, '👑'), p.name, p.id === S.you && '（你）'), h('span.hp', { title: '血量' }, p.out ? '' : `🩸 ${p.hp}`),
      h('span.st', {}, h('span', {}, `${D.roles[p.role].name}・${p.cards} 張`), p.pos !== null && h('span.loc', {}, `📍 ${D.cells[p.pos].room}`), m && !m.on && h('span.tag', {}, '離線'), m && m.ai && h('span.tag.y', {}, '電腦代打'), k && !p.revealed && !p.out && h('span.tag.r', { title: '只有你知道' }, k === 'king' ? '你知道：喪屍王' : '你知道：喪屍'), status(p).map(([t, c]) => h('span.tag', { class: c }, t)))],
    () => zoom([`role-${p.role}`, `role-${p.role}-z`], h('p', { style: 'margin:0' }, `${p.name}（左：人類能力，右：喪屍能力）`), (g.me ? g.me.peeks : []).filter(x => x.id === p.id).map(x => btn(`第 ${x.round} 輪的查看結果`, () => showPeek(x))), p.pos !== null && btn(`在地圖上看：${at(p.pos)}`, () => { close(); goRoom(D.cells[p.pos].room); }, 'go')), 'p' + (p.id === S.you ? ' you' : '') + (p.id === g.current ? ' cur' : '') + (p.revealed ? ' z' : '') + (p.out ? ' out' : ''));
  })));
}
// 房間聊天和遊戲中的公開發言是兩個頻道，只顯示目前畫面的那一個
const msgs = () => (inPlay() ? S.talk : S.chat);
const canSay = () => !(S.spec && S.game && !S.game.over);
const chatLines = () => msgs().map(c => h('div', { class: c.sys ? 'sys' : '' }, c.name && h('b', {}, canSay() ? h('span.pick', { title: '點一下把名稱放進訊息欄', 'data-name': c.name }, c.name) : c.name, '：'), c.text));
// ---------- 點聊天的玩家名稱放進訊息欄（和狼人殺相同）----------
// 名稱在訊息欄裡變色，按一次 Backspace 就整個刪掉。picked：這則訊息點過的名稱
const picked = new Set();
// 訊息欄還是一般的輸入框；裡面有點過的名稱時，字改由疊在上面的 .sayt 顯示，才能只讓名稱變色
function sayPaint() {
  const e = $('#say'), t = $('.sayt'); if (!e || !t) return;
  if (!e.value) picked.clear();
  const names = [...picked].sort((a, b) => b.length - a.length), out = []; let s = e.value, on = false;
  while (s) {
    const at = names.map(n => [s.indexOf(n), n]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0])[0];
    if (!at) { out.push(s); break; }
    out.push(s.slice(0, at[0]), h('b', {}, at[1])); s = s.slice(at[0] + at[1].length); on = true;
  }
  e.parentNode.classList.toggle('named', on);
  t.firstChild.replaceChildren(...(on ? out : [])); t.firstChild.style.transform = `translateX(${-e.scrollLeft}px)`;
}
function pickName(name) {
  const e = $('#say'); if (!e) return;
  Voice.commit();
  const s = e.selectionStart, pre = e.value.slice(0, s), post = e.value.slice(e.selectionEnd), t = (pre && !/[\s，。！？、,.!?]$/.test(pre) ? ' ' : '') + name + ' ';
  if (pre.length + t.length + post.length > e.maxLength) return toast('訊息長度超出上限', 1);
  picked.add(name); e.value = pre + t + post;
  const b = e.getBoundingClientRect(), v = window.visualViewport, see = b.height > 0 && b.top >= 0 && b.bottom <= (v ? v.offsetTop + v.height : innerHeight) + 2;
  if (see) e.focus({ preventScroll: true }); else toast(`已把 ${name} 放進訊息欄`); // 訊息欄不在畫面上：只放進去，不移動畫面
  e.setSelectionRange(s + t.length, s + t.length); if (!post) e.scrollLeft = e.scrollWidth;
  sayPaint();
}
// 刪字時，游標緊鄰點過的名稱（連同後面的 1 個空白）就整個刪掉。手機鍵盤不一定送出 Backspace 按鍵，所以看刪除前後的內容
let before = null;
addEventListener('beforeinput', e => { if (e.target.id === 'say') before = { v: e.target.value, s: e.target.selectionStart, e: e.target.selectionEnd }; }, true);
addEventListener('input', e => {
  const x = e.target, b = before; if (x.id !== 'say') return;
  before = null;
  const back = e.inputType === 'deleteContentBackward';
  if (b && b.s === b.e && (back || e.inputType === 'deleteContentForward')) for (const n of [...picked].sort((a, c) => c.length - a.length)) {
    const L = b.v.slice(0, b.s), R = b.v.slice(b.s), sp = R.startsWith(n + ' ') ? 1 : 0;
    const from = back ? (L.endsWith(n + ' ') ? b.s - n.length - 1 : L.endsWith(n) ? b.s - n.length : -1) : R.startsWith(n) ? b.s : -1;
    if (from < 0) continue;
    x.value = b.v.slice(0, from) + b.v.slice(back ? b.s : b.s + n.length + sp); x.setSelectionRange(from, from); break;
  }
  sayPaint();
}, true);
addEventListener('scroll', e => { if (e.target.id === 'say') sayPaint(); }, true);
document.addEventListener('selectionchange', () => { if (picked.size && document.activeElement && document.activeElement.id === 'say') sayPaint(); });
// 按下就處理，訊息欄的游標和手機鍵盤才會留著
addEventListener('mousedown', e => { const p = e.button === 0 && e.target.closest && e.target.closest('.lines .pick'); if (p) { e.preventDefault(); pickName(p.dataset.name); } });
function talk(lob) {
  const g = S.game, old = $('#say');
  const say = h('input', { id: 'say', maxLength: 200, placeholder: '說點什麼（可以說謊）', value: old && !!old.closest('.game') === !lob ? old.value : '', 'aria-label': '聊天訊息', autocomplete: 'off' });
  const go = e => { e.preventDefault(); Voice.commit(); const v = say.value.trim(); if (v) { say.value = ''; sayPaint(); sock.emit('chat', { text: v, game: !lob }, r => r.error && toast(r.error, 1)); } };
  const mute = !canSay(), bar = Voice.live();
  queueMicrotask(sayPaint); // 重畫訊息欄後，名稱的顏色也要重畫
  // 遊戲中：紀錄透明疊在地圖下緣，用「送出」右邊的按鈕收放
  const flip = !lob && btn('', () => { at2.chat.open = !at2.chat.open; try { localStorage.vz_chat_closed = at2.chat.open ? '0' : '1'; } catch { /* 不能存 */ } chatFlip(); if (at2.chat.open && at2.chat.end) toEnd('chat'); else { if (!at2.chat.open) at2.chat.seen = lastId('chat'); mark('chat'); } }, 'flip');
  return h('div.talk', {}, lob && h('div.tabs', {}, btn('房間聊天', null, 'sel')),
    h('div.lwrap', { class: bar ? 'voice-on' : '' }, box('chat', chatLines()), bar), mute ? h('div.say', {}, h('p.mute', {}, '觀戰中不能發言'), flip) : h('form.say', { onsubmit: go }, h('div.sayw', {}, say, h('div.sayt', { 'aria-hidden': 'true' }, h('span'))), h('span.micw', {}, Voice.micBtn()), h('button', {}, '送出'), flip));
}
function chatFlip() {
  const t = $('.game .talk'), b = $('.flip'), on = at2.chat.open; if (!b) return;
  t.classList.toggle('shut', !on); b.replaceChildren(on ? '▼' : '▲', h('i.tab-new', { hidden: true }, 'New'));
  b.title = on ? '收起聊天紀錄' : '展開聊天紀錄'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-expanded', on); seatToasts();
}
// 聊天疊在地圖上：點到字就當成點下面的地圖，紀錄本身仍可捲動
function through(e) {
  if (!e.target.closest('.game .talk .lines') || e.target.closest('.pick')) return;
  const w = $('.game .lwrap'); w.style.visibility = 'hidden'; const t = document.elementFromPoint(e.clientX, e.clientY); w.style.visibility = '';
  if (t && t.closest('svg.map')) t.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: e.detail, clientX: e.clientX, clientY: e.clientY }));
}
addEventListener('click', through);
// ---------- 紀錄框：遊戲紀錄和聊天 ----------
// 往上滑時有新訊息，底部顯示一行最新的，點一下跳到最新（和狼人殺相同）。at：每個框目前的狀態
const at2 = { log: { end: true, seen: 0, open: false }, chat: { end: true, seen: 0, open: true } };
try { at2.chat.open = localStorage.vz_chat_closed !== '1'; } catch { /* 不能存就每次展開 */ }
const logLines = () => G().logs.map(x => h('div', { class: x.kind }, x.kind === 'private' && '🔒 ', x.text, x.peek && btn('再看一次', () => showPeek(x.peek), 'link')));
const items = k => (k === 'log' ? G().logs : msgs()), lastId = k => { const a = items(k); return a.length ? a[a.length - 1].id : 0; };
function box(k, lines) {
  const b = h('div.lines', { 'data-k': k, onscroll: () => { if (b.clientHeight) { at2[k].end = b.scrollHeight - b.scrollTop - b.clientHeight <= 30; if (at2[k].end) mark(k); } } }, lines);
  return [b, h('div.new-bar', { hidden: true, 'data-n': k, onclick: () => { b.scrollTop = b.scrollHeight; } })];
}
function mark(k) { // 標記看到哪裡，並更新「新訊息」列與按鈕上的 New
  const a = at2[k], bar = $(`[data-n=${k}]`), open = a.open || (k === 'chat' && !$('.game')); // 等待房間的聊天一直是展開的
  if (open && a.end) a.seen = lastId(k);
  const list = items(k).filter(x => x.id > a.seen && !['turn', 'round'].includes(x.kind)), x = list[list.length - 1];
  if (bar) { bar.hidden = !(open && x); if (x) bar.textContent = '⬇ 新訊息：' + (x.name ? x.name + '：' : '') + x.text; }
  const n = $(k === 'log' ? '.dock .tab-new' : '.flip .tab-new'); if (n) n.hidden = open || !list.length;
}
function fill(k, lines) { // 只換有變的內容，不動捲動位置；本來就在最底下的繼續跟著最新一行
  const b = $(`[data-k=${k}]`); if (!b) return mark(k);
  const t = b.scrollTop, n = h('div', {}, lines);
  if (b.innerHTML !== n.innerHTML) b.replaceChildren(...n.childNodes);
  if (b.clientHeight) b.scrollTop = at2[k].end ? b.scrollHeight : t;
  mark(k);
}
const toEnd = k => { const b = $(`[data-k=${k}]`); at2[k].end = true; at2[k].seen = lastId(k); if (b) b.scrollTop = b.scrollHeight; mark(k); };
function scrollTalk() { Voice.bar(); const e = $('[data-k=chat]'); if (e) e.scrollTop = e.scrollHeight; }

function useIt(u, name, base, t) {
  if (tab) openTab(null); // 要看得到地圖
  if (u.players && t) return act({ ...base, target: t });
  if (u.players) return pickPlayers(`${name}：選 1 位玩家`, u.players, t => act({ ...base, target: t }));
  if (u.cells) return setMode({ text: `${name}：點亮起來的格子`, cells: u.cells, cb: c => act({ ...base, cell: c }) });
  if (u.doors) { if (u.doors.length === 1) return act({ ...base, door: u.doors[0] }); return setMode({ text: '點 1 扇亮起來的門', doors: u.doors, cb: d => act({ ...base, door: d }) }); }
  act(base);
}
// 看牌面，現在能用的有「使用」按鈕，按了才執行
function showCard(c, t) {
  const u = L() && L().cards[c.id], to = u && (t && u.players ? `對 ${P(t).name} 使用。` : u.doors && u.doors.length === 1 && `封住${D.doors[u.doors[0]].name}。`), got2 = to ? h('p', { style: 'margin:0' }, to) : c.k === 'virus' ? h('p', { style: 'margin:0' }, `第 ${c.got + 2} 輪起可以交易給別人。`) : null;
  dialog('zoom', [h('div.cards.big', {}, cardImg(c.k)), got2, foot(btn('關閉', close), u && btn('使用', () => { close(); playCard(c, t); }, 'go'))]);
}
const playCard = (c, t) => { const u = L() && L().cards[c.id]; if (u) useIt(u, D.cards[c.k], { type: 'use', card: c.id }, t); };
const usable = t => G().me.hand.filter(c => { const u = L().cards[c.id]; return u && (!t || (u.players || []).includes(t)); }); // 現在能用的牌；t：只要能對這個人用的
// 使用：只列出現在能用的牌，同一種只列 1 次。只有 1 種時直接打開那張牌。用了不能取消，所以不用再選對象或位置的牌，先打開牌面讓玩家確認
function doUse(t) {
  const all = usable(t), one = all.filter((c, i) => all.findIndex(x => x.k === c.k) === i), n = c => all.filter(x => x.k === c.k).length;
  if (one.length === 1) return showCard(one[0], t);
  dialog('pick', [h('h2', {}, t ? `對 ${P(t).name} 使用哪一張？` : '使用哪一張？'), h('div.hand', {}, one.map(c => btn([cardImg(c.k), h('span', {}, D.cards[c.k] + (n(c) > 1 ? ` ×${n(c)}` : ''))], () => { const u = L() && L().cards[c.id]; close(); if (u && (t || !(u.players || u.cells || (u.doors || []).length > 1))) showCard(c, t); else playCard(c, t); }))), foot(btn('取消', close))], { wide: 1 });
}
function doAttack(ids) {
  const g = G(), l = L(), o = [];
  for (const c of g.me.hand) for (const t of l.weapons[c.id] || []) if (!ids || ids.includes(t)) o.push([c, t]);
  dialog('pick', [h('h2', {}, '攻擊'), h('p', { style: 'margin:0' }, '打死人類的話，你也會出局。'), h('div.choice', {}, o.map(([c, t]) => btn(`用${D.cards[c.k]}打 ${P(t).name}（${P(t).hp} 滴血）`, () => { close(); act({ type: 'attack', card: c.id, target: t }); }))), foot(btn('取消', close))]);
}
function doTrade(t) {
  confirmBox(`和 ${P(t).name} 交易？`, '不管有沒有成交，都會用掉這回合的行動。', '提出交易', () => act({ type: 'trade', target: t }), 'go');
}
const chooseTarget = (title, ids, f) => (ids.length === 1 ? f(ids[0]) : pickPlayers(title, ids, f));
const takeAt = c => act({ type: 'take', cell: c }), pickAt = c => act({ type: 'pickup', cell: c });
const pileText = c => `撿牌（${G().piles.find(x => x[0] === c)[1]} 張）`;
// 拿取：標誌和掉落的牌都是用 1 次行動。同一格兩種都有時先問拿哪一個
function grabAt(c) {
  const l = L(), t = l.takes.includes(c);
  if (!t || !l.piles.includes(c)) return t ? takeAt(c) : pickAt(c);
  dialog('pick', [h('h2', {}, '拿哪一個？'), h('div.choice', {}, btn('拿標誌', () => { close(); takeAt(c); }), btn(pileText(c), () => { close(); pickAt(c); })), foot(btn('取消', close))]);
}
function onMap(cells, text, f) { if (cells.length === 1) return f(cells[0]); setMode({ cells, text, cb: f }); }

// 點地圖上的其他玩家：列出能對他做的事。現在不能做的反灰，按了說明原因
const canGive = () => G().me.hand.some(c => c.k !== 'virus' || G().round >= c.got + 2);
const AIMED = { cards: ['viewer', 'inspect', 'web', 'needle', 'steal', 'circle'], guns: ['knife', 'hammer', 'pistol', 'shotgun', 'sniper'], h: ['doctor', 'detective', 'priest', 'alchemist'], z: ['priest', 'merchant', 'locksmith'] }; // 要選對象的牌、武器和能力
const REACH = { viewer: 4, inspect: 1, web: 4, needle: 3, steal: 1, circle: 1, h: { doctor: 1, detective: 4, priest: 1, alchemist: 3 }, z: { priest: 3, merchant: 3, locksmith: 3 } }; // 牌和能力的距離，和 game.js 的 cardUse、abilityUse 相同；武器用 D.range
// 為什麼碰不到這個人（n 是最遠距離）：不能穿過牆和封住的門，可以斜向，距離算橫加直。straight：只能沿直線（誘惑）。算法和 map.js 的 aimDist 相同；碰得到就回傳空字串
const cellAt = (f, c, r) => D.floors[f].off + r * D.floors[f].w + c;
function blocked(t, n, straight) {
  const A = D.cells[me().pos], B = D.cells[t.pos], dx = Math.abs(B.c - A.c), dy = Math.abs(B.r - A.r), sx = Math.sign(B.c - A.c), sy = Math.sign(B.r - A.r), cut = [];
  if (A.f !== B.f) return '不在同一層樓';
  if (n === 1 && dx + dy > 1) return '要站在相鄰的格子，斜向不算';
  if (straight && dx && dy) return '不在同一直線，斜向不算';
  const wall = (c, r, C, R) => { const a = cellAt(A.f, c, r), b = cellAt(A.f, C, R); if (!beside(a).includes(b)) cut.push(GATES.some(([x, y]) => x === a && y === b)); };
  for (let i = 0, j = 0; i < dx || j < dy;) {
    const x = A.c + sx * i, y = A.r + sy * j, k = (1 + 2 * i) * dy - (1 + 2 * j) * dx;
    if (k <= 0) wall(x, y, x + sx, y);
    if (k >= 0) wall(x, y, x, y + sy);
    if (!k) { wall(x + sx, y, x + sx, y + sy); wall(x, y + sy, x + sx, y + sy); }
    if (k <= 0) i++;
    if (k >= 0) j++;
  }
  if (cut.length) return cut.every(Boolean) ? '中間的門被封住' : '中間隔著牆';
  return dx + dy > n ? `太遠，距離 ${dx + dy}，最遠只能 ${n}` : '';
}
// 手上的武器打不到他的原因，用距離最遠的那把算
const cantHit = t => { const n = Math.max(0, ...G().me.hand.map(c => D.range[c.k] || 0)); return n ? blocked(t, n) : ''; };
function onPlayer(t) {
  const g = G(), l = L(), m = g.me, my = me(), z = m.zombie, hid = !my.revealed, side = z ? 'z' : 'h', r = D.roles[my.role][side], far = n => blocked(t, n) || '現在不能用', most = ks => Math.max(0, ...m.hand.filter(c => ks.includes(c.k)).map(c => REACH[c.k])), has = ks => m.hand.some(c => ks.includes(c.k));
  const one = (label, ok, f, why, c = '') => (ok ? btn(label, f, c) : btn(label, () => toast(why), 'off', { 'aria-disabled': 'true', title: why })), done = m.acted && '已經行動過';
  const out = [];
  out.push(one(r[0], l.ability && (l.ability.players || []).includes(t.id), () => confirmBox(`對 ${t.name} 使用「${r[0]}」？`, r[2] + '。', '使用', () => act({ type: 'ability', target: t.id }), 'go'), !r[1] ? '會自動生效，不用按' : !AIMED[side].includes(my.role) ? (my.role === 'guard' ? '被撕咬時才能用' : '這個能力不是對別人用的') : z && hid ? '現身後才能用' : !m[side + 'Uses'] ? '能力用完了' : blocked(t, REACH[side][my.role], z && my.role === 'locksmith') || '條件不符'));
  if (m.king && hid) out.push(one('同類轉化', l.kingFlip.includes(t.id), () => confirmBox(`同類轉化 ${t.name}？`, '你也會現身，整場 1 次。', '轉化', () => act({ type: 'kingFlip', target: t.id })), g.round < 5 ? '第 5 輪起才能用' : done || blocked(t, 2) || '已經用過，或對方不能轉化', 'bad'));
  if (!z) out.push(one('使用', usable(t.id).length > 0, () => doUse(t.id), has(AIMED.cards) ? blocked(t, most(AIMED.cards)) || '條件不符' : '沒有能對別人用的牌'));
  const trade = one('交易', l.trade.includes(t.id), () => doTrade(t.id), done || (!hid ? '現身後不能交易' : t.revealed ? '對方已現身，不能交易' : my.now.lock || t.next.lock ? '被封殺，不能交易' : !canGive() ? '沒有牌可以交易' : far(my.role === 'merchant' && !z ? 3 : 1)));
  out.push(trade);
  if (z) {
    const bite = () => act({ type: 'bite', target: t.id });
    out.push(one('撕咬', l.bite.includes(t.id), () => (hid ? confirmBox(`撕咬 ${t.name}？`, '撕咬後就會現身。', '撕咬', bite) : bite()), t.revealed ? '對方也是喪屍' : m.king && g.round < 3 ? '第 3 輪起才能撕咬' : !m.bites && done || far(1), 'bad'));
  } else {
    out.push(one('攻擊', Object.values(l.weapons).some(x => x.includes(t.id)), () => doAttack([t.id]), done || (has(AIMED.guns) ? `打不到：${cantHit(t) || '現在不能攻擊'}` : '沒有武器'), 'bad'));
  }
  return out;
}
function actions() {
  const g = G(), l = L(), m = g.me;
  if (g.over) return [btn('看結算', showOver, 'go'), btn('回到房間', () => { backAt = gid(); render(); }), h('span.hint', {}, g.over.reason)];
  const pick = to => { sel = null; setMode({ text: '點要走到的格子', cells: l.moves, near: true, move: true, cb: c => { if (g.traps.includes(c)) sel = c; else act({ type: 'move', cell: c }); } }); if (to) goRoom(to); };
  // 站在樓梯格、還有步數：上樓／下樓，按了走到另一頭，地圖跟著切過去。另一頭有人站著時不能停，改成切過去選要走到的格子；那邊整個走不過去就說明有人
  const climb = () => {
    const to = STAIR.get(me().pos), there = to !== undefined && D.cells[to].room;
    if (there && l.moves.some(c => D.cells[c].room === there)) return btn(up(me().pos) === '↑' ? '上樓' : '下樓', () => (l.moves.includes(to) ? act({ type: 'move', cell: to }) : pick(there)), 'sel');
    return there && l.max && g.players.some(p => p.pos === to) && h('span.hint', {}, `樓梯另一頭（${there}）有人`);
  };
  // 選要走到的格子時是亮黃色的按鈕，寫剩下的步數，再按一次就取消；站在樓梯格時多 1 個上樓／下樓
  if (mode && mode.move && l) return [btn(`移動(剩${l.max}步)`, () => { mode = null; render(); }, 'sel', { 'aria-pressed': 'true', title: '點亮起的格子移動，再按一次取消' }), climb()];
  if (mode) return [h('span.hint', {}, mode.text), btn('取消', () => { mode = null; render(); })];
  if (S.spec) return [h('span.hint', {}, '👁 觀戰中'), h('span.muted', {}, '看不到身分和手牌')];
  if (!m) return [];
  if (me().out) return [h('span.hint', {}, me().escaped ? '你已經逃出，可以繼續看' : '你已出局，可以繼續看')];
  if (S.proxy) return [h('span.hint', {}, '電腦代打中'), btn('取消代打', () => proxy(false), 'go')];
  if (g.pending) return [btn('回答詢問', () => { seen.pend = 0; later(); }, 'go')];
  const back = m.undo && btn('取消移動', () => act({ type: 'undo' }), 'back');
  if (!l) return g.current === S.you ? [h('span.hint', {}, `等 ${P(g.waiting).name} 回應…`)] : []; // 輪到別人：上方的回合列已經寫了等誰
  const a = [], z = [];
  const lastStep = m.moved && l.max > 0 && (l.bite.length > 0 || Object.keys(l.weapons).length > 0) && h('span.warn', {}, '⚠ 攻擊或撕咬後，就不能再走');
  const hid = !me().revealed, grab = hid && !m.acted;
  if (sel !== null) {
    const who = g.players.find(p => p.pos === sel);
    const c = sel, trap = g.traps.includes(c), thing = (grab && (g.markers.includes(c) || g.piles.some(x => x[0] === c))) || (who && who.id !== S.you), near = beside(c);
    // 移動：走到點的格子，只有 1 個按鈕，寫走完剩下的步數。那一格不能站、但上面有人或有東西時，走到旁邊最近、沒有狗便便的格子
    const goal = l.moves.includes(c) ? c : thing && c !== me().pos && !near.includes(me().pos) ? near.filter(x => l.moves.includes(x) && !g.traps.includes(x)).sort((x, y) => LIFT.has(x) - LIFT.has(y) || l.dist[x] - l.dist[y])[0] : undefined;
    if (goal !== undefined) z.push(btn(`移動(剩${trap ? 0 : l.max - l.dist[goal]}步)`, () => act({ type: 'move', cell: goal }), 'sel'), climb());
    if (l.takes.includes(c)) z.push(btn('拿標誌', () => takeAt(c), 'sel'));
    if (l.piles.includes(c)) z.push(btn(pileText(c), () => pickAt(c), 'sel'));
    if (who && who.id !== S.you) z.push(...onPlayer(who)); // 移動排最前面，手機才不會被擠到畫面外
    if (z.length) return [(who && who.id !== S.you || goal !== c || trap) && h('span.hint', {}, who && who.id !== S.you ? `對 ${who.name}${!m.zombie && !m.acted && who.revealed && cantHit(who) ? `：打不到，${cantHit(who)}` : ''}` : `${D.cells[sel].room}${trap && goal === c ? '：會踩到狗便便' : ''}`), lastStep, ...z, btn('取消', () => { sel = null; render(); })];
  }
  const no = sel !== null && !l.wait && !(sel === me().pos && STAIR.has(sel)) && [h('span.hint', {}, `${D.cells[sel].room}：${whyNot(sel)}`), btn('取消', () => { sel = null; render(); })];
  // 順序固定：能力／同類轉化／現身、移動、上樓／下樓、取消移動、使用、交易、拿取、拆除／破門、攻擊／撕咬、結束。可以逃出時，自己逃出和邀請逃出排最前面，手機才不會被擠到畫面外
  if (l.ability) { const r = D.roles[me().role][m.zombie ? 'z' : 'h']; const go = () => useIt(l.ability, r[0], { type: 'ability' }); a.push(btn(r[0], () => (l.ability.players ? go() : confirmBox(`使用「${r[0]}」？`, r[2] + '。', '使用', go, 'go')), '', { title: r[2] })); }
  if (l.kingFlip.length) a.push(btn('同類轉化', () => pickPlayers('同類轉化誰？（你也會現身，整場 1 次）', l.kingFlip, t => act({ type: 'kingFlip', target: t })), 'bad'));
  if (l.flip) a.push(btn('現身', () => confirmBox('要現身嗎？', '可以用喪屍能力，但不能再拿取和交易，任務物品會掉在腳下。' + (m.king ? '也不能再用同類轉化。' : '') + '現身後不能反悔。', '現身', () => act({ type: 'reveal' }))));
  // 移動：亮起能走的格子，點了就直接走，走錯可以取消。地圖維持原本的大小（near），別的房間用旁邊的房名切過去。不能走時反灰，按了說明原因
  const stuck = l.halt === 'trap' ? '踩到狗便便，不能再走' : l.halt ? '行動後不能再走' : !l.max ? (l.used ? '步數走完了' : '這回合不能移動') : l.boxed ? '在電梯裡，下回合才能走出來' : !l.moves.length && '旁邊沒有空格';
  a.push(stuck ? btn(`移動(${l.max}步)`, () => toast(stuck), 'off', { 'aria-disabled': 'true', title: stuck }) : btn(`移動(${l.max}步)`, () => pick()));
  a.push(climb());
  if (back) a.push(back); // 把上一次移動退回去；用了牌或做了別的事之後就不能退
  if (Object.keys(l.cards).length) a.push(btn('使用', () => doUse()));
  if (l.trade.length) a.push(btn('交易', () => chooseTarget('和誰交易？', l.trade, doTrade)));
  const grabs = [...new Set([...l.takes, ...l.piles])];
  if (grabs.length) a.push(btn(l.extra ? '拿取(多抽1張)' : '拿取', () => onMap(grabs, `點要拿的${!l.piles.length ? '標誌' : l.takes.length ? '標誌或牌' : '牌'}`, grabAt)));
  const undo = hid ? '拆除' : '破門'; // 已現身的喪屍是破門，收不走鐵鍊
  for (const d of l.unrope || []) a.push(btn(l.unrope.length > 1 ? `${undo}（${D.doors[d].name}）` : undo, () => confirmBox(hid ? `拆除${D.doors[d].name}的鐵鍊？` : `破開${D.doors[d].name}？`, `會用掉這回合的行動。${me().revealed ? '鐵鍊會掉在你腳下。' : '鐵鍊會收到你手上。'}`, undo, () => act({ type: 'unrope', door: d }), 'go')));
  if (Object.keys(l.weapons).length) a.push(btn('攻擊', () => doAttack()));
  if (l.bite.length) a.push(btn(m.bites ? '撕咬(再1次)' : '撕咬', () => { const go = t => act({ type: 'bite', target: t }); pickPlayers(me().revealed ? '撕咬誰？' : '撕咬誰？（你會先現身）', l.bite, go); }, 'bad'));
  if (l.mission) {
    const none = !l.invite.length && '距離 4 以內沒有可以邀請的玩家';
    a.unshift(btn('自己逃出', () => act({ type: 'mission' }), 'go'), none ? btn('邀請逃出', () => toast(none), 'off', { 'aria-disabled': 'true', title: none }) : btn('邀請逃出', () => dialog('pick', inviteBody(l.invite, to => { close(); act({ type: 'mission', invite: to }); }, btn('取消', close)))));
  }
  // 結束：這回合還沒移動就先確認，免得按錯。可以不動，所以不擋；已經行動過、又不能再走時直接結束。被牌或能力限制成不能移動時，還有事可做才提醒，並寫出能做什麼
  const can = [Object.keys(l.cards).length && '用牌', Object.keys(l.weapons).length && '攻擊', l.bite.length && '撕咬', l.trade.length && '交易', grabs.length && '拿取', l.mission && '逃出'].filter(Boolean).join('、');
  const finish = () => act({ type: 'end' }), idle = !m.moved && (!stuck ? `你還沒移動${m.acted ? '' : '，也還沒行動'}。` : !l.max ? can && `這回合不能移動，但還可以${can}。` : !m.acted && `${stuck}，你也還沒行動。`);
  const end = btn('結束', () => (idle ? confirmBox('直接結束回合？', idle, '結束', finish, 'go') : finish()), m.acted && !l.moves.length && !l.wait && !l.takes.length ? 'go' : '');
  return [no, l.byExit && h('span.hint', {}, '站到「出口」格才能逃出'), lastStep, ...a, end];
}
// 任務物品、狙擊槍和散彈槍在哪些房間：where 是一句話，homesTable 是全部的表，自己任務要找的排在最上面、標成金色
const homeName = o => (o.cards[0] === 'map1' ? '地圖殘頁' : o.cards.map(k => D.cards[k]).join('、')), homeAll = o => o.cards.reduce((s, k) => s + D.copies[G().mode][k], 0), homeRooms = o => (homeAll(o) < o.rooms.length ? `${o.rooms.join('或')}，只有 1 張` : `${o.rooms.join('、')}各 ${homeAll(o) / o.rooms.length} 張`); // homeAll：全部幾張。有些只有 1 張，在其中 1 個房間
const wanted = () => (G().me.zombie ? [] : D.homes.filter(o => D.needs[G().me.mission].some(k => o.cards.includes(k))));
const where = () => G().me.mission === 9 ? '任務物品任意 3 樣' : wanted().map(o => `${homeName(o)}在${homeRooms(o)}`).join('；');
const homesTable = () => { const w = wanted(); return h('table.homes', {}, h('tr', {}, h('th', {}, '物品'), h('th', {}, '在哪個房間')), [...w, ...D.homes.filter(o => !w.includes(o))].map(o => h('tr', { class: w.includes(o) ? 'on' : '' }, h('td', {}, homeName(o)), h('td', {}, homeRooms(o))))); };
// 還沒拿到的任務物品可能在哪些房間：房名 → 物品名稱。只用自己知道的事判斷，標誌都被拿光的房間不算
function seek() {
  const m = G().me, out = new Map(); if (!m || m.zombie || G().over) return out;
  const has = k => m.hand.some(c => c.k === k), num = l => l.filter(has).length, full = new Set(G().markers.map(c => D.cells[c].room));
  if (m.done) return out;
  for (const o of wanted()) {
    const got = m.found.filter(([k]) => o.cards.includes(k)), maps = o.cards[0] === 'map1';
    if (got.length >= homeAll(o)) continue; // 全部都拿過了
    if (maps ? num(o.cards) >= (m.mission === 4 ? 2 : 3) : num(o.cards)) continue;
    for (const r of o.rooms) if (full.has(r) && got.filter(([, at]) => at === r).length < Math.max(1, homeAll(o) / o.rooms.length)) out.set(r, [...(out.get(r) || []), homeName(o)]);
  }
  return out;
}
// ---------- 下方橫列：按下後從底部打開對應的資訊，再按一次收起 ----------
const TABS = [['task', '🎯', '角色與任務'], ['items', '🎒', '物品'], ['map', '🗺️', '地圖'], ['people', '👥', '遊戲玩家'], ['log', '📜', '遊戲紀錄']];
function openTab(k) { tab = tab === k ? null : k; render(); const b = $(`.dock [data-t=${k}]`); if (b) b.focus({ preventScroll: true }); }
function dock() {
  const m = G().me, l = L();
  return h('nav.dock', { 'aria-label': '遊戲資訊' }, TABS.map(([k, i, t]) => btn([h('span.ico2', { 'aria-hidden': 'true' }, i), h('span', {}, t),
    k === 'items' && m && h('i.num', { class: l && m.hand.some(c => l.cards[c.id]) ? 'can' : '' }, m.hand.length), k === 'log' && h('i.tab-new', { hidden: true }, 'New')],
  () => openTab(k), tab === k ? 'sel' : '', { 'data-t': k, 'aria-expanded': tab === k })));
}
const TAB = {
  items() {
    const m = G().me, l = L(); if (!m) return h('p.muted', {}, '觀戰中看不到玩家的物品。');
    return [h('p.muted', {}, !m.hand.length ? '沒有手牌' : !m.zombie ? '黃框的牌現在可以用。' : me().revealed ? '喪屍不能用牌，現身後也不能交易。' : '喪屍不能用牌，但還能交易。'), h('div.hand', {}, m.hand.map(c => btn([cardImg(c.k), h('span', {}, D.cards[c.k])], () => showCard(c), l && l.cards[c.id] ? 'can' : '')))];
  },
  task() {
    const m = G().me; if (!m) return h('p.muted', {}, '觀戰中看不到玩家的任務和身分。');
    const p = me(), r = D.roles[p.role], n = m.zombie ? m.zUses : m.hUses, lim = r[m.zombie ? 'z' : 'h'][1];
    return [h('div.mecard', {}, h('div.minec', {},
      btn(img(`role-${p.role}${p.revealed ? '-z' : ''}`, r.name), () => zoom([`role-${p.role}`, `role-${p.role}-z`]), '', { title: '你的角色' }), btn([img(`mission-${m.mission}`, D.missions[m.mission]), m.done && h('span.stamp', {}, '已完成')], () => zoom([`mission-${m.mission}`]), '', { title: '你的任務' })),
    h('div.meinfo', {}, h('div.me', { class: m.zombie ? 'zz' : 'hh' }, m.king ? '你是喪屍王' : m.zombie ? '你是喪屍' : '你是人類'), h('div', {}, '角色：', h('b', {}, r.name)), h('div', {}, '任務：', h('b', {}, D.missions[m.mission])),
      m.zombie && !m.king && h('p.muted', {}, '你是喪屍，任務作廢。'), !m.zombie && where() && h('p', {}, where() + '。'),
      lim > 0 && lim < 9 && (!m.zombie || p.revealed) && h('div.muted', {}, `${r[m.zombie ? 'z' : 'h'][0]}剩 ${n} 次`), h('div.row', {}, m.slayer && !m.zombie && h('span.tag.g', {}, '已打死過喪屍'), m.cages > 0 && !m.zombie && h('span.tag.g', {}, '已用捕獸夾困住過喪屍'), m.lab > 0 && !m.zombie && h('span.tag.g', {}, `實驗室停留 ${m.lab}／5 回合`)))), homesTable()];
  },
  map: () => mapView(true),
  people: players,
  log: () => [G().me && h('p.muted', {}, '🔒 開頭的只有你看得到'), h('div.logw', {}, box('log', logLines()))],
};
// 「地圖」標題旁邊的字：自己在哪一層；觀戰或已經出局的人只有後半句
const mapHint = () => h('span.subt', {}, me() && me().pos !== null && [h('b', {}, `你在${D.floors[D.cells[me().pos].f].name.replace('別墅', '')}`), '·'], '點選可切換樓層');
function sheet() { // 已經打開的只換內容，捲動位置不動
  const old = $('.sheet'), a = at2.log, was = a.open; a.open = tab === 'log';
  if (was && !a.open) a.seen = Math.max(a.seen, lastId('log'));
  if (!tab) { if (old) old.remove(); return mark('log'); }
  if (old && old.dataset.t === tab) { if (tab === 'log') return fill('log', logLines()); const b = old.querySelector('.sbody'), y = b.scrollTop; b.replaceChildren(...h('div', {}, TAB[tab]()).childNodes); b.scrollTop = y; if (tab === 'map') old.querySelector('.subt').replaceWith(mapHint()); return mark('log'); }
  const name = TABS.find(t => t[0] === tab)[2], e = h('section.sheet', { 'data-t': tab, 'aria-label': name }, h('div.shead', {}, h('h2', {}, name), tab === 'map' ? mapHint() : h('span.subt'), btn('✕', () => openTab(null), 'ghost', { 'aria-label': '關閉' })), h('div.sbody', {}, TAB[tab]()));
  if (old) old.replaceWith(e); else $('.stage').append(e);
  if (tab === 'log') toEnd('log'); else mark('log');
}
// 只換有變的區塊，聊天輸入框一直留著：打字（含注音選字）和捲動不會被別人的動作打斷
let shown = '';
// 按鈕列：高度固定，地圖才不會跟著縮放。按鈕排成一行、放不下就左右滑，最後一個（結束、取消）固定看得到，提示文字放在最後面
function actsRow() {
  const all = actions().flat(9).filter(Boolean), last = all[all.length - 1], end = last && last.tagName === 'BUTTON' ? all.pop() : null;
  const list = [...all, ...mapNote().filter(Boolean)], isBtn = e => e.tagName === 'BUTTON';
  const row = h('div.btns' + (end ? '.fixend' : ''), { onscroll: () => moreBtns(row), onwheel: e => { if (!e.deltaX) row.scrollLeft += e.deltaY; } }, list.filter(isBtn));
  return h('div.acts', {}, row, end, h('div.tips', {}, list.filter(e => !isBtn(e))));
}
function moreBtns(b) { b.classList.toggle('more', b.scrollWidth - b.clientWidth - b.scrollLeft > 2); b.classList.toggle('less', b.scrollLeft > 2); }
function game() {
  const g = G(), key = [gid(), !!g.me, S.spec && !g.over].join(), root = $('.game'), mine = g.waiting === S.you && !g.over && !S.proxy;
  const top = roombar(btn('規則', showRules), btn('離開', leave));
  const rounds = h('div.rounds', { 'aria-label': `第 ${g.round} 輪，共 ${g.last} 輪` }, Array.from({ length: g.last }, (_, i) => h('i', { class: (i < 2 ? '' : i < 4 ? 'bite' : i + 1 === g.last ? 'last' : 'open') + (i + 1 === g.round ? ' now' : '') }, i + 1)));
  const bar = h('div.bar', {}, h('div.phase', {}, h('span.turn', { class: mine ? 'mine' : '' }, g.over ? '遊戲結束' : S.proxy && g.waiting === S.you ? '電腦代打中' : mine ? (g.pending ? '輪到你回應' : '輪到你了') : `等 ${P(g.waiting).name}`), rounds), h('span.time', { id: 'time' }));
  const now = h('div.turnbox', { class: mine || g.current === S.you ? 'mine' : '' }, actsRow()), nav = dock(), hold = L() && L().wait;
  if (!root || shown !== key) {
    shown = key; tab = null; at2.log.open = false;
    $('#app').replaceChildren(h('div.game', {}, top, bar, h('main.stage', {}, now, slidable(h('div.mapp', {})), talk()), nav));
    chatFlip(); toEnd('log'); toEnd('chat');
  } else {
    const swap = (q, e, same) => { const o = $(q); if (same && o.innerHTML === e.innerHTML) return o; const y = o.scrollTop; o.replaceWith(e); e.scrollTop = y; return e; };
    $('.turn').className = bar.querySelector('.turn').className; $('.turn').textContent = bar.querySelector('.turn').textContent; swap('.rounds', bar.querySelector('.rounds'), 1);
    const was = $('.btns'), wx = was.scrollLeft, wt = was.textContent; // 按鈕沒變就留在原本滑到的地方
    if (hold) now.querySelector('.acts').replaceWith($('.acts')); // 走路送出後等伺服器回覆：按鈕先留著，不閃一下
    swap('.turnbox', now); if ($('.btns').textContent === wt) $('.btns').scrollLeft = wx; fill('chat', chatLines()); swap('.topbar', top, 1);
    const focus = document.activeElement && document.activeElement.dataset.t; swap('.dock', nav); if (focus && $(`.dock [data-t=${focus}]`)) $(`.dock [data-t=${focus}]`).focus({ preventScroll: true });
  }
  moreBtns($('.btns'));
  $('.mapp').replaceChildren(mapView());
  if (!hold || !tab) sheet();
  Voice.bar(); clock(); seatToasts();
  document.title = mine ? '● 輪到你了 - 喪屍病毒' : '喪屍病毒';
}

// 邀請逃出：點名字勾選要帶的人，可以只選 1 個，也可以選好幾個。other 是左邊的按鈕
function inviteBody(ids, f, other) {
  const on = new Set(ids.length === 1 ? ids : []), yes = btn('', () => f([...on]), 'go');
  const sync = () => { yes.disabled = !on.size; yes.textContent = on.size ? `邀請 ${on.size} 人` : '邀請'; };
  const list = ids.map(id => { const p = P(id), b = btn(`${p.name}（${D.roles[p.role].name}）`, () => { on.has(id) ? on.delete(id) : on.add(id); b.classList.toggle('sel', on.has(id)); b.setAttribute('aria-pressed', on.has(id)); sync(); }, on.has(id) ? 'sel' : '', { 'aria-pressed': on.has(id) }); return b; });
  sync();
  return [h('h2', {}, '邀請誰一起逃出？'), h('p', { style: 'margin:0' }, '每帶 1 位人類逃出，你多得 2 分。只要有喪屍同意，你就出局。沒有人同意，你就自己逃出。'), h('div.choice', {}, list), foot(other, yes)];
}
// ---------- 被動詢問 ----------
function prompt2(q) {
  const d = q.data, key = 'must' + q.id;
  const go = r => { dlgKey = null; $('#layer').replaceChildren(); send('respond', { id: q.id, r }, (_, e) => { if (e) { seen.pend = 0; later(); } }); };
  const box = (t, body, ...b) => dialog(key, [h('h2', {}, t), body, foot(b)], { must: 1 });
  const p = t => h('p', { style: 'margin:0' }, t);
  switch (q.kind) {
    case 'defend': return box(`${d.by} 攻擊命中你！`, p(d.text + '。' + (!G().me.zombie && G().me.hand.some(c => c.k === 'vest') ? '防彈衣會自動減傷。' : '')), btn('承受', () => go({})), d.block && btn('用格擋，完全擋下', () => go({ use: 'block' }), 'go'), d.shield && btn('打出「毫髮無傷」，全部擋下', () => go({ use: 'shield' }), 'go'));
    case 'antidote': return box('你抽到了病毒！', p('要公開打出病毒血清嗎？不用就會變成喪屍。'), btn('不用', () => go({ use: false }), 'bad'), btn('打出病毒血清', () => go({ use: true }), 'go'));
    case 'leave': return dialog(key, inviteBody(d.ids, to => go({ invite: to }), btn('自己逃出', () => go({}), 'go')), { must: 1 });
    case 'invite': return box(`${d.from} 邀請你一起逃出`, p((G().me.zombie ? `你是喪屍。同意後，${d.from} 會出局，你得 3 分，但你要現身。` : '同意就能逃出屋子，得 3 分（人類隊獲勝再加 2 分），不用完成自己的任務，手牌留在原地。如果有喪屍也同意，這次就逃不成，你會留在屋裡。') + (d.all.length > 1 ? `這次一共邀請 ${d.all.length} 人。` : '')), btn('拒絕', () => go({ agree: false })), btn('同意', () => go({ agree: true }), 'go'));
    case 'tradeAsk': return box(`${d.from} 想和你交易`, p('小心：對方放上病毒後，交易就不能取消。'), btn('不同意', () => go({ agree: false })), btn('同意交易', () => go({ agree: true }), 'go'));
  }
}
// 交易視窗：雙方各有物品格，點自己的牌放上去或收回。對方有動作時只更新內容，不重開視窗
let deal = {};
function tradeBox(q) {
  const d = q.data, g = G(), key = 'must' + q.id, isV = c => c.k === 'virus';
  if (deal.id !== q.id) deal = { id: q.id, virus: null, anti: true };
  const tell = r => send('respond', { id: q.id, r }), redo = () => tradeBox(q);
  const hand = g.me.hand.filter(c => !d.mine.includes(c.id)), mine = d.mine.map(id => g.me.hand.find(c => c.id === id));
  if (!hand.some(c => c.id === deal.virus)) deal.virus = null;
  const card = (c, f, why) => btn([cardImg(c.k), h('span', {}, D.cards[c.k])], f || null, 'slot' + (isV(c) ? ' vir' : ''), { disabled: !f, title: why || '' });
  const side = (name, ok, cards) => h('div.side', { class: ok ? 'ok' : '' }, h('h3', {}, h('span', {}, name), h('small', {}, ok ? '✔ 已確認' : '還沒確認')),
    h('div.slots', {}, cards, Array.from({ length: Math.max(4 - cards.length, cards.length % 2) }, () => h('div.slot.empty'))));
  const need = d.first && !d.mine.length && !d.locked ? '至少要放 1 張牌' : '';
  const body = [h('h2', {}, `和 ${d.name} 交易`, h('span.tleft')),
    h('div.deal', {}, side('你給', d.ok, mine.map(c => card(c, !isV(c) && (() => tell({ back: c.id })), isV(c) ? '病毒不能收回' : '點一下收回'))), side(`${d.name} 給`, d.okOther, d.theirs.map(c => card(c)))),
    h('p.muted', { style: 'margin:0' }, need || (d.ok ? `等 ${d.name} 確認…` : '換牌後，雙方要重新確認。')),
    d.locked && h('p.lockmsg', {}, d.theirs.some(isV) ? '☣ 對方放上病毒，交易不能取消。' : '☣ 你放上病毒，交易不能取消。', d.theirs.some(isV) && !g.me.zombie && !d.antidote && '完成後你會變成喪屍。'),
    d.antidote && h('label', {}, h('input', { type: 'checkbox', checked: deal.anti, onchange: e => { deal.anti = e.target.checked; } }), ' 公開打出病毒血清抵銷病毒'),
    deal.virus ? h('div.lockmsg', {}, h('p', {}, '確定放上病毒？對方會看到，之後不能收回，也不能取消交易。'), h('div.row', {}, btn('先不要', () => { deal.virus = null; redo(); }), btn('放上病毒', () => { const id = deal.virus; deal.virus = null; tell({ put: id }); }, 'bad')))
      : [h('h3', {}, '你的手牌', h('small', {}, hand.length ? '點一下放上去' : '沒有其他牌')), hand.length > 0 && h('div.slots.hand2', {}, hand.map(c => { const no = isV(c) && g.round < c.got + 2 && `第 ${c.got + 2} 輪起才能傳`; return card(c, !no && (() => { if (isV(c)) { deal.virus = c.id; redo(); } else tell({ put: c.id }); }), no); }))],
    foot(!d.locked && btn('取消交易', () => tell({ cancel: true })), d.ok ? btn('再想一下', () => tell({ ok: false })) : btn('確認交易', () => tell({ ok: true, v: d.v, antidote: deal.anti }), 'go', { disabled: !!need || !!deal.virus }))];
  const old = dlgKey === key && $('#layer .dlg');
  if (old) { const y = old.scrollTop; old.replaceChildren(...h('div', {}, body).childNodes); old.scrollTop = y; } else dialog(key, body, { must: 1, wide: 1 });
  if (deal.virus) $('#layer .lockmsg .row').scrollIntoView({ block: 'center' }); // 確認放病毒的提示要看得到
  clock();
}
function showPeek(k) {
  dialog('peek', [h('h2', {}, `第 ${k.round} 輪的查看結果（只有你知道）`), h('div.verdict', { class: k.zombie ? 'z' : 'h' }, `${k.name} 是${k.mission === 2 ? '喪屍王' : k.zombie ? '喪屍' : '人類'}`),
    h('div.cards', {}, k.mission && img('mission-' + k.mission), !k.mission && img(k.zombie ? 'red' : 'blue'), (k.hand || []).map(c => cardImg(c))), foot(btn('知道了', close, 'go'))], { wide: 1 });
}
function showIntro() {
  const m = G().me; if (!m) return;
  dialog('intro', [h('h2', {}, m.king ? '你是喪屍王，別說出來' : '你是人類，想辦法逃出去'), h('div.cards.big', {}, img('role-' + me().role), img('mission-' + m.mission)),
    h('p', { style: 'margin:0' }, m.king ? '只要有 1 位人類沒逃出，喪屍族就獲勝；但喪屍全部出局，就由人類隊獲勝。第 3 輪起可以撕咬別人，第 5 輪起可以轉化別人。喪屍不能用物品卡和功能卡，但現身前可以交易。' : (m.mission === 12 ? '做到任務，第 5 輪起就會立刻逃出。' : m.mission === 5 ? '第 8 輪起還是人類，站到一樓大門的「出口」格就能逃出，不用帶物品。' : '找到任務要的東西，第 5 輪起站到「出口」格逃出。') + '活著的人類全部逃出，或是喪屍全部出局，人類隊就獲勝。小心，有人是喪屍王。'), h('p', { style: 'margin:0' }, '點綠色格子走路，走到紅色「?」旁邊可以拿牌。'), where() && h('p', { style: 'margin:0' }, h('b', {}, where() + '。'), '地圖上會用金框標出來。'), foot(btn('開始', close, 'go'))], { wide: 1 });
}
// 結算表：find 用 id 找玩家，sum 是他的累計分數
function scoreTable(o, find, sum) {
  return h('div.scroll', {}, h('table.score', {}, h('tr', {}, [['名次'], ['玩家'], ['身分與任務', 'role'], ['得分', 'got-h'], ['累計', 'sum-h']].map(([t, c]) => h('th', { class: c || '' }, t))), [...o.rows].sort((a, b) => b.score - a.score).map(r => {
    const p = find(r.id), by = p.infectedBy;
    return h('tr', {}, h('td.n', {}, r.rank), h('td', {}, h('b', {}, p.name), h('div', {}, r.titles.map(t => h('span.tag.g', { style: 'margin-right:4px' }, t)))),
      h('td.role', {}, p.king ? '喪屍王' : p.zombie ? `喪屍（${by.by ? `被 ${find(by.by).name} ${by.how === 'bite' ? '撕咬' : '轉化'}` : '自己拿到病毒'}）` : '人類', p.out && (p.led ? `，被 ${find(p.led).name} 帶出` : p.escaped ? '，已逃出' : '，出局'), h('div.muted', {}, `任務：${D.missions[p.mission]}`)),
      h('td.got', {}, h('span.n', {}, r.score), h('div.muted.items', {}, r.items.map(([t, n]) => h('div', {}, `${t} +${n}`)))), h('td.n.sum', {}, sum(r.id)));
  })));
}
const WON = { human: '人類隊獲勝', zombie: '喪屍族獲勝' };
// 我的對戰紀錄：點右上角的暱稱打開（和狼人殺相同）。中途離開、去了別的房間的那幾局，結束後也在這裡
let results = [];
function showHistory() {
  const item = x => {
    const g = D.games.find(g => g.id === x.game), t = new Date(x.at), p = x.players.find(p => p.id === x.you), r = x.over.rows.find(r => r.id === x.you), win = (x.over.winner === 'zombie') === !!p.zombie;
    return btn([h('div.top', {}, h('b', {}, `${g.icon} ${g.name}・${x.name}`), h('span.muted', {}, `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')} 結束`)),
      h('div', {}, `${WON[x.over.winner]}・你是${p.king ? '喪屍王' : p.zombie ? '喪屍' : '人類'}，第 ${r.rank} 名，${r.score} 分`, h('span.tag', { class: win ? 'g' : 'r' }, win ? '勝' : '敗'))], () => showPast(x));
  };
  dialog('zoom', [h('h2', {}, '📜 我的對戰紀錄'), results.length ? h('div.hist', {}, h('p.muted', { style: 'margin:0' }, '點選一局查看完整結算；紀錄只保留到登出為止（最多 5 局）。'), results.map(item))
    : h('p.muted', { style: 'margin:0' }, '目前還沒有對戰紀錄。遊戲結束後（包括中途離開的局），結果會出現在這裡；登出後清除。'), foot(btn('關閉', close))]);
}
function showPast(x) {
  dialog('zoom', [h('h2', {}, WON[x.over.winner]), h('p', { style: 'margin:0' }, `${x.name}・${x.over.reason}`), scoreTable(x.over, id => x.players.find(p => p.id === id), id => x.totals[id] ?? ''), foot(btn('返回', showHistory), btn('關閉', close, 'go'))], { wide: 'result' });
}
function showOver() {
  const g = G(), o = g.over, host = S.host === S.you; $('#toasts').replaceChildren(); // 先前的通知也收掉
  dialog('over', [h('h2', {}, WON[o.winner]), h('p', { style: 'margin:0' }, o.reason), scoreTable(o, P, id => (S.members.find(x => x.id === id) || {}).total ?? ''), h('p.muted', { style: 'margin:0' }, `已玩 ${S.gameNo} 場，建議連玩 3 場比總分。`), foot(btn('看地圖', close), btn('回到房間', () => { backAt = gid(); close(); render(); }), S.watchers.length > 0 && h('span.muted', {}, `觀戰 ${S.watchers.length} 人`), host ? btn('再玩一場', () => send('start'), 'go') : h('span.muted', {}, '等房主開下一場'))], { wide: 'result' });
}
const queue = [];
function later() { // 依序顯示：詢問 > 查看結果 > 結算
  const g = S && S.game; if (!g) return;
  if (S.proxy) seen.pend = 0; // 取消代打後，還沒回答的詢問要再跳出來
  if (g.pending && g.pending.kind === 'trade') { seen.pend = g.pending.id; return tradeBox(g.pending); }
  if (g.pending) { if (seen.pend !== g.pending.id) { seen.pend = g.pending.id; prompt2(g.pending); } return; }
  if (dlgKey && dlgKey.startsWith('must')) { dlgKey = null; $('#layer').replaceChildren(); }
  if (dlgKey) return;
  if (queue.length) return queue.shift()();
  if (g.over && seen.over !== gid() && !floats.some(f => HOLD.includes(f.text))) { seen.over = gid(); showOver(); } // 最後 1 個人的「逃出」飛完才結算
}
function news() {
  const g = G(), last = g.logs.length ? g.logs[g.logs.length - 1].id : 0;
  if (seen.game !== gid()) {
    const fresh = g.turnNo <= 1 && !g.over;
    seen = { ...seen, game: gid(), log: last, pend: 0, turn: '' }; queue.length = 0; mode = sel = null;
    if (dlgKey) { dlgKey = null; $('#layer').replaceChildren(); }
    if (fresh) queue.push(showIntro);
  }
  for (const x of g.logs) if (x.id > seen.log) {
    if (x.up) floatUp(x.up);
    if (x.peek) queue.push(() => showPeek(x.peek)); else if (x.alert) queue.push(() => dialog('alert', [h('h2', {}, '你變成喪屍了'), h('p', { style: 'margin:0' }, x.text + '。別露出破綻，幫喪屍族獲勝。'), foot(btn('知道了', close, 'go'))]));
    else if (g.over) continue; // 遊戲結束就不再跳通知，不蓋住結算
    else if (x.mine) toast(x.pop || x.text, 0, 0, 1); else if (x.kind === 'private') toast(x.pop || x.text); else if (x.pop) toast(x.pop, x.kind === 'zombie', x.kind !== 'zombie');
  }
  seen.log = last;
  const turn = `${g.turnNo}:${g.waiting}`, cur = P(g.current);
  // 自己走到畫面外：地圖跟過去
  if (cur.pos !== seen.pos) { if (place && cur.id === S.you && cur.pos !== null && !mode) { if (D.cells[cur.pos].f !== look().room.f || !inView(cur.pos)) place = null; } seen.pos = cur.pos; }
  if (turn !== seen.turn) { mode = sel = place = null; if (dlgKey && ['pick', 'cards', 'confirm'].includes(dlgKey)) { dlgKey = null; $('#layer').replaceChildren(); } if (!S.proxy && g.current === S.you && g.waiting === S.you && !g.pending && !g.over && !seen.turn.startsWith(g.turnNo + ':')) toast('輪到你了'); seen.turn = turn; }
}
function clock() {
  const e = $('#time'), k = $('.tleft'); if (!e || !S) return;
  if (S.left === null) { e.textContent = ''; return; }
  const t = Math.max(0, Math.ceil((S.left - (Date.now() - got)) / 1000));
  e.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; e.className = 'time' + (t <= 15 ? ' low' : '');
  if (k) k.textContent = e.textContent; // 交易視窗裡也顯示剩餘時間
}
setInterval(clock, 500);
function render() {
  const inGame = U && inPlay();
  document.body.classList.toggle('ingame', !!inGame); // 遊戲中：通知往上移，不蓋住按鈕列
  const pick = !!U && !S && !gameSel;
  document.body.classList.toggle('photo', !U || pick); // 登入與選擇遊戲：背景換成桌遊聚會的圖
  document.body.classList.toggle('veiled', pick); // 選擇遊戲：圖上再蓋一層紗
  document.body.classList.toggle('lobby', !!U && !!gameSel && !inGame); // 大廳與等待房間：各遊戲可以有自己的背景圖
  D.games.forEach(g => document.body.classList.toggle('t-' + g.id, !!U && gameSel === g.id)); // 大廳、房間與遊戲中：各遊戲自己的配色
  if (!U) loginView();
  else if (S) { if (inGame) game(); else roomView(); } else if (!gameSel) pickView(); else lobbyView();
}
// 手指按著、或正在用輸入法選字時先不重畫，放開後再補，才不會按到一半按鈕被換掉
let holding = 0, composing = false, stale = false;
const flush = () => { if (stale && !holding && !composing) { stale = false; render(); } };
const release = () => { if (holding) { clearTimeout(holding); holding = setTimeout(() => { holding = 0; flush(); }, 60); } };
addEventListener('pointerdown', () => { clearTimeout(holding); holding = setTimeout(() => { holding = 0; flush(); }, 1500); }, true);
addEventListener('pointerup', release, true); addEventListener('pointercancel', release, true);
addEventListener('compositionstart', () => { composing = true; }, true); addEventListener('compositionend', () => { composing = false; setTimeout(flush); }, true);
addEventListener('resize', () => { if (U && seeGame()) paint(); }); // 地圖跟著視窗大小重畫
const paint = () => { if (holding || (composing && !seeGame())) stale = true; else { stale = false; render(); } };
let first = true, noAuto = false; // noAuto：在別處登入而被登出後，重新連線時不自動登入，要自己輸入密碼
sock.on('state', x => {
  got = Date.now();
  if (!x) { const had = S; S = null; Voice.sync(); if (had) wipe(); if (U) render(); return; }
  const typing = document.activeElement && document.activeElement.id === 'say', had = S;
  if (!had || had.id !== x.id) { if (had) wipe(); if (!had && dlgKey) { dlgKey = null; $('#layer').replaceChildren(); } }
  if (had && had.game && x.game && had.id === x.id && had.gameNo === x.gameNo) for (const p of x.game.players) { const o = had.game.players.find(q => q.id === p.id); if (o && o.pos !== null && p.pos !== null && o.pos !== p.pos) { const e = (x.game.trails.at(-1).ev.filter(v => v.k === 'move').at(-1)) || {}; startWalk(p.id, o.pos, p.pos, e.a === o.pos && e.b === p.pos && e.path); } }
  S = x; gameSel = x.id.replace(/\d+$/, ''); Voice.sync();
  if (!U) return;
  if (seeGame()) { news(); paint(); later(); } else { paint(); if (typing && $('#say')) $('#say').focus(); }
});
Voice.init(sock);
sock.on('rooms', x => { rooms = x; if (U && !S) { const y = scrollY; render(); scrollTo(0, y); } });
// 遊戲結束時人不在那個房間（例如離開後去玩別局）：提醒可以點暱稱看結果
sock.on('results', a => { const x = a[0]; if (U && x && !results.some(r => r.id === x.id) && !(S && S.id === x.room)) toast(`${x.name}的${D.games.find(g => g.id === x.game).name}遊戲已結束，點右上角的暱稱可以查看對戰結果`); results = a; });
sock.on('notice', (t, info) => toast(t, info ? 0 : 1));
sock.on('connect', () => {
  busy = false;
  if (noAuto) { noAuto = false; return; }
  const o = saved(), soft = first && !store(sessionStorage); first = false;
  if (!o) return render();
  send('auto', { ...o, soft }, (r, e) => {
    if (r) return entered(r);
    if (e !== 'busy') { store(sessionStorage, null); store(localStorage, JSON.stringify({ name: o.name })); }
    signedOut(e === 'busy' || !o.token ? '' : '伺服器重新啟動過，請重新登入');
  });
});
sock.on('ver', v => { if (v === D.v) return; try { if (sessionStorage.rv === v) return; sessionStorage.rv = v; } catch { return; } location.reload(); });
sock.on('disconnect', () => setTimeout(() => { if (U && !sock.connected) toast('連線中斷，重新連線中…', 1); }, 1500)); // 馬上就接回來的不用提醒
// 手機鎖螢幕、切到別的 App 或換網路後，連線可能已經斷了但網頁還不知道：回來時問伺服器一聲，沒有回應就馬上重新連線
let asking = false;
function alive() {
  if (document.hidden || !sock.connected || asking) return;
  const id = sock.id; asking = true;
  sock.timeout(5000).emit('hi', {}, e => { asking = false; if (e && sock.connected && sock.id === id) sock.disconnect().connect(); });
}
document.addEventListener('visibilitychange', alive); addEventListener('online', alive); addEventListener('pageshow', alive);
sock.on('kicked', t => { noAuto = true; store(sessionStorage, null); signedOut(t); sock.disconnect(); });
// 免費伺服器 15 分鐘沒有流量會休眠；在房間裡時定期敲一下
setInterval(() => { if (S) fetch('/health').catch(() => {}); }, 240000);
