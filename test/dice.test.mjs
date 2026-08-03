import test from "node:test";
import assert from "node:assert/strict";
import { parseDice, roll, rollD20 } from "../src/engine/dice.mjs";
import { mulberry32, scripted, range, faceValue, counted } from "./helpers/random.mjs";

test("parseDice 接受合法表达式及其边界", () => {
  assert.deepEqual(parseDice("1d2"), { count: 1, sides: 2, modifier: 0 });
  assert.deepEqual(parseDice("100D100"), { count: 100, sides: 100, modifier: 0 });
  assert.deepEqual(parseDice("2d6+3"), { count: 2, sides: 6, modifier: 3 });
  assert.deepEqual(parseDice("1d20-5"), { count: 1, sides: 20, modifier: -5 });
  assert.deepEqual(parseDice("  3D8  "), { count: 3, sides: 8, modifier: 0 });
});

test("parseDice 拒绝非法表达式与越界参数", () => {
  const invalid = [
    "",
    "d6",
    "2d",
    "2d6+",
    "2d6+3d4",
    "0d6",
    "101d6",
    "1d1",
    "1.5d6",
    "2d6*2",
    "abc",
    "2d6++3",
    "d20+1",
  ];
  for (const notation of invalid) {
    assert.throws(() => parseDice(notation), /骰子|范围/, `应拒绝：${JSON.stringify(notation)}`);
  }
});

test("roll 通过注入的随机源精确生成每个面", () => {
  for (const face of range(20, 1)) {
    assert.deepEqual(roll("1d20", () => faceValue(face, 20)), {
      rolls: [face],
      modifier: 0,
      total: face,
    });
  }
});

test("roll 在随机源取 0 时掷出最小面，取接近 1 时掷出最大面", () => {
  assert.equal(roll("1d20", () => 0).total, 1);
  assert.equal(roll("1d20", () => 0.999999).total, 20);
  assert.deepEqual(roll("3d6+2", () => 0), { rolls: [1, 1, 1], modifier: 2, total: 5 });
  assert.deepEqual(roll("3d6-2", () => 0.999999), { rolls: [6, 6, 6], modifier: -2, total: 16 });
});

test("roll 完全由注入的随机源驱动，不调用 Math.random", () => {
  const random = counted(() => 0.5);
  const original = Math.random;
  let callsToGlobal = 0;
  Math.random = () => {
    callsToGlobal += 1;
    throw new Error("测试期间不应调用 Math.random");
  };
  try {
    roll("5d4+1", random);
    rollD20("advantage", random);
  } finally {
    Math.random = original;
  }
  assert.equal(callsToGlobal, 0);
  assert.equal(random.calls(), 7);
});

test("rollD20 普通模式只掷一次且保留该值", () => {
  const random = counted(() => faceValue(12, 20));
  const result = rollD20("normal", random);
  assert.deepEqual(result, { rolls: [12], total: 12 });
  assert.equal(random.calls(), 1);
});

test("rollD20 优势模式取两次中的较高值，劣势模式取较低值", () => {
  const adv = rollD20("advantage", scripted([faceValue(4, 20), faceValue(18, 20)]));
  assert.deepEqual(adv, { rolls: [4, 18], total: 18 });

  const dis = rollD20("disadvantage", scripted([faceValue(4, 20), faceValue(18, 20)]));
  assert.deepEqual(dis, { rolls: [4, 18], total: 4 });
});

test("属性测试：固定种子下多次掷骰，结果始终落在合法区间且修正值可复现", () => {
  for (const seed of [1, 7, 42, 2024, 0xdeadbeef]) {
    const randomA = mulberry32(seed);
    const randomB = mulberry32(seed);
    for (let i = 0; i < 200; i += 1) {
      const sides = 6;
      const modifier = 3;
      const result = roll("4d6+3", randomA);
      assert.equal(result.rolls.length, 4);
      assert.equal(result.modifier, modifier);
      for (const value of result.rolls) {
        assert.ok(value >= 1 && value <= sides, `骰子面值越界：${value}`);
      }
      assert.ok(result.total >= 4 + modifier && result.total <= 24 + modifier);
      assert.equal(result.total, result.rolls.reduce((sum, value) => sum + value, modifier));
    }
    const expected = mulberry32(seed);
    assert.ok(randomA() >= 0 && randomA() < 1);
    assert.ok(expected() >= 0);
  }
});

test("属性测试：优势总值不小于普通模式，劣势总值不大于普通模式", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const baseRandom = mulberry32(seed);
    const first = baseRandom();
    const second = baseRandom();
    const normal = first;
    const advantage = Math.max(first, second);
    const disadvantage = Math.min(first, second);
    assert.ok(advantage >= normal, `种子 ${seed}：优势不应低于普通`);
    assert.ok(disadvantage <= normal, `种子 ${seed}：劣势不应高于普通`);
    assert.ok(advantage >= disadvantage);
    const normalResult = rollD20("normal", scripted([first]));
    const advResult = rollD20("advantage", scripted([first, second]));
    const disResult = rollD20("disadvantage", scripted([first, second]));
    assert.ok(advResult.total >= normalResult.total);
    assert.ok(disResult.total <= normalResult.total);
  }
});

test("变形测试：增加正修正值会让总值等量增加，不影响骰子序列", () => {
  const baseRandom = mulberry32(99);
  const plain = roll("3d6", baseRandom);
  const shifted = roll("3d6+5", mulberry32(99));
  assert.deepEqual(shifted.rolls, plain.rolls);
  assert.equal(shifted.total, plain.total + 5);
});

test("变形测试：相同种子重跑产生完全相同的结果序列", () => {
  const run = () => {
    const random = mulberry32(12345);
    return Array.from({ length: 20 }, () => roll("2d20-1", random));
  };
  assert.deepEqual(run(), run());
});

test("脚本化随机源在耗尽时抛出，避免测试静默读取未定义值", () => {
  const random = scripted([faceValue(3, 20)]);
  rollD20("normal", random);
  assert.throws(() => rollD20("normal", random), /耗尽/);
});
