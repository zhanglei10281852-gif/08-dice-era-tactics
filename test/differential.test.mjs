import test from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { applyDamage, applyHealing, attack, counterattackDamage } from "../src/engine/combat.mjs";
import { beginTurn, spend } from "../src/engine/turn.mjs";
import { createInitialBattle } from "../src/interactions.mjs";
import { mulberry32 } from "./helpers.mjs";
import { applyOp, cellAt, counting, gameState, generateOps, invalidOpFor, runSequence } from "./harness.mjs";

// —— 参考模型：只基于引擎原语（dice/combat/turn）独立编排，作为界面交互层的对照实现 ——
const pushLog = (log, message) => [message, ...log].slice(0, 8);

function modelSelectTarget(state) {
  return state.foes.find((foe) => foe.id === state.selectedId) || state.foes.find((foe) => foe.hp > 0);
}

function modelStrike(state, rng) {
  const selected = modelSelectTarget(state);
  if (!selected || selected.hp <= 0) return { ...state, log: pushLog(state.log, "当前没有可攻击的目标") };
  let turn;
  try {
    turn = spend(state.turn, "action");
  } catch {
    return { ...state, log: pushLog(state.log, "本回合的行动资源已经用完") };
  }
  const result = attack(state.hero, selected, { random: rng });
  const foes = state.foes.map((foe) => (foe.id === selected.id ? applyDamage(foe, result.damage) : foe));
  const message = `${state.hero.name}${result.hit ? "命中" : "未命中"}${selected.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`;
  return { ...state, turn, foes, last: { total: result.attackTotal, damage: result.damage, hit: result.hit, die: result.die.total }, log: pushLog(state.log, message) };
}

function modelBandage(state) {
  let turn;
  try {
    turn = spend(state.turn, "bonusAction");
  } catch {
    return { ...state, log: pushLog(state.log, "本回合的附赠动作已经用完") };
  }
  const recovered = Math.min(5, state.hero.maxHp - state.hero.hp);
  const hero = applyHealing(state.hero, 5);
  const message = recovered ? `${state.hero.name}使用绷带，恢复 ${recovered} 点生命值` : `${state.hero.name}生命值已满，绷带没有产生效果`;
  return { ...state, turn, hero, log: pushLog(state.log, message) };
}

function modelMove(state, cell) {
  const foe = state.foes.find((item) => item.x === cell.x && item.y === cell.y && item.hp > 0);
  if (foe) return { ...state, selectedId: foe.id, mode: "target", log: pushLog(state.log, `已将 ${foe.name} 设为当前目标`) };
  if (state.mode !== "move") return state;
  const distance = Math.abs(cell.x - state.hero.x) + Math.abs(cell.y - state.hero.y);
  if (cell.blocked || distance === 0) return { ...state, log: pushLog(state.log, "该位置无法进入") };
  let turn;
  try {
    turn = spend(state.turn, "movement", distance);
  } catch {
    return { ...state, log: pushLog(state.log, "剩余移动力不足") };
  }
  const hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround };
  return { ...state, turn, hero, mode: "target", log: pushLog(state.log, `${state.hero.name}移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`) };
}

function modelFinish(state) {
  const damage = counterattackDamage(state.foes);
  const hero = applyDamage(state.hero, damage);
  const message = damage ? `敌方完成反击，${state.hero.name}受到 ${damage} 点伤害；新回合开始` : "战场已肃清，新回合开始";
  return { ...state, hero, round: state.round + 1, turn: beginTurn(state.turn.actorId), mode: "target", log: pushLog(state.log, message) };
}

function modelApply(state, op, rng) {
  switch (op.type) {
    case "strike":
      return modelStrike(state, rng);
    case "bandage":
      return modelBandage(state);
    case "toggleMode":
      return { ...state, mode: state.mode === "move" ? "target" : "move" };
    case "click":
      return modelMove(state, cellAt(op.x, op.y));
    case "select": {
      const foe = state.foes[op.index];
      return modelMove(state, cellAt(foe.x, foe.y));
    }
    case "finish":
      return modelFinish(state);
    default:
      throw new Error(`未知操作 ${op.type}`);
  }
}

