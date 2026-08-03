import test from "node:test";
import assert from "node:assert/strict";
import { armorClass, attack, applyDamage } from "../src/engine/combat.mjs";
import { dieFaces, faceValue, sequence } from "./helpers/random.mjs";

// A d20 attack draws one (or two) d20 faces, then—on a hit—the damage dice.
// This spells out that exact draw order and packages it as engine options.
function attackOpts(d20Face, damageFaces = [], mode) {
  const random = dieFaces([[d20Face, 20], ...damageFaces.map((f) => [f, 6])]);
  return mode ? { random, mode } : { random };
}

// --- armorClass -----------------------------------------------------------

test("armorClass sums dexterity modifier, armor, and cover", () => {
  assert.equal(armorClass({ dexterity: 14, armor: 3, cover: 2 }), 17); // 10 + 2 + 3 + 2
  assert.equal(armorClass({ dexterity: 10 }), 10); // no bonuses
});

test("armorClass floors the dexterity modifier for odd/low scores", () => {
  assert.equal(armorClass({ dexterity: 15 }), 12); // floor(5/2)=2
  assert.equal(armorClass({ dexterity: 8 }), 9); // floor(-2/2)=-1
  assert.equal(armorClass({ dexterity: 7 }), 8); // floor(-3/2)=-2
});

// --- hit resolution: natural 1 and natural 20 ----------------------------

test("natural 20 always hits and crits even against very high AC", () => {
  const tank = { dexterity: 20, armor: 8, cover: 4 }; // AC 27
  const weak = { attackBonus: 0, highGround: false };
  const result = attack(weak, tank, attackOpts(20, [3, 4]));
  assert.equal(result.critical, true);
  assert.equal(result.hit, true);
});

test("natural 1 always misses even against very low AC (auto-miss rule)", () => {
  const weakling = { dexterity: 6, armor: 0, cover: 0 }; // AC 8
  const sharpshooter = { attackBonus: 5, highGround: true }; // +7 -> total 8 clears AC
  const result = attack(sharpshooter, weakling, attackOpts(1));
  assert.equal(result.die.total, 1);
  assert.equal(result.hit, false, "a natural 1 must auto-miss regardless of bonuses");
  assert.equal(result.critical, false);
  assert.equal(result.damage, 0);
});

test("hit resolution is exhaustive over every d20 face for a mid-AC target", () => {
  const target = { dexterity: 12, armor: 4, cover: 2 }; // AC 17
  const attacker = { attackBonus: 5, highGround: false }; // +5
  for (let face = 1; face <= 20; face++) {
    const result = attack(attacker, target, attackOpts(face, [1, 1]));
    const total = face + 5;
    let expectedHit;
    if (face === 20) expectedHit = true; // auto-hit
    else if (face === 1) expectedHit = false; // auto-miss
    else expectedHit = total >= 17;
    assert.equal(result.hit, expectedHit, `d20=${face} total=${total} vs AC17`);
    assert.equal(result.critical, face === 20, `crit only on natural 20 (d20=${face})`);
  }
});

test("high ground adds +2 to the attack total", () => {
  const target = { dexterity: 10, armor: 0, cover: 0 }; // AC 10
  const attacker = { attackBonus: 0, highGround: true };
  // d20=8 -> 8 + 2 (high ground) = 10, exactly meets AC 10.
  const onHigh = attack(attacker, target, attackOpts(8, [1, 1]));
  assert.equal(onHigh.attackTotal, 10);
  assert.equal(onHigh.hit, true);
  // Without high ground the same roll is 8 < 10 -> miss.
  const onFlat = attack({ attackBonus: 0, highGround: false }, target, attackOpts(8));
  assert.equal(onFlat.attackTotal, 8);
  assert.equal(onFlat.hit, false);
});

// --- damage: critical vs normal ranges -----------------------------------

test("critical damage rolls 2D6+3 and normal hits roll 1D6+3", () => {
  const target = { dexterity: 10, armor: 0, cover: 0 }; // AC 10
  const attacker = { attackBonus: 5, highGround: false };
  // Natural 20 -> crit -> 2D6+3. Faces 6,6 -> 15.
  const crit = attack(attacker, target, attackOpts(20, [6, 6]));
  assert.equal(crit.damage, 15);
  // Ordinary hit (d20=15 -> 20 >= AC10) -> 1D6+3. Face 4 -> 7.
  const hit = attack(attacker, target, attackOpts(15, [4]));
  assert.equal(hit.damage, 7);
});

test("damage ranges are bounded: normal 4..9, critical 5..15", () => {
  const target = { dexterity: 10, armor: 0, cover: 0 };
  const attacker = { attackBonus: 5, highGround: false };
  for (let face = 1; face <= 6; face++) {
    const normal = attack(attacker, target, attackOpts(10, [face]));
    assert.ok(normal.damage >= 4 && normal.damage <= 9, `normal damage ${normal.damage}`);
  }
  for (let a = 1; a <= 6; a++) {
    for (let b = 1; b <= 6; b++) {
      const crit = attack(attacker, target, attackOpts(20, [a, b]));
      assert.equal(crit.damage, a + b + 3);
      assert.ok(crit.damage >= 5 && crit.damage <= 15, `crit damage ${crit.damage}`);
    }
  }
});

// --- applyDamage floor ----------------------------------------------------

test("applyDamage never drops hp below zero and ignores negative damage", () => {
  assert.equal(applyDamage({ hp: 4 }, 9).hp, 0); // clamps to floor
  assert.equal(applyDamage({ hp: 10 }, 3).hp, 7);
  assert.equal(applyDamage({ hp: 10 }, -5).hp, 10); // negative damage can't heal
  assert.equal(applyDamage({ hp: 0 }, 4).hp, 0);
});

test("applyDamage is immutable and preserves other fields", () => {
  const target = { id: "foe", hp: 10, maxHp: 12, armor: 3 };
  const next = applyDamage(target, 4);
  assert.equal(target.hp, 10, "original untouched");
  assert.equal(next.hp, 6);
  assert.equal(next.maxHp, 12);
  assert.equal(next.armor, 3);
});

test("damage floor holds under repeated attacks (property over seeds)", () => {
  const attacker = { attackBonus: 5, highGround: false };
  const target = { dexterity: 10, armor: 0, cover: 0 };
  for (let face = 2; face <= 19; face++) {
    let victim = { hp: 12, maxHp: 12 };
    // Apply five successive hits; hp must stay within [0, maxHp].
    for (let i = 0; i < 5; i++) {
      const result = attack(attacker, target, attackOpts(face, [6]));
      victim = applyDamage(victim, result.damage);
      assert.ok(victim.hp >= 0 && victim.hp <= victim.maxHp, `hp ${victim.hp}`);
    }
  }
});
