import test from "node:test";
import assert from "node:assert/strict";
import { applyDamage, attack } from "../src/engine/combat.mjs";
import { beginTurn, spend } from "../src/engine/turn.mjs";
import {
  createEncounterState,
  finishRound as uiFinishRound,
  move as uiMove,
  selectTarget as uiSelectTarget,
  setMode as uiSetMode,
  strike as uiStrike,
  useItem as uiUseItem,
} from "../src/engine/encounter.mjs";
import { mulberry32, counted } from "./helpers/random.mjs";

const BOARD_WIDTH = 8;
const BOARD_HEIGHT = 6;
const HERO_SEED = { id: "hero", name: "艾拉", hp: 28, maxHp: 32, dexterity: 16, armor: 3, cover: 0, attackBonus: 5, highGround: true, x: 1, y: 4, label: "艾" };
const FOE_SEEDS = [
  { id: "warden", name: "灰誓卫士", hp: 24, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1, label: "卫" },
  { id: "scout", name: "裂谷斥候", hp: 14, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3, label: "斥" },
];
const INITIAL_LOG = ["艾拉取得高地优势，攻击获得 +2 加值", "灰誓卫士位于半掩体后方"];
const INITIAL_LAST = { total: 17, damage: 8, hit: true, die: 12 };

function snapshot(state) {
  return {
    hero: { x: state.hero.x, y: state.hero.y, hp: state.hero.hp, highGround: state.hero.highGround },
    foes: state.foes.map((foe) => ({ id: foe.id, hp: foe.hp, x: foe.x, y: foe.y })),
    selectedId: state.selectedId,
    turn: { action: state.turn.action, bonusAction: state.turn.bonusAction, movement: state.turn.movement, ended: state.turn.ended },
    round: state.round,
    mode: state.mode,
    last: { ...state.last },
    log: state.log.slice(),
  };
}

function appendLog(log, message) {
  return [message, ...log].slice(0, 8);
}

// ---- 领域引擎预言机：仅使用 combat/turn 原语，按规则独立实现交互语义 ----
function oracleSelected(state) {
  return state.foes.find((foe) => foe.id === state.selectedId && foe.hp > 0) || state.foes.find((foe) => foe.hp > 0);
}

function oracleInitialState(random) {
  return {
    hero: { ...HERO_SEED },
    foes: FOE_SEEDS.map((foe) => ({ ...foe })),
    selectedId: "warden",
    turn: beginTurn("hero"),
    round: 3,
    mode: "target",
    log: INITIAL_LOG.slice(),
    last: { ...INITIAL_LAST },
    random,
  };
}

function oracleWithLog(state, message, patch = {}) {
  return { ...state, log: appendLog(state.log, message), ...patch };
}

function oracleSelectTarget(state, foeId) {
  const foe = state.foes.find((item) => item.id === foeId && item.hp > 0);
  if (!foe) return state;
  return oracleWithLog({ ...state, selectedId: foe.id, mode: "target" }, `已将 ${foe.name} 设为当前目标`);
}

function oracleSetMode(state, mode) {
  return { ...state, mode };
}

function oracleStrike(state) {
  const selected = oracleSelected(state);
  if (!selected || selected.hp <= 0) return oracleWithLog(state, "当前没有可攻击的目标");
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "action");
  } catch {
    return oracleWithLog(state, "本回合的行动资源已经用完");
  }
  const result = attack(state.hero, selected, { random: state.random });
  const foes = state.foes.map((foe) => (foe.id === selected.id ? applyDamage(foe, result.damage) : foe));
  const message = `${state.hero.name}${result.hit ? "命中" : "未命中"}${selected.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`;
  return oracleWithLog(
    { ...state, turn: nextTurn, foes, last: { total: result.attackTotal, damage: result.damage, hit: result.hit, die: result.die.total } },
    message
  );
}

function oracleUseItem(state) {
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "bonusAction");
  } catch {
    return oracleWithLog(state, "本回合的附赠动作已经用完");
  }
  const recovered = Math.min(5, state.hero.maxHp - state.hero.hp);
  const hero = { ...state.hero, hp: state.hero.hp + recovered };
  return oracleWithLog(
    { ...state, turn: nextTurn, hero },
    recovered ? `艾拉使用绷带，恢复 ${recovered} 点生命值` : "艾拉生命值已满，绷带没有产生效果"
  );
}

