import test from "node:test";
import assert from "node:assert/strict";
import { armorClass, attack, applyDamage } from "../src/engine/combat.mjs";
import { scripted, mulberry32, range, faceValue, counted } from "./helpers/random.mjs";

const hero = (overrides = {}) => ({
  id: "hero",
  name: "艾拉",
  hp: 28,
  dexterity: 16,
  armor: 3,
  attackBonus: 5,
  highGround: false,
  ...overrides,
});

const target = (overrides = {}) => ({
  id: "warden",
  name: "灰誓卫士",
  hp: 24,
  dexterity: 12,
  armor: 4,
  cover: 2,
  ...overrides,
});

test("armorClass 以 10 为基础叠加敏捷、护甲和掩体", () => {
  assert.equal(armorClass({ dexterity: 10, armor: 0, cover: 0 }), 10);
  assert.equal(armorClass({ dexterity: 14, armor: 3, cover: 2 }), 17);
  assert.equal(armorClass({ dexterity: 8 }), 9);
  assert.equal(armorClass({ dexterity: 13 }), 11);
  assert.equal(armorClass({ dexterity: 12, armor: 4, cover: 2 }), 17);
});

test("armorClass 的护甲与掩体缺省为 0，可独立叠加", () => {
  assert.equal(armorClass({ dexterity: 10, armor: 5 }), 15);
  assert.equal(armorClass({ dexterity: 10, cover: 5 }), 15);
  assert.equal(armorClass({ dexterity: 10 }), 10);
});

test("普通命中：攻击总值达到目标 AC 时命中并造成 1d6+3 伤害", () => {
  const attacker = hero({ attackBonus: 5 });
  const defender = target({ dexterity: 10, armor: 0, cover: 0 });
  assert.equal(armorClass(defender), 10);
  const random = scripted([faceValue(5, 20), faceValue(4, 6)]);
  const result = attack(attacker, defender, { random });
  assert.equal(result.die.total, 5);
  assert.equal(result.attackTotal, 10);
  assert.equal(result.hit, true);
  assert.equal(result.critical, false);
  assert.equal(result.damage, 7);
  assert.equal(result.targetAc, 10);
});

test("攻击总值低于 AC 时未命中，不造成伤害且只消耗一次 d20", () => {
  const random = counted(scripted([faceValue(4, 20)]));
  const result = attack(hero(), target(), { random });
  assert.equal(result.attackTotal, 9);
  assert.equal(result.hit, false);
  assert.equal(result.critical, false);
  assert.equal(result.damage, 0);
  assert.equal(random.calls(), 1);
});

test("自然 20 无视 AC 必定命中并触发重击，伤害翻倍为 2d6+3", () => {
  const defender = target({ dexterity: 30, armor: 10, cover: 10 });
  assert.equal(armorClass(defender), 40);
  const random = scripted([faceValue(20, 20), faceValue(6, 6), faceValue(6, 6)]);
  const result = attack(hero(), defender, { random });
  assert.equal(result.die.total, 20);
  assert.equal(result.critical, true);
  assert.equal(result.hit, true);
  assert.equal(result.attackTotal, 25);
  assert.equal(result.damage, 15);
});

test("自然 1 无论攻击加值多高都必定未命中", () => {
  const attacker = hero({ attackBonus: 100, highGround: true });
  const defender = target({ dexterity: 1, armor: 0, cover: 0 });
  const random = scripted([faceValue(1, 20)]);
  const result = attack(attacker, defender, { random });
  assert.equal(result.die.total, 1);
  assert.equal(result.critical, false);
  assert.equal(result.hit, false);
  assert.equal(result.damage, 0);
});

test("高地为攻击提供 +2 加值", () => {
  const without = attack(hero({ highGround: false }), target({ dexterity: 10, armor: 0, cover: 0 }), {
    random: scripted([faceValue(10, 20), faceValue(3, 6)]),
  });
  const withHigh = attack(hero({ highGround: true }), target({ dexterity: 10, armor: 0, cover: 0 }), {
    random: scripted([faceValue(10, 20), faceValue(3, 6)]),
  });
  assert.equal(without.attackTotal, 15);
  assert.equal(withHigh.attackTotal, 17);
});

test("掩体直接提升目标 AC，使边缘命中变为未命中", () => {
  const noCover = attack(hero({ attackBonus: 5 }), target({ dexterity: 10, armor: 0, cover: 0 }), {
    random: scripted([faceValue(5, 20), faceValue(4, 6)]),
  });
  const inCover = attack(hero({ attackBonus: 5 }), target({ dexterity: 10, armor: 0, cover: 2 }), {
    random: scripted([faceValue(5, 20)]),
  });
  assert.equal(noCover.hit, true);
  assert.equal(inCover.hit, false);
});

test("重击伤害下限为 5（两颗伤害骰全为 1 加 +3 修正）", () => {
  const random = scripted([faceValue(20, 20), 0, 0]);
  const result = attack(hero(), target({ dexterity: 10, armor: 0, cover: 0 }), { random });
  assert.equal(result.critical, true);
  assert.equal(result.damage, 5);
});

