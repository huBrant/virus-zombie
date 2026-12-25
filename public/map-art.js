'use strict';
// 地圖美術：底圖（地板、牆、門、樓梯）照 map.js 的格子資料畫出來，家具等小零件列在 LAYOUT 各自擺放。
// 全部是向量圖，放多大都清楚。要搬動零件，改 LAYOUT 的位置就好；家具只是裝飾，不影響走路。
const MapArt = (() => {
  const D = window.DATA, C = 72.3, ORG = [[136, 194], [1365, 194], [1365, 844]];
  const INK = '#1f2623', RED = '#9b3820', GREEN = '#1f6b55', SERIF = 'Noto Serif TC,Songti TC,PMingLiU,serif';
  const R = (x, y, w, h, fill, o = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${o}/>`;
  const O = (x, y, r, fill, o = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${o}/>`;
  const Pa = (d, fill = 'none', o = '') => `<path d="${d}" fill="${fill}" ${o}/>`;
  const L = (w = 3, c = INK) => `stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
  const T = (x, y, t, size, fill = INK, o = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="700" text-anchor="middle" ${o}>${t}</text>`;

  // 房間：[地板花紋, 底色, 線或第二色, 名牌位置（格）]
  const FLOOR = {
    藏書室: ['wood', '#cdb98f', '#b39d70', 2.5, 3], 禮拜堂: ['stone', '#dad6c9', '#c3beae', 8, 4.5], 浴室: ['tile', '#d2e4e3', '#b9d3d3', 13.5, 4.5],
    武器庫: ['stone', '#c2c0ba', '#aba9a3', 2, 8.5], 大廳: ['stone', '#dfd3b4', '#c9bc99', 8, 11.5], 廚房: ['tile', '#e6d3bf', '#d6bda4', 13.6, 8.5],
    守衛室: ['stone', '#c9c7b2', '#b2b09b', 2, 13.5], 玄關: ['stone', '#d8d0bc', '#c1b8a2', 8, 15.4], 酒窖: ['stone', '#c6b0a2', '#ae978a', 14, 14.5],
    伯爵寢室: ['wood', '#dcbdb0', '#c6a294', 3, 3.5], 觀星室: ['stone', '#bcc3d8', '#a4acc4', 8.5, 3.5], 長廊: ['stone', '#d9cdbc', '#c3b6a3', 5.5, 6.5],
    墓道: ['stone', '#a9b1a0', '#929b8a', 1.5, 6.5], 陪葬室: ['stone', '#b7ba9f', '#9fa389', 7, 1.5], 主墓室: ['stone', '#a5b7ad', '#8ca196', 7, 3.5],
  };
  // 地板花紋：每 2 格重複一次
  function pattern(id, kind, base, line) {
    const S = C * 2, h = C / 2; let g = R(0, 0, S, S, base);
    if (kind === 'tile') for (let i = 0; i < 8; i++) for (let j = i % 2; j < 8; j += 2) g += R(j * C / 4, i * C / 4, C / 4, C / 4, line);
    else if (kind === 'wood') for (let i = 0; i < 8; i++) { const y = i * C / 4; g += Pa(`M0 ${y}H${S}M${(i * 53) % S} ${y}v${C / 4}M${(i * 53 + 80) % S} ${y}v${C / 4}`, 'none', L(1.5, line)); }
    else g += Pa(`M0 0H${S}M0 ${h}H${S}M0 ${C}H${S}M0 ${C + h}H${S}M${h} 0v${h}M${C + h} 0v${h}M10 ${h}v${h}M${C + 30} ${h}v${h}M${h + 14} ${C}v${h}M${S - 12} ${C}v${h}M24 ${C + h}v${h}M${C + 8} ${C + h}v${h}`, 'none', L(1.8, line));
    return `<pattern id="fl${id}" width="${S}" height="${S}" patternUnits="userSpaceOnUse">${g}</pattern>`;
  }

  // 小零件：以左上角為原點，單位是地圖單位（1 格 = 72.3）
  const PART = {
    shelf: () => { let g = R(0, 0, 200, 30, '#6d4a2c', L()); const c = ['#a23b2a', '#2f5d7c', '#c9a24a', '#3e6b4f', '#efe6cf', '#5d3f66']; for (let i = 0, x = 6; x < 186; i++) { const w = 7 + (i * 5) % 6; g += R(x, 4 + (i * 3) % 5, w, 22 - (i * 3) % 5, c[(i * 7) % 6], L(1)); x += w + 1; } return g; },
    desk: () => R(0, 0, 60, 52, '#a97842', L()) + Pa('M12 14l18 5 18-5v24l-18 5-18-5zM30 19v24', '#f6f0de', L(2)),
    altar: () => R(0, 0, 132, 56, '#b9bfb4', L()) + R(10, 8, 112, 40, '#d5d9cf', L(1.5)) + Pa('M66 8v40M52 20h28', 'none', L(6)),
    pew: () => R(0, 0, 90, 24, '#8a5f38', L()) + Pa('M4 8h82', 'none', L(2, '#5f3f22')),
    carpetV: (w, h) => R(0, 0, w, h, '#b4594c') + Pa(`M7 0v${h}M${w - 7} 0v${h}`, 'none', L(3, '#e0b45c')) + Pa(`M0 0v${h}M${w} 0v${h}`, 'none', L(2, '#7d2f26')),
    carpetH: (w, h) => R(0, 0, w, h, '#b0706a', L(2, '#7d3f3c')) + R(9, 9, w - 18, h - 18, 'none', L(3, '#e0b45c')),
    tub: () => R(0, 0, 138, 90, '#f7f7f0', `rx="40" ${L()}`) + R(12, 11, 114, 68, '#7fb4bb', `rx="30" ${L(2)}`) + Pa('M42 36q12-9 24 0t24 0M50 54q12-9 24 0t24 0', 'none', L(3, '#e4f3f3')),
    sink: () => R(0, 0, 42, 66, '#f7f7f0', `rx="9" ${L()}`) + O(21, 33, 13, '#7fb4bb', L(2)) + R(17, 5, 8, 14, '#9aa3a3', L(1.5)),
    swords: () => [0, 50, 100, 150].map(x => `<g transform="translate(${x} 0)">${Pa('M17 0l7 10v32h-14v-32z', '#dbe3e8', L(2)) + R(0, 42, 34, 6, '#8a6b32', L(2)) + R(13, 48, 8, 13, '#5f3f22', L(2))}</g>`).join(''),
    shieldW: () => Pa('M0 0h44v26q0 18-22 26q-22-8-22-26z', RED, L()) + Pa('M22 0v52M0 20h44', 'none', L(5, '#dcb95e')),
    pillar: () => O(0, 0, 20, '#a9aea2', L()) + O(0, 0, 12, '#8c9187', L(2)) + Pa('M-7 -8a11 11 0 0 1 9 -3', 'none', L(3, '#d5d9cf')),
    circle: () => { const p = Array.from({ length: 7 }, (_, i) => { const a = (i * 3 * 2 * Math.PI) / 7 - Math.PI / 2; return `${(58 * Math.cos(a)).toFixed(1)} ${(58 * Math.sin(a)).toFixed(1)}`; }); return O(0, 0, 69, '#cfe0c9', `fill-opacity=".55" ${L(6, GREEN)}`) + O(0, 0, 58, 'none', L(2.5, GREEN)) + Pa(`M${p.join('L')}z`, 'none', L(3, GREEN)); },
    start: () => Pa('M0 -12l12 12-12 12-12-12z', GREEN),
    stove: () => R(0, 0, 58, 116, '#70757a', L()) + O(29, 30, 18, '#e07b28', L()) + O(29, 30, 9, '#f8c65a') + O(29, 84, 18, '#33383a', L()) + O(29, 84, 9, '#4c5254'),
    counter: () => R(0, 0, 60, 88, '#a97842', L()) + O(30, 28, 14, '#efe6cf', L(2)) + O(30, 62, 11, '#a23b2a', L(2)) + Pa('M30 51q2-6 7-7', 'none', L(3, GREEN)),
    well: () => O(0, 0, 32, '#b5bab0', L()) + O(0, 0, 21, '#1b2a2c', L(2)) + Pa('M-32 0h11M21 0h11M0 -32v11M0 21v11M-23 -23l8 8M15 15l8 8M-23 23l8 -8M15 -15l8 -8', 'none', L(2)),
    table: () => R(0, 0, 116, 52, '#a97842', L()) + O(28, 26, 12, '#efe6cf', L(2)) + R(62, 13, 26, 24, '#f6f0de', L(2)) + Pa('M67 20h16M67 27h12', 'none', L(1.5)),
    bed: () => R(0, 0, 122, 54, '#6d4a2c', L()) + R(6, 6, 110, 42, '#4f6a5b', L(2)) + R(6, 6, 30, 42, '#f6f0de', L(2)),
    armor: () => R(0, 0, 56, 56, '#8e938a', L()) + Pa('M28 8q14 0 14 15l-4 14-10 10-10-10-4-14q0-15 14-15z', '#d9dfe2', L(2.5)) + Pa('M18 24h20M28 24v14', 'none', L(3)),
    barrel: () => O(0, 0, 30, '#6d4a2c', L()) + O(0, 0, 23, '#b07a45', L(2)) + Pa('M-12 -19v38M-4 -22v44M4 -22v44M12 -19v38', 'none', L(1.8, '#6d4a2c')) + O(0, 0, 4, INK),
    fire: () => R(0, 0, 138, 47, '#8c9187', L()) + Pa('M24 45q0-18 18-22q8 8 12 0q2-10 14-18q6 10 14 14q10 0 14 6q14 2 16 20z', '#e07b28', L(2.5)) + Pa('M44 45q4-14 16-14q6-10 10-12q6 12 14 14q10 4 10 12z', '#f8c65a'),
    bigbed: () => R(0, 0, 130, 122, '#6d4a2c', L()) + R(8, 8, 114, 106, '#852c26', L(2)) + Pa('M54 8v106', 'none', L(5, '#e0b45c')) + R(12, 13, 34, 44, '#f6f0de', L(2)) + R(12, 65, 34, 44, '#f6f0de', L(2)),
    rug: () => `<ellipse rx="170" ry="90" fill="#a56f72" ${L(3, '#7d4a50')}/><ellipse rx="150" ry="74" fill="none" ${L(3, '#dcb95e')}/><ellipse rx="92" ry="40" fill="#b98487" ${L(2, '#7d4a50')}/>`,
    stars: () => O(0, 0, 69, '#56648f', L()) + O(0, 0, 53, 'none', L(2, '#dcc98a')) + O(0, 0, 32, 'none', L(2, '#dcc98a')) + Pa('M0 -17l4 13 13 4-13 4-4 13-4-13-13-4 13-4z', '#f7e7a6') + O(-36, -40, 7, '#f2d98a', L(1.5)) + O(-30, 11, 8, '#f2d98a', L(1.5)) + O(43, 31, 7, '#f2d98a', L(1.5)),
    urn: c => Pa('M-13 -24h26l-6 11q16 6 16 20 0 18-23 18t-23-18q0-14 16-20z', c, L()) + Pa('M-22 4h44M-21 11h42', 'none', L(2)),
    chest: () => R(0, 0, 58, 45, '#c29a3d', `rx="6" ${L()}`) + Pa('M0 18h58', 'none', L()) + R(23, 12, 12, 14, '#efe0a4', L(2)),
    tomb: () => Pa('M0 52v-32q0-20 22-20t22 20v32z', '#b9bfb4', L()) + Pa('M22 12v26M13 21h18', 'none', L(4)),
    coffin: () => R(0, 0, 158, 130, '#98a098', L()) + Pa('M36 22h86l22 24v36l-22 24h-86l-22-24v-36z', '#dfe3d8', L()) + Pa('M38 64h84M62 46v36', 'none', L(5)),
  };
  // 擺放位置：[樓層, 欄, 列, 零件, ...參數]。欄列以格為單位，可以有小數
  const LAYOUT = [
    [0, 7, 0, 'carpetV', 2 * C, 6 * C], [0, 7, 13, 'carpetV', 2 * C, 4 * C], [1, 0.95, 5.45, 'carpetH', 9 * C, 1.85 * C], [1, 2.9, 2.95, 'rug'],
    [0, 1.05, 0.1, 'shelf'], [0, 1.05, 1.32, 'shelf'], [0, 3.05, 4.13, 'desk'],
    [0, 7.08, 0.14, 'altar'], [0, 5.6, 2.03, 'pew'], [0, 9.2, 2.03, 'pew'], [0, 5.6, 3.03, 'pew'], [0, 9.2, 3.03, 'pew'],
    [0, 13.05, 0.2, 'tub'], [0, 11.18, 4.05, 'sink'], [0, 1.2, 6.12, 'swords'], [0, 0.2, 9.13, 'shieldW'],
    [0, 5, 7, 'pillar'], [0, 11, 8, 'pillar'], [0, 5, 11, 'pillar'], [0, 11, 11, 'pillar'], [0, 8, 9, 'circle'],
    [0, 12.12, 6.15, 'stove'], [0, 12.12, 9.68, 'counter'], [0, 15.46, 8.5, 'well'], [0, 2.2, 11.15, 'table'], [0, 2.15, 14.12, 'bed'],
    [0, 5.1, 15.1, 'armor'], [0, 10.1, 15.1, 'armor'], [0, 15.5, 11.5, 'barrel'], [0, 15.5, 12.5, 'barrel'], [0, 15.5, 13.5, 'barrel'], [0, 12.5, 13.5, 'barrel'],
    [1, 2.55, 0.1, 'fire'], [1, 0.1, 1.15, 'bigbed'], [1, 8.5, 1.6, 'stars'],
    [2, 4.5, 0.5, 'urn', '#b4663f'], [2, 5.5, 0.5, 'urn', '#4c7a67'], [2, 8.5, 0.5, 'urn', '#b4663f'], [2, 9.1, 1.18, 'chest'], [2, 2.2, 2.12, 'tomb'], [2, 0.18, 5.12, 'tomb'],
    [2, 5.9, 4.55, 'coffin'], [2, 4.5, 4.5, 'pillar'], [2, 9.5, 4.5, 'pillar'], [2, 4.5, 6.5, 'pillar'], [2, 9.5, 6.5, 'pillar'],
    ...[[7, 7], [8, 7], [9, 8], [9, 9], [8, 10], [7, 10], [6, 9], [6, 8]].map(([c, r]) => [0, c + 0.5, r + 0.5, 'start']),
  ];
  // 出口名牌：[樓層, 欄, 列（中心）, 文字, 顏色]
  const SIGNS = [[0, 0.62, 3, '裂牆', RED], [0, 15.38, 3, '裂牆', RED], [0, 8, 16.6, '大門', RED], [1, 6.5, 7.6, '窗戶', RED], [0, 15.4, 9.22, '枯井', GREEN], [1, 3.5, 1, '壁爐', GREEN], [2, 7, 6.1, '石棺', GREEN]];

  function build() {
    let defs = '', g = '';
    const pos = (f, c, r) => [ORG[f][0] + c * C, ORG[f][1] + r * C];
    const xy = c => { const q = D.cells[c]; return pos(q.f, q.c, q.r); };
    D.floors.forEach((F, f) => {
      F.rooms.forEach(([name, a, b, c, d], i) => {
        const [k, base, line] = FLOOR[name], id = `${f}-${i}`, [x, y] = pos(f, a, b), w = (c - a + 1) * C, h = (d - b + 1) * C;
        defs += pattern(id, k, base, line); g += `<g transform="translate(${x} ${y})">${R(0, 0, w, h, `url(#fl${id})`)}</g>`;
      });
    });
    const put = ([f, c, r, part, ...a]) => { const [x, y] = pos(f, c, r); return `<g transform="translate(${x} ${y})">${PART[part](...a)}</g>`; };
    const rugs = x => /^(carpet|rug)/.test(x[3]);
    g += LAYOUT.filter(rugs).map(put).join('');
    // 格線
    D.floors.forEach((F, f) => { const [x, y] = ORG[f]; let d = ''; for (let c = 1; c < F.w; c++) d += `M${x + c * C} ${y}v${F.h * C}`; for (let r = 1; r < F.h; r++) d += `M${x} ${y + r * C}h${F.w * C}`; g += Pa(d, 'none', `stroke="${INK}" stroke-opacity=".34" stroke-width="2"`); });
    g += LAYOUT.filter(x => !rugs(x)).map(put).join('');
    // 樓梯
    for (const [n, a, b] of D.stairs) for (const c of [a, b]) { const [x, y] = xy(c); g += R(x + 4, y + 4, C - 8, C - 8, '#f6f0de', L()) + Pa([1, 2, 3, 4, 5].map(i => `M${x + 6} ${y + 4 + i * 10.7}h${C - 12}`).join(''), 'none', L(2.5, '#9aa094')) + O(x + C / 2, y + C / 2, 22, INK) + T(x + C / 2, y + C / 2 + 10, n, 28, '#fff', `font-family="${SERIF}"`); }
    // 牆、門
    D.floors.forEach((F, f) => F.rooms.forEach(([, a, b, c, d]) => { const [x, y] = pos(f, a, b); g += R(x, y, (c - a + 1) * C, (d - b + 1) * C, 'none', `stroke="${INK}" stroke-width="14"`); }));
    for (const d of D.doors) for (const [a, b] of d.edges) { const [x, y] = xy(a), [X, Y] = xy(b); g += X > x ? R(X - 7, Y + 7, 14, C - 14, '#d18f3f', L()) : R(X + 7, Y - 7, C - 14, 14, '#d18f3f', L()); }
    // 出口：裂牆、大門、窗戶
    for (const c of [0, 16]) { const [x, y] = pos(0, c, 2); g += R(x - 9, y, 18, 2 * C, '#f6f0de', L(4, RED)) + Pa(`M${x - 5} ${y + 5}l10 24-10 24 10 24-10 24 10 20-8 18`, 'none', L(3.5, RED)); }
    { const [x, y] = pos(0, 7, 17); g += R(x, y - 8, 2 * C, 18, RED, L()) + Pa(`M${x + C} ${y - 8}v18`, 'none', L(3)); }
    { const [x, y] = pos(1, 6, 8); g += R(x + 2, y - 8, C - 4, 16, '#8fcfe6', L()) + Pa(`M${x + C / 2} ${y - 8}v16`, 'none', L(3)); }
    for (const [f, c, r, t, col] of SIGNS) { const [x, y] = pos(f, c, r); g += R(x - 28, y - 16, 56, 32, col, 'rx="3"') + T(x, y + 8, t, 22, '#fff', `font-family="${SERIF}"`); }
    g += '<g class="names">';
    D.floors.forEach((F, f) => F.rooms.forEach(([n]) => { const [, , , c, r] = FLOOR[n], [x, y] = pos(f, c, r), w = n.length * 31 + 20; g += R(x - w / 2, y - 21, w, 42, '#f3eedd', 'fill-opacity=".84" rx="3"') + T(x, y + 11, n, 31, INK, `font-family="${SERIF}"`); }));
    g += '</g>';
    D.floors.forEach((F, f) => { const [x, y] = ORG[f]; g += T(x, y - 20, F.name, 34, '#e8c66a', `font-family="${SERIF}" style="text-anchor:start"`); });
    const e = document.createElementNS('http://www.w3.org/2000/svg', 'g'); e.innerHTML = `<defs>${defs}</defs>${g}`; return e;
  }
  let node = null;
  return { C, ORG, node: () => node || (node = build()) }; // 只畫一次，之後重複使用同一個節點
})();