function oracleMove(state, cell) {
  const foe = state.foes.find((item) => item.x === cell.x && item.y === cell.y && item.hp > 0);
  if (foe) return oracleSelectTarget(state, foe.id);
  if (state.mode !== "move") return state;
  const distance = Math.abs(cell.x - state.hero.x) + Math.abs(cell.y - state.hero.y);
  if (cell.blocked || distance === 0) return oracleWithLog(state, "该位置无法进入");
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "movement", distance);
  } catch {
    return oracleWithLog(state, "剩余移动力不足");
  }
  const hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround === true };
  return oracleWithLog(
    { ...state, turn: nextTurn, hero, mode: "target" },
    `艾拉移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`
  );
}

function oracleFinishRound(state) {
  const attackers = state.foes.filter((foe) => foe.hp > 0).length;
  const damage = Math.min(6, attackers * 2);
  const hero = applyDamage(state.hero, damage);
  return oracleWithLog(
    { ...state, hero, turn: beginTurn("hero"), round: state.round + 1, mode: "target" },
    damage ? `敌方完成反击，艾拉受到 ${damage} 点伤害；新回合开始` : "战场已肃清，新回合开始"
  );
}

// ---- 操作序列生成（与状态机测试一致的可复现格式） ----
function choose(rng, choices) {
  return choices[Math.floor(rng() * choices.length)];
}

function randomCell(rng) {
  return {
    x: Math.floor(rng() * BOARD_WIDTH),
    y: Math.floor(rng() * BOARD_HEIGHT),
    blocked: rng() < 0.15,
    highGround: rng() < 0.2,
  };
}

function legalOp(state, rng) {
  const choices = ["strike", "item", "select", "finish"];
  if (state.turn.movement > 0) choices.push("move");
  const kind = choose(rng, choices);
  if (kind === "strike") return { kind: "strike" };
  if (kind === "item") return { kind: "item" };
  if (kind === "finish") return { kind: "finish" };
  if (kind === "select") {
    const alive = state.foes.filter((foe) => foe.hp > 0);
    const target = alive.length ? choose(rng, alive) : state.foes[0];
    return { kind: "select", foeId: target.id };
  }
  return { kind: "move", cell: randomCell(rng) };
}

function invalidOp(state, rng) {
  const choices = ["select", "move"];
  if (state.turn.action <= 0) choices.push("strike");
  if (state.turn.bonusAction <= 0) choices.push("item");
  const kind = choose(rng, choices);
  if (kind === "strike") return { kind: "invalid-strike" };
  if (kind === "item") return { kind: "invalid-item" };
  if (kind === "select") {
    const dead = state.foes.find((foe) => foe.hp <= 0);
    return { kind: "invalid-select", foeId: dead ? dead.id : "nobody" };
  }
  return { kind: "invalid-move", cell: { x: 0, y: 0, blocked: true, highGround: false } };
}

// 静默无效操作：被引擎直接忽略，既不追加日志也不改变状态，用于差分测试。
function silentInvalidOp(state, rng) {
  if (state.mode === "move") {
    return { kind: "invalid-select", foeId: "ghost-unit" };
  }
  return choose(rng, [
    { kind: "invalid-select", foeId: "ghost-unit" },
    { kind: "invalid-move", cell: { x: 2, y: 2, blocked: false, highGround: false } },
  ]);
}

// 为保证移动操作有机会成功，生成序列时在 move 前进入 move 模式
function generateSequence(seed, length) {
  const rng = mulberry32(seed);
  const ops = [];
  let state = oracleInitialState(mulberry32(seed * 7919 + 13));
  for (let index = 0; index < length; index += 1) {
    const op = legalOp(state, rng);
    if (op.kind === "move") ops.push({ kind: "prepare-move" });
    ops.push(op);
    state = applyOracleOp(state, op);
    if (op.kind === "finish") {
      // 新回合开始
    }
  }
  return ops;
}

function applyOracleOp(state, op) {
  switch (op.kind) {
    case "prepare-move":
      return oracleSetMode(state, "move");
    case "strike":
    case "invalid-strike":
      return oracleStrike(state);
    case "item":
    case "invalid-item":
      return oracleUseItem(state);
    case "finish":
      return oracleFinishRound(state);
    case "select":
    case "invalid-select":
      return oracleSelectTarget(state, op.foeId);
    case "move":
    case "invalid-move":
      return oracleMove(state, op.cell);
    default:
      throw new Error(`未知操作：${op.kind}`);
  }
}

