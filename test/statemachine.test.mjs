import test from "node:test";
import assert from "node:assert/strict";
import { createInitialBattle } from "../src/interactions.mjs";
import { mulberry32 } from "./helpers.mjs";
import { applyOp, assertInvariants, gameState, generateOps, invalidOpFor, meaningfulLog, runSequence } from "./harness.mjs";

test("状态机：随机操作序列的每一步都不越过规则边界", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const ops = generateOps(mulberry32(seed * 7919), 8);
    const trajectory = runSequence(ops, seed);
    for (const state of trajectory) assertInvariants(state);
  }
});

test("确定性：同一随机序列重复执行，角色状态与战斗日志完全一致", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const ops = generateOps(mulberry32(seed * 104729), 8);
    const first = runSequence(ops, seed);
    const second = runSequence(ops, seed);
    assert.equal(first.length, second.length);
    for (let step = 0; step < first.length; step++) {
      assert.deepEqual(second[step], first[step], `seed=${seed} 第 ${step} 步出现分歧`);
    }
  }
});

test("变形：向序列插入无效操作，不改变后续合法操作的结果", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const ops = generateOps(mulberry32(seed * 31), 6);
    const base = runSequence(ops, seed);

    // 在 base 轨迹已知的状态处插入必然无效的操作。
    const insertRng = mulberry32(seed * 17);
    const insertAfter = new Map(); // 基线下标 -> 插入的无效操作
    for (let k = 0; k < 2; k++) {
      const at = Math.floor(insertRng() * (ops.length + 1));
      insertAfter.set(at, invalidOpFor(base[at], insertRng));
    }
    const derived = [];
    for (let k = 0; k <= ops.length; k++) {
      if (insertAfter.has(k)) derived.push(insertAfter.get(k));
      if (k < ops.length) derived.push(ops[k]);
    }

    // 重放派生序列：每个无效操作之后游戏状态必须原地不动，每个合法操作之后必须追上 base 轨迹。
    const rng = mulberry32(seed);
    let state = createInitialBattle();
    let baseIndex = 0;
    assert.deepEqual(gameState(state), gameState(base[0]));
    for (const op of derived) {
      const before = state;
      state = applyOp(state, op, rng);
      assertInvariants(state);
      const isInserted = insertAfter.has(baseIndex) && op === insertAfter.get(baseIndex);
      if (isInserted) {
        assert.deepEqual(gameState(state), gameState(before), `seed=${seed}: 无效操作 ${op.type} 改变了游戏状态`);
      } else {
        baseIndex++;
        assert.deepEqual(gameState(state), gameState(base[baseIndex]), `seed=${seed}: 第 ${baseIndex} 个合法操作结果偏离基线`);
      }
    }

    // 终态一致；剔除拒绝文案后，派生日志必须是基线日志保持顺序的前缀
    // （日志按最新在前保留 8 条，插入的拒绝文案只会把最旧条目挤出窗口，不会改动或丢失较新条目）。
    assert.deepEqual(gameState(state), gameState(base[base.length - 1]));
    const baseLog = meaningfulLog(base[base.length - 1].log);
    const derivedLog = meaningfulLog(state.log);
    assert.deepEqual(derivedLog, baseLog.slice(0, derivedLog.length));
  }
});
