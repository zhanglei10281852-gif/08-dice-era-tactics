import test from "node:test";
import assert from "node:assert/strict";
import {
  createEncounterState,
  finishRound,
  getSelected,
  move,
  selectTarget,
  setMode,
  strike,
  useItem,
} from "../src/engine/encounter.mjs";
import { mulberry32 } from "./helpers/random.mjs";

const BOARD_WIDTH = 8;
const BOARD_HEIGHT = 6;

function project(state) {
  return {
    hero: {
      x: state.hero.x,
      y: state.hero.y,
      hp: state.hero.hp,
      highGround: state.hero.highGround,
    },
    foes: state.foes.map((foe) => ({ id: foe.id, hp: foe.hp, x: foe.x, y: foe.y })),
    selectedId: state.selectedId,
    turn: { ...state.turn },
    round: state.round,
    mode: state.mode,
    last: { ...state.last },
  };
}

function assertInvariants(state, label) {
  assert.ok(state.hero.hp >= 0, `${label}：英雄生命不能为负`);
  assert.ok(state.hero.hp <= state.hero.maxHp, `${label}：英雄生命不能超过上限`);
  assert.ok(state.hero.x >= 0 && state.hero.x < BOARD_WIDTH, `${label}：英雄 x 越界`);
  assert.ok(state.hero.y >= 0 && state.hero.y < BOARD_HEIGHT, `${label}：英雄 y 越界`);

  for (const foe of state.foes) {
    assert.ok(foe.hp >= 0, `${label}：${foe.id} 生命不能为负`);
    assert.ok(foe.hp <= foe.maxHp, `${label}：${foe.id} 生命不能超过上限`);
  }

  const { action, bonusAction, movement, ended } = state.turn;
  assert.ok(Number.isInteger(action) && action >= 0 && action <= 1, `${label}：行动值越界`);
  assert.ok(Number.isInteger(bonusAction) && bonusAction >= 0 && bonusAction <= 1, `${label}：附赠动作值越界`);
  assert.ok(Number.isInteger(movement) && movement >= 0 && movement <= 6, `${label}：移动力越界`);
  assert.equal(ended, false, `${label}：玩家回合不应保持 ended 状态`);

  assert.ok(state.round >= 1, `${label}：回合计数非法`);
  assert.ok(["target", "move"].includes(state.mode), `${label}：模式非法`);
  assert.ok(Array.isArray(state.log) && state.log.length <= 8, `${label}：日志长度越界`);

  const selected = getSelected(state);
  if (selected) assert.ok(selected.hp > 0, `${label}：getSelected 返回的目标必须存活`);
}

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

  if (kind === "strike") return { kind: "strike", apply: strike };
  if (kind === "item") return { kind: "item", apply: useItem };
  if (kind === "finish") return { kind: "finish", apply: finishRound };
  if (kind === "select") {
    const alive = state.foes.filter((foe) => foe.hp > 0);
    const target = alive.length ? choose(rng, alive) : state.foes[0];
    return { kind: "select", foeId: target.id, apply: (current) => selectTarget(current, target.id) };
  }
  const cell = randomCell(rng);
  return {
    kind: "move",
    cell,
    apply: (current) => move(setMode(current, "move"), cell),
  };
}

function invalidOp(state, rng) {
  const choices = ["select", "move"];
  if (state.turn.action <= 0) choices.push("strike");
  if (state.turn.bonusAction <= 0) choices.push("item");
  const kind = choose(rng, choices);

  if (kind === "strike") return { kind: "invalid-strike", apply: strike };
  if (kind === "item") return { kind: "invalid-item", apply: useItem };
  if (kind === "select") {
    const dead = state.foes.find((foe) => foe.hp <= 0);
    const foeId = dead ? dead.id : "nobody";
    return { kind: "invalid-select", apply: (current) => selectTarget(current, foeId) };
  }
  return {
    kind: "invalid-move",
    apply: (current) => move(current, { x: 0, y: 0, blocked: true, highGround: false }),
  };
}

function generateSequence(seed, length) {
  const rng = mulberry32(seed);
  const ops = [];
  let state = createEncounterState(mulberry32(seed * 7919 + 13));
  for (let index = 0; index < length; index += 1) {
    const op = legalOp(state, rng);
    ops.push(op);
    state = op.apply(state);
  }
  return { ops, seed };
}

function replay(ops, seed) {
  let state = createEncounterState(mulberry32(seed * 7919 + 13));
  const trace = [];
  for (const op of ops) {
    const before = project(state);
    state = op.apply(state);
    assertInvariants(state, `操作 ${op.kind}`);
    trace.push({ kind: op.kind, before, after: project(state), logHead: state.log[0] });
  }
  return { state, trace };
}