function applyUiOp(state, op) {
  switch (op.kind) {
    case "prepare-move":
      return uiSetMode(state, "move");
    case "strike":
    case "invalid-strike":
      return uiStrike(state);
    case "item":
    case "invalid-item":
      return uiUseItem(state);
    case "finish":
      return uiFinishRound(state);
    case "select":
    case "invalid-select":
      return uiSelectTarget(state, op.foeId);
    case "move":
    case "invalid-move":
      return uiMove(state, op.cell);
    default:
      throw new Error(`未知操作：${op.kind}`);
  }
}

function initPair(seed) {
  const oracleRandom = counted(mulberry32(seed));
  const uiRandom = counted(mulberry32(seed));
  return {
    oracle: { state: oracleInitialState(oracleRandom), random: oracleRandom },
    ui: { state: createEncounterState(uiRandom), random: uiRandom },
  };
}

function findFirstDivergence(ops, seed) {
  const pair = initPair(seed);
  for (let index = 0; index < ops.length; index += 1) {
    const op = ops[index];
    const oracleCallsBefore = pair.oracle.random.calls();
    const uiCallsBefore = pair.ui.random.calls();
    pair.oracle.state = applyOracleOp(pair.oracle.state, op);
    pair.ui.state = applyUiOp(pair.ui.state, op);
    const oracleCallsAfter = pair.oracle.random.calls();
    const uiCallsAfter = pair.ui.random.calls();

    const oracleSnap = snapshot(pair.oracle.state);
    const uiSnap = snapshot(pair.ui.state);

    const differences = [];
    try {
      assert.deepEqual(uiSnap, oracleSnap);
    } catch (error) {
      differences.push({ field: "state", error: error.message });
    }
    if (oracleCallsAfter - oracleCallsBefore !== uiCallsAfter - uiCallsBefore) {
      differences.push({
        field: "random-calls",
        error: `引擎消耗 ${oracleCallsAfter - oracleCallsBefore} 次随机数，交互层消耗 ${uiCallsAfter - uiCallsBefore} 次`,
      });
    }
    if (differences.length > 0) {
      return { index, op, differences, oracleSnapshot: oracleSnap, uiSnapshot: uiSnap };
    }
  }
  return null;
}

function reduceSequence(ops, seed, divergenceIndex) {
  let prefix = ops.slice(0, divergenceIndex + 1);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let reduced = false;
    for (let index = 0; index < prefix.length - 1; index += 1) {
      const candidate = prefix.slice(0, index).concat(prefix.slice(index + 1));
      if (findFirstDivergence(candidate, seed) !== null) {
        prefix = candidate;
        reduced = true;
        break;
      }
    }
    if (!reduced) break;
  }
  return prefix;
}

function runDifferential(seed, length) {
  const ops = generateSequence(seed, length);
  const divergence = findFirstDivergence(ops, seed);
  if (divergence) {
    const minimal = reduceSequence(ops, seed, divergence.index);
    const minimalDivergence = findFirstDivergence(minimal, seed);
    assert.fail(
      `seed=${seed} 在步骤 ${divergence.index}（操作 ${divergence.op.kind}）出现差异：\n` +
        divergence.differences.map((d) => ` - [${d.field}] ${d.error}`).join("\n") +
        `\n\n最短复现前缀（${minimal.length} 步）：\n` +
        minimal.map((op, i) => `  ${i}: ${op.kind}${op.foeId ? `(${op.foeId})` : ""}${op.cell ? `(${op.cell.x},${op.cell.y})` : ""}`).join("\n") +
        `\n\n最短前缀失败步骤：${minimalDivergence ? minimalDivergence.index : "?"}\n` +
        `引擎状态：${JSON.stringify(minimalDivergence?.oracleSnapshot, null, 2)}\n` +
        `交互层状态：${JSON.stringify(minimalDivergence?.uiSnapshot, null, 2)}`
    );
  }
}

test("差分测试：固定种子操作序列在引擎预言机与交互层上逐步一致", () => {
  for (let seed = 1; seed <= 120; seed += 1) {
    runDifferential(seed, 20);
  }
});

test("差分测试：自然 1、自然 20、连续攻击击杀等边界序列两路径一致", () => {
  const edgeSeeds = [1, 7, 13, 25, 42, 99, 123, 256, 512, 1000, 2024];
  for (const seed of edgeSeeds) {
    runDifferential(seed, 30);
  }
});

