import test from "node:test";
import assert from "node:assert/strict";
import { applyDamage, applyHealing, armorClass, attack, counterattackDamage } from "../src/engine/combat.mjs";
import { mulberry32, sequence } from "./helpers.mjs";

const hero = { dexterity: 16, armor: 3, cover: 0, attackBonus: 5, highGround: false };

test("armorClass 由敏捷、护甲、掩体合成", () => {
  assert.equal(armorClass({ dexterity: 10 }), 10);
  assert.equal(armorClass({ dexterity: 14, armor: 3, cover: 2 }), 17);
  assert.equal(armorClass({ dexterity: 9 }), 9, "敏捷 9 的修正是 -1（向下取整）");
  assert.equal(armorClass({ dexterity: 16, armor: 3 }), 16);
});

test("命中判定边界：攻击总值恰好等于护甲等级时命中，低 1 点则落空", () => {
  const target = { dexterity: 10, armor: 0, cover: 0 }; // AC 10
  const attacker = { ...hero, attackBonus: 3 };
  // 掷出 7 → 总值 10 == AC → 命中；掷出 6 → 总值 9 < AC → 落空
  const hit = attack(attacker, target, { random: sequence([6 / 20, 0.5]) });
  assert.equal(hit.attackTotal, 10);
  assert.equal(hit.hit, true);
  const miss = attack(attacker, target, { random: sequence([5 / 20, 0.5]) });
  assert.equal(miss.attackTotal, 9);
  assert.equal(miss.hit, false);
  assert.equal(miss.damage, 0, "未命中不应造成伤害");
});

test("高地为攻击总值 +2，掩体提高目标护甲等级", () => {
  const flat = attack({ ...hero, highGround: false }, { dexterity: 10 }, { random: sequence([0.5, 0.5]) });
  const high = attack({ ...hero, highGround: true }, { dexterity: 10 }, { random: sequence([0.5, 0.5]) });
  assert.equal(high.attackTotal - flat.attackTotal, 2);
  assert.equal(armorClass({ dexterity: 10, cover: 0 }), 10);
  assert.equal(armorClass({ dexterity: 10, cover: 2 }), 12);
});

test("自然 20 永远命中并触发重击，重击伤害骰翻倍", () => {
  const target = { dexterity: 30, armor: 20, cover: 2 }; // AC 高到普通攻击不可能命中
  const attacker = { ...hero, attackBonus: 0, highGround: false };
  const result = attack(attacker, target, { random: sequence([0.999999, 0, 0]) });
  assert.equal(result.die.total, 20);
  assert.equal(result.critical, true);
  assert.equal(result.hit, true);
  assert.equal(result.damage, 2 + 3, "重击 2D6+3 掷出两个 1 时应为 5");
});

test("自然 1 永远落空，即使攻击加值足以覆盖护甲等级", () => {
  const target = { dexterity: 10, armor: 0, cover: 0 }; // AC 10
  const attacker = { ...hero, attackBonus: 50, highGround: true }; // 总值 1+50+2=53 远超 AC
  const result = attack(attacker, target, { random: sequence([0, 0.5]) });
  assert.equal(result.die.total, 1);
  assert.equal(result.critical, false);
  assert.equal(result.hit, false, "自然 1 必须自动落空");
  assert.equal(result.damage, 0);
});

test("普通命中伤害为 1D6+3，且存在伤害下限（不小于 1+3）", () => {
  const target = { dexterity: 10 };
  const attacker = { ...hero, attackBonus: 5 };
  for (let seed = 1; seed <= 100; seed++) {
    const result = attack(attacker, target, { random: mulberry32(seed) });
    if (result.hit && !result.critical) {
      assert.ok(result.damage >= 4 && result.damage <= 9, `普通命中伤害越界：${result.damage}`);
    }
    if (result.critical) {
      assert.ok(result.damage >= 5 && result.damage <= 15, `重击伤害越界：${result.damage}`);
    }
  }
});

test("变形关系：同一随机序列下，攻击加值单调不减命中、目标护甲单调不增命中", () => {
  const baseTarget = { dexterity: 12, armor: 2, cover: 0 };
  for (let seed = 1; seed <= 120; seed++) {
    const weak = attack({ ...hero, attackBonus: 1 }, baseTarget, { random: mulberry32(seed) });
    const strong = attack({ ...hero, attackBonus: 2 }, baseTarget, { random: mulberry32(seed) });
    assert.ok(!weak.hit || strong.hit, `seed=${seed}: 加值提高不应把命中变成落空`);
    const soft = attack(hero, { ...baseTarget, armor: 2 }, { random: mulberry32(seed) });
    const hard = attack(hero, { ...baseTarget, armor: 3 }, { random: mulberry32(seed) });
    assert.ok(!hard.hit || soft.hit, `seed=${seed}: 护甲提高不应把落空变成命中`);
  }
});

test("applyDamage 穷举小状态空间：生命不低于 0，负伤害不产生治疗", () => {
  for (let hp = 0; hp <= 10; hp++) {
    for (let amount = -3; amount <= 12; amount++) {
      const result = applyDamage({ hp }, amount);
      const expected = Math.max(0, hp - Math.max(0, amount));
      assert.equal(result.hp, expected, `hp=${hp} amount=${amount}`);
      assert.ok(result.hp >= 0 && result.hp <= hp);
    }
  }
});

test("applyHealing 穷举小状态空间：生命不超过上限，不降为负", () => {
  for (let hp = 0; hp <= 32; hp += 4) {
    for (let amount = -2; amount <= 8; amount++) {
      const result = applyHealing({ hp, maxHp: 32 }, amount);
      assert.ok(result.hp >= hp, `治疗不应扣血：hp=${hp} amount=${amount}`);
      assert.ok(result.hp <= 32, `治疗不应超过上限：hp=${hp} amount=${amount}`);
      assert.equal(result.hp, Math.min(32, hp + Math.max(0, amount)));
    }
  }
});

test("counterattackDamage 按存活敌人计数并有上限", () => {
  const alive = { hp: 5 };
  const dead = { hp: 0 };
  assert.equal(counterattackDamage([]), 0);
  assert.equal(counterattackDamage([dead, dead]), 0);
  assert.equal(counterattackDamage([alive, dead]), 2);
  assert.equal(counterattackDamage([alive, alive]), 4);
  assert.equal(counterattackDamage([alive, alive, alive, alive]), 6, "反击伤害上限为 6");
});
