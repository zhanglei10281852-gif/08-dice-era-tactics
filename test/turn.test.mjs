import test from "node:test";
import assert from "node:assert/strict";
import { beginTurn, spend, endTurn } from "../src/engine/turn.mjs";

// --- resource layout ------------------------------------------------------

test("beginTurn grants the standard action economy", () => {
  assert.deepEqual(beginTurn("hero"), {
    actorId: "hero",
    action: 1,
    bonusAction: 1,
    movement: 6,
    ended: false,
  });
});

// --- spending -------------------------------------------------------------

test("spend deducts the requested amount and is immutable", () => {
  const turn = beginTurn("hero");
  const next = spend(turn, "action");
  assert.equal(turn.action, 1, "original turn unchanged");
  assert.equal(next.action, 0);
  const moved = spend(turn, "movement", 4);
  assert.equal(moved.movement, 2);
  assert.equal(turn.movement, 6, "original turn unchanged");
});

test("spend throws when a resource is insufficient", () => {
  const turn = beginTurn("hero");
  assert.throws(() => spend(spend(turn, "action"), "action"), /cannot spend action/);
  assert.throws(() => spend(turn, "movement", 7), /cannot spend movement/);
});

test("spend refuses to act on an ended turn", () => {
  const ended = endTurn(beginTurn("hero"));
  assert.throws(() => spend(ended, "action"), /cannot spend/);
  assert.throws(() => spend(ended, "movement", 1), /cannot spend/);
});

test("spend rejects unknown/non-resource keys instead of corrupting the turn", () => {
  const turn = beginTurn("hero");
  // These keys are not spendable resources; spending them must throw, never
  // silently mutate identity/control fields into NaN/null.
  for (const key of ["actorId", "ended", "nope", "toString"]) {
    assert.throws(() => spend(turn, key), /cannot spend/, `spending "${key}" must throw`);
  }
});

// --- endTurn --------------------------------------------------------------

test("endTurn marks the turn ended immutably", () => {
  const turn = beginTurn("hero");
  const ended = endTurn(turn);
  assert.equal(turn.ended, false);
  assert.equal(ended.ended, true);
  assert.equal(ended.actorId, "hero");
});

// --- invariants across a single turn -------------------------------------

test("resources never go negative regardless of spend order (exhaustive small space)", () => {
  // Explore every sequence of up to 4 spends drawn from a small action set,
  // asserting the core invariant: no resource is ever negative, and once the
  // turn is ended nothing more can be spent.
  const actions = [
    ["action", 1],
    ["bonusAction", 1],
    ["movement", 1],
    ["movement", 3],
  ];
  const walk = (turn, depth) => {
    assert.ok(turn.action >= 0 && turn.bonusAction >= 0 && turn.movement >= 0, "no negative resources");
    if (depth === 0) return;
    for (const [resource, amount] of actions) {
      let next;
      try {
        next = spend(turn, resource, amount);
      } catch {
        continue; // insufficient resource is a valid outcome, not a violation
      }
      // A successful spend must strictly reduce exactly one resource.
      assert.equal(next[resource], turn[resource] - amount);
      walk(next, depth - 1);
    }
  };
  walk(beginTurn("hero"), 4);
});

test("an ended turn stays inert through a full attempted action sequence", () => {
  let turn = endTurn(beginTurn("hero"));
  for (const [resource, amount] of [["action", 1], ["bonusAction", 1], ["movement", 2]]) {
    assert.throws(() => spend(turn, resource, amount), /cannot spend/);
  }
  // The turn object is unchanged after all rejected attempts.
  assert.deepEqual(turn, { actorId: "hero", action: 1, bonusAction: 1, movement: 6, ended: true });
});
