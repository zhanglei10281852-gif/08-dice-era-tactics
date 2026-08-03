import { applyDamage, applyHealing, attack, counterattackDamage } from "./engine/combat.mjs";
import { beginTurn, spend } from "./engine/turn.mjs";

// 界面交互层：只负责编排引擎调用与日志，不复制任何战斗规则。
// 所有函数都是纯函数：传入当前状态与显式随机源，返回新状态。

const heroSeed = { id: "hero", name: "艾拉", hp: 28, maxHp: 32, dexterity: 16, armor: 3, cover: 0, attackBonus: 5, highGround: true, x: 1, y: 4, label: "艾" };
const foeSeeds = [
  { id: "warden", name: "灰誓卫士", hp: 24, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1, label: "卫" },
  { id: "scout", name: "裂谷斥候", hp: 14, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3, label: "斥" },
];

export function createInitialBattle() {
  return {
    hero: { ...heroSeed },
    foes: foeSeeds.map((foe) => ({ ...foe })),
    selectedId: "warden",
    turn: beginTurn("hero"),
    round: 3,
    mode: "target",
    log: ["艾拉取得高地优势，攻击获得 +2 加值", "灰誓卫士位于半掩体后方"],
    last: { total: 17, damage: 8, hit: true, die: 12 },
  };
}

export function selectTarget(state) {
  return state.foes.find((foe) => foe.id === state.selectedId) || state.foes.find((foe) => foe.hp > 0);
}

const pushLog = (log, message) => [message, ...log].slice(0, 8);
const withLog = (state, message) => ({ ...state, log: pushLog(state.log, message) });

export function strike(state, random = Math.random) {
  const selected = selectTarget(state);
  if (!selected || selected.hp <= 0) return withLog(state, "当前没有可攻击的目标");
  let turn;
  try {
    turn = spend(state.turn, "action");
  } catch {
    return withLog(state, "本回合的行动资源已经用完");
  }
  const result = attack(state.hero, selected, { random });
  const foes = state.foes.map((foe) => (foe.id === selected.id ? applyDamage(foe, result.damage) : foe));
  const message = `${state.hero.name}${result.hit ? "命中" : "未命中"}${selected.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`;
  return {
    ...state,
    turn,
    foes,
    last: { total: result.attackTotal, damage: result.damage, hit: result.hit, die: result.die.total },
    log: pushLog(state.log, message),
  };
}

export function useBandage(state) {
  let turn;
  try {
    turn = spend(state.turn, "bonusAction");
  } catch {
    return withLog(state, "本回合的附赠动作已经用完");
  }
  const recovered = Math.min(5, state.hero.maxHp - state.hero.hp);
  const hero = applyHealing(state.hero, 5);
  const message = recovered ? `${state.hero.name}使用绷带，恢复 ${recovered} 点生命值` : `${state.hero.name}生命值已满，绷带没有产生效果`;
  return { ...state, turn, hero, log: pushLog(state.log, message) };
}

export function moveHero(state, cell) {
  const foe = state.foes.find((item) => item.x === cell.x && item.y === cell.y && item.hp > 0);
  if (foe) return { ...state, selectedId: foe.id, mode: "target", log: pushLog(state.log, `已将 ${foe.name} 设为当前目标`) };
  if (state.mode !== "move") return state;
  const distance = Math.abs(cell.x - state.hero.x) + Math.abs(cell.y - state.hero.y);
  if (cell.blocked || distance === 0) return withLog(state, "该位置无法进入");
  let turn;
  try {
    turn = spend(state.turn, "movement", distance);
  } catch {
    return withLog(state, "剩余移动力不足");
  }
  const hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround };
  return { ...state, turn, hero, mode: "target", log: pushLog(state.log, `${state.hero.name}移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`) };
}

export function finishRound(state) {
  const damage = counterattackDamage(state.foes);
  const hero = applyDamage(state.hero, damage);
  const message = damage ? `敌方完成反击，${state.hero.name}受到 ${damage} 点伤害；新回合开始` : "战场已肃清，新回合开始";
  return { ...state, hero, round: state.round + 1, turn: beginTurn(state.turn.actorId), mode: "target", log: pushLog(state.log, message) };
}
