'use strict';
// 地圖美術：底圖（地板、牆、門、樓梯）照 map.js 的格子資料畫出來，家具等小零件列在 LAYOUT 各自擺放。
// 全部是向量圖，放多大都清楚。要搬動零件，改 LAYOUT 的位置就好；家具只是裝飾，不影響走路。
const MapArt = (() => {
  const D = window.DATA, C = 72.3, ORG = [[136, 1666], [136, 930], [136, 194], [1088, 194], [1088, 930]]; // 每層樓（3F、2F、1F、B1、B2）左上角：左欄由上往下是 1F、2F、3F，右欄是 B1、B2
  const INK = '#1f2623', RED = '#9b3820', GREEN = '#1f6b55', SERIF = 'Noto Serif TC,Songti TC,PMingLiU,serif';
  const R = (x, y, w, h, fill, o = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${o}/>`;
  const O = (x, y, r, fill, o = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${o}/>`;
  const Pa = (d, fill = 'none', o = '') => `<path d="${d}" fill="${fill}" ${o}/>`;
  const L = (w = 3, c = INK) => `stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
  const T = (x, y, t, size, fill = INK, o = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="700" text-anchor="middle" ${o}>${t}</text>`;

  // 房間：[地板花紋, 底色, 線或第二色, 名牌位置（格）]
  const FLOOR = {
    停機坪: ['slab', '#c3c7c8', '#abb0b2', 1.4, 2.1],
    浴室: ['tile', '#d2e4e3', '#b9d3d3', 1.9, 7.4], 主臥室: ['wood', '#dcbdb0', '#c6a294', 5.5, 8.25], 閣樓: ['wood', '#c9b391', '#b09a76', 9, 5.85],
    管道間: ['slab', '#b6bcbb', '#a0a7a6', 6.5, 4.5], 書房: ['wood', '#cdb98f', '#b39d70', 3.75, 1.45], 儲藏室: ['slab', '#d0c4ac', '#b9ad95', 9.56, 1.13],
    會議室: ['carpet', '#a9bac6', '#97aab8', 6, 8], 廚房: ['tile', '#e6d3bf', '#d6bda4', 9.5, 1.6], 中控室: ['slab', '#b9c2c9', '#a3adb5', 9.6, 6.8],
    大廳: ['stone', '#dfd3b4', '#c9bc99', 4.8, 2.9], 玄關: ['stone', '#d8d0bc', '#c1b8a2', 1.15, 6.55],
    車庫: ['slab', '#b4b6b3', '#9fa19e', 5.6, 6.3], 槍械室: ['slab', '#b7b9ae', '#a1a397', 9.5, 6.3], 酒窖: ['stone', '#c6b0a2', '#ae978a', 9.7, 2.05],
    下水道: ['stone', '#a9b1a0', '#929b8a', 10.7, 4.6], 實驗室: ['tile', '#dfe6e4', '#cbd7d5', 3.5, 4.5],
  };
  // 地板花紋：每 2 格重複一次
  function pattern(id, kind, base, line) {
    const S = C * 2, h = C / 2; let g = R(0, 0, S, S, base);
    if (kind === 'tile') for (let i = 0; i < 8; i++) for (let j = i % 2; j < 8; j += 2) g += R(j * C / 4, i * C / 4, C / 4, C / 4, line);
    else if (kind === 'wood') for (let i = 0; i < 8; i++) { const y = i * C / 4; g += Pa(`M0 ${y}H${S}M${(i * 53) % S} ${y}v${C / 4}M${(i * 53 + 80) % S} ${y}v${C / 4}`, 'none', L(1.5, line)); }
    else if (kind === 'slab') g += Pa(`M0 0H${S}M0 0V${S}`, 'none', L(2.5, line)) + Pa(`M18 26l10 6M96 108l8-9M112 30l7 7M34 104l9 2`, 'none', L(2, line)); // 水泥地
    else if (kind === 'carpet') for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) g += R(j * C / 4 + (i % 2 ? 9 : 2), i * C / 4 + 6, 5, 5, line);
    else g += Pa(`M0 0H${S}M0 ${h}H${S}M0 ${C}H${S}M0 ${C + h}H${S}M${h} 0v${h}M${C + h} 0v${h}M10 ${h}v${h}M${C + 30} ${h}v${h}M${h + 14} ${C}v${h}M${S - 12} ${C}v${h}M24 ${C + h}v${h}M${C + 8} ${C + h}v${h}`, 'none', L(1.8, line));
    return `<pattern id="fl${id}" width="${S}" height="${S}" patternUnits="userSpaceOnUse">${g}</pattern>`;
  }

  // 小零件：以左上角為原點，單位是地圖單位（1 格 = 72.3）
  const PART = {
    // 停機坪
    pad: () => '<g transform="scale(1.35)">' + R(-140, -140, 280, 280, '#8d9496', `rx="16" ${L()}`) + O(0, 0, 118, 'none', L(9, '#f1c644')) + Pa('M-64 -70v140M64 -70v140M-64 0h128', 'none', `stroke="#f6f3ea" stroke-width="20"`) + '</g>',
    heli: () => '<g transform="scale(1.35)">' + Pa('M-5 30l-3 78h16l-3-78z', '#2f6b86', L()) + R(-26, 98, 52, 11, '#2f6b86', L()) + Pa('M-44 -34v62M44 -34v62M-44 -10h88M-44 16h88', 'none', L(5, '#4a5254')) + `<ellipse cx="0" cy="-4" rx="29" ry="50" fill="#3f8aa9" ${L()}/>` + Pa('M-21 -28q3-22 21-23q18 1 21 23q-21 10-42 0z', '#cfeaf2', L(2.5)) + Pa('M-88 -62l176 116M-88 54l176-116', 'none', 'stroke="#1f2623" stroke-opacity=".78" stroke-width="7" stroke-linecap="round"') + O(0, -4, 9, '#d9dfe2', L(2.5)) + '</g>',
    ac: () => R(0, 0, 96, 78, '#d5dadb', L()) + O(48, 39, 29, '#8f979a', L(2.5)) + Pa('M48 12v54M21 39h54M29 20l38 38M67 20l-38 38', 'none', L(3)) + O(48, 39, 7, INK),
    zone: (w, h) => R(0, 0, w, h, 'none', 'stroke="#f1c644" stroke-width="7" stroke-dasharray="26 16"'),
    lamp: () => O(0, 0, 10, '#f1c644', L(2.5)),
    windsock: () => Pa('M0 0v-46', 'none', L(5, '#70757a')) + Pa('M0 -46l46 6v12l-46 6z', '#f6f0de', L(2.5)) + Pa('M12 -44v19M30 -42v15', 'none', L(8, RED)),
    // 二樓
    tub: () => R(0, 0, 138, 74, '#f7f7f0', `rx="34" ${L()}`) + R(11, 10, 116, 54, '#7fb4bb', `rx="26" ${L(2)}`) + Pa('M40 30q12-9 24 0t24 0M48 46q12-9 24 0t24 0', 'none', L(3, '#e4f3f3')),
    tubV: () => `<g transform="translate(74 0) rotate(90)">${PART.tub()}</g>`,
    sinkV: () => `<g transform="translate(0 60) rotate(-90)">${PART.sink()}</g>`,
    crateS: () => `<g transform="scale(.7)">${PART.crate()}</g>`,
    sink: () => R(0, 0, 60, 42, '#f7f7f0', `rx="9" ${L()}`) + O(30, 23, 13, '#7fb4bb', L(2)) + R(26, 3, 8, 14, '#9aa3a3', L(1.5)),
    toilet: () => R(0, 0, 18, 46, '#f7f7f0', `rx="5" ${L(2.5)}`) + '<ellipse cx="37" cy="23" rx="22" ry="18" fill="#f7f7f0" ' + L(2.5) + '/><ellipse cx="38" cy="23" rx="13" ry="10" fill="#7fb4bb" ' + L(2) + '/>',
    bigbed: () => R(0, 0, 122, 118, '#6d4a2c', L()) + R(8, 8, 106, 102, '#49677f', L(2)) + R(8, 52, 106, 58, '#5d7f99', L(2)) + R(14, 13, 42, 28, '#f6f0de', L(2)) + R(66, 13, 42, 28, '#f6f0de', L(2)),
    night: () => R(0, 0, 38, 38, '#8a5f38', L()) + O(19, 19, 11, '#f8e3a0', L(2)),
    rug: (a, b, fill = '#a56f72', edge = '#7d4a50') => `<ellipse rx="${a}" ry="${b}" fill="${fill}" ${L(3, edge)}/><ellipse rx="${a - 16}" ry="${b - 14}" fill="none" ${L(3, '#dcb95e')}/>`,
    scope: () => Pa('M0 0l-24 34M0 0l24 34M0 0v38', 'none', L(5, '#6d4a2c')) + Pa('M-36 12l64-46 13 18-64 46z', '#49677f', L()) + Pa('M28 -34l10-7 13 18-10 7z', '#dcb95e', L(2.5)),
    boxes: () => R(0, 14, 50, 42, '#c39a63', L()) + Pa('M0 28h50M25 14v14', 'none', L(2)) + R(54, 24, 38, 32, '#b98d55', L()) + Pa('M54 35h38', 'none', L(2)),
    pipes: w => [['#8f979a', 0, 15], ['#b8683f', 21, 11], ['#5f8f8a', 38, 13]].map(([c, y, h]) => R(0, y, w, h, c, L(2.5)) + Array.from({ length: Math.max(1, Math.floor(w / 120)) }, (_, i) => R(50 + i * 120, y - 3, 12, h + 6, c, L(2.5))).join('')).join(''),
    valve: () => O(0, 0, 17, 'none', L(6, RED)) + Pa('M-15 0h30M0 -15v30', 'none', L(4, RED)) + O(0, 0, 5, INK),
    duct: () => R(-32, -32, 64, 64, '#d5dadb', L()) + R(-25, -25, 50, 50, '#273133', L(2)) + Pa('M-21 -15h42M-21 -5h42M-21 5h42M-21 15h42', 'none', L(4, '#8f979a')) + [[-28, -28], [28, -28], [-28, 28], [28, 28]].map(([x, y]) => O(x, y, 2.5, INK)).join(''),
    shelf: (w = 200) => { let g = R(0, 0, w, 30, '#6d4a2c', L()); const c = ['#a23b2a', '#2f5d7c', '#c9a24a', '#3e6b4f', '#efe6cf', '#5d3f66']; for (let i = 0, x = 6; x < w - 14; i++) { const v = 7 + (i * 5) % 6; g += R(x, 4 + (i * 3) % 5, v, 22 - (i * 3) % 5, c[(i * 7) % 6], L(1)); x += v + 1; } return g; },
    desk: () => R(0, 0, 118, 54, '#a97842', L()) + Pa('M14 14l18 5 18-5v24l-18 5-18-5zM32 19v24', '#f6f0de', L(2)) + R(66, 12, 38, 26, '#2c3639', L(2)) + R(70, 16, 30, 18, '#7fb4bb') + O(59, 70, 15, '#7d3f3c', L()),
    rack: () => R(0, 0, 138, 42, '#8f979a', L()) + [['#b98d55', 6], ['#a23b2a', 40], ['#5f8f8a', 72], ['#c9a24a', 104]].map(([c, x]) => R(x, 7, 27, 28, c, L(2))).join(''),
    crate: () => R(0, 0, 58, 58, '#b98d55', L()) + R(7, 7, 44, 44, '#cba36c', L(2)) + Pa('M7 7l44 44M51 7l-44 44', 'none', L(3, '#7d5a33')),
    // 一樓
    meet: () => [30, 92, 154, 216].map(x => R(x, -20, 32, 22, '#49677f', `rx="7" ${L(2.5)}`) + R(x, 74, 32, 22, '#49677f', `rx="7" ${L(2.5)}`)).join('') + R(0, 0, 280, 76, '#a97842', `rx="30" ${L()}`) + [46, 170].map(x => R(x, 14, 34, 22, '#f6f0de', L(2)) + R(x + 40, 40, 34, 22, '#f6f0de', L(2))).join(''),
    meetS: () => `<g transform="scale(.8)">${PART.meet()}</g>`,
    board: () => R(0, 0, 180, 17, '#fbfbf6', L()) + Pa('M14 9h40M66 9h24M104 9h52', 'none', L(3, '#2f5d7c')),
    stove: () => R(0, 0, 116, 58, '#70757a', L()) + O(30, 29, 18, '#e07b28', L()) + O(30, 29, 9, '#f8c65a') + O(84, 29, 18, '#33383a', L()) + O(84, 29, 9, '#4c5254'),
    counter: () => R(0, 0, 128, 52, '#a97842', L()) + R(12, 10, 44, 32, '#efe6cf', L(2)) + Pa('M20 32l24-14', 'none', L(5, '#9aa3a3')) + O(94, 26, 15, '#efe6cf', L(2)) + O(94, 26, 8, '#a23b2a', L(2)),
    fridge: () => R(0, 0, 56, 60, '#eef1ef', `rx="6" ${L()}`) + Pa('M0 46h56M16 53h24', 'none', L(3, '#70757a')),
    monitors: () => R(0, 0, 52, 250, '#4a5254', L()) + [8, 68, 128, 188].map((y, i) => R(6, y, 24, 52, '#16211f', L(2)) + R(9, y + 4, 18, 44, ['#7fb4bb', '#8fbf73', '#7fb4bb', '#c96b52'][i])).join('') + [24, 84, 144, 204].map(y => R(36, y, 11, 24, '#cfd6d8', L(1.5))).join('') + [74, 176].map(y => O(76, y, 17, '#2f5d7c', L())).join(''),
    monitorsH: () => `<g transform="translate(250 0) rotate(90)">${PART.monitors()}</g>`,
    server: () => R(0, 0, 118, 48, '#39444a', L()) + [0, 1, 2].map(i => R(7 + i * 37, 7, 30, 34, '#20292d', L(2)) + O(15 + i * 37, 15, 3, '#8fd06a') + O(25 + i * 37, 15, 3, '#e8c66a') + Pa(`M${12 + i * 37} 26h20M${12 + i * 37} 33h20`, 'none', L(2, '#6f7b80'))).join(''),
    carpetV: (w, h) => R(0, 0, w, h, '#b4594c') + Pa(`M7 0v${h}M${w - 7} 0v${h}`, 'none', L(3, '#e0b45c')) + Pa(`M0 0v${h}M${w} 0v${h}`, 'none', L(2, '#7d2f26')),
    rugRect: (a, b) => R(-a, -b, 2 * a, 2 * b, '#4a78b5', L(3, '#2a4a78')) + R(10 - a, 10 - b, 2 * a - 20, 2 * b - 20, 'none', L(3, '#dcb95e')),
    rugBig: () => PART.rug(196, 128) + `<ellipse rx="112" ry="56" fill="#b98487" ${L(2, '#7d4a50')}/>`,
    sofa: () => R(0, 0, 136, 50, '#4f6a5b', `rx="12" ${L()}`) + R(16, 15, 50, 31, '#6b8a78', `rx="6" ${L(2)}`) + R(70, 15, 50, 31, '#6b8a78', `rx="6" ${L(2)}`),
    start: () => Pa('M0 -12l12 12-12 12-12-12z', GREEN),
    plant: () => Pa('M0 0q-28-6-26-26q20 0 26 26q-6-28 0-32q8 6 0 32q8-24 26-26q0 20-26 26', '#4c7a4f', L(2.5)) + R(-14, -2, 28, 22, '#b4663f', L()),
    shoes: () => R(0, 0, 124, 32, '#8a5f38', L()) + [8, 48, 88].map(x => Pa(`M${x} 22v-10h10l4 6h12v4z`, '#2f3b3f', L(1.5)) ).join(''),
    // 電梯：照建築平面圖的畫法。三面厚牆是電梯井，裡面是車廂和上下箭頭，右邊開口是兩片對開的門
    lift: () => {
      const W = 2 * C, x = 14, X = W - 17, m = (x + X) / 2; // x～X 是車廂的範圍
      return R(0, 0, W, W, '#cfd4d3') + R(x, x, X - x, W - 2 * x, '#f1f1ea', L(3)) + Pa(`M${C} ${x}V${W - x}M${x} ${C}H${X}`, 'none', 'stroke="#9aa3a3" stroke-width="1.5" stroke-dasharray="6 6"')
        + R(m - 27, 22, 54, 64, '#1f2623', 'rx="8"') + Pa(`M${m} 28l16 22h-32z`, '#8fd06a') + Pa(`M${m} 80l16-22h-32z`, '#e8a03a')
        + T(m, W - 25, '電梯', 23, INK, `font-family="${SERIF}"`)
        + Pa(`M${W} 0H0V${W}H${W}`, 'none', `stroke="${INK}" stroke-width="14" stroke-linecap="square"`) + Pa(`M${W} 0V16M${W} ${W}V${W - 16}`, 'none', `stroke="${INK}" stroke-width="14"`)
        + R(W - 9, 16, 6, C - 17, '#d18f3f', L(2)) + R(W - 1, C + 1, 6, C - 17, '#d18f3f', L(2));
    },
    // 地下一樓
    car: c => R(20, -7, 26, 12, '#23292b') + R(112, -7, 26, 12, '#23292b') + R(20, 67, 26, 12, '#23292b') + R(112, 67, 26, 12, '#23292b') + R(0, 0, 164, 72, c, `rx="22" ${L()}`) + Pa('M46 10q-11 26 0 52l18-8v-36z', '#bfe0ea', L(2.5)) + Pa('M128 12q9 24 0 48l-14-7v-34z', '#bfe0ea', L(2.5)) + R(64, 16, 50, 40, c, L(2.5)) + O(7, 16, 5, '#f8e3a0', L(1.5)) + O(7, 56, 5, '#f8e3a0', L(1.5)),
    lines: () => Pa('M0 0h180v294H0zM0 98h180M0 196h180', 'none', L(6, '#f6f3ea')), // 連在一起的 3 個停車格
    tools: () => R(0, 0, 134, 40, '#8f4a35', L()), // 素面的架子
    guns: () => R(0, 0, 128, 40, '#5d4330', L()) + [9, 24].map(y => Pa(`M10 ${y}h66v-4h14v4h22v7h-14l-6 5h-10v-5h-72z`, '#aeb7bb', L(1.8))).join(''),
    // 槍械室上方整排的展示櫃：4 格玻璃櫃，依序是散彈槍、手槍、狙擊槍、手槍
    gunCase: () => {
      const M = '#2b3236', wd = '#a5653a', S = L(2), long = R(-36, -6, 42, 6, M, S) + R(2, -9, 18, 12, M, S) + Pa('M20 -8l17 3v14l-12-2l-7-6z', wd, S) + Pa('M8 3v6h7v-6', 'none', L(2.5));
      const shotgun = long + R(-25, -1, 18, 8, wd, S), sniper = long + R(-2, -19, 24, 6, M, S) + Pa('M4 -13v4M16 -13v4M-28 0l-5 13M-28 0l5 13', 'none', L(2.5));
      const pistol = R(-19, -13, 36, 12, M, S) + Pa('M4 -1h13l4 18h-13z', wd, S) + Pa('M-5 -1v7h10', 'none', L(2.5));
      let x = 6, s = R(0, 0, 276, 60, '#6d4a2c', L());
      for (const [w, gun] of [[80, shotgun], [48, pistol], [80, sniper], [48, pistol]]) { s += R(x, 6, w - 3, 48, '#f1e6c8', S) + `<g transform="translate(${x + (w - 3) / 2} 32)">${gun}</g>` + Pa(`M${x + 5} 20l9-10M${x + 5} 29l17-19`, 'none', 'stroke="#fff" stroke-opacity=".75" stroke-width="2.5" stroke-linecap="round"'); x += w + 3; }
      return s;
    },
    ammo: () => R(0, 0, 62, 44, '#5f6f4a', L()) + Pa('M0 14h62', 'none', L(2)) + [14, 27, 40].map(x => Pa(`M${x} 38v-12q4-8 8 0v12z`, '#dcb95e', L(1.5))).join(''),
    target: () => O(0, 0, 26, '#f6f0de', L()) + O(0, 0, 17, RED, L(2)) + O(0, 0, 8, '#f6f0de', L(2)),
    barrel: () => O(0, 0, 30, '#6d4a2c', L()) + O(0, 0, 23, '#b07a45', L(2)) + Pa('M-12 -19v38M-4 -22v44M4 -22v44M12 -19v38', 'none', L(1.8, '#6d4a2c')) + O(0, 0, 4, INK),
    wine: () => R(0, 0, 134, 42, '#6d4a2c', L()) + [0, 1, 2, 3, 4, 5].map(i => O(14 + i * 21, 21, 9, i % 2 ? '#7a2733' : '#3e6b4f', L(1.8))).join(''),
    // 地下二樓
    tunnel: () => R(-3, 3, 14, 66, '#1b2a2c', L(3)) + Pa('M-52 66V30q0-24 24-24h26v60z', '#1b2a2c', L()) + Pa('M-52 66h50M-40 66V30q0-12 14-12M-52 48h12M-52 30h12M-34 7v11', 'none', L(3, '#8c9187')), // 密道口：靠右邊外牆的石拱
    waterV: h => R(0, 0, 92, h + 5, '#5f8580') + Pa(`M0 0v${h}M92 0v${h}`, 'none', L(5, '#5b6358')) + R(-6, -4, 104, 22, '#1b2a2c', L()) + Pa('M8 7h76', 'none', `stroke="#9aa3a3" stroke-width="12" stroke-dasharray="5 9"`) + Array.from({ length: Math.floor(h / 80) }, (_, i) => Pa(`M22 ${50 + i * 80}q11-9 22 0t22 0`, 'none', L(3, '#a9c9bf'))).join(''),
    drum: c => O(0, 0, 27, c, L()) + O(0, 0, 19, 'none', L(2.5)) + O(8, -8, 5, INK),
    tires: () => O(0, 0, 27, '#2c3437', L()) + O(0, 0, 12, '#9aa3a3', L(2.5)) + O(44, 6, 27, '#2c3437', L()) + O(44, 6, 12, '#9aa3a3', L(2.5)),
    stretcher: () => R(0, 0, 128, 58, '#8f979a', `rx="8" ${L()}`) + R(8, 7, 112, 44, '#e8efed', `rx="6" ${L(2)}`) + R(14, 13, 26, 32, '#fbfbf6', L(2)) + Pa('M62 7v44M94 7v44', 'none', L(6, '#6b7d86')),
    water: () => R(0, 0, 6 * C, 104, '#5f8580') + Pa(`M0 0h${6 * C}M0 104h${6 * C}`, 'none', L(5, '#5b6358')) + [26, 54, 82].map((y, k) => Pa(Array.from({ length: 5 }, (_, i) => `M${20 + i * 84 + k * 14} ${y}q11-9 22 0t22 0`).join(''), 'none', L(3, '#a9c9bf'))).join(''),
    bench: () => R(0, 0, 134, 48, '#eef1ef', L()) + Pa('M20 40h20l-7-15v-12h-6v12z', '#8fbf73', L(2)) + Pa('M52 40h20l-7-15v-12h-6v12z', '#d98a5a', L(2)) + R(86, 13, 36, 24, '#2c3639', L(2)) + Pa('M91 27l6-6 5 8 6-11 8 8', 'none', L(2, '#8fd06a')),
    tank: () => R(0, 0, 62, 92, '#8f979a', `rx="16" ${L()}`) + R(9, 10, 44, 72, '#9fd3a0', `rx="14" ${L(2)}`) + Pa('M31 30a9 9 0 1 1 .1 0zM31 38v22M22 46h18M24 72l7-12 7 12', 'none', L(4, '#3f6b4a')),
    hazard: () => O(0, 0, 25, '#f1c644', L()) + [0, 120, 240].map(a => `<g transform="rotate(${a})">${O(0, -11, 7, 'none', L(3.5))}</g>`).join('') + O(0, 0, 3.5, INK),
  };
  // 擺放位置：[樓層, 欄, 列, 零件, ...參數]。欄列以格為單位，可以有小數；樓層由上往下 0～4
  const LAYOUT = [
    [2, 2, 5, 'carpetV', 2 * C, 4 * C], [2, 4.8, 2.9, 'rugBig'], [1, 5.5, 6.75, 'rug', 138, 72, '#9a9ea3', '#62676d'], [1, 3.75, 1.35, 'rugRect', 126, 35], [4, 6, 6.28, 'water'], [4, 8.35, 0.05, 'waterV', 6.2 * C],
    [3, 3.35, 0.97, 'lines'],
    // 三樓
    [0, 2.6, 0.55, 'zone', 6.8 * C, 6.9 * C], [0, 6, 4, 'pad'], [0, 6, 4, 'heli'], [0, 2.6, 8.7, 'lamp'], [0, 6, 8.7, 'lamp'], [0, 9.8, 8.7, 'lamp'], [0, 6, 0.3, 'lamp'], [0, 9.8, 0.3, 'lamp'],
    [0, 1.1, 6.5, 'windsock'], [0, 10.4, 3.1, 'ac'], [0, 10.4, 4.5, 'ac'], [0, 0.55, 8.4, 'drum', '#a9473a'], [0, 1.4, 8.4, 'drum', '#c9a24a'], [0, 1, 7.6, 'drum', '#a9473a'],
    // 二樓
    [1, 1.08, 0.1, 'shelf', 2.6 * C], [1, 4.15, 0.12, 'desk'], [1, 0.5, 1.6, 'plant'], [1, 7.45, 1.6, 'plant'],
    [1, 1.9, 3.146, 'pipes', 9.3 * C], [1, 11.5, 3.5, 'duct'], [1, 3.5, 3.5, 'valve'], [1, 9.6, 3.5, 'valve'],
    [1, 8.12, 0.12, 'rack'], [1, 10.38, 1.36, 'crateS'],
    [1, 0.08, 5.08, 'tubV'], [1, 0.1, 7.17, 'toilet'], [1, 0.1, 8.05, 'sinkV'],
    [1, 4.65, 5.12, 'bigbed'], [1, 4.03, 5.12, 'night'], [1, 6.43, 5.12, 'night'], [1, 7.5, 8.6, 'plant'],
    [1, 9.9, 7.02, 'scope'], [1, 11.96, 6, 'tunnel'], [1, 9.05, 8.12, 'boxes'],
    // 一樓
    [2, 2.05, 0.1, 'sofa'], [2, 4.1, 0.1, 'sofa'], [2, 1.5, 0.6, 'plant'], [2, 6.5, 0.6, 'plant'],
    [2, 9.1, 0.12, 'stove'], [2, 8.12, 3.1, 'fridge'], [2, 9.08, 3.2, 'counter'],
    [2, 1.5, 5.6, 'plant'], [2, 1.5, 8.5, 'plant'],
    [2, 4.45, 6.25, 'meetS'],
    [2, 8.35, 4.1, 'monitorsH'], [2, 9.2, 8.24, 'server'],
    // 地下一樓
    [3, 3.46, 1.15, 'car', '#4d7690'], [3, 3.46, 2.505, 'car', '#a9473a'], [3, 3.46, 3.86, 'car', '#c9a24a'], [3, 2.8, 0.12, 'tools'], [3, 2.5, 8.45, 'tires'], [3, 1.6, 8.45, 'drum', '#4d7690'], [3, 4.5, 8.45, 'drum', '#a9473a'],
    [3, 9.5, 0.5, 'barrel'], [3, 10.4, 0.5, 'barrel'], [3, 11.96, 1, 'tunnel'], [3, 9.1, 3.3, 'wine'],
    [3, 8.1, 4.11, 'gunCase'], [3, 8.12, 8.34, 'guns'], [3, 10.02, 8.28, 'ammo'], [3, 11.45, 6.8, 'target'],
    // 地下二樓
    [4, 1.12, 0.12, 'bench'], [4, 3.04, 0.12, 'bench'],
    [4, 5.45, 3.8, 'hazard'], [4, 5.02, 4.3, 'tank'], [4, 5.02, 5.65, 'tank'], [4, 5.02, 7, 'tank'],
    [4, 0.15, 5.45, 'stretcher'], [4, 0.15, 6.65, 'stretcher'], [4, 0.12, 8.28, 'bench'],
    [4, 10.15, 0.12, 'pipes', 1.75 * C], [4, 7.3, 0.6, 'valve'], [4, 6.6, 5.6, 'drum', '#7d5a33'], [4, 7.4, 5.55, 'drum', '#5f6f4a'],
    ...[0, 1, 2, 3, 4].map(f => [f, 0, 3, 'lift']),
    ...[[3, 1], [4, 1], [5, 1], [6, 1], [6, 3], [5, 3], [4, 3], [3, 3]].map(([c, r]) => [2, c + 0.5, r + 0.5, 'start']),
  ];
  // 出口名牌：[樓層, 欄, 列（中心）, 文字, 顏色]
  const SIGNS = [[0, 6, 5.25, '出口', RED], [1, 11.45, 4.05, '出口', RED], [2, 3, 8.62, '大門', RED], [3, 7, 8.62, '出口', RED], [4, 9, 1.05, '出口', RED], [1, 11.45, 7.02, '密道', RED], [3, 11.45, 2.02, '密道', RED]];

  function build(org, [size, low]) { // size、low：樓層名稱的大小、離地圖下緣多遠
    let defs = '', g = '';
    const pos = (f, c, r) => [org[f][0] + c * C, org[f][1] + r * C];
    const xy = c => { const q = D.cells[c]; return pos(q.f, q.c, q.r); };
    D.floors.forEach((F, f) => {
      F.rooms.forEach(([name, a, b, c, d], i) => {
        const [k, base, line] = FLOOR[name], id = `${f}-${i}`, [x, y] = pos(f, a, b), w = (c - a + 1) * C, h = (d - b + 1) * C;
        defs += pattern(id, k, base, line); g += `<g transform="translate(${x} ${y})">${R(0, 0, w, h, `url(#fl${id})`)}</g>`;
      });
    });
    const put = ([f, c, r, part, ...a]) => { const [x, y] = pos(f, c, r); return `<g transform="translate(${x} ${y})">${PART[part](...a)}</g>`; };
    const rugs = x => /^(carpet|rug|water|lines|zone)/.test(x[3]);
    g += LAYOUT.filter(rugs).map(put).join('');
    // 格線
    D.floors.forEach((F, f) => { const [x, y] = org[f]; let d = ''; for (let c = 1; c < F.w; c++) d += `M${x + c * C} ${y}v${F.h * C}`; for (let r = 1; r < F.h; r++) d += `M${x} ${y + r * C}h${F.w * C}`; g += Pa(d, 'none', `stroke="${INK}" stroke-opacity=".34" stroke-width="2"`); });
    const frame = (e, tint = 0.1) => { const p = e.cells.map(xy), x = Math.min(...p.map(q => q[0])), y = Math.min(...p.map(q => q[1])), X = Math.max(...p.map(q => q[0])), Y = Math.max(...p.map(q => q[1])); return R(x + 9, y + 9, X - x + C - 18, Y - y + C - 18, RED, `fill-opacity="${tint}" stroke="${RED}" stroke-width="4" stroke-dasharray="13 8"`); };
    g += LAYOUT.filter(x => !rugs(x)).map(x => (x[3] === 'heli' ? frame(D.exits.heli, 0.3) : '') + put(x)).join(''); // 停機坪的出口框畫在直升機下面；停機坪是深灰色，紅底要濃一點才看得出來
    // 樓梯
    for (const [, a, b] of D.stairs) for (const c of [a, b]) { const [x, y] = xy(c); g += R(x + 4, y + 4, C - 8, C - 8, '#5c3820', L()) + Pa([1, 2, 3, 4, 5].map(i => `M${x + 6} ${y + 4 + i * 10.7}h${C - 12}`).join(''), 'none', L(2.5, '#a87c52')); }
    // 牆、門
    D.floors.forEach((F, f) => F.rooms.forEach(([, a, b, c, d]) => { const [x, y] = pos(f, a, b); g += R(x, y, (c - a + 1) * C, (d - b + 1) * C, 'none', `stroke="${INK}" stroke-width="14"`); }));
    for (const d of D.doors) for (const [a, b] of d.edges) { const [x, y] = xy(a), [X, Y] = xy(b); g += X > x ? R(X - 7, Y + 7, 14, C - 14, '#d18f3f', L()) : R(X + 7, Y - 7, C - 14, 14, '#d18f3f', L()); }
    // 出口的格子框起來：要站在框裡才能逃出
    for (const [k, e] of Object.entries(D.exits)) if (k !== 'heli') g += frame(e);
    // 出口：玄關大門、車庫鐵捲門、下水道鐵柵
    { const [x, y] = pos(2, 2, 9); g += R(x, y - 8, 2 * C, 18, RED, L()) + Pa(`M${x + C} ${y - 8}v18`, 'none', L(3)); }
    { const [x, y] = pos(3, 6, 9); g += R(x + 2, y - 10, 2 * C - 4, 20, '#d9dfe2', L(3.5)) + Pa(`M${x + 6} ${y - 4}h${2 * C - 12}M${x + 6} ${y + 3}h${2 * C - 12}`, 'none', L(2, '#70757a')); }
    { const [x, y] = pos(4, 8, 0); g += R(x + 2, y - 10, 2 * C - 4, 20, '#1b2a2c', L(3.5)) + Pa(Array.from({ length: 7 }, (_, i) => `M${x + 18 + i * 18} ${y - 10}v20`).join(''), 'none', L(4, '#9aa3a3')); }
    for (const [f, c, r, t, col] of SIGNS) { const [x, y] = pos(f, c, r); g += R(x - 28, y - 16, 56, 32, col, 'rx="3"') + T(x, y + 8, t, 22, '#fff', `font-family="${SERIF}"`); }
    g += '<g class="names">';
    D.floors.forEach((F, f) => F.rooms.forEach(([n]) => { const [, , , c, r] = FLOOR[n], [x, y] = pos(f, c, r), w = n.length * 31 + 20; g += R(x - w / 2, y - 21, w, 42, '#f3eedd', 'fill-opacity=".84" rx="3"') + T(x, y + 11, n, 31, INK, `font-family="${SERIF}"`); }));
    g += '</g>';
    D.floors.forEach((F, f) => { const [x, y] = org[f]; g += T(x, y - 20, `${F.name} ${F.short}`, 34, '#e8c66a', `class="fname" font-family="${SERIF}" style="text-anchor:start"`) + T(x + F.w * C / 2, y + F.h * C + low, `${F.name} ${F.short}`, size, '#e8c66a', 'class="fname2"'); }); // fname2 給「地圖」用，在每層樓下面置中
    const e = document.createElementNS('http://www.w3.org/2000/svg', 'g'); e.innerHTML = `<defs>${defs}</defs>${g}`; return e;
  }
  // 看全部樓層時的排法：2 欄（左欄地上、右欄地下）、3 欄（上排地上、下排地下置中）。地上樓層都從 1F 排到 3F。間隔只留到放得下樓層名稱
  const X = 12 * C + 36, two = (gap, cap) => { const Y = 9 * C + gap; return { org: [[0, 2 * Y], [0, Y], [0, 0], [X, 0], [X, Y]], box: [-14, -14, 2 * X - 8, 3 * Y + 14], cap }; };
  const three = (gap, cap) => { const Y = 9 * C + gap; return { org: [[2 * X, 0], [X, 0], [0, 0], [X / 2, Y], [1.5 * X, Y]], box: [-14, -14, 3 * X - 8, 2 * Y + 14], cap }; };
  const PLANS = [two(127, [96, 92]), two(106, [84, 80]), two(88, [70, 70]), three(127, [96, 92])]; // 一樣大時用前面的（字比較大）
  const MAIN = { org: ORG, box: [112, 170, 1868, 2227], cap: [56, 63] }; // 手機的主畫面：下面會被聊天蓋住，排緊一點
  const nodes = new Map();
  // 每種排法只畫一次，之後重複使用同一個節點；k 不同就是另一份，同一個畫面才能放兩張地圖
  return { C, ORG, PLANS, MAIN, node: (p = MAIN, k = '') => { const id = k + p.org.join(); if (!nodes.has(id)) nodes.set(id, build(p.org, p.cap)); return nodes.get(id); } };
})();
