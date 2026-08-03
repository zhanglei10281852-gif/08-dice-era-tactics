import test from "node:test";
import assert from "node:assert/strict";
import { parseDice, roll, rollD20 } from "../src/engine/dice.mjs";
import { GRID, mulberry32, sequence } from "./helpers.mjs";

test("parseDice 接受合法表达式的边界", () => {
  assert.deepEqual(parseDice("1D2"), { count: 1, sides: 2, modifier: 0 });
  assert.deepEqual(parseDice("100D6"), { count: 100, sides: 6, modifier: 0 });
  assert.deepEqual(parseDice(" 2d6+3 "), { count: 2, sides: 6, modifier: 3 });
  assert.deepEqual(parseDice("1D20-5"), { count: 1, sides: 20, modifier: -5 });
  assert.deepEqual(parseDice("3D8+0"), { count: 3, sides: 8, modifier: 0 });
});

test("parseDice 拒绝非法与越界表达式", () => {
  const invalid = ["", "D6", "1D", "0D6", "101D6", "1D1", "1D0", "-1D6", "1.5D6", "2D 6", "1D6+", "1D6*2", "1D6+2+3", "abc"];
  for (const notation of invalid) {
    assert.throws(() => parseDice(notation), `应当拒绝：${JSON.stringify(notation)}`);
  }
});

test("parseDice 数量边界 100/101 与面数边界 1/2", () => {
  for (let count = 0; count <= 102; count++) {
    const run = () => parseDice(`${count}D6`);
    if (count >= 1 && count <= 100) assert.doesNotThrow(run);
    else assert.throws(run);
  }
  assert.throws(() => parseDice("1D1"));
  assert.doesNotThrow(() => parseDice("1D2"));
});

test("roll 每个骰子落在 [1, sides]，总数 = 骰子和 + 调整值（多记号 × 多种子属性测试）", () => {
  const notations = ["1D2", "2D6+3", "3D4-1", "1D20", "4D8-2", "100D6"];
  for (let seed = 1; seed <= 60; seed++) {
    for (const notation of notations) {
      const dice = parseDice(notation);
      const result = roll(notation, mulberry32(seed));
      assert.equal(result.rolls.length, dice.count);
      for (const value of result.rolls) {
        assert.ok(Number.isInteger(value) && value >= 1 && value <= dice.sides, `${notation} 掷出越界值 ${value}`);
      }
      assert.equal(result.total, result.rolls.reduce((sum, v) => sum + v, dice.modifier));
      assert.ok(result.total >= dice.count + dice.modifier && result.total <= dice.count * dice.sides + dice.modifier);
    }
  }
});

test("roll 在随机源边界值上不越界（穷举栅格 × 面数 2..8）", () => {
  for (const v of GRID) {
    for (let sides = 2; sides <= 8; sides++) {
      const result = roll(`1D${sides}`, () => v);
      assert.ok(result.rolls[0] >= 1 && result.rolls[0] <= sides, `random=${v} sides=${sides} 得到 ${result.rolls[0]}`);
    }
  }
  assert.deepEqual(roll("2D20", () => 0).rolls, [1, 1]);
  assert.deepEqual(roll("2D20", () => 0.999999).rolls, [20, 20]);
});

test("rollD20 normal 只消耗一次随机值", () => {
  let calls = 0;
  const result = rollD20("normal", () => { calls++; return 0.5; });
  assert.equal(calls, 1);
  assert.deepEqual(result.rolls, [11]);
  assert.equal(result.total, 11);
});

test("rollD20 优势取大、劣势取小（穷举两次掷骰的栅格组合）", () => {
  for (const first of GRID) {
    for (const second of GRID) {
      const a = Math.floor(first * 20) + 1;
      const b = Math.floor(second * 20) + 1;
      const adv = rollD20("advantage", sequence([first, second]));
      const dis = rollD20("disadvantage", sequence([first, second]));
      assert.deepEqual(adv.rolls, [a, b]);
      assert.equal(adv.total, Math.max(a, b));
      assert.equal(dis.total, Math.min(a, b));
    }
  }
});

test("rollD20 拒绝未知模式而不是悄悄按劣势处理", () => {
  for (const mode of ["super-lucky", "disadv", "", "ADVANTAGE"]) {
    assert.throws(() => rollD20(mode, () => 0.5), `应当拒绝模式：${JSON.stringify(mode)}`);
  }
});

test("变形关系：同一随机序列下 优势 >= 普通 >= 劣势", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const normal = rollD20("normal", mulberry32(seed)).total;
    const advantage = rollD20("advantage", mulberry32(seed)).total;
    const disadvantage = rollD20("disadvantage", mulberry32(seed)).total;
    assert.ok(advantage >= normal, `seed=${seed}: ${advantage} >= ${normal}`);
    assert.ok(normal >= disadvantage, `seed=${seed}: ${normal} >= ${disadvantage}`);
  }
});

test("自然 1 与自然 20 可由随机源边界掷出", () => {
  assert.equal(rollD20("normal", () => 0).total, 1);
  assert.equal(rollD20("normal", () => 0.999999).total, 20);
});
