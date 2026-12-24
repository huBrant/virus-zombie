'use strict';
// 地圖資料：座標依照實體地圖的格線。每格以整數編號，floor 0=一樓、1=二樓、2=地下
const FLOORS = [
  { name: '一樓', w: 16, h: 17, rooms: [
    ['藏書室', 0, 0, 4, 5], ['禮拜堂', 5, 0, 10, 5], ['浴室', 11, 0, 15, 5],
    ['武器庫', 0, 6, 3, 10], ['大廳', 4, 6, 11, 12], ['廚房', 12, 6, 15, 10],
    ['守衛室', 0, 11, 3, 16], ['玄關', 4, 13, 11, 16], ['酒窖', 12, 11, 15, 16]] },
  { name: '二樓', w: 11, h: 8, rooms: [
    ['伯爵寢室', 0, 0, 5, 4], ['觀星室', 6, 0, 10, 4], ['長廊', 0, 5, 10, 7]] },
  { name: '地下', w: 11, h: 8, rooms: [
    ['墓道', 0, 0, 2, 7], ['陪葬室', 3, 0, 10, 2], ['主墓室', 3, 3, 10, 7]] },
];
const cells = [];
let off = 0;
for (let f = 0; f < 3; f++) {
  const F = FLOORS[f];
  F.off = off;
  for (let r = 0; r < F.h; r++) for (let c = 0; c < F.w; c++) {
    const room = F.rooms.find(([, a, b, d, e]) => c >= a && c <= d && r >= b && r <= e);
    cells.push({ f, c, r, room: room[0] });
  }
  off += F.w * F.h;
}
const at = (f, c, r) => {
  const F = FLOORS[f];
  return c < 0 || r < 0 || c >= F.w || r >= F.h ? -1 : F.off + r * F.w + c;
};
// 門：[樓層, 第一側格子, 方向]。並排的兩扇算同一扇
const doorDefs = [
  [0, 'E', [[4, 2]]], [0, 'E', [[10, 3]]], [0, 'S', [[2, 5]]], [0, 'S', [[7, 5], [8, 5]]],
  [0, 'S', [[13, 5]]], [0, 'E', [[3, 8]]], [0, 'E', [[11, 8]]], [0, 'S', [[1, 10]]],
  [0, 'S', [[14, 10]]], [0, 'E', [[3, 14]]], [0, 'S', [[7, 12], [8, 12]]], [0, 'E', [[11, 15]]],
  [1, 'E', [[5, 2]]], [1, 'S', [[2, 4]]], [1, 'S', [[8, 4]]],
  [2, 'E', [[2, 1]]], [2, 'E', [[2, 5]]], [2, 'S', [[8, 2]]],
];
const doors = doorDefs.map(([f, d, list], id) => {
  const edges = list.map(([c, r]) => [at(f, c, r), d === 'E' ? at(f, c + 1, r) : at(f, c, r + 1)]);
  return { id, edges, name: `${cells[edges[0][0]].room}－${cells[edges[0][1]].room}的門` };
});
const doorOf = new Map();
for (const d of doors) for (const [a, b] of d.edges) { doorOf.set(a + '-' + b, d.id); doorOf.set(b + '-' + a, d.id); }

const stairs = [
  ['甲', at(0, 11, 6), at(1, 0, 6)], ['乙', at(0, 0, 0), at(1, 10, 7)],
  ['丙', at(0, 15, 16), at(2, 0, 0)], ['丁', at(0, 0, 16), at(2, 10, 7)],
];
const stairTo = new Map();
for (const [, a, b] of stairs) { stairTo.set(a, b); stairTo.set(b, a); }

const spots = [
  ...[[4, 0], [5, 0], [10, 0], [12, 1], [1, 4], [4, 5], [10, 5], [15, 5], [0, 6], [15, 6], [3, 10], [13, 10],
    [0, 12], [4, 12], [11, 12], [12, 12], [11, 13], [3, 16], [13, 16]].map(([c, r]) => at(0, c, r)),
  ...[[5, 0], [6, 0], [0, 4], [5, 4], [10, 4], [10, 5], [5, 7]].map(([c, r]) => at(1, c, r)),
  ...[[10, 0], [6, 2], [10, 3], [0, 4], [3, 7]].map(([c, r]) => at(2, c, r)),
];
const starts = [[7, 7], [8, 7], [9, 8], [9, 9], [8, 10], [7, 10], [6, 9], [6, 8]].map(([c, r]) => at(0, c, r));

