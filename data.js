'use strict';
const ROLES = {
  doctor: { name: '醫生', h: ['急救', 2, '幫自己或相鄰玩家補 3 滴血，不能超過上限'], z: ['劇毒', 0, '被你咬到中毒的人，每回合改扣 3 滴血'] },
  hunter: { name: '獵人', h: ['瞄準', 2, '武器攻擊失敗時，重擲 1 次'], z: ['飛撲', 0, '可以咬到距離 2 以內的人'] },
  robber: { name: '拾荒者', h: ['眼光', 1, '抽物品卡時多抽 1 張，選 1 張留下'], z: ['穿牆', 2, '移動時穿過 1 面牆'] },
  locksmith: { name: '鎖匠', h: ['開鎖', 2, '這回合多拿取 1 次，不算行動'], z: ['鎖死', 1, '距離 3 以內 1 位玩家，到他下一回合結束前不能交易，下一回合也不能帶頭逃出'] },
  messenger: { name: '外送員', h: ['衝刺', 2, '這回合移動 +3，同一回合用 2 次就 +6'], z: ['狂奔', 0, '每回合移動 +2'] },
  detective: { name: '偵探', h: ['看穿', 1, '查距離 4 以內 1 位玩家的身分'], z: ['搜刮', 0, '咬中時，隨機抽對方 1 張手牌，丟在他腳下'] },
  guard: { name: '保全', h: ['格擋', 2, '被咬時少扣 3 滴血，擋不住直接變成喪屍的咬人'], z: ['厚皮', 0, '受到的武器傷害 −1，最少扣 1 滴'] },
  priest: { name: '警察', h: ['拘留', 1, '相鄰的 1 隻現身喪屍跳過下一回合'], z: ['鎮壓', 1, '距離 3 以內 1 位玩家，下一回合最多走 3 步'] },
  merchant: { name: '商人', h: ['遠距交易', 0, '可以和距離 3 以內的玩家交易'], z: ['拖行', 1, '把距離 3 以內 1 位玩家拉近 1 格'] },
  alchemist: { name: '藥劑師', h: ['調藥', 1, '把 1 張急救箱當成解毒劑，解除中毒'], z: ['突變', 0, '咬人擲出 5 或 6，對方直接變成喪屍'] },
  mage: { name: '科學家', h: ['液態氮', 9, '每輪 1 次：距離 3 以內 1 位玩家，下一回合移動 −3'], z: ['寒霧', 9, '每輪 1 次：距離 3 以內 1 位玩家，下一回合移動 −2'] },
};
// 第 3 項：func 是功能卡，其他都是物品卡（task 任務物品，鐵鎚也能當武器、weapon 武器、tool 其他、virus 病毒）
const CARDS = {
  hook: ['安全扣', 2, 'task'], rope: ['繩索', 2, 'task'], gold: ['直升機鑰匙', 1, 'task'], silver: ['汽車鑰匙', 1, 'task'],
  map1: ['地圖殘頁 1', 1, 'task'], map2: ['地圖殘頁 2', 1, 'task'], map3: ['地圖殘頁 3', 1, 'task'],
  circle: ['捕獸夾', 2, 'task'], hammer: ['鐵鎚', 2, 'task'], gloves: ['手套', 2, 'task'],
  medkit: ['急救箱', 5, 'tool'], shoes: ['運動鞋', 2, 'tool'], viewer: ['身分查驗', 2, 'func'], inspect: ['情報交流', 2, 'func'],
  antidote: ['解毒劑', 2, 'tool'], energy: ['能量飲料', 2, 'tool'], scroll: ['電梯磁扣', 2, 'tool'], shield: ['毫髮無傷', 2, 'func'],
  trap: ['狗便便', 2, 'tool'], web: ['麻醉槍', 2, 'tool'], needle: ['電擊槍', 1, 'tool'], steal: ['順手牽羊', 2, 'func'],
  chain: ['鐵鍊', 2, 'tool'], vest: ['防彈衣', 2, 'tool'],
  virus: ['病毒', 1, 'virus'],
  knife: ['刀子', 4, 'weapon'], pistol: ['手槍', 4, 'weapon'], sniper: ['狙擊槍', 1, 'weapon'], shotgun: ['散彈槍', 1, 'weapon'],
};
const SETUP = {
  4: { virus: 0, antidote: 2, medkit: 4, deal: 7, items: 18, funcs: 8 },
  5: { virus: 1, antidote: 1, medkit: 5, deal: 5, items: 22, funcs: 8 },
  6: { virus: 2, antidote: 2, medkit: 3, deal: 4, items: 23, funcs: 8 },
  7: { virus: 3, antidote: 2, medkit: 5, deal: 4, items: 22, funcs: 8 },
};
// 任務編號和規則書、任務牌一致。ride：一定要載人，4 步內要有其他人類才逃得出去
const MISSIONS = {
  1: { name: '垂降逃生', need: ['rope', 'hook'], exits: ['heli'] },
  2: { name: '喪屍王' },
  3: { name: '啟動汽車', need: ['silver'], exits: ['garage'], ride: '開車載人逃出' },
  4: { name: '密道' },
  5: { name: '終結病毒' },
  6: { name: '啟動直升機', need: ['gold'], exits: ['heli'], ride: '啟動直升機載人逃出' },
  7: { name: '垂降下水道', need: ['rope', 'hook'], exits: ['sewer'] },
  8: { name: '砸開大門', need: ['gloves', 'hammer'], exits: ['gate'] },
  9: { name: '物資收藏家' },
  10: { name: '喪屍殺手' },
  11: { name: '喪屍捕手' },
  12: { name: '人類希望', stay: 5 }, // stay：要在實驗室連續停留幾回合
};
const MAP_SPOTS = { map1: ['sewer', 'attic'], map2: ['sewer', 'cellar'], map3: ['attic', 'cellar'] };
const RANGE = { knife: 1, hammer: 1, pistol: 5, shotgun: 7, sniper: 10 };
module.exports = { ROLES, CARDS, SETUP, MISSIONS, MAP_SPOTS, RANGE };
