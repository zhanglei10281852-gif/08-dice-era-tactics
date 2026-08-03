import test from "node:test";
import assert from "node:assert/strict";
import { beginTurn, spend, endTurn } from "../src/engine/turn.mjs";
import { mulberry32 } from "./helpers/random.mjs";

const turnResources = ["action", "bonusAction", "movement"];

test("beginTurn 初始化为 1 行动、1 附赠动作、6 移动且未结束", () => {
  const turn = beginTurn("hero");
  assert.deepEqual(turn, {
    actorId: "hero",
    action: 1,
    bonusAction: 1,
    movement: 6,
    ended: false,
  });
});

test("spend 消耗行动与附赠动作后归零，且不修改原状态", () => {
  const initial = beginTurn("hero");
  const afterAction = spend(initial, "action");
  const afterBonus = spend(afterAction, "bonusAction");
  assert.equal(initial.action, 1);
  assert.equal(initial.bonusAction, 1);
  assert.equal(afterAction.action, 0);
  assert.equal(afterBonus.action, 0);
  assert.equal(afterBonus.bonusAction, 0);
  assert.equal(afterBonus.movement, 6);
});

test("spend 支持按距离消耗移动力，可分多次消耗直至为 0", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "movement", 2);
  assert.equal(turn.movement, 4);
  turn = spend(turn, "movement", 3);
  assert.equal(turn.movement, 1);
  turn = spend(turn, "movement", 1);
  assert.equal(turn.movement, 0);
});

test("spend 资源不足时抛出且不产生新状态", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "action", 2), /cannot spend action/);
  const afterAttack = spend(turn, "action");
  assert.throws(() => spend(afterAttack, "action"), /cannot spend action/);
  assert.throws(() => spend(turn, "movement", 7), /cannot spend movement/);
});

test("spend 只接受已知的可消耗资源，避免损坏 actorId 或 ended", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "actorId"), /cannot spend actorId/);
  assert.throws(() => spend(turn, "ended"), /cannot spend ended/);
  assert.throws(() => spend(turn, "unknown"), /cannot spend unknown/);
  assert.equal(turn.actorId, "hero");
});

test("spend 拒绝非正整数的消耗量", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "movement", 0), /cannot spend/);
  assert.throws(() => spend(turn, "movement", -2), /cannot spend/);
  assert.throws(() => spend(turn, "movement", 1.5), /cannot spend/);
});

test("endTurn 将回合标记为结束，结束后任何资源消耗都被拒绝", () => {
  const initial = beginTurn("hero");
  const ended = endTurn(initial);
  assert.equal(ended.ended, true);
  assert.equal(initial.ended, false);
  for (const resource of turnResources) {
    assert.throws(() => spend(ended, resource), /cannot spend/);
  }
});

test("穷举测试：所有可消耗资源在任何剩余量下都保持非负整数且不可超支", () => {
  for (const resource of turnResources) {
    const initial = resource === "movement" ? 6 : 1;
    for (let remaining = 0; remaining <= initial; remaining += 1) {
      const turn = { ...beginTurn("hero"), [resource]: remaining };
      if (remaining > 0) {
        const next = spend(turn, resource, 1);
        assert.equal(next[resource], remaining - 1);
      } else {
        assert.throws(() => spend(turn, resource, 1));
      }
      assert.ok(Number.isInteger(turn[resource]));
      assert.ok(turn[resource] >= 0);
    }
  }
});

test("属性测试：多回合随机操作序列始终满足回合不变量", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const random = mulberry32(seed);
    let turn = beginTurn("hero");
    for (let step = 0; step < 40; step += 1) {
      const choice = Math.floor(random() * 5);
      if (choice === 0) {
        turn = endTurn(turn);
      } else if (choice === 1) {
        turn = beginTurn("hero");
      } else {
        const resource = turnResources[Math.floor(random() * turnResources.length)];
        const amount = 1 + Math.floor(random() * 4);
        try {
          turn = spend(turn, resource, amount);
        } catch {
          // expected when insufficient or ended
        }
      }
      assert.ok(turn.action >= 0 && turn.action <= 1);
      assert.ok(turn.bonusAction >= 0 && turn.bonusAction <= 1);
      assert.ok(turn.movement >= 0 && turn.movement <= 6);
      assert.equal(typeof turn.ended, "boolean");
      if (turn.ended) {
        for (const resource of turnResources) {
          assert.throws(() => spend(turn, resource, 1));
        }
      }
    }
  }
});

test("变形测试：资源消耗顺序不影响最终剩余量；开始新回合会重置所有资源", () => {
  let first = beginTurn("hero");
  first = spend(first, "action");
  first = spend(first, "bonusAction");
  first = spend(first, "movement", 3);
  first = spend(first, "movement", 2);

  let second = beginTurn("hero");
  second = spend(second, "movement", 5);
  second = spend(second, "bonusAction");
  second = spend(second, "action");

  assert.equal(first.action, second.action);
  assert.equal(first.bonusAction, second.bonusAction);
  assert.equal(first.movement, second.movement);

  const reset = beginTurn("hero");
  assert.equal(reset.action, 1);
  assert.equal(reset.bonusAction, 1);
  assert.equal(reset.movement, 6);
  assert.equal(reset.ended, false);
});
