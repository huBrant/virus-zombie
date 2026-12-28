'use strict';
// 語音聊天（WebRTC）：大家可以同時說話、互相聽到。做法和狼人殺相同。
// 等待房間與遊戲結束後只通話；遊戲中會把自己說的話轉成文字放進訊息欄，按「送出」才發出。觀戰者在遊戲中只能聽。
// 聲音在玩家之間直接傳，不經過伺服器；伺服器只轉送連線協調訊息，並告訴大家誰正在說話（S.voice）。
/* global h, btn, toast, S, D, composing, fixWords */
const Voice = (() => {
  const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
  const ok = !!(window.RTCPeerConnection && navigator.mediaDevices);
  const hear = {}, out = {}; // hear：我收聽的說話者；out：收聽我的人（都用成員 id）
  let sock = null, stream = null, starting = false, room = null, offId = 0, needTap = false, seq = 0, netAt = 0, relinkDue = false, unlocked = false;
  const emit = on => new Promise(r => sock.emit('voice', { on }, r));
  const rtc = (to, data) => sock.emit('rtc', { to, data });
  const shut = pc => { try { pc.close(); } catch { /* 已經關了 */ } };

  // 手機只有使用者點過的播放器才能自動出聲：第一次點畫面時先解鎖一批（播放無聲音訊），之後重複使用
  const pool = [];
  function silent() {
    const n = 800, b = new Uint8Array(44 + n), d = new DataView(b.buffer), str = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    str(0, 'RIFF'); d.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); str(36, 'data'); d.setUint32(40, n, true);
    b.fill(128, 44);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  }
  function unlock() {
    if (unlocked) return;
    unlocked = true; const src = silent();
    for (let i = 0; i < 13; i++) { const a = new Audio(); a.src = src; const p = a.play(); if (p) p.then(() => { if (!a.srcObject) a.pause(); }).catch(() => {}); pool.push(a); }
  }
  const take = () => { const a = pool.pop() || new Audio(); a.autoplay = true; return a; };
  const give = a => { try { a.pause(); } catch { /* 沒在播放 */ } a.srcObject = null; if (!pool.includes(a)) pool.push(a); };
  function play() {
    let blocked = false;
    Promise.all(Object.values(hear).filter(x => x.audio).map(x => x.audio.play().catch(() => { blocked = true; }))).then(() => { needTap = blocked; bar(); });
  }

  // ---------- 收聽 ----------
  function drop(id) { const x = hear[id]; if (!x) return; shut(x.pc); if (x.audio) give(x.audio); delete hear[id]; }
  // 沒接通就重新連線，對方還在說話就一直重試；每次多等一點，網路慢時才來得及接通
  function watch(x, cur, retry) {
    const pc = x.pc; let done = false;
    const again = x.again = () => { if (done || !cur() || pc.connectionState === 'connected') return; done = true; retry(); bar(); };
    setTimeout(again, Math.min(15000, 8000 + x.tries * 2000));
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed') setTimeout(again, Math.min(5000, x.tries * 1000));
      else if (st === 'disconnected') setTimeout(again, Date.now() - netAt < 20000 ? 500 : 4000);
      else if (st === 'connected') { x.tries = 0; bar(); }
    };
  }
  async function listen(sp, tries = 0) {
    drop(sp.id);
    const pc = new RTCPeerConnection({ iceServers: S.voice.ice }), x = hear[sp.id] = { vid: sp.vid, pc, audio: null, tries, n: ++seq }, cur = () => hear[sp.id] === x;
    watch(x, cur, () => listen(sp, x.tries + 1));
    pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.onicecandidate = e => { if (e.candidate && cur()) rtc(sp.id, { ice: e.candidate, toSpk: true, n: x.n }); };
    pc.ontrack = e => { if (!cur()) return; const a = x.audio = x.audio || take(); a.srcObject = e.streams[0] || new MediaStream([e.track]); play(); };
    try {
      await pc.setLocalDescription(await pc.createOffer());
      if (cur()) rtc(sp.id, { sdp: pc.localDescription, toSpk: true, n: x.n });
    } catch (e) { console.warn('[voice] offer 失敗', e); }
  }
  const relink = () => { for (const x of Object.values(hear)) if (x.again) x.again(); };
  async function onRtc({ from, vid, data: d }) {
    try {
      if (d.toSpk) { // 我在說話：收聽者送來 offer，加上麥克風的聲音回 answer
        if (!stream) return;
        let pc = out[from];
        if (d.sdp && d.sdp.type === 'offer') {
          if (pc) shut(pc);
          pc = out[from] = new RTCPeerConnection({ iceServers: S.voice ? S.voice.ice : [] }); pc.linkN = d.n;
          for (const t of stream.getTracks()) pc.addTrack(t, stream);
          pc.onicecandidate = e => { if (e.candidate) rtc(from, { ice: e.candidate, n: d.n }); };
          pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState) && out[from] === pc) { shut(pc); delete out[from]; } };
          await pc.setRemoteDescription(d.sdp); await pc.setLocalDescription(await pc.createAnswer());
          rtc(from, { sdp: pc.localDescription, n: d.n });
        } else if (d.ice && pc && d.n === pc.linkN) await pc.addIceCandidate(d.ice);
        return;
      }
      const x = hear[from];
      if (!x || x.vid !== vid || d.n !== x.n) return; // 上一次連線遲到的回覆
      if (d.sdp && d.sdp.type === 'answer') await x.pc.setRemoteDescription(d.sdp); else if (d.ice) await x.pc.addIceCandidate(d.ice);
    } catch (e) { console.warn('[voice] 連線協調失敗', e); }
  }

  // ---------- 說話 ----------
  async function start() {
    if (stream || starting) return;
    starting = true;
    const at = S && S.id;
    try {
      let s;
      try { s = await navigator.mediaDevices.getUserMedia(MIC); } catch { toast('無法使用麥克風，請允許瀏覽器使用麥克風', 1); return; }
      if (!S || S.id !== at || !S.voice) { for (const t of s.getTracks()) t.stop(); return; } // 等待允許時已經離開房間或開局
      stream = s;
      const r = await emit(true);
      if (r.error) { toast(r.error, 1); stop(false); }
    } finally { starting = false; bar(); }
    if (stream && playing()) recBoot();
  }
  function stop(tell) {
    recStop(); unwatch(); recErr = '';
    if (stream) for (const t of stream.getTracks()) t.stop();
    stream = null;
    for (const id of Object.keys(out)) { shut(out[id]); delete out[id]; }
    if (tell) emit(false);
    bar();
  }
  // 每次收到房間畫面：收聽正在說話的人、結束已經停止的連線；開局或離開房間就關麥克風
  function sync() {
    const v = S && S.voice, id = S && S.id;
    if (!v || room !== id) {
      if (stream && !starting) stop(false);
      for (const k of Object.keys(hear)) drop(k);
      needTap = false; room = id;
      if (!v) return;
    }
    const mine = v.speakers.find(x => x.id === S.you), others = v.speakers.filter(x => x.id !== S.you);
    if (stream && !starting && !mine) stop(false); // 伺服器已經結束（例如斷線過）
    else if (mine && !stream && !starting && offId !== mine.vid) { offId = mine.vid; emit(false); } // 麥克風其實沒開：不要讓別人以為我在說話
    if (!ok) return;
    for (const sp of others) if (!hear[sp.id] || hear[sp.id].vid !== sp.vid) listen(sp);
    for (const k of Object.keys(hear)) if (!others.some(x => x.id === k)) drop(k);
    if (rec && !playing()) recStop(); // 遊戲結束：繼續通話，不再轉文字
    if (relinkDue) { relinkDue = false; relink(); }
  }

  // ---------- 語音轉文字（只在遊戲中） ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, MAX = 200, TAIL = '，但沒有轉成文字，請補打重點';
  let rec = null, recErr = '', interim = '', live1 = null, raw = null, skip = null, buf = '', full = false, mon = null, healing = false, steals = false, local = false, phrasesOk = true;
  // live1：還沒確認、正顯示在訊息欄裡的那段 { at, len }；skip：已經定下來的部分，引擎再送來同一句時只取後面新說的
  const REC_ERR = { 'not-allowed': '瀏覽器沒有允許語音轉文字', 'service-not-allowed': '這個瀏覽器的語音轉文字無法使用（請改用 Chrome 或 Edge）', network: '連不上瀏覽器的語音轉文字服務', 'audio-capture': '麥克風正在通話，這台裝置無法同時轉文字', 'language-not-supported': '這個瀏覽器不支援中文語音轉文字' };
  const playing = () => !!(S && S.game && !S.game.over), box = () => document.querySelector('#say');
  // 遊戲用語當提示詞：只有裝置上已經有中文離線辨識時才支援，不主動下載
  try { if (SR && SR.available && window.SpeechRecognitionPhrase) Promise.resolve(SR.available({ langs: ['zh-TW'], processLocally: true })).then(r => { local = r === 'available'; }).catch(() => {}); } catch { /* 不支援 */ }
  const phrases = () => [...new Set(['喪屍', '喪屍王', '人類', '感染', '轉化', '現身', '逃出', '出口', '任務牌', '交易', '樓梯', ...Object.values(D.cards), ...Object.values(D.missions), ...Object.values(D.roles).flatMap(r => [r.name, r.h[0], r.z[0]]), ...D.floors.flatMap(f => f.rooms.map(r => r[0]))])];

  // 有些手機一開始轉文字，傳給別人的麥克風就變成無聲。聽得出這種情況時關掉轉文字、重新取得麥克風，以聲音為優先
  const muted = () => { const t = stream && stream.getAudioTracks()[0]; return !!(t && t.muted); };
  function monitor() {
    unwatch(); const w = mon = { seen: false, last: 0, muteAt: 0 };
    try {
      w.ctx = new (window.AudioContext || window.webkitAudioContext)(); w.an = w.ctx.createAnalyser(); w.an.fftSize = 2048;
      w.ctx.createMediaStreamSource(stream).connect(w.an); if (w.ctx.state !== 'running') w.ctx.resume().catch(() => {});
    } catch { w.an = null; }
    const b = new Float32Array(2048);
    w.timer = setInterval(() => {
      if (w.an) { w.an.getFloatTimeDomainData(b); if (b.some(x => Math.abs(x) > 1e-5)) { w.seen = true; w.last = Date.now(); } }
      if (!muted()) w.muteAt = 0; else if (!w.muteAt) w.muteAt = Date.now(); else if (rec && Date.now() - w.muteAt > 1000) heal();
    }, 100);
  }
  function unwatch() { if (!mon) return; clearInterval(mon.timer); if (mon.ctx) mon.ctx.close().catch(() => {}); mon = null; }
  const stolen = at => !!(mon && mon.seen && mon.ctx && mon.ctx.state === 'running' && Date.now() - at > 800 && mon.last < at + 300);
  async function heal() {
    if (healing || !stream) return;
    healing = steals = true; const old = stream, r = rec;
    rec = null; if (r) try { r.abort(); } catch { /* 已經停了 */ }
    commit(); recErr = '這台裝置不能同時通話和轉文字，已改成只傳聲音，請補打重點'; toast(recErr, 1); bar();
    try {
      await new Promise(f => setTimeout(f, 400)); // 等辨識放開麥克風
      if (stream !== old) return;
      const n = await navigator.mediaDevices.getUserMedia(MIC);
      if (stream !== old) { for (const t of n.getTracks()) t.stop(); return; }
      stream = n;
      for (const pc of Object.values(out)) for (const sd of pc.getSenders()) await sd.replaceTrack(n.getAudioTracks()[0]).catch(() => {});
      for (const t of old.getTracks()) t.stop();
      monitor();
    } catch (e) { console.warn('[voice] 重新取得麥克風失敗', e); } finally { healing = false; }
  }
  // 先確認麥克風有收到聲音（最多 0.6 秒），之後才分辨得出有沒有被搶走
  async function recBoot() {
    const at = stream; monitor();
    if (steals) { recErr = '這台裝置不能同時通話和轉文字，只傳聲音，請補打重點'; return bar(); }
    for (let i = 0; i < 6 && mon && !mon.seen; i++) await new Promise(r => setTimeout(r, 100));
    if (stream === at && !rec && playing()) { recStart(); bar(); }
  }
  function recFail(r, msg) { if (rec !== r) return; rec = null; recErr = '大家聽得到你的聲音' + TAIL + '（' + msg + '）'; toast(recErr, 1); bar(); }
  function recStop() { const r = rec; rec = null; if (r) try { r.stop(); } catch { /* 已經停了 */ } }
  function recStart() {
    recErr = '';
    if (!SR) { recErr = '大家聽得到你的聲音' + TAIL + '（這個瀏覽器不支援轉文字）'; toast(recErr, 1); return; }
    const r = new SR(); let quick = 0, at = 0;
    r.lang = 'zh-TW'; r.continuous = true; r.interimResults = true;
    if (local && phrasesOk && 'phrases' in r) try { r.processLocally = true; r.phrases = phrases().map(p => new window.SpeechRecognitionPhrase(p, 2)); } catch { phrasesOk = false; }
    // 直接用通話的麥克風音軌（手機不能同時開兩個麥克風）；不支援的瀏覽器會忽略參數
    const begin = () => { try { r.start(stream.getAudioTracks()[0]); } catch (e) { if (e && e.name === 'InvalidStateError') return; try { r.start(); } catch { recFail(r, '無法開始'); } } };
    r.onstart = () => { at = Date.now(); skip = raw = null; };
    r.onresult = e => {
      quick = 0; let now = '', from = -1;
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (!e.results[i].isFinal) { if (from < 0) from = i; now += t; continue; }
        if (i < e.resultIndex) continue;
        let x = t; if (skip && i >= skip.from) { const n = Math.min(skip.len, t.length); skip.len -= n; x = t.slice(n); }
        put(x.trim(), true);
      }
      if (from < 0) skip = null;
      raw = { from, len: now.length }; interim = now.slice(skip ? skip.len : 0).trim();
      put(interim, false); bar();
      if (rec === r && stolen(at)) heal();
    };
    r.onerror = e => {
      if (e.error === 'phrases-not-supported') { phrasesOk = false; if (rec === r) { rec = null; setTimeout(() => { if (stream && !rec && playing()) recStart(); }); } return; }
      if (REC_ERR[e.error]) recFail(r, REC_ERR[e.error]); // 一陣子沒說話不算錯，會自動重新開始
    };
    r.onend = () => {
      if (!rec || rec === r) { commit(); skip = raw = null; bar(); } // 沒等到確認就結束：保留看得到的文字
      if (rec !== r || !stream) return;
      quick = Date.now() - at < 1500 ? quick + 1 : 0;
      if (quick >= 4) return recFail(r, '一直中斷');
      setTimeout(() => { if (rec === r && stream) begin(); }, quick ? 300 : 0);
    };
    rec = r; begin();
  }
  // 邊說邊放進訊息欄，確認後在原位換成正確的文字；游標接在後面就維持在後面，不搶焦點（手機才不會跳出鍵盤）
  function put(t, final) {
    const el = box();
    if (!el || composing) { if (final && t) buf = buf ? buf + '，' + t : t; return; } // 正在選字：先存著
    if (buf && !live1) { const b = buf; buf = ''; put(b, true); }
    if (!t && !live1) return;
    const v = el.value, on = document.activeElement === el, a = live1 ? live1.at : on ? el.selectionEnd : v.length, len = live1 ? live1.len : 0;
    const pre = v.slice(0, a), post = v.slice(a + len), c = el.selectionStart, c2 = el.selectionEnd;
    t = fixWords(t); if (t && pre.trim() && !/[，。！？、,.!?\s]$/.test(pre)) t = '，' + t;
    const cap = Math.max(0, MAX - pre.length - post.length);
    if (t.length > cap && !full) toast('訊息長度超出上限，請先送出', 1);
    full = t.length > cap; t = t.slice(0, cap);
    if (pre + t + post !== v) {
      el.value = pre + t + post;
      if (on) { const mv = p => (p < a ? p : p <= a + len ? a + t.length : p - len + t.length); el.setSelectionRange(mv(c), mv(c2)); }
      if (!on || c >= a) el.scrollLeft = el.scrollWidth;
      sayPaint();
    }
    live1 = final || !t ? null : { at: a, len: t.length };
  }
  // 打字或送出時，正在顯示的文字先定下來
  function commit() { if (!live1) return; live1 = null; interim = ''; if (raw && raw.from >= 0) skip = { ...raw }; }

  // ---------- 畫面 ----------
  // 語音列浮在訊息上方，不佔版面
  function live() {
    const others = S && S.voice ? S.voice.speakers.filter(x => x.id !== S.you) : [];
    if (!stream && !others.length) return null;
    const who = others.map(x => x.name).join('、'), bad = others.filter(x => hear[x.id] && hear[x.id].tries && hear[x.id].pc.connectionState !== 'connected').map(x => x.name);
    return h('div.voice-live', {}, h('span.voice-dot'), h('span', {}, stream ? '🔊 你正在語音發言' + (rec ? '，將自動轉成文字' : '') + (who ? `，${who} 也在說話中` : '') : `🔊 ${playing() ? '遊戲' : '房間'}語音：${who} 說話中`), stream && recErr && h('span.voice-err', {}, '⚠️ ' + recErr), stream && interim && !live1 && h('span.voice-interim', {}, interim),
      bad.length > 0 && [h('span.voice-err', {}, `⚠️ ${bad.join('、')}的聲音連不上，重新連線中…`), btn('重新連線', relink)], needTap && btn('點我收聽', play));
  }
  const micBtn = () => ok && S.voice && !(playing() && (S.spec || S.proxy)) && btn(stream ? '⏹' : '🎤', () => (stream ? stop(true) : start()), 'mic' + (stream ? ' on' : ''), { title: playing() ? '語音聊天（大家可以同時說話、互相聽到，將自動轉成文字，按「送出」才發出）' : '房間語音（房間內成員可即時收聽）', 'aria-label': stream ? '關閉麥克風' : '開啟麥克風' });
  function bar() { // 不重畫整頁，只換語音列和麥克風按鈕
    const w = document.querySelector('.lwrap'); if (!w || !S) return;
    const old = w.querySelector('.voice-live'), now = live(); // 內容沒變就不換，才不會點到一半按鈕不見
    if ((old ? old.innerHTML : '') !== (now ? now.innerHTML : '')) { if (old) old.remove(); if (now) w.append(now); }
    const l = w.querySelector('.lines'), end = l.scrollHeight - l.scrollTop - l.clientHeight <= 30, v = w.querySelector('.voice-live');
    w.classList.toggle('voice-on', !!v); w.style.setProperty('--vh', (v ? v.offsetHeight : 0) + 'px'); // 語音列可能折成兩行：訊息跟著往下讓
    if (end) l.scrollTop = l.scrollHeight;
    const m = document.querySelector('.micw'), b = m && micBtn(); if (m && m.innerHTML !== (b ? b.outerHTML : '')) m.replaceChildren(...(b ? [b] : []));
  }

  function init(k) {
    sock = k; sock.on('rtc', onRtc); sock.on('connect', () => { relinkDue = true; });
    const net = () => { netAt = Date.now(); relink(); };
    addEventListener('online', net);
    if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', () => { if (navigator.onLine) net(); });
    for (const ev of ['click', 'touchend', 'keydown']) document.addEventListener(ev, unlock, true);
    document.addEventListener('click', () => { if (needTap) play(); }, true);
    for (const ev of ['beforeinput', 'compositionstart']) document.addEventListener(ev, e => { if (e.target.id === 'say') commit(); }, true);
  }
  return { init, sync, live, micBtn, bar, commit, state: () => ({ on: !!stream, hear: Object.values(hear).map(x => x.pc.connectionState) }) };
})();
