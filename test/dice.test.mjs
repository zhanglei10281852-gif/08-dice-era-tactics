import test from "node:test";
import assert from "node:assert/strict";
import { parseDice, roll, rollD20 } from "../src/engine/dice.mjs";
import { mulberry32, sequence, dieFaces, faceValue } from "./helpers/random.mjs";

// --- parseDice boundaries -------------------------------------------------

test("parseDice accepts valid notation and normalises case/whitespace", () => {
  assert.deepEqual(parseDice("2d6+3"), { count: 2, sides: 6, modifier: 3 });
  assert.deepEqual(parseDice("  1D20  "), { count: 1, sides: 20, modifier: 0 });
  assert.deepEqual(parseDice("3d8-2"), { count: 3, sides: 8, modifier: -2 });
});

test("parseDice accepts the extreme in-range boundaries", () => {
  assert.deepEqual(parseDice("1d2"), { count: 1, sides: 2, modifier: 0 });
  assert.deepEqual(parseDice("100d2"), { count: 100, sides: 2, modifier: 0 });
});

test("parseDice rejects out-of-range counts and sides", () => {
  assert.throws(() => parseDice("0d6"), /范围/);
  assert.throws(() => parseDice("101d6"), /范围/);
  assert.throws(() => parseDice("1d1"), /范围/);
});

test("parseDice rejects malformed notation", () => {
  for (const bad of ["", "d6", "2x6", "2d", "2d6+", "-1d6", "2 d 6", "2d6+3+1", "abc", "2d6.5"]) {
    assert.throws(() => parseDice(bad), /无效|范围/, `expected "${bad}" to be rejected`);
  }
});

// --- roll with injected randomness ---------------------------------------

test("roll consumes the injected random source deterministically", () => {
  const result = roll("2D6+3", dieFaces([[1, 6], [1, 6]]));
  assert.deepEqual(result, { rolls: [1, 1], modifier: 3, total: 5 });
  const high = roll("2D6+3", dieFaces([[6, 6], [4, 6]]));
  assert.deepEqual(high, { rolls: [6, 4], modifier: 3, total: 13 });
});

test("roll draws exactly `count` values in order", () => {
  const seq = sequence([faceValue(2, 6), faceValue(5, 6), faceValue(3, 6)]);
  const result = roll("3D6", seq);
  assert.deepEqual(result.rolls, [2, 5, 3]);
  // Sequence must be fully drained (no extra or missing draws).
  assert.throws(() => seq(), /exhausted/);
});

test("roll property: totals stay within notation bounds for many seeds", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const rng = mulberry32(seed);
    const { rolls, total } = roll("4D6+2", rng);
    assert.equal(rolls.length, 4);
    for (const value of rolls) {
      assert.ok(value >= 1 && value <= 6, `die ${value} out of range`);
    }
    assert.ok(total >= 4 + 2 && total <= 24 + 2, `total ${total} out of range`);
    assert.equal(total, rolls.reduce((sum, v) => sum + v, 2));
  }
});

// --- rollD20 advantage / disadvantage ------------------------------------

test("rollD20 normal draws a single d20", () => {
  const seq = sequence([faceValue(14, 20)]);
  const result = rollD20("normal", seq);
  assert.deepEqual(result, { rolls: [14], total: 14 });
  assert.throws(() => seq(), /exhausted/);
});

test("advantage keeps the higher of two d20s, disadvantage the lower", () => {
  assert.equal(rollD20("advantage", dieFaces([[7, 20], [18, 20]])).total, 18);
  assert.equal(rollD20("advantage", dieFaces([[18, 20], [7, 20]])).total, 18);
  assert.equal(rollD20("disadvantage", dieFaces([[7, 20], [18, 20]])).total, 7);
  assert.equal(rollD20("disadvantage", dieFaces([[18, 20], [7, 20]])).total, 7);
});

test("advantage/disadvantage are exhaustive over all face pairs (metamorphic)", () => {
  for (let a = 1; a <= 20; a++) {
    for (let b = 1; b <= 20; b++) {
      const adv = rollD20("advantage", dieFaces([[a, 20], [b, 20]]));
      const dis = rollD20("disadvantage", dieFaces([[a, 20], [b, 20]]));
      // Both keep both raw rolls, only the chosen total differs.
      assert.deepEqual(adv.rolls, [a, b]);
      assert.deepEqual(dis.rolls, [a, b]);
      assert.equal(adv.total, Math.max(a, b));
      assert.equal(dis.total, Math.min(a, b));
      // Metamorphic: swapping the draw order leaves the outcome unchanged.
      assert.equal(rollD20("advantage", dieFaces([[b, 20], [a, 20]])).total, adv.total);
      assert.equal(rollD20("disadvantage", dieFaces([[b, 20], [a, 20]])).total, dis.total);
      // Ordering law: advantage never below disadvantage.
      assert.ok(adv.total >= dis.total);
    }
  }
});
