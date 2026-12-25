// 遊戲大廳橫幅的插圖（SVG）。加新遊戲時，用遊戲 id 當名稱多畫一張
(() => {
  /** 病毒殭屍：綠月下的墓園，墓室亮著燈，殭屍伸手走來（畫法跟狼人殺的月夜圖同一套） */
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

  window.SCENES = { zombie };
})();
