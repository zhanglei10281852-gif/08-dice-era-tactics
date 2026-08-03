import test from "node:test";
import assert from "node:assert/strict";
import { parseDice, roll, rollD20 } from "../src/engine/dice.mjs";

function seq(values) {
  const arr = [...values];
  let i = 0;
  const fn = () => {
    if (i >= arr.length) throw new Error("random sequence exhausted");
    return arr[i++];
  };
  fn.calls = () => i;
  return fn;
}

function fixed(v) {
  let calls = 0;
  const fn = () => { calls++; return v; };
  fn.calls = () => calls;
  return fn;
}

function lcg(seed) {
  let state = seed;
  let calls = 0;
  const fn = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    calls++;
    return state / 4294967296;
  };
  fn.calls = () => calls;
  return fn;
}

test("parseDice accepts legal boundary notations", () => {
  assert.deepEqual(parseDice("1d2"), { count: 1, sides: 2, modifier: 0 });
  assert.deepEqual(parseDice("100d2"), { count: 100, sides: 2, modifier: 0 });
  assert.deepEqual(parseDice("1d100"), { count: 1, sides: 100, modifier: 0 });
  assert.deepEqual(parseDice("1d2+0"), { count: 1, sides: 2, modifier: 0 });
  assert.deepEqual(parseDice("1d2+100"), { count: 1, sides: 2, modifier: 100 });
  assert.deepEqual(parseDice("1d2-100"), { count: 1, sides: 2, modifier: -100 });
  assert.deepEqual(parseDice("  2d6+3  "), { count: 2, sides: 6, modifier: 3 });
  assert.deepEqual(parseDice("2D6+3"), { count: 2, sides: 6, modifier: 3 });
  assert.deepEqual(parseDice("2d6-3"), { count: 2, sides: 6, modifier: -3 });
  assert.deepEqual(parseDice("50d20-5"), { count: 50, sides: 20, modifier: -5 });
});

test("parseDice rejects illegal and boundary-busting notations", () => {
  const invalid = [
    "", "0d6", "101d6", "1d1", "d6", "2d", "2d6+",
    "2d6+x", "abc", "2d6+3extra", "2 d 6", "2d 6",
    "2d6 +3", null, undefined, "0d0", "-1d6", "1d-2",
    "2d6+3+4", "2d6+3d4", "1d2+", "1d2-", "d20",
    "2d6.5", "2.5d6",
  ];
  for (const notation of invalid) {
    assert.throws(() => parseDice(notation), `should reject: ${notation}`);
  }
});

test("roll produces deterministic results with injected random", () => {
  const r = seq([0, 0]);
  const result = roll("2d6+3", r);
  assert.deepEqual(result, { rolls: [1, 1], modifier: 3, total: 5 });
  assert.equal(r.calls(), 2);
});

test("roll maps random=0 to minimum face 1", () => {
  const r = fixed(0);
  const result = roll("3d4", r);
  assert.deepEqual(result.rolls, [1, 1, 1]);
  assert.equal(result.total, 3);
  assert.equal(r.calls(), 3);
});

test("roll maps random approaching 1 to maximum face sides", () => {
  const r = seq([0.999999, 0.999999, 0.999999]);
  const result = roll("3d4", r);
  assert.deepEqual(result.rolls, [4, 4, 4]);
  assert.equal(result.total, 12);
});

test("roll calls random exactly count times and uses independent draws", () => {
  const values = [0, 0.5, 0.999];
  const r = seq(values);
  const result = roll("3d6", r);
  assert.equal(r.calls(), 3);
  assert.deepEqual(result.rolls, [1, 4, 6]);
  assert.equal(result.total, 11);
});

test("roll negative modifier can reduce total below sum of faces", () => {
  const r = seq([0, 0]);
  const result = roll("2d6-10", r);
  assert.equal(result.total, -8);
});

test("rollD20 normal returns a single d20 result", () => {
  const r = seq([0]);
  const result = rollD20("normal", r);
  assert.equal(result.total, 1);
  assert.deepEqual(result.rolls, [1]);
  assert.equal(r.calls(), 1);
});

test("rollD20 advantage keeps the higher of two rolls", () => {
  const r = seq([0, 0.95]);
  const result = rollD20("advantage", r);
  assert.equal(result.total, 20);
  assert.deepEqual(result.rolls, [1, 20]);
  assert.equal(r.calls(), 2);
});

test("rollD20 disadvantage keeps the lower of two rolls", () => {
  const r = seq([0.95, 0]);
  const result = rollD20("disadvantage", r);
  assert.equal(result.total, 1);
  assert.deepEqual(result.rolls, [20, 1]);
  assert.equal(r.calls(), 2);
});