const exits = {
  gate: { name: '大門', cells: [at(0, 7, 16), at(0, 8, 16)] },
  window: { name: '窗戶', cells: [at(1, 6, 7)] },
  well: { name: '枯井', cells: [at(0, 15, 8)] },
  coffin: { name: '石棺', cells: [at(2, 6, 5), at(2, 7, 5)] },
  fire: { name: '壁爐', cells: [at(1, 3, 0)] },
  wallA: { name: '藏書室裂牆', cells: [at(0, 0, 2), at(0, 0, 3)] },
  wallB: { name: '浴室裂牆', cells: [at(0, 15, 2), at(0, 15, 3)] },
  altar: { name: '法陣', cells: [at(0, 7, 8), at(0, 8, 8), at(0, 7, 9), at(0, 8, 9)] },
};

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const step = (a, d) => { const x = cells[a]; return at(x.f, x.c + DIRS[d][0], x.r + DIRS[d][1]); };
// 兩個同樓層相鄰格是否相通（牆擋住、被繩索封住的門也擋住）
function open(a, b, roped) {
  if (cells[a].room === cells[b].room) return true;
  const d = doorOf.get(a + '-' + b);
  return d !== undefined && d !== roped;
}
function neighbors(a, roped) {
  const out = [];
  for (let d = 0; d < 4; d++) { const b = step(a, d); if (b >= 0 && open(a, b, roped)) out.push(b); }
  return out;
}
const adjacent = (a, b, roped) => neighbors(a, roped).includes(b);
// 直線距離；看不到（不同直線、隔牆、不同樓層）回傳 Infinity
function lineDist(a, b, roped) {
  if (a === b) return 0;
  const A = cells[a], B = cells[b];
  if (A.f !== B.f || (A.c !== B.c && A.r !== B.r)) return Infinity;
  const d = A.c === B.c ? (B.r > A.r ? 2 : 0) : (B.c > A.c ? 1 : 3);
  let x = a, n = 0;
  while (x !== b) { const y = step(x, d); if (!open(x, y, roped)) return Infinity; x = y; n++; }
  return n;
}
// 走路可達範圍。stop：走進去就要停下的格子（捕獸夾）；walls：可穿牆次數（0 或 1）
function reach(from, max, { roped, stop, walls = 0 } = {}) {
  const dist = new Map(); // key = cell*2+已穿牆
  const best = new Map([[from, { d: 0, wall: 0 }]]);
  let q = [[from, 0]];
  dist.set(from * 2, 0);
  for (let n = 1; n <= max && q.length; n++) {
    const nq = [];
    for (const [a, w] of q) {
      if (a !== from && stop && stop.has(a)) continue;
      const go = (b, w2) => {
        if (dist.has(b * 2 + w2)) return;
        dist.set(b * 2 + w2, n); nq.push([b, w2]);
        const o = best.get(b);
        if (!o) best.set(b, { d: n, wall: w2 });
        else if (o.wall > w2) best.set(b, { d: n, wall: w2 }); // 不必用穿牆就走得到時，不消耗次數
      };
      for (const b of neighbors(a, roped)) go(b, w);
      if (stairTo.has(a)) go(stairTo.get(a), w);
      if (w < walls) for (let d = 0; d < 4; d++) {
        const b = step(a, d);
        if (b >= 0 && cells[a].room !== cells[b].room && !doorOf.has(a + '-' + b)) go(b, w + 1);
      }
    }
    q = nq;
  }
  return best;
}
// 從每一格走到最近目標的步數（一次算完）
function distances(goals, roped) {
  const D = new Map(goals.map(g => [g, 0]));
  let q = [...D.keys()];
  while (q.length) {
    const nq = [];
    for (const a of q) for (const b of stairTo.has(a) ? [...neighbors(a, roped), stairTo.get(a)] : neighbors(a, roped))
      if (!D.has(b)) { D.set(b, D.get(a) + 1); nq.push(b); }
    q = nq;
  }
  return D;
}
const nearExit = (cell, key, roped) => exits[key].cells.some(c => c === cell || adjacent(cell, c, roped));

module.exports = { FLOORS, cells, at, doors, doorOf, stairs, stairTo, spots, starts, exits, open, neighbors, adjacent, lineDist, reach, distances, step, nearExit };
