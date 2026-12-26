'use strict';
// 地圖資料：座標依照格線。每格以整數編號，樓層由上往下排：0=別墅三樓、1=別墅二樓、2=別墅一樓、3=地下車庫、4=地下實驗室
const W = 12, H = 9; // 每層樓一樣大
const FLOORS = [
  { name: '別墅三樓', short: '3F', w: W, h: H, rooms: [
    ['停機坪', 0, 0, 11, 8]] },
  { name: '別墅二樓', short: '2F', w: W, h: H, rooms: [
    ['書房', 0, 0, 7, 1], ['管道間', 0, 2, 11, 4], ['儲藏室', 8, 0, 11, 1],
    ['浴室', 0, 5, 2, 8], ['主臥室', 3, 5, 7, 8], ['閣樓', 8, 5, 11, 8]] },
  { name: '別墅一樓', short: '1F', w: W, h: H, rooms: [
    ['大廳', 0, 0, 7, 4], ['廚房', 8, 0, 11, 3],
    ['玄關', 0, 5, 3, 8], ['會議室', 4, 5, 7, 8], ['中控室', 8, 4, 11, 8]] },
  { name: '地下車庫', short: 'B1', w: W, h: H, rooms: [
    ['車庫', 0, 0, 7, 8], ['酒窖', 8, 0, 11, 3], ['槍械室', 8, 4, 11, 8]] },
  { name: '地下實驗室', short: 'B2', w: W, h: H, rooms: [
    ['實驗室', 0, 0, 5, 8], ['下水道', 6, 0, 11, 8]] },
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
  [1, 'E', [[2, 7]]], [1, 'E', [[7, 7]]], [1, 'S', [[2, 4]]], [1, 'S', [[9, 4]]], [1, 'S', [[4, 1], [5, 1]]], [1, 'S', [[9, 1]]],
  [2, 'E', [[7, 7]]], [2, 'S', [[5, 4], [6, 4]]], [2, 'E', [[7, 2]]], [2, 'E', [[7, 4]]], [2, 'S', [[2, 4], [3, 4]]],
  [3, 'E', [[7, 6]]], [3, 'E', [[7, 2]]],
  [4, 'E', [[5, 4]]],
];
const doors = doorDefs.map(([f, d, list], id) => {
  const edges = list.map(([c, r]) => [at(f, c, r), d === 'E' ? at(f, c + 1, r) : at(f, c, r + 1)]);
  return { id, edges, name: `${cells[edges[0][0]].room}－${cells[edges[0][1]].room}的門` };
});
const doorOf = new Map();
for (const d of doors) for (const [a, b] of d.edges) { doorOf.set(a + '-' + b, d.id); doorOf.set(b + '-' + a, d.id); }

// 樓梯：同字的兩頭相通，從大廳開始排。同一座樓梯在上下兩層的位置一樣，而且兩頭都在房間的角落：[名稱, 一頭的樓層, 另一頭的樓層, 欄, 列]
const stairs = [['甲', 2, 1, 7, 0], ['乙', 2, 3, 0, 8], ['丙', 2, 1, 11, 0], ['丁', 2, 3, 11, 3], ['戊', 2, 3, 11, 8], ['己', 1, 0, 0, 0], ['庚', 3, 4, 0, 0]].map(([n, f, g, c, r]) => [n, at(f, c, r), at(g, c, r)]);
const stairTo = new Map();
for (const [, a, b] of stairs) { stairTo.set(a, b); stairTo.set(b, a); }

const spots = [
  [[11, 0], [11, 8]],
  [[6, 0], [3, 4], [7, 2], [10, 0], [8, 1], [2, 6], [0, 8], [3, 8], [7, 5], [10, 5], [8, 8]],
  [[0, 0], [8, 0], [8, 3], [0, 5], [0, 7], [4, 8], [7, 8], [8, 8], [11, 6]],
  [[7, 5], [7, 0], [8, 0], [8, 3], [11, 5]],
  [[5, 0], [3, 8], [10, 2], [7, 8]],
].flatMap((a, f) => a.map(([c, r]) => at(f, c, r)));
const starts = [[3, 1], [4, 1], [5, 1], [6, 1], [6, 3], [5, 3], [4, 3], [3, 3]].map(([c, r]) => at(2, c, r));

const exits = {
  heli: { name: '停機坪出口', cells: [at(0, 5, 3), at(0, 6, 3), at(0, 5, 4), at(0, 6, 4)] },
  duct: { name: '管道間出口', cells: [at(1, 11, 3)] },
  gate: { name: '大門', cells: [at(2, 2, 8), at(2, 3, 8)] },
  garage: { name: '車庫出口', cells: [at(3, 6, 8), at(3, 7, 8)] },
  sewer: { name: '下水道出口', cells: [at(4, 11, 6), at(4, 11, 7)] },
  attic: { name: '閣樓密道', cells: [at(1, 11, 6)] },
  cellar: { name: '酒窖密道', cells: [at(3, 11, 1)] },
};

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const step = (a, d) => { const x = cells[a]; return at(x.f, x.c + DIRS[d][0], x.r + DIRS[d][1]); };
// 兩個同樓層相鄰格是否相通（牆擋住、被鐵鍊封住的門也擋住）。roped：被封住的門，可以有好幾扇
function open(a, b, roped) {
  if (cells[a].room === cells[b].room) return true;
  const d = doorOf.get(a + '-' + b);
  return d !== undefined && !(roped && roped.includes(d));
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
// 走路可達範圍。stop：走進去就要停下的格子（狗便便）；walls：可穿牆次數（0 或 1）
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

// 電梯：每層樓同一個位置，占 4 格。平常和一般的格子一樣可以走，用電梯磁扣才能搭
const lifts = FLOORS.map((F, f) => [[0, 3], [1, 3], [0, 4], [1, 4]].map(([c, r]) => at(f, c, r)));
const isLift = c => lifts[cells[c].f].includes(c);
module.exports = { lifts, isLift, FLOORS, cells, at, doors, doorOf, stairs, stairTo, spots, starts, exits, open, neighbors, adjacent, lineDist, reach, distances, step, nearExit };
