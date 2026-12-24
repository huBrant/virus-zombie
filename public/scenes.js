// 登入頁與選擇遊戲頁的插圖（SVG）。晝夜交界圖取自同作者的「陣營對抗」網站。加新遊戲時，用遊戲 id 當名稱多畫一張
(() => {
  let uid = 0;
  /** 登入頁主視覺：白天與黑夜的交界（左邊晴空、太陽、白雲；右邊夜空、新月、星星；中間是黃昏的光） */
  function dusk() {
    const k = 'dk' + (++uid);
    const stars = [[14, 30], [30, 70], [52, 44], [70, 100], [90, 60], [118, 96], [140, 70], [170, 110], [196, 92], [230, 118], [36, 120], [100, 128], [8, 96]]
      .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? .9 : 1.5}" fill="#fff" opacity="${Math.min(1, (y - .3 * x) / 60) * (i % 2 ? .7 : 1)}"/>`).join('');
    // 漸層方向垂直於左上→右下的對角線（交界線通過畫面中心）
    const diag = 'gradientUnits="userSpaceOnUse" x1="189" y1="369" x2="411" y2="-189"'; // 依登入卡片實際看得到的範圍（約 x 73～527）對齊對角線
    const cloud = (x, y, sc, op) => `<g transform="translate(${x} ${y}) scale(${sc})" opacity="${op}"><ellipse cx="0" cy="6" rx="34" ry="9" fill="#ffffff"/><circle cx="-14" cy="0" r="11" fill="#ffffff"/><circle cx="2" cy="-6" r="15" fill="#ffffff"/><circle cx="18" cy="1" r="10" fill="#ffffff"/><ellipse cx="0" cy="11" rx="30" ry="3.4" fill="#cfe6f7" opacity=".8"/></g>`;
    const tree = (x, b, r) => `<rect x="${x - 1.2}" y="${b - r * .9}" width="2.4" height="${r * .9}" fill="#5b4a3a"/><circle cx="${x}" cy="${b - r * 1.3}" r="${r}" fill="#4f8f4c"/><circle cx="${x - r * .35}" cy="${b - r * 1.5}" r="${r * .45}" fill="#6fb062" opacity=".8"/>`;
    const pine = (x, b, hg) => `<path d="M${x} ${b} l${hg * .28} ${-hg * .55} h${-hg * .1} l${hg * .2} ${-hg * .45} l${hg * .2} ${hg * .45} h${-hg * .1} l${hg * .28} ${hg * .55} Z"/>`;
    return `<svg class="hero-art" viewBox="0 0 600 180" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="${k}s" ${diag}><stop offset="0" stop-color="#0d0b26"/><stop offset=".3" stop-color="#3a2d78"/><stop offset=".43" stop-color="#9b6bb8"/><stop offset=".5" stop-color="#f7a37f"/><stop offset=".57" stop-color="#ffe0a3"/><stop offset=".7" stop-color="#b6e2fb"/><stop offset="1" stop-color="#6ec1f0"/></linearGradient>
        <linearGradient id="${k}v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".12"/><stop offset=".7" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#ffd9a8" stop-opacity=".25"/></linearGradient>
        <radialGradient id="${k}g"><stop offset="0" stop-color="#fff6c8" stop-opacity=".9"/><stop offset="1" stop-color="#fff6c8" stop-opacity="0"/></radialGradient>
        <radialGradient id="${k}m"><stop offset="0" stop-color="#fff3c4" stop-opacity=".45"/><stop offset="1" stop-color="#fff3c4" stop-opacity="0"/></radialGradient>
        <radialGradient id="${k}t" cx=".5" cy="1" r=".6"><stop offset="0" stop-color="#ffb070" stop-opacity=".55"/><stop offset="1" stop-color="#ffb070" stop-opacity="0"/></radialGradient>
        <linearGradient id="${k}h1" ${diag}><stop offset="0" stop-color="#1d1848"/><stop offset=".38" stop-color="#5a4686"/><stop offset=".46" stop-color="#d6b878"/><stop offset=".58" stop-color="#a6d68e"/><stop offset="1" stop-color="#a6d68e"/></linearGradient>
        <linearGradient id="${k}h2" ${diag}><stop offset="0" stop-color="#0f0c28"/><stop offset=".38" stop-color="#33285f"/><stop offset=".46" stop-color="#a7804f"/><stop offset=".58" stop-color="#6aa95f"/><stop offset="1" stop-color="#6aa95f"/></linearGradient>
      </defs>
      <rect width="600" height="180" fill="url(#${k}s)"/>
      <rect width="600" height="180" fill="url(#${k}v)"/>
      <ellipse cx="420" cy="150" rx="200" ry="110" fill="url(#${k}t)"/>
      ${stars}
      <circle cx="450" cy="56" r="60" fill="url(#${k}g)"/>
      <circle cx="450" cy="56" r="20" fill="#fff4b8"/>
      ${cloud(504, 30, .9, .95)}${cloud(378, 68, .75, .9)}${cloud(332, 26, .55, .7)}
      <mask id="${k}c"><rect width="600" height="180" fill="#fff"/><circle cx="111" cy="72" r="17" fill="#000"/></mask>
      <circle cx="120" cy="78" r="54" fill="url(#${k}m)"/>
      <circle cx="120" cy="78" r="19" fill="#fff0c0" mask="url(#${k}c)"/>
      <path d="M0 138 Q90 112 190 126 Q300 104 410 124 Q500 110 600 128 V180 H0 Z" fill="url(#${k}h1)"/>
      <path d="M0 160 Q120 140 250 152 Q360 138 470 150 Q540 142 600 152 V180 H0 Z" fill="url(#${k}h2)"/>
      ${tree(500, 152, 9)}${tree(546, 148, 13)}${tree(574, 150, 10)}
      <g fill="#0b0920">${pine(6, 160, 60)}${pine(44, 156, 36)}${pine(70, 158, 54)}${pine(104, 156, 40)}</g>
      <g transform="translate(398 108)">
        <path d="M0 18 V6 L10 -2 L20 6 V18 Z" fill="#f3e3c4"/><path d="M10 -2 L0 6 V18 H10 Z" fill="#3b2f6a" opacity=".75"/>
        <path d="M-2 7 L10 -4 L22 7" fill="none" stroke="#6b3b2a" stroke-width="2.4" stroke-linejoin="round"/>
        <rect x="3" y="9" width="4" height="4" fill="#ffd36b"/><rect x="13" y="9" width="4" height="4" fill="#9fd0ef"/>
      </g>
    </svg>`;
  }

  /** 病毒殭屍卡片：綠月下的墓園，墓室亮著燈，殭屍伸手走來（畫法跟狼人殺的月夜圖同一套） */
  function zombie() {
    const stars = [[130, 20], [170, 46], [214, 16], [262, 34], [318, 14], [350, 44], [470, 22], [496, 58], [60, 30], [560, 40], [146, 72], [20, 60]]
      .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? .9 : 1.4}" fill="#fff" opacity="${i % 2 ? .6 : .9}"/>`).join('');
    const stone = (x, y, w, h, r) => `<path transform="rotate(${r} ${x} ${y})" d="M${x - w / 2} ${y} v${-h + w / 2} a${w / 2} ${w / 2} 0 0 1 ${w} 0 v${h - w / 2} Z"/>`;
    const cross = (x, y, r) => `<path transform="rotate(${r} ${x} ${y})" d="M${x - 2.5} ${y} v-17 h-7 v-5 h7 v-8 h5 v8 h7 v5 h-7 v17 Z"/>`;
    return `<svg class="hero-art" viewBox="0 0 600 140" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="zsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0920"/><stop offset=".65" stop-color="#26306a"/><stop offset="1" stop-color="#2f6a63"/></linearGradient>
        <radialGradient id="zmoon"><stop offset="0" stop-color="#d9f7b0" stop-opacity=".55"/><stop offset="1" stop-color="#d9f7b0" stop-opacity="0"/></radialGradient>
        <radialGradient id="zfog"><stop offset="0" stop-color="#9be8b4" stop-opacity=".32"/><stop offset="1" stop-color="#9be8b4" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="600" height="140" fill="url(#zsky)"/>
      ${stars}
      <circle cx="400" cy="56" r="74" fill="url(#zmoon)"/>
      <circle cx="400" cy="56" r="34" fill="#e6f5b8"/>
      <g fill="#b9d58c" opacity=".5"><circle cx="386" cy="42" r="6"/><circle cx="417" cy="50" r="4"/><circle cx="380" cy="64" r="3.4"/></g>
      <path d="M0 108 Q90 92 180 104 T360 100 T600 104 V140 H0 Z" fill="#1b2a52"/>
      <g fill="#131a3a"><path d="M196 118 V74 h-6 v-6 L232 46 L274 68 v6 h-6 V118 Z"/><path d="M229 46 v-9 h-5 v-4 h5 v-7 h6 v7 h5 v4 h-5 v9 Z"/></g>
      <path d="M221 118 V92 a11 11 0 0 1 22 0 V118 Z" fill="#ffcf6b"/><path d="M232 82 V118 M221 98 H243" stroke="#131a3a" stroke-width="2"/>
      <g fill="none" stroke="#131a3a" stroke-width="2"><path d="M204 74 V118 M212 74 V118 M252 74 V118 M260 74 V118" opacity=".6"/></g>
      <ellipse cx="300" cy="116" rx="230" ry="20" fill="url(#zfog)"/>
      <g fill="#0a081c">
        <path d="M0 126 Q150 112 300 120 T600 116 V140 H0 Z"/>
        ${stone(150, 124, 22, 32, -5)}${stone(306, 124, 20, 27, 6)}${cross(180, 124, 5)}${cross(336, 122, -7)}${stone(470, 122, 24, 33, 4)}${stone(92, 126, 22, 30, 3)}${cross(520, 122, 4)}
        <path d="M112 128 C116 100 110 84 118 62 L104 46 L106 44 L119 56 L122 36 L125 36 L124 58 L140 44 L142 46 L126 66 C122 88 126 106 128 128 Z"/>
        <g transform="translate(400 122)">
          <path d="M-9 0 L-8 -24 L-10 -45 Q-10 -53 -2 -54 L8 -54 Q14 -52 13 -44 L12 -24 L17 -1 L9 -1 L3 -20 L-1 0 Z"/>
          <path d="M-6 -52 Q-16 -51 -34 -53 L-38 -58 L-39 -53 L-43 -54 L-40 -49 L-34 -48 L-8 -44 Z"/>
          <path d="M-4 -47 Q-16 -45 -28 -43 L-33 -47 L-33 -42 L-37 -41 L-33 -38 L-27 -38 L-4 -38 Z"/>
          <path d="M-7 -57 Q-12 -61 -11 -68 Q-10 -76 -1 -76 Q9 -75 9 -66 Q9 -59 4 -55 L-2 -54 Z"/>
          <path d="M9 -34 l7 5 -4 1 5 6 -7 -3 Z"/>
        </g>
      </g>
      <circle cx="393" cy="55" r="1.7" fill="#ff5a4a"/>
      <g fill="#c9f59a" opacity=".9"><circle cx="268" cy="129" r="1.3"/><circle cx="277" cy="127" r="1.3"/></g>
    </svg>`;
  }

  window.SCENES = { dusk, zombie };
})();