// —— 差分执行：同一序列、同种子随机源，分别走界面交互入口与引擎参考模型 ——
function differential(ops, seed) {
  const uiRng = counting(mulberry32(seed));
  const modelRng = counting(mulberry32(seed));
  let ui = createInitialBattle();
  let model = createInitialBattle();
  for (let index = 0; index < ops.length; index++) {
    ui = applyOp(ui, ops[index], uiRng);
    model = modelApply(model, ops[index], modelRng);
    if (uiRng.calls !== modelRng.calls) {
      return { index, reason: `随机数消耗不一致：界面 ${uiRng.calls} 次 / 引擎 ${modelRng.calls} 次`, ui, model };
    }
    if (!isDeepStrictEqual(ui, model)) {
      return { index, reason: "状态分歧", ui, model };
    }
  }
  return null;
}

// 缩减：先截断到首次分歧的前缀，再贪心地逐个删除操作，得到仍能复现分歧的最短序列。
function shrink(ops, seed) {
  const first = differential(ops, seed);
  let current = first ? ops.slice(0, first.index + 1) : ops;
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < current.length; i++) {
      const candidate = [...current.slice(0, i), ...current.slice(i + 1)];
      if (candidate.length > 0 && differential(candidate, seed)) {
        current = candidate;
        improved = true;
        break;
      }
    }
  }
  return current;
}

function describe(state) {
  return `hero(hp=${state.hero.hp},x=${state.hero.x},y=${state.hero.y}) turn(a=${state.turn.action},b=${state.turn.bonusAction},m=${state.turn.movement}) foes=${state.foes.map((foe) => foe.hp).join("/")} round=${state.round} mode=${state.mode} log0=${JSON.stringify(state.log[0])}`;
}

test("差分：界面交互层与引擎参考模型逐步一致（角色/目标/资源/随机数/日志）", () => {
  for (let seed = 1; seed <= 80; seed++) {
    const ops = generateOps(mulberry32(seed * 131), 10);
    const divergence = differential(ops, seed);
    if (divergence) {
      const minimal = shrink(ops, seed);
      assert.fail(
        `seed=${seed} 第 ${divergence.index + 1} 步${divergence.reason}\n` +
          `最短复现序列（${minimal.length} 步）：${JSON.stringify(minimal)}\n` +
          `界面：${describe(divergence.ui)}\n引擎：${describe(divergence.model)}`,
      );
    }
  }
});

test("变形：无效操作不消耗随机数，且后续合法操作的随机数消耗逐步不变", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const ops = generateOps(mulberry32(seed * 31), 6);
    const base = runSequence(ops, seed);

    // 单点检查：对每个轨迹状态施加必然无效的操作，随机数调用次数必须为 0。
    const insertRng = mulberry32(seed * 17);
    const insertions = new Map();
    for (let k = 0; k < 2; k++) {
      const at = Math.floor(insertRng() * (ops.length + 1));
      const invalid = invalidOpFor(base[at], insertRng);
      insertions.set(at, invalid);
      const counter = counting(mulberry32(seed + 1));
      const next = applyOp(base[at], invalid, counter);
      assert.equal(counter.calls, 0, `seed=${seed}: 无效操作 ${invalid.type} 消耗了 ${counter.calls} 次随机数`);
      assert.deepEqual(gameState(next), gameState(base[at]));
    }

    // 序列级检查：插入无效操作后，每个合法操作的随机数消耗与基线逐一相同。
    const baselineDeltas = [];
    {
      const rng = counting(mulberry32(seed));
      let state = createInitialBattle();
      for (const op of ops) {
        const before = rng.calls;
        state = applyOp(state, op, rng);
        baselineDeltas.push(rng.calls - before);
      }
    }
    const derived = [];
    for (let k = 0; k <= ops.length; k++) {
      if (insertions.has(k)) derived.push({ op: insertions.get(k), inserted: true });
      if (k < ops.length) derived.push({ op: ops[k], inserted: false });
    }
    const rng = counting(mulberry32(seed));
    let state = createInitialBattle();
    let validIndex = 0;
    for (const { op, inserted } of derived) {
      const before = rng.calls;
      state = applyOp(state, op, rng);
      const consumed = rng.calls - before;
      if (inserted) {
        assert.equal(consumed, 0, `seed=${seed}: 插入的无效操作消耗了随机数`);
      } else {
        assert.equal(consumed, baselineDeltas[validIndex], `seed=${seed}: 第 ${validIndex + 1} 个合法操作的随机数消耗由 ${baselineDeltas[validIndex]} 变为 ${consumed}`);
        validIndex++;
      }
    }
  }
});
