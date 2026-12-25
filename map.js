'use strict';
// 地圖資料：座標依照格線。每格以整數編號，樓層由上往下排：0=別墅三樓、1=別墅二樓、2=別墅一樓、3=地下車庫、4=地下實驗室
const FLOORS = [
  { name: '別墅三樓', short: '3F', w: 6, h: 5, rooms: [
    ['停機坪', 0, 0, 5, 4]] },
  { name: '別墅二樓', short: '2F', w: 14, h: 9, rooms: [
    ['浴室', 0, 0, 3, 2], ['主臥室', 4, 0, 8, 2], ['閣樓', 9, 0, 13, 2],
    ['管道間', 0, 3, 13, 4], ['書房', 0, 5, 6, 8], ['儲藏室', 7, 5, 13, 8]] },
  { name: '別墅一樓', short: '1F', w: 14, h: 12, rooms: [
    ['會議室', 0, 0, 7, 3], ['廚房', 8, 0, 13, 3], ['中控室', 0, 4, 3, 11],
    ['大廳', 4, 4, 13, 8], ['玄關', 4, 9, 13, 11]] },
  { name: '地下車庫', short: 'B1', w: 12, h: 7, rooms: [
    ['車庫', 0, 0, 6, 6], ['槍械室', 7, 0, 11, 3], ['酒窖', 7, 4, 11, 6]] },
  { name: '地下實驗室', short: 'B2', w: 10, h: 4, rooms: [
    ['下水道', 0, 0, 4, 3], ['實驗室', 5, 0, 9, 3]] },
];
const cells = [];
let off = 0;
for (let f = 0; f < FLOORS.length; f++) {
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
  [1, 'E', [[3, 1]]], [1, 'E', [[8, 1]]], [1, 'S', [[1, 2]]], [1, 'S', [[12, 2]]], [1, 'S', [[3, 4], [4, 4]]], [1, 'S', [[10, 4]]],
  [2, 'S', [[1, 3]]], [2, 'S', [[5, 3], [6, 3]]], [2, 'S', [[11, 3]]], [2, 'E', [[3, 6]]], [2, 'S', [[8, 8], [9, 8]]],
  [3, 'E', [[6, 1]]], [3, 'E', [[6, 5]]],
  [4, 'E', [[4, 1]]],
];
const doors = doorDefs.map(([f, d, list], id) => {
  const edges = list.map(([c, r]) => [at(f, c, r), d === 'E' ? at(f, c + 1, r) : at(f, c, r + 1)]);
  return { id, edges, name: `${cells[edges[0][0]].room}－${cells[edges[0][1]].room}的門` };
});
const doorOf = new Map();
for (const d of doors) for (const [a, b] of d.edges) { doorOf.set(a + '-' + b, d.id); doorOf.set(b + '-' + a, d.id); }

// 樓梯：同字的兩頭相通，從大廳開始排
const stairs = [
  ['甲', at(2, 4, 8), at(1, 0, 8)], ['乙', at(2, 13, 6), at(3, 6, 3)],
  ['丙', at(2, 13, 0), at(1, 13, 8)], ['丁', at(2, 8, 0), at(3, 11, 6)],
  ['戊', at(2, 0, 11), at(3, 11, 0)], ['己', at(1, 4, 8), at(0, 0, 4)],
  ['庚', at(3, 3, 0), at(4, 7, 3)],
];
const stairTo = new Map();
for (const [, a, b] of stairs) { stairTo.set(a, b); stairTo.set(b, a); }

const spots = [
  [[5, 4]],
  [[0, 0], [2, 2], [4, 0], [8, 2], [9, 2], [13, 0], [13, 4], [0, 5], [6, 5], [7, 5], [13, 5], [8, 8]],
  [[0, 0], [7, 2], [10, 1], [13, 3], [3, 4], [0, 8], [4, 4], [13, 4], [4, 9], [13, 11]],
  [[1, 0], [4, 6], [9, 0], [7, 3], [7, 6], [10, 4]],
  [[3, 0], [6, 3]],
].flatMap((a, f) => a.map(([c, r]) => at(f, c, r)));
const starts = [[8, 4], [9, 4], [10, 5], [10, 6], [9, 7], [8, 7], [7, 6], [7, 5]].map(([c, r]) => at(2, c, r));

const exits = {
  heli: { name: '停機坪出口', cells: [at(0, 3, 1), at(0, 4, 1), at(0, 3, 2), at(0, 4, 2)] },
  duct: { name: '管道間出口', cells: [at(1, 6, 3)] },
  gate: { name: '大門', cells: [at(2, 8, 11), at(2, 9, 11)] },
  garage: { name: '車庫出口', cells: [at(3, 0, 5), at(3, 0, 6)] },
  sewer: { name: '下水道出口', cells: [at(4, 0, 2), at(4, 0, 3)] },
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