test("普通命中伤害下限为 4（一颗伤害骰为 1 加 +3 修正）", () => {
  const random = scripted([faceValue(10, 20), 0]);
  const result = attack(hero({ attackBonus: 0 }), target({ dexterity: 10, armor: 0, cover: 0 }), { random });
  assert.equal(result.hit, true);
  assert.equal(result.critical, false);
  assert.equal(result.damage, 4);
});

test("重击伤害上限为 15（两颗伤害骰全为 6 加 +3 修正）", () => {
  const random = scripted([faceValue(20, 20), 0.999999, 0.999999]);
  const result = attack(hero(), target(), { random });
  assert.equal(result.critical, true);
  assert.equal(result.damage, 15);
});

test("applyDamage 不会让生命值低于 0，也不会修改原角色", () => {
  const original = { hp: 4, name: "守卫" };
  const hurt = applyDamage(original, 9);
  assert.equal(hurt.hp, 0);
  assert.equal(original.hp, 4);
  const none = applyDamage(original, 0);
  assert.equal(none.hp, 4);
  const negative = applyDamage(original, -5);
  assert.equal(negative.hp, 4);
  assert.equal(negative.name, "守卫");
});

test("攻击返回的 AC 与 armorClass 权威实现一致", () => {
  const defender = target({ dexterity: 15, armor: 2, cover: 1 });
  const result = attack(hero(), defender, { random: scripted([faceValue(10, 20), faceValue(3, 6)]) });
  assert.equal(result.targetAc, armorClass(defender));
});

test("属性测试：固定种子下，普通命中的伤害始终落在 [4,9]，重击落在 [5,15]", () => {
  for (let seed = 1; seed <= 500; seed += 1) {
    const random = mulberry32(seed);
    const result = attack(
      hero({ attackBonus: 200 }),
      target({ dexterity: 10, armor: 0, cover: 0 }),
      { random }
    );
    if (result.fumble) {
      assert.equal(result.hit, false);
      assert.equal(result.damage, 0);
      continue;
    }
    assert.equal(result.hit, true);
    if (result.critical) {
      assert.ok(result.damage >= 5 && result.damage <= 15, `重击伤害越界：${result.damage}`);
    } else {
      assert.ok(result.damage >= 4 && result.damage <= 9, `普通伤害越界：${result.damage}`);
    }
  }
});

test("穷举测试：d20 面值与攻击加值、AC 的边界组合遵循命中规则", () => {
  for (const face of range(20, 1)) {
    for (const bonus of range(11, -5)) {
      for (const ac of range(21, 5)) {
        const expectedCritical = face === 20;
        const expectedFumble = face === 1;
        const expectedHit = expectedCritical || (!expectedFumble && face + bonus >= ac);
        const values = [faceValue(face, 20)];
        if (expectedCritical) values.push(faceValue(1, 6), faceValue(1, 6));
        else if (expectedHit) values.push(faceValue(1, 6));
        const random = scripted(values);
        const result = attack(
          hero({ attackBonus: bonus, highGround: false }),
          target({ dexterity: 10, armor: 0, cover: ac - 10 }),
          { random }
        );
        assert.equal(result.critical, expectedCritical, `重击判定错误 face=${face}`);
        assert.equal(result.fumble, expectedFumble, `大失误判定错误 face=${face}`);
        assert.equal(result.hit, expectedHit, `命中判定错误 face=${face} bonus=${bonus} ac=${ac}`);
        if (!expectedHit) assert.equal(result.damage, 0);
        assert.equal(random.remaining(), 0, `随机值未被完整消费 face=${face} bonus=${bonus} ac=${ac}`);
      }
    }
  }
});

test("变形测试：提高目标掩体不改变骰子面值，但会让原本边缘的命中变为未命中", () => {
  const values = [faceValue(10, 20), faceValue(3, 6)];
  const before = attack(
    hero({ attackBonus: 5 }),
    target({ dexterity: 10, armor: 0, cover: 4 }),
    { random: scripted(values) }
  );
  const after = attack(
    hero({ attackBonus: 5 }),
    target({ dexterity: 10, armor: 0, cover: 6 }),
    { random: scripted(values) }
  );
  assert.equal(before.die.total, after.die.total);
  assert.equal(before.hit, true);
  assert.equal(after.hit, false);
});

test("变形测试：高地等价于 +2 攻击加值", () => {
  const values = [faceValue(8, 20), faceValue(2, 6)];
  const high = attack(hero({ attackBonus: 3, highGround: true }), target({ dexterity: 10, armor: 0, cover: 0 }), {
    random: scripted(values),
  });
  const bonus = attack(hero({ attackBonus: 5, highGround: false }), target({ dexterity: 10, armor: 0, cover: 0 }), {
    random: scripted(values),
  });
  assert.equal(high.attackTotal, bonus.attackTotal);
  assert.equal(high.hit, bonus.hit);
});

test("变形测试：连续施加伤害等价于一次性施加同等伤害，且生命值不会为负", () => {
  const random = mulberry32(77);
  let single = { hp: 50 };
  let cumulative = { hp: 50 };
  let total = 0;
  for (let i = 0; i < 8; i += 1) {
    const amount = 1 + Math.floor(random() * 12);
    total += amount;
    cumulative = applyDamage(cumulative, amount);
  }
  single = applyDamage(single, total);
  assert.equal(cumulative.hp, single.hp);
  assert.ok(cumulative.hp >= 0);
  assert.ok(single.hp >= 0);
});
