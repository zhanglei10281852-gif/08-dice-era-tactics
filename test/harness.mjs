import assert from "node:assert/strict";
import { createInitialBattle, finishRound, moveHero, strike, useBandage } from "../src/interactions.mjs";
import { mulberry32 } from "./helpers.mjs";

// 与 Battlefield.jsx 中相同的地形数据（0 平地 / 1 阻挡 / 2 崎岖 / 3 高地）。
// 界面点击只能落在棋盘格内，因此这里以地形格作为操作生成的输入域。
export const terrain = [
  [0, 0, 0, 1, 1, 0, 0, 0],
  [0, 2, 0, 1, 0, 0, 3, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [1, 1, 0, 0, 2, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 1, 1],
  [0, 3, 0, 0, 0, 0, 0, 0],
];
export const cellAt = (x, y) => ({ x, y, blocked: terrain[y][x] === 1, highGround: terrain[y][x] === 3 });

// 无效操作被界面拒绝时写入的固定日志文案。
export const REJECTIONS = ["没有可攻击的目标", "行动资源已经用完", "附赠动作已经用完", "无法进入", "移动力不足"];

// 操作生成器：模拟用户可做的全部操作——选目标/点格子、切换移动模式、攻击、治疗、结束回合。
export function generateOps(rng, length) {
  const ops = [];
  for (let i = 0; i < length; i++) {
    const pick = Math.floor(rng() * 6);
    if (pick === 0) ops.push({ type: "strike" });
    else if (pick === 1) ops.push({ type: "bandage" });
    else if (pick === 2) ops.push({ type: "toggleMode" });
    else if (pick === 3) ops.push({ type: "click", x: Math.floor(rng() * 8), y: Math.floor(rng() * 6) });
    else if (pick === 4) ops.push({ type: "select", index: Math.floor(rng() * 2) });
    else ops.push({ type: "finish" });
  }
  return ops;
}

// 通过界面实际调用的交互入口执行一个操作。
export function applyOp(state, op, rng) {
  switch (op.type) {
    case "strike":
      return strike(state, rng);
    case "bandage":
      return useBandage(state);
    case "toggleMode":
      return { ...state, mode: state.mode === "move" ? "target" : "move" };
    case "click":
      return moveHero(state, cellAt(op.x, op.y));
    case "select": {
      const foe = state.foes[op.index];
      return moveHero(state, cellAt(foe.x, foe.y));
    }
    case "finish":
      return finishRound(state);
    default:
      throw new Error(`未知操作 ${op.type}`);
  }
}

// 依次执行操作并记录每一步之后的状态（含初始状态）。
export function runSequence(ops, seed) {
  const rng = mulberry32(seed);
  const trajectory = [createInitialBattle()];
  for (const op of ops) trajectory.push(applyOp(trajectory[trajectory.length - 1], op, rng));
  return trajectory;
}

// 针对轨迹中的某个状态，构造一个必然无效的操作。
export function invalidOpFor(state, rng) {
  const options = [];
  // 被地形阻挡的格子：敌人从不移动，(3,0) 恒为阻挡格，永远进不去。
  options.push({ type: "click", x: 3, y: 0 });
  // 超出剩余移动力的远格：空旷角落中必有一个距离大于移动力。
  for (const [x, y] of [[0, 0], [7, 0], [0, 5]]) {
    const distance = Math.abs(x - state.hero.x) + Math.abs(y - state.hero.y);
    if (distance > state.turn.movement) {
      options.push({ type: "click", x, y });
      break;
    }
  }
  // 资源已耗尽的攻击/治疗（依据已记录的轨迹状态判定，保证确实无效）。
  if (state.turn.action === 0) options.push({ type: "strike" });
  if (state.turn.bonusAction === 0) options.push({ type: "bandage" });
  return options[Math.floor(rng() * options.length)];
}

// 去掉日志后的“游戏状态”：无效操作只允许写日志，不允许改变游戏状态。
export const gameState = ({ log, ...rest }) => rest;
export const meaningfulLog = (log) => log.filter((message) => !REJECTIONS.some((text) => message.includes(text)));

// 记录随机源调用次数的包装器。
export function counting(rng) {
  const wrapped = () => {
    wrapped.calls++;
    return rng();
  };
  wrapped.calls = 0;
  return wrapped;
}

// 每一步都必须满足的状态机不变量。
export function assertInvariants(state) {
  assert.ok(state.turn.action === 0 || state.turn.action === 1, `行动越界：${state.turn.action}`);
  assert.ok(state.turn.bonusAction === 0 || state.turn.bonusAction === 1, `附赠动作越界：${state.turn.bonusAction}`);
  assert.ok(Number.isInteger(state.turn.movement) && state.turn.movement >= 0 && state.turn.movement <= 6, `移动力越界：${state.turn.movement}`);
  assert.equal(state.turn.ended, false, "交互层永远只暴露进行中的回合");
  assert.ok(state.hero.hp >= 0 && state.hero.hp <= state.hero.maxHp, `英雄生命越界：${state.hero.hp}`);
  for (const foe of state.foes) assert.ok(foe.hp >= 0 && foe.hp <= foe.maxHp, `敌人生命越界：${foe.hp}`);
  assert.ok(state.hero.x >= 0 && state.hero.x < 8 && state.hero.y >= 0 && state.hero.y < 6, `英雄越出棋盘：(${state.hero.x},${state.hero.y})`);
  assert.ok(state.mode === "move" || state.mode === "target");
  assert.ok(state.foes.some((foe) => foe.id === state.selectedId), "选中目标必须是存在的敌人");
  assert.ok(state.log.length <= 8, "战斗日志最多保留 8 条");
}
