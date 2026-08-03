// Authoritative, UI-free game session layer.
//
// The React component (App.jsx) owns only presentation and local state; every
// combat rule lives in the engine (dice/combat/turn) and every orchestration
// rule (what a click does to character/target/turn/log) lives here. This is the
// single source of truth so the UI never re-implements a second copy of a rule.
//
// Randomness is injected via `random` so callers—UI or tests—control it.

import { applyDamage, armorClass, attack } from "./combat.mjs";
import { beginTurn, endTurn, spend } from "./turn.mjs";

export const LOG_LIMIT = 8;

// Prepend a log line, keeping the newest LOG_LIMIT entries (matches UI).
function pushLog(log, message) {
  return [message, ...log].slice(0, LOG_LIMIT);
}

function foeById(state, id) {
  return state.foes.find((foe) => foe.id === id);
}

// The currently targeted foe: the selected one, else the first living foe.
export function selectedFoe(state) {
  return foeById(state, state.selectedId) || state.foes.find((foe) => foe.hp > 0);
}

// --- attack ---------------------------------------------------------------

export function performAttack(state, random) {
  const target = selectedFoe(state);
  if (!target || target.hp <= 0) {
    return { ...state, log: pushLog(state.log, "当前没有可攻击的目标") };
  }
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "action");
  } catch {
    return { ...state, log: pushLog(state.log, "本回合的行动资源已经用完") };
  }
  const result = attack(state.hero, target, { random });
  const foes = state.foes.map((foe) =>
    foe.id === target.id ? applyDamage(foe, result.damage) : foe,
  );
  const message = `${state.hero.name}${result.hit ? "命中" : "未命中"}${target.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`;
  return {
    ...state,
    turn: nextTurn,
    foes,
    last: { total: result.attackTotal, damage: result.damage, hit: result.hit, die: result.die.total },
    log: pushLog(state.log, message),
  };
}

// --- heal (bandage / bonus action) ---------------------------------------

export function performHeal(state) {
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "bonusAction");
  } catch {
    return { ...state, log: pushLog(state.log, "本回合的附赠动作已经用完") };
  }
  const recovered = Math.min(5, state.hero.maxHp - state.hero.hp);
  const hero = { ...state.hero, hp: state.hero.hp + recovered };
  const message = recovered
    ? `艾拉使用绷带，恢复 ${recovered} 点生命值`
    : "艾拉生命值已满，绷带没有产生效果";
  return { ...state, turn: nextTurn, hero, log: pushLog(state.log, message) };
}

// --- targeting / movement -------------------------------------------------

// A cell click: selecting a living foe on that cell, otherwise (in move mode)
// moving the hero there. `cell` is { x, y, blocked, highGround }.
export function performCell(state, cell) {
  const foe = state.foes.find((item) => item.x === cell.x && item.y === cell.y && item.hp > 0);
  if (foe) {
    return {
      ...state,
      selectedId: foe.id,
      mode: "target",
      log: pushLog(state.log, `已将 ${foe.name} 设为当前目标`),
    };
  }
  if (state.mode !== "move") return state;
  const distance = Math.abs(cell.x - state.hero.x) + Math.abs(cell.y - state.hero.y);
  if (cell.blocked || distance === 0) {
    return { ...state, log: pushLog(state.log, "该位置无法进入") };
  }
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "movement", distance);
  } catch {
    return { ...state, log: pushLog(state.log, "剩余移动力不足") };
  }
  const hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround };
  const message = `艾拉移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`;
  return { ...state, turn: nextTurn, hero, mode: "target", log: pushLog(state.log, message) };
}

// --- end of round ---------------------------------------------------------

export function finishRound(state) {
  const attackers = state.foes.filter((foe) => foe.hp > 0).length;
  const damage = Math.min(6, attackers * 2);
  const hero = applyDamage(state.hero, damage);
  const message = damage
    ? `敌方完成反击，艾拉受到 ${damage} 点伤害；新回合开始`
    : "战场已肃清，新回合开始";
  return {
    ...state,
    hero,
    round: state.round + 1,
    turn: beginTurn(state.turn.actorId),
    mode: "target",
    log: pushLog(state.log, message),
  };
}

// Re-export for UI convenience so the component imports a single module.
export { armorClass, beginTurn, endTurn };
