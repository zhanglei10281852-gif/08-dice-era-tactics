import test from "node:test";
import assert from "node:assert/strict";
import { beginTurn, spend, endTurn } from "../src/engine/turn.mjs";

test("beginTurn initializes all resources correctly", () => {
  const turn = beginTurn("hero");
  assert.equal(turn.actorId, "hero");
  assert.equal(turn.action, 1);
  assert.equal(turn.bonusAction, 1);
  assert.equal(turn.movement, 6);
  assert.equal(turn.ended, false);
});

test("spend action consumes one action resource", () => {
  const turn = beginTurn("hero");
  const next = spend(turn, "action");
  assert.equal(next.action, 0);
  assert.equal(turn.action, 1, "original unchanged");
});

test("spend action twice throws on second attempt", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "action");
  assert.throws(() => spend(turn, "action"), /cannot spend action/);
});

test("spend bonusAction consumes one bonus action", () => {
  const turn = beginTurn("hero");
  const next = spend(turn, "bonusAction");
  assert.equal(next.bonusAction, 0);
  assert.equal(turn.bonusAction, 1);
});

test("spend bonusAction twice throws", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "bonusAction");
  assert.throws(() => spend(turn, "bonusAction"));
});

test("spend movement deducts specified amount", () => {
  const turn = beginTurn("hero");
  const next = spend(turn, "movement", 3);
  assert.equal(next.movement, 3);
});

test("spend movement can be done in multiple increments", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "movement", 2);
  turn = spend(turn, "movement", 3);
  assert.equal(turn.movement, 1);
});

test("spend movement exact amount is allowed", () => {
  const turn = beginTurn("hero");
  const next = spend(turn, "movement", 6);
  assert.equal(next.movement, 0);
});

test("spend movement beyond available throws", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "movement", 7));
  const partially = spend(turn, "movement", 4);
  assert.throws(() => spend(partially, "movement", 3));
});

test("spend is immutable and returns a new object", () => {
  const turn = beginTurn("hero");
  const next = spend(turn, "action");
  assert.notStrictEqual(turn, next);
  assert.equal(turn.action, 1);
  assert.equal(next.action, 0);
});

test("endTurn sets ended flag and prevents further spending", () => {
  const turn = beginTurn("hero");
  const ended = endTurn(turn);
  assert.equal(ended.ended, true);
  assert.equal(turn.ended, false, "original unchanged");
  assert.throws(() => spend(ended, "action"));
  assert.throws(() => spend(ended, "bonusAction"));
  assert.throws(() => spend(ended, "movement", 1));
});

test("endTurn is idempotent", () => {
  const turn = beginTurn("hero");
  const once = endTurn(turn);
  const twice = endTurn(once);
  assert.equal(twice.ended, true);
});

test("spend rejects invalid resource names", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "ended"), /cannot spend ended/);
  assert.throws(() => spend(turn, "actorId"), /cannot spend actorId/);
  assert.throws(() => spend(turn, "health"), /cannot spend health/);
  assert.throws(() => spend(turn, "mana"), /cannot spend mana/);
  assert.throws(() => spend(turn, ""), /cannot spend/);
  assert.throws(() => spend(turn, "ACTION"), /cannot spend ACTION/);
});

test("spend rejects zero amount", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "action", 0));
  assert.throws(() => spend(turn, "movement", 0));
});

test("spend rejects negative amounts (must not add resources)", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "action", -1));
  assert.throws(() => spend(turn, "movement", -3));
});

test("spend does not corrupt state when invalid resource is attempted", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "ended", 1));
  assert.equal(turn.action, 1);
  assert.equal(turn.bonusAction, 1);
  assert.equal(turn.movement, 6);
  assert.equal(turn.ended, false);
});

test("spend does not corrupt state when invalid amount is attempted", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(turn, "movement", -1));
  assert.equal(turn.movement, 6);
  assert.throws(() => spend(turn, "action", 0));
  assert.equal(turn.action, 1);
});