test("rollD20 advantage: first roll higher", () => {
  const r = seq([0.75, 0.25]);
  const result = rollD20("advantage", r);
  assert.equal(result.total, 16);
});

test("rollD20 advantage: second roll higher", () => {
  const r = seq([0.25, 0.75]);
  const result = rollD20("advantage", r);
  assert.equal(result.total, 16);
});

test("rollD20 disadvantage: first roll lower", () => {
  const r = seq([0.25, 0.75]);
  const result = rollD20("disadvantage", r);
  assert.equal(result.total, 6);
});

test("rollD20 disadvantage: second roll lower", () => {
  const r = seq([0.75, 0.25]);
  const result = rollD20("disadvantage", r);
  assert.equal(result.total, 6);
});

test("rollD20 is deterministic across calls with same sequence", () => {
  const makeSeq = () => seq([0.3, 0.7]);
  const a = rollD20("advantage", makeSeq());
  const b = rollD20("advantage", makeSeq());
  assert.deepEqual(a, b);
});

test("property: every dice roll face is between 1 and sides", () => {
  for (let count = 1; count <= 5; count++) {
    for (const sides of [2, 4, 6, 8, 10, 12, 20, 100]) {
      for (const modifier of [-10, 0, 10]) {
        const r = lcg(count * 1000 + sides * 10 + modifier);
        const notation = `${count}d${sides}${modifier >= 0 ? "+" : ""}${modifier}`;
        const result = roll(notation, r);
        assert.equal(result.rolls.length, count);
        for (const face of result.rolls) {
          assert.ok(face >= 1 && face <= sides,
            `face ${face} out of [1,${sides}] for ${notation}`);
        }
        const expectedTotal = result.rolls.reduce((s, v) => s + v, 0) + modifier;
        assert.equal(result.total, expectedTotal);
      }
    }
  }
});

test("property: roll total is within [count+modifier, count*sides+modifier] for seeded random", () => {
  for (let count = 1; count <= 8; count++) {
    for (const sides of [2, 6, 20]) {
      const r = lcg(count * 31 + sides * 7);
      const result = roll(`${count}d${sides}`, r);
      assert.ok(result.total >= count, `total ${result.total} < min ${count}`);
      assert.ok(result.total <= count * sides, `total ${result.total} > max ${count * sides}`);
    }
  }
});

test("property: enumerate all 400 d20 pairs for advantage/disadvantage", () => {
  for (let a = 1; a <= 20; a++) {
    for (let b = 1; b <= 20; b++) {
      const ra = seq([(a - 1) / 20 + 0.001, (b - 1) / 20 + 0.001]);
      const adv = rollD20("advantage", ra);
      assert.equal(adv.total, Math.max(a, b), `advantage(${a},${b})`);
      assert.deepEqual(adv.rolls, [a, b]);

      const rd = seq([(a - 1) / 20 + 0.001, (b - 1) / 20 + 0.001]);
      const dis = rollD20("disadvantage", rd);
      assert.equal(dis.total, Math.min(a, b), `disadvantage(${a},${b})`);
      assert.deepEqual(dis.rolls, [a, b]);
    }
  }
});

test("property: advantage total >= each individual roll; disadvantage <= each", () => {
  for (let a = 1; a <= 20; a++) {
    for (let b = 1; b <= 20; b++) {
      const r = seq([(a - 1) / 20 + 0.001, (b - 1) / 20 + 0.001]);
      const { total, rolls } = rollD20("advantage", r);
      assert.ok(total >= rolls[0] && total >= rolls[1]);

      const r2 = seq([(a - 1) / 20 + 0.001, (b - 1) / 20 + 0.001]);
      const dis = rollD20("disadvantage", r2);
      assert.ok(dis.total <= dis.rolls[0] && dis.total <= dis.rolls[1]);
    }
  }
});

test("property: natural 20 is a crit in all modes when selected total is 20", () => {
  for (let a = 1; a <= 20; a++) {
    for (let b = 1; b <= 20; b++) {
      const r = seq([(a - 1) / 20 + 0.001, (b - 1) / 20 + 0.001]);
      const adv = rollD20("advantage", r);
      assert.equal(adv.total === 20, Math.max(a, b) === 20);

      const r2 = seq([(a - 1) / 20 + 0.001, (b - 1) / 20 + 0.001]);
      const dis = rollD20("disadvantage", r2);
      assert.equal(dis.total === 20, Math.min(a, b) === 20);
    }
  }
});
