import { applyDamage, attack } from "./combat.mjs";
import { beginTurn, spend } from "./turn.mjs";

export const heroSeed = { id: "hero", name: "艾拉", hp: 28, maxHp: 32, dexterity: 16, armor: 3, cover: 0, attackBonus: 5, highGround: true, x: 1, y: 4, label: "艾" };
export const foeSeeds = [
  { id: "warden", name: "灰誓卫士", hp: 24, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1, label: "卫" },
  { id: "scout", name: "裂谷斥候", hp: 14, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3, label: "斥" },
];

const initialLog = ["艾拉取得高地优势，攻击获得 +2 加值", "灰誓卫士位于半掩体后方"];
const initialLast = { total: 17, damage: 8, hit: true, die: 12 };

export function createEncounterState(random = Math.random) {
  return {
    hero: { ...heroSeed },
    foes: foeSeeds.map((foe) => ({ ...foe })),
    selectedId: "warden",
    turn: beginTurn("hero"),
    round: 3,
    mode: "target",
    log: initialLog.slice(),
    last: { ...initialLast },
    random,
  };
}

export function getSelected(state) {
  return state.foes.find((foe) => foe.id === state.selectedId && foe.hp > 0) || state.foes.find((foe) => foe.hp > 0);
}

function appendLog(log, message) {
  return [message, ...log].slice(0, 8);
}

function withLog(state, message, patch = {}) {
  return { ...state, log: appendLog(state.log, message), ...patch };
}

export function selectTarget(state, foeId) {
  const foe = state.foes.find((item) => item.id === foeId && item.hp > 0);
  if (!foe) return state;
  return withLog({ ...state, selectedId: foe.id, mode: "target" }, `已将 ${foe.name} 设为当前目标`);
}

export function setMode(state, mode) {
  return { ...state, mode };
}

export function strike(state) {
  const selected = getSelected(state);
  if (!selected || selected.hp <= 0) {
    return withLog(state, "当前没有可攻击的目标");
  }
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "action");
  } catch {
    return withLog(state, "本回合的行动资源已经用完");
  }
  const result = attack(state.hero, selected, { random: state.random });
  const foes = state.foes.map((foe) => (foe.id === selected.id ? applyDamage(foe, result.damage) : foe));
  const message = `${state.hero.name}${result.hit ? "命中" : "未命中"}${selected.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`;
  return withLog(
    {
      ...state,
      turn: nextTurn,
      foes,
      last: { total: result.attackTotal, damage: result.damage, hit: result.hit, die: result.die.total },
    },
    message
  );
}

export function useItem(state) {
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "bonusAction");
  } catch {
    return withLog(state, "本回合的附赠动作已经用完");
  }
  const recovered = Math.min(5, state.hero.maxHp - state.hero.hp);
  const hero = { ...state.hero, hp: state.hero.hp + recovered };
  return withLog(
    { ...state, turn: nextTurn, hero },
    recovered ? `艾拉使用绷带，恢复 ${recovered} 点生命值` : "艾拉生命值已满，绷带没有产生效果"
  );
}

export function move(state, cell) {
  const foe = state.foes.find((item) => item.x === cell.x && item.y === cell.y && item.hp > 0);
  if (foe) return selectTarget(state, foe.id);
  if (state.mode !== "move") return state;
  const distance = Math.abs(cell.x - state.hero.x) + Math.abs(cell.y - state.hero.y);
  if (cell.blocked || distance === 0) {
    return withLog(state, "该位置无法进入");
  }
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "movement", distance);
  } catch {
    return withLog(state, "剩余移动力不足");
  }
  const hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround === true };
  return withLog(
    { ...state, turn: nextTurn, hero, mode: "target" },
    `艾拉移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`
  );
}

export function finishRound(state) {
  const attackers = state.foes.filter((foe) => foe.hp > 0).length;
  const damage = Math.min(6, attackers * 2);
  const hero = applyDamage(state.hero, damage);
  return withLog(
    {
      ...state,
      hero,
      turn: beginTurn("hero"),
      round: state.round + 1,
      mode: "target",
    },
    damage ? `敌方完成反击，艾拉受到 ${damage} 点伤害；新回合开始` : "战场已肃清，新回合开始"
  );
}