test("invariant: resources never go negative during a turn", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "action");
  turn = spend(turn, "bonusAction");
  turn = spend(turn, "movement", 2);
  turn = spend(turn, "movement", 4);
  assert.ok(turn.action >= 0);
  assert.ok(turn.bonusAction >= 0);
  assert.ok(turn.movement >= 0);
  assert.equal(turn.ended, false);
});

test("invariant: after ending turn, cannot act until new turn begins", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "action");
  turn = endTurn(turn);
  assert.throws(() => spend(turn, "bonusAction"));
  assert.throws(() => spend(turn, "movement", 1));
});

test("multi-turn: resources fully reset after endTurn then beginTurn", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "action");
  turn = spend(turn, "bonusAction");
  turn = spend(turn, "movement", 6);
  turn = endTurn(turn);
  turn = beginTurn("hero");
  assert.equal(turn.action, 1);
  assert.equal(turn.bonusAction, 1);
  assert.equal(turn.movement, 6);
  assert.equal(turn.ended, false);
});

test("multi-turn: execute 10 consecutive rounds with full resource lifecycle", () => {
  for (let round = 0; round < 10; round++) {
    let turn = beginTurn("hero");
    assert.equal(turn.action, 1, `round ${round}: action`);
    assert.equal(turn.bonusAction, 1, `round ${round}: bonusAction`);
    assert.equal(turn.movement, 6, `round ${round}: movement`);
    assert.equal(turn.ended, false, `round ${round}: not ended`);

    turn = spend(turn, "action");
    turn = spend(turn, "bonusAction");
    turn = spend(turn, "movement", 6);

    assert.equal(turn.action, 0);
    assert.equal(turn.bonusAction, 0);
    assert.equal(turn.movement, 0);
    assert.throws(() => spend(turn, "action"));
    assert.throws(() => spend(turn, "bonusAction"));
    assert.throws(() => spend(turn, "movement", 1));

    turn = endTurn(turn);
    assert.equal(turn.ended, true);
    assert.throws(() => spend(turn, "action"));
  }
});

test("multi-turn: partial resource use across 20 rounds preserves invariants", () => {
  for (let round = 0; round < 20; round++) {
    let turn = beginTurn("hero");
    const useAction = round % 2 === 0;
    const useBonus = round % 3 === 0;
    const moveAmount = (round % 3) + 1;

    if (useAction) turn = spend(turn, "action");
    if (useBonus) turn = spend(turn, "bonusAction");
    turn = spend(turn, "movement", moveAmount);

    assert.ok(turn.action === 0 || turn.action === 1, `action invalid at round ${round}`);
    assert.ok(turn.bonusAction === 0 || turn.bonusAction === 1);
    assert.ok(turn.movement >= 0 && turn.movement <= 6);
    assert.equal(turn.ended, false);

    turn = endTurn(turn);
    assert.equal(turn.ended, true);
    assert.throws(() => spend(turn, "action"));
  }
});

test("multi-turn: action and bonusAction are independent resources", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "action");
  assert.equal(turn.action, 0);
  assert.equal(turn.bonusAction, 1, "bonus action unaffected by spending action");
  turn = spend(turn, "bonusAction");
  assert.equal(turn.bonusAction, 0);
});

test("multi-turn: movement can be split arbitrarily within 6 total", () => {
  for (let a = 0; a <= 6; a++) {
    for (let b = 0; b <= 6 - a; b++) {
      let turn = beginTurn("hero");
      if (a > 0) turn = spend(turn, "movement", a);
      if (b > 0) turn = spend(turn, "movement", b);
      assert.equal(turn.movement, 6 - a - b, `a=${a} b=${b}`);
    }
  }
});

test("invariant: ended turn cannot be re-ended to gain resources", () => {
  let turn = beginTurn("hero");
  turn = spend(turn, "action");
  turn = endTurn(turn);
  const again = endTurn(turn);
  assert.equal(again.action, 0);
  assert.equal(again.ended, true);
});
