import test from "node:test";
import assert from "node:assert/strict";
import { beginTurn, endTurn, spend } from "../src/engine/turn.mjs";

const INITIAL = { action: 1, bonusAction: 1, movement: 6 };

test("beginTurn 给出完整的回合资源", () => {
  const turn = beginTurn("hero");
  assert.equal(turn.actorId, "hero");
  assert.deepEqual({ action: turn.action, bonusAction: turn.bonusAction, movement: turn.movement }, INITIAL);
  assert.equal(turn.ended, false);
});

test("spend 扣减资源且不可变，超支抛错", () => {
  const turn = beginTurn("hero");
  const next = spend(turn, "movement", 4);
  assert.equal(next.movement, 2);
  assert.equal(turn.movement, 6, "spend 不应修改原回合");
  assert.throws(() => spend(next, "movement", 3));
  assert.throws(() => spend(turn, "action", 2));
});

test("spend 拒绝非正数量（负数消耗等于凭空增加资源）", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "movement", -2), "负数消耗会把移动力从 6 变成 8");
  assert.throws(() => spend(turn, "movement", 0));
  assert.throws(() => spend(turn, "action", Number.NaN));
});

test("spend 拒绝非数值字段与未知资源", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "actorId"), "actorId 是字符串，扣减后变成 NaN");
  assert.throws(() => spend(turn, "ended"), "ended 是布尔值，不是可消耗资源");
  assert.throws(() => spend(turn, "missing"));
  assert.throws(() => spend(turn, "constructor"), "原型链上的属性也不是资源");
  const after = spend(turn, "action");
  assert.equal(after.actorId, "hero", "扣减资源不应破坏标识字段");
});

test("回合结束后不能继续行动", () => {
  const turn = endTurn(beginTurn("hero"));
  assert.equal(turn.ended, true);
  assert.throws(() => spend(turn, "action"));
  assert.throws(() => spend(turn, "movement", 1));
  assert.throws(() => spend(turn, "bonusAction"));
});

test("穷举小操作空间：任何操作序列都不会破坏资源不变量", () => {
  const ops = [
    (t) => spend(t, "action"),
    (t) => spend(t, "bonusAction"),
    (t) => spend(t, "movement", 1),
    (t) => spend(t, "movement", 3),
    (t) => endTurn(t),
  ];
  let states = [beginTurn("hero")];
  for (let depth = 0; depth < 5; depth++) {
    const nextStates = [];
    for (const state of states) {
      for (const op of ops) {
        let result;
        try {
          result = op(state);
        } catch {
          continue; // 抛错是合法拒绝，状态保持不变
        }
        assert.ok(result.action >= 0 && result.action <= INITIAL.action);
        assert.ok(result.bonusAction >= 0 && result.bonusAction <= INITIAL.bonusAction);
        assert.ok(result.movement >= 0 && result.movement <= INITIAL.movement);
        if (state.ended) assert.equal(result.ended, true, "结束后不可逆");
        nextStates.push(result);
      }
    }
    states = nextStates;
    assert.ok(states.length > 0);
  }
});

test("连续多个回合：每回合独立开始，资源不变量始终成立", () => {
  for (let round = 0; round < 20; round++) {
    let turn = beginTurn("hero");
    turn = spend(turn, "action");
    turn = spend(turn, "bonusAction");
    turn = spend(turn, "movement", 6);
    assert.equal(turn.action + turn.bonusAction + turn.movement, 0);
    assert.throws(() => spend(turn, "action"), "资源耗尽后必须抛错");
    turn = endTurn(turn);
    assert.throws(() => spend(turn, "movement", 1));
    const fresh = beginTurn("hero");
    assert.equal(fresh.action, INITIAL.action, "新回合必须重置资源，与上一回合无关");
  }
});