test("差分测试：初始状态两路径完全一致", () => {
  const pair = initPair(98765);
  assert.deepEqual(snapshot(pair.ui.state), snapshot(pair.oracle.state));
  assert.equal(pair.oracle.random.calls(), 0);
  assert.equal(pair.ui.random.calls(), 0);
});

test("变形检查：无效操作执行前后随机数调用次数保持不变", () => {
  for (let seed = 1; seed <= 80; seed += 1) {
    const pair = initPair(seed * 131 + 17);

    const walk = (state, rng, steps) => {
      let current = state;
      for (let index = 0; index < steps; index += 1) {
        const op = legalOp(current, rng);
        if (op.kind === "move") current = applyUiOp(current, { kind: "prepare-move" });
        current = applyUiOp(current, op);
      }
      return current;
    };

    const rng = mulberry32(seed);
    pair.oracle.state = walk(pair.oracle.state, mulberry32(seed + 5000), 5);
    pair.ui.state = walk(pair.ui.state, mulberry32(seed + 5000), 5);

    for (let round = 0; round < 6; round += 1) {
      const oracleBefore = pair.oracle.random.calls();
      const uiBefore = pair.ui.random.calls();

      const invalid = invalidOp(pair.ui.state, rng);
      pair.oracle.state = applyOracleOp(pair.oracle.state, invalid);
      pair.ui.state = applyUiOp(pair.ui.state, invalid);

      assert.equal(
        pair.oracle.random.calls(),
        oracleBefore,
        `seed=${seed}：引擎无效操作 ${invalid.kind} 消耗了随机数`
      );
      assert.equal(
        pair.ui.random.calls(),
        uiBefore,
        `seed=${seed}：交互层无效操作 ${invalid.kind} 消耗了随机数`
      );

      assert.deepEqual(
        snapshot(pair.ui.state),
        snapshot(pair.oracle.state),
        `seed=${seed} round=${round}：无效操作后两路径状态分叉`
      );

      const follow = legalOp(pair.ui.state, rng);
      if (follow.kind === "move") {
        pair.oracle.state = applyOracleOp(pair.oracle.state, { kind: "prepare-move" });
        pair.ui.state = applyUiOp(pair.ui.state, { kind: "prepare-move" });
      }
      pair.oracle.state = applyOracleOp(pair.oracle.state, follow);
      pair.ui.state = applyUiOp(pair.ui.state, follow);

      assert.equal(
        pair.oracle.random.calls(),
        pair.ui.random.calls(),
        `seed=${seed}：后续合法操作 ${follow.kind} 后随机数消耗不一致`
      );
      assert.deepEqual(
        snapshot(pair.ui.state),
        snapshot(pair.oracle.state),
        `seed=${seed}：后续合法操作 ${follow.kind} 后状态分叉`
      );
    }
  }
});

test("变形检查：在合法操作前插入任意无效操作，合法操作的状态与随机消耗与不插入时相同", () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const ops = generateSequence(seed + 3000, 14);
    const baseline = initPair(seed + 3000);
    const mutated = initPair(seed + 3000);

    for (let index = 0; index < ops.length; index += 1) {
      if (index > 0) {
        const noise = silentInvalidOp(mutated.ui.state, mulberry32(seed * 31 + index));
        mutated.oracle.state = applyOracleOp(mutated.oracle.state, noise);
        mutated.ui.state = applyUiOp(mutated.ui.state, noise);
      }
      const op = ops[index];
      baseline.oracle.state = applyOracleOp(baseline.oracle.state, op);
      baseline.ui.state = applyUiOp(baseline.ui.state, op);
      mutated.oracle.state = applyOracleOp(mutated.oracle.state, op);
      mutated.ui.state = applyUiOp(mutated.ui.state, op);

      assert.deepEqual(
        snapshot(mutated.ui.state),
        snapshot(baseline.ui.state),
        `seed=${seed} step=${index} op=${op.kind}：交互层受无效操作影响`
      );
      assert.deepEqual(
        snapshot(mutated.oracle.state),
        snapshot(baseline.oracle.state),
        `seed=${seed} step=${index} op=${op.kind}：引擎受无效操作影响`
      );
      assert.equal(baseline.oracle.random.calls(), baseline.ui.random.calls());
      assert.equal(mutated.oracle.random.calls(), mutated.ui.random.calls());
    }
  }
});
