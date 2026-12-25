'use strict';
const ROLES = {
  doctor: { name: '醫生', h: ['急救', 2, '幫自己或相鄰玩家補 3 滴血，不能超過上限'], z: ['劇毒', 0, '被你咬到中毒的人，每回合改扣 3 滴血'] },
  hunter: { name: '獵人', h: ['瞄準', 2, '武器攻擊失敗時，重擲 1 次'], z: ['飛撲', 0, '可以咬到距離 2 以內的人'] },
  robber: { name: '盜墓者', h: ['眼光', 1, '抽物品牌時多抽 1 張，選 1 張留下'], z: ['穿牆', 2, '移動時穿過 1 面牆'] },
  locksmith: { name: '鎖匠', h: ['開鎖', 2, '這回合多拿取 1 次，不算行動'], z: ['鎖死', 1, '距離 3 以內 1 人，到他下一回合結束前不能交易，下一回合也不能帶頭逃出'] },
  messenger: { name: '信差', h: ['衝刺', 2, '這回合移動 +3'], z: ['狂奔', 0, '每回合移動 +2'] },
  detective: { name: '偵探', h: ['看穿', 1, '偷看距離 4 以內 1 位玩家的身分'], z: ['搜刮', 0, '咬中時，隨機讓對方掉 1 張手牌'] },
  guard: { name: '守衛', h: ['格擋', 2, '被咬時少扣 3 滴血，擋不住直接變成喪屍的咬人'], z: ['厚皮', 0, '受到的武器傷害 −1，最少扣 1'] },
  priest: { name: '神父', h: ['聖水', 1, '相鄰的 1 隻現身喪屍跳過下一回合'], z: ['詛咒', 1, '距離 3 以內 1 人，下一回合最多走 3 步'] },
  merchant: { name: '商人', h: ['遠距交易', 0, '可以和距離 3 以內的玩家交易'], z: ['拖行', 1, '把距離 3 以內 1 人拉近 1 格'] },
  alchemist: { name: '煉金術士', h: ['調藥', 1, '把 1 張藥箱當成解毒劑，解除中毒'], z: ['突變', 0, '咬人擲出 5 或 6，對方直接變成喪屍'] },
  mage: { name: '法師', h: ['緩速術', 9, '每輪 1 次：距離 3 以內 1 人，下一回合移動 −3'], z: ['寒霧', 9, '每輪 1 次：距離 3 以內 1 人，下一回合移動 −2'] },
};
const CARDS = {
  hook: ['掛勾', 1, 'task'], rope: ['繩索', 1, 'task'], gold: ['金鑰匙', 1, 'task'], silver: ['銀鑰匙', 1, 'task'],
  map1: ['地圖殘頁一', 1, 'task'], map2: ['地圖殘頁二', 1, 'task'], map3: ['地圖殘頁三', 1, 'task'],
  circle: ['魔術陣', 1, 'task'], hammer: ['大鐵鎚', 1, 'task'], gloves: ['手套', 1, 'task'],
  medkit: ['藥箱', 5, 'tool'], shoes: ['鞋子', 1, 'tool'], viewer: ['病毒檢視器', 1, 'tool'], inspect: ['身分查驗', 2, 'tool'],
  antidote: ['解毒劑', 2, 'tool'], energy: ['能量藥劑', 2, 'tool'], scroll: ['傳送卷軸', 2, 'tool'], shield: ['盾牌', 2, 'tool'],
  trap: ['捕獸夾', 2, 'tool'], web: ['蛛網', 2, 'tool'], needle: ['麻醉針', 1, 'tool'], steal: ['妙手', 1, 'tool'],
  virus: ['病毒', 1, 'virus'],
  knife: ['刀子', 4, 'weapon'], pistol: ['手槍', 4, 'weapon'], sniper: ['狙擊槍', 1, 'weapon'], shotgun: ['散彈槍', 1, 'weapon'],
};
const SETUP = {
  4: { virus: 1, antidote: 2, deal: 5, items: 14, weapons: 6 },
  5: { virus: 1, antidote: 1, deal: 3, items: 18, weapons: 5 },
  6: { virus: 2, antidote: 2, deal: 2, items: 23, weapons: 4 },
  7: { virus: 3, antidote: 2, deal: 2, items: 22, weapons: 3 },
};
const MISSIONS = {
  1: { name: '繩索與掛勾', need: ['rope', 'hook'], exits: ['window'] },
  2: { name: '喪屍王' },
  3: { name: '金銀鑰匙', need: ['gold', 'silver'], exits: ['gate'] },
  4: { name: '密道' },
  5: { name: '終結病毒' },
  6: { name: '魔術陣儀式' },
  7: { name: '破牆而出', need: ['hammer', 'gloves'], exits: ['wallA', 'wallB'] },
  8: { name: '垂降古井', need: ['rope', 'gloves'], exits: ['well'] },
  9: { name: '撬開石棺', need: ['hammer', 'hook'], exits: ['coffin'] },
  10: { name: '翻越大門', need: ['gloves', 'hook'], exits: ['gate'] },
  11: { name: '軍火專家', need: ['sniper', 'shotgun'], exits: ['window'] },
  12: { name: '古墓收藏家' },
  13: { name: '獵魔人' },
};
const MAP_SPOTS = { map1: ['coffin', 'fire'], map2: ['coffin', 'well'], map3: ['fire', 'well'] };
const RANGE = { knife: 1, pistol: 5, shotgun: 7, sniper: 10 };
module.exports = { ROLES, CARDS, SETUP, MISSIONS, MAP_SPOTS, RANGE };