test("状态机：自动生成的合法操作序列每一步都满足边界不变量", () => {
  for (let seed = 1; seed <= 80; seed += 1) {
    const { ops } = generateSequence(seed, 24);
    let state = createEncounterState(mulberry32(seed * 7919 + 13));
    assertInvariants(state, `seed=${seed} 初始状态`);
    for (const op of ops) {
      state = op.apply(state);
      assertInvariants(state, `seed=${seed} op=${op.kind}`);
    }
  }
});

test("状态机：同一随机序列重复执行得到完全一致的角色状态与战斗日志", () => {
  for (let seed = 1; seed <= 80; seed += 1) {
    const { ops } = generateSequence(seed, 24);
    const first = replay(ops, seed);
    const second = replay(ops, seed);

    assert.deepEqual(project(first.state), project(second.state), `seed=${seed}：最终状态不一致`);
    assert.deepEqual(first.state.log, second.state.log, `seed=${seed}：战斗日志不一致`);
    assert.deepEqual(first.state.last, second.state.last, `seed=${seed}：最近攻击结果不一致`);

    for (let index = 0; index < first.trace.length; index += 1) {
      assert.deepEqual(first.trace[index].after, second.trace[index].after, `seed=${seed} step=${index}：中间状态不一致`);
      assert.equal(first.trace[index].logHead, second.trace[index].logHead, `seed=${seed} step=${index}：日志头条不一致`);
    }
  }
});

test("状态机：重复执行的中间轨迹完全一致", () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const { ops } = generateSequence(seed, 18);
    const first = replay(ops, seed);
    const second = replay(ops, seed);
    for (let index = 0; index < first.trace.length; index += 1) {
      assert.deepEqual(first.trace[index].after, second.trace[index].after, `seed=${seed} step=${index}：中间状态不一致`);
      assert.equal(first.trace[index].logHead, second.trace[index].logHead, `seed=${seed} step=${index}：日志头条不一致`);
    }
  }
});

test("变形测试：在合法序列中插入无效操作不会改变后续合法操作的角色与资源结果", () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const rng = mulberry32(seed);
    const { ops } = generateSequence(seed + 1000, 12);

    let baseline = createEncounterState(mulberry32((seed + 1000) * 7919 + 13));
    let mutated = createEncounterState(mulberry32((seed + 1000) * 7919 + 13));

    for (let index = 0; index < ops.length; index += 1) {
      if (index > 0 && rng() < 0.6) {
        const before = project(mutated);
        const noise = invalidOp(mutated, rng);
        mutated = noise.apply(mutated);
        assertInvariants(mutated, `seed=${seed} 无效操作 ${noise.kind}`);
        assert.deepEqual(
          project(mutated),
          before,
          `seed=${seed}：无效操作 ${noise.kind} 修改了真实状态`
        );
      }

      const op = ops[index];
      baseline = op.apply(baseline);
      mutated = op.apply(mutated);
      assertInvariants(baseline, `seed=${seed} baseline ${op.kind}`);
      assertInvariants(mutated, `seed=${seed} mutated ${op.kind}`);

      assert.deepEqual(
        project(mutated),
        project(baseline),
        `seed=${seed} step=${index} op=${op.kind}：无效操作影响了后续合法结果`
      );
      assert.equal(mutated.log[0], baseline.log[0], `seed=${seed} step=${index}：合法操作日志头条被无效操作改变`);
    }
  }
});

test("变形测试：插入无效操作不会消耗随机数来源", () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const rng = mulberry32(seed);
    let clean = createEncounterState(mulberry32(seed * 31 + 7));
    let noisy = createEncounterState(mulberry32(seed * 31 + 7));

    noisy = invalidOp(noisy, rng).apply(noisy);
    noisy = invalidOp(noisy, rng).apply(noisy);

    clean = strike(clean);
    noisy = strike(noisy);
    assert.deepEqual(project(clean), project(noisy), `seed=${seed}：无效操作改变了攻击结果`);
    assert.equal(clean.log[0], noisy.log[0], `seed=${seed}：攻击日志被无效操作改变`);

    clean = finishRound(clean);
    noisy = finishRound(noisy);
    assert.deepEqual(project(clean), project(noisy), `seed=${seed}：无效操作改变了结束回合结果`);
  }
});

test("状态机：结束回合始终重置行动、附赠动作和移动力，且不保留 ended 标记", () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    let state = createEncounterState(mulberry32(seed));
    state = strike(state);
    if (state.turn.bonusAction) state = useItem(state);
    state = setMode(state, "move");
    state = move(state, { x: state.hero.x + 1, y: state.hero.y, blocked: false, highGround: false });

    const previousRound = state.round;
    const reset = finishRound(state);
    assert.equal(reset.round, previousRound + 1);
    assert.equal(reset.turn.action, 1);
    assert.equal(reset.turn.bonusAction, 1);
    assert.equal(reset.turn.movement, 6);
    assert.equal(reset.turn.ended, false);
    assertInvariants(reset, `seed=${seed} 重置后`);
  }
});
