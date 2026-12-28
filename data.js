'use strict';
const ROLES = {
  doctor: { name: '醫師', h: ['急救', 1, '幫自己或相鄰玩家把血補滿，不能解除感染'], z: ['劇毒', 0, '被你撕咬而感染的人，每回合改扣 3 滴血'] },
  hunter: { name: '獵人', h: ['瞄準', 1, '這回合的武器攻擊一定命中，傷害 +2。手槍擲出 1 也算命中。打得到人時才能用'], z: ['飛撲', 0, '可以撕咬距離 2 以內的玩家'] },
  locksmith: { name: '明星', h: ['粉絲應援', 1, '這回合拿取標誌時，多抽 1 張牌。旁邊有標誌可以拿時才能用'], z: ['誘惑', 1, '把距離 3 以內的 1 位玩家，沿直線拉到你旁邊'] },
  messenger: { name: '田徑選手', h: ['衝刺', 1, '這回合移動 +6'], z: ['狂奔', 0, '每回合移動 +2'] },
  detective: { name: '偵探', h: ['看穿', 1, '查距離 4 以內 1 位玩家的身分'], z: ['搜刮', 0, '撕咬命中時，隨機抽對方 1 張手牌，丟在他腳下。被擋下就無效'] },
  guard: { name: '武術家', h: ['格擋', 1, '完全擋下 1 次撕咬，不扣血也不會感染，直接變成喪屍的撕咬也能擋'], z: ['厚皮', 0, '受到的武器傷害 −1，最少扣 1 滴'] },
  priest: { name: '警察', h: ['拘留', 1, '1 隻相鄰、已現身的喪屍跳過下一回合。被困過的喪屍無效'], z: ['鎮壓', 1, '距離 3 以內的 1 位玩家，下一回合最多走 3 步，其他移動加成都沒用'] },
  merchant: { name: '富商', h: ['談生意', 0, '可以主動找距離 3 以內的玩家交易。別人找你，還是要相鄰'], z: ['封殺', 1, '距離 3 以內的 1 位玩家，到他下一回合結束前，不能和任何人交易，也不能逃出'] },
  alchemist: { name: '上班族', h: ['加班', 1, '距離 3 以內的 1 位玩家，下一回合不能移動，但還能行動'], z: ['消極', 0, '被你撕咬受傷的人，下一回合移動 −3。被擋下就無效'] },
  mage: { name: '科學家', h: ['調劑', 1, '用 1 張急救箱解除自己的感染，不能抵銷病毒'], z: ['突變', 0, '撕咬擲出 5 或 6，對方都直接變成喪屍'] },
};
// 第 3 項：func 是功能卡，其他都是物品卡（task 任務物品，鐵鎚也能當武器、weapon 武器、tool 其他、virus 病毒）
const CARDS = {
  hook: ['安全扣', 2, 'task'], rope: ['繩索', 2, 'task'], gold: ['直升機鑰匙', 2, 'task'], silver: ['汽車鑰匙', 2, 'task'],
  map1: ['地圖殘頁 1', 2, 'task'], map2: ['地圖殘頁 2', 2, 'task'], map3: ['地圖殘頁 3', 2, 'task'],
  circle: ['捕獸夾', 2, 'task'], hammer: ['鐵鎚', 2, 'task'], gloves: ['手套', 2, 'task'],
  medkit: ['急救箱', 3, 'tool'], shoes: ['運動鞋', 2, 'tool'], viewer: ['身分查驗', 2, 'func'], inspect: ['情報交流', 2, 'func'],
  antidote: ['病毒血清', 2, 'tool'], energy: ['能量飲料', 2, 'tool'], scroll: ['電梯磁扣', 2, 'tool'], shield: ['毫髮無傷', 2, 'func'],
  trap: ['狗便便', 2, 'tool'], web: ['麻醉槍', 2, 'tool'], needle: ['電擊槍', 1, 'tool'], steal: ['順手牽羊', 2, 'func'],
  chain: ['鐵鍊', 2, 'tool'], vest: ['防彈衣', 2, 'tool'],
  virus: ['病毒', 1, 'virus'],
  knife: ['刀子', 4, 'weapon'], pistol: ['手槍', 4, 'weapon'], sniper: ['狙擊槍', 1, 'weapon'], shotgun: ['散彈槍', 1, 'weapon'],
};
// 遊戲模式。normal 一般模式：沒有病毒牌，也沒有身分查驗和情報交流（PEEK），任務物品每種 1 張（TWO 裡的還是 2 張）；crazy 瘋狂模式：加入病毒牌，任務物品每種 2 張
const MODES = { normal: '一般模式', crazy: '瘋狂模式' };
const TWO = ['rope', 'hook']; // 任務 1、7 都要這 2 樣，只有 1 張會很難湊齊
const PEEK = ['viewer', 'inspect']; // 能查身分的功能卡，只有瘋狂模式有
const copies = (k, mode) => (mode !== 'normal' ? CARDS[k][1] : PEEK.includes(k) ? 0 : CARDS[k][2] === 'task' && !TWO.includes(k) ? 1 : CARDS[k][1]);
// 依人數調整。virus 瘋狂模式的病毒張數；deal 每人發幾張；antidote 病毒血清張數（沒寫就是 CARDS 的 2 張）
// 能發的牌瘋狂模式有 36 張（28 張物品卡和 8 張功能卡混在一起）、一般模式 32 張（功能卡只有 4 張），6～7 人局都多 2 張病毒血清。沒發完的加上病毒洗成 1 疊牌堆，4～7 人局瘋狂模式是 25、22、16、12 張、一般模式是 20、17、10、6 張
// 標誌 41 個，剛好放滿圓圈：指定房間的牌（見 HOMES）瘋狂模式 22 個、一般模式 14 個，其他都是從牌堆抽 1 張。瘋狂模式 4、5 人局的牌堆夠抽（會剩 6、3 張），其他情況有些標誌是空的
const SETUP = {
  4: { virus: 1, deal: 3 },
  5: { virus: 1, deal: 3 },
  6: { virus: 2, deal: 4, antidote: 4 },
  7: { virus: 2, deal: 4, antidote: 4 },
};
// 指定房間的牌：任務物品和 2 把好槍一定在這些房間裡。任務物品每種 2 張：只有 1 種時 2 個房間各放 1 張（一般模式只有 1 張，隨機放其中 1 個房間，地圖殘頁 3 個房間各 1 張）；地圖殘頁有 3 種，3 個房間各放 2 張不同的。2 把好槍各放 1 個房間。哪張在哪裡是隨機的
const HOMES = [ // 依離大廳起始格的步數排，近的在前面；同一列的房間也是
  { cards: ['map1', 'map2', 'map3'], rooms: ['會議室', '主臥室', '停機坪'] }, { cards: ['silver'], rooms: ['書房', '主臥室'] },
  { cards: ['gloves'], rooms: ['廚房', '實驗室'] }, { cards: ['sniper', 'shotgun'], rooms: ['中控室', '槍械室'] },
  { cards: ['hook'], rooms: ['中控室', '閣樓'] }, { cards: ['circle'], rooms: ['儲藏室', '酒窖'] },
  { cards: ['rope'], rooms: ['儲藏室', '車庫'] }, { cards: ['hammer'], rooms: ['酒窖', '車庫'] },
  { cards: ['gold'], rooms: ['浴室', '閣樓'] },
];
// 任務編號和規則書、任務牌一致。need：要帶的物品；look：不在 need 裡、但也要找的牌
const MISSIONS = {
  1: { name: '垂降逃生', need: ['rope', 'hook'], exits: ['heli'] },
  2: { name: '喪屍之王' },
  3: { name: '啟動汽車', need: ['silver'], exits: ['garage'] },
  4: { name: '秘密通道', look: ['map1'] },
  5: { name: '劫後餘生', from: 8 }, // from：第幾輪起，還是人類就能從大門逃出
  6: { name: '啟動直升機', need: ['gold'], exits: ['heli'] },
  7: { name: '垂降下水道', need: ['rope', 'hook'], exits: ['sewer'] },
  8: { name: '逃出生天', need: ['gloves', 'hammer'], exits: ['gate'] },
  9: { name: '物資收藏家', look: ['silver', 'gold', 'rope', 'hook', 'gloves', 'hammer', 'circle', 'map1'] },
  10: { name: '喪屍殺手', look: ['sniper'] },
  11: { name: '喪屍捕手', look: ['circle'] },
  12: { name: '終結病毒', stay: 5 }, // stay：要在實驗室連續停留幾回合
};
const MAP_SPOTS = { map1: ['sewer', 'attic'], map2: ['sewer', 'cellar'], map3: ['attic', 'cellar'] };
const RANGE = { knife: 1, hammer: 1, pistol: 5, shotgun: 7, sniper: 10 };
module.exports = { MODES, copies, HOMES, ROLES, CARDS, SETUP, MISSIONS, MAP_SPOTS, RANGE };
