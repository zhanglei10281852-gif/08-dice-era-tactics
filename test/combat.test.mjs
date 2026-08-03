import test from "node:test";
import assert from "node:assert/strict";
import { armorClass, attack, applyDamage } from "../src/engine/combat.mjs";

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

function face(f, sides = 20) {
  return (f - 0.5) / sides;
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

function makeAttacker(overrides = {}) {
  return {
    id: "atk", name: "Attacker", hp: 30, maxHp: 30,
    dexterity: 10, armor: 0, cover: 0, attackBonus: 5, highGround: false,
    ...overrides,
  };
}

function makeTarget(overrides = {}) {
  return {
    id: "tgt", name: "Target", hp: 30, maxHp: 30,
    dexterity: 10, armor: 0, cover: 0,
    ...overrides,
  };
}

test("armorClass base value is 10 with dex 10 and no bonuses", () => {
  assert.equal(armorClass({ dexterity: 10, armor: 0, cover: 0 }), 10);
});

test("armorClass includes dexterity modifier, armor, and cover", () => {
  assert.equal(armorClass({ dexterity: 14, armor: 3, cover: 2 }), 17);
});

test("armorClass floors negative dexterity modifier", () => {
  assert.equal(armorClass({ dexterity: 8, armor: 0, cover: 0 }), 9);
  assert.equal(armorClass({ dexterity: 7, armor: 0, cover: 0 }), 8);
  assert.equal(armorClass({ dexterity: 6, armor: 0, cover: 0 }), 8);
});

test("armorClass handles odd dexterity scores (rounded down)", () => {
  assert.equal(armorClass({ dexterity: 13, armor: 0, cover: 0 }), 11);
  assert.equal(armorClass({ dexterity: 15, armor: 0, cover: 0 }), 12);
  assert.equal(armorClass({ dexterity: 9, armor: 0, cover: 0 }), 9);
});

test("armorClass stacks all bonuses additively", () => {
  assert.equal(armorClass({ dexterity: 20, armor: 5, cover: 3 }), 23);
});

test("attack hits when die total + bonus meets or exceeds AC", () => {
  const atk = makeAttacker({ attackBonus: 5 });
  const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const r = seq([face(10), face(4, 6)]);
  const result = attack(atk, tgt, { random: r });
  assert.equal(result.hit, true);
  assert.equal(result.attackTotal, 15);
  assert.equal(result.targetAc, 10);
  assert.equal(result.critical, false);
  assert.ok(result.damage > 0);
});

test("attack misses when die total + bonus is below AC", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 20, armor: 5, cover: 0 });
  const r = seq([face(10)]);
  const result = attack(atk, tgt, { random: r });
  assert.equal(result.hit, false);
  assert.equal(result.damage, 0);
  assert.deepEqual(result.die.rolls, [10]);
});

test("natural 20 always hits and is a critical regardless of AC", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 30, armor: 10, cover: 5 });
  const r = seq([face(20), face(1, 6), face(1, 6)]);
  const result = attack(atk, tgt, { random: r });
  assert.equal(result.hit, true);
  assert.equal(result.critical, true);
  assert.equal(result.attackTotal, 20);
  assert.ok(result.damage >= 5, `crit damage ${result.damage} should be >= 5`);
});

test("natural 1 always misses even with overwhelming attack bonus", () => {
  const atk = makeAttacker({ attackBonus: 50, highGround: true });
  const tgt = makeTarget({ dexterity: 1, armor: 0, cover: 0 });
  const r = seq([face(1), face(6, 6), face(6, 6), face(6, 6)]);
  const result = attack(atk, tgt, { random: r });
  assert.equal(result.hit, false, "natural 1 must always miss");
  assert.equal(result.critical, false);
  assert.equal(result.damage, 0);
  assert.equal(r.calls(), 1, "miss must not roll damage");
});

test("natural 1 misses with advantage when both dice are 1", () => {
  const atk = makeAttacker({ attackBonus: 50 });
  const tgt = makeTarget({ dexterity: 1, armor: 0, cover: 0 });
  const r = seq([face(1), face(1), face(6, 6), face(6, 6)]);
  const result = attack(atk, tgt, { mode: "advantage", random: r });
  assert.equal(result.hit, false);
  assert.equal(result.damage, 0);
  assert.equal(r.calls(), 2, "miss must not roll damage");
});

test("natural 1 misses with disadvantage when lower die is 1", () => {
  const atk = makeAttacker({ attackBonus: 50 });
  const tgt = makeTarget({ dexterity: 1, armor: 0, cover: 0 });
  const r = seq([face(1), face(20), face(6, 6), face(6, 6)]);
  const result = attack(atk, tgt, { mode: "disadvantage", random: r });
  assert.equal(result.hit, false);
  assert.equal(result.damage, 0);
  assert.equal(r.calls(), 2);
});

test("critical hit doubles damage dice but keeps modifier once", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const r = seq([face(20), face(1, 6), face(1, 6)]);
  const result = attack(atk, tgt, { random: r });
  assert.equal(result.critical, true);
  assert.equal(result.damage, 5);
});

test("non-critical hit uses 1d6+3 with minimum damage 4", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 1, armor: -5, cover: 0 });
  const r = seq([face(2), face(1, 6)]);
  const result = attack(atk, tgt, { random: r });
  assert.equal(result.hit, true);
  assert.equal(result.critical, false);
  assert.equal(result.damage, 4);
});

test("high ground grants +2 to attack roll", () => {
  const atk = makeAttacker({ attackBonus: 0, highGround: true });
  const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const r = seq([face(8), face(3, 6)]);
  const result = attack(atk, tgt, { random: r });
  assert.equal(result.attackTotal, 10);
  assert.equal(result.hit, true);
});

test("high ground can turn a miss into a hit", () => {
  const atkNoHg = makeAttacker({ attackBonus: 0, highGround: false });
  const atkHg = makeAttacker({ attackBonus: 0, highGround: true });
  const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const r1 = seq([face(8)]);
  const r2 = seq([face(8), face(3, 6)]);
  assert.equal(attack(atkNoHg, tgt, { random: r1 }).hit, false);
  assert.equal(attack(atkHg, tgt, { random: r2 }).hit, true);
});

test("cover increases target AC and can cause a miss", () => {
  const atk = makeAttacker({ attackBonus: 5 });
  const noCover = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const halfCover = makeTarget({ dexterity: 10, armor: 0, cover: 2 });
  const r1 = seq([face(5), face(3, 6)]);
  const r2 = seq([face(5)]);
  assert.equal(attack(atk, noCover, { random: r1 }).hit, true);
  assert.equal(attack(atk, halfCover, { random: r2 }).hit, false);
});

test("miss deals zero damage and consumes no damage random", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 30, armor: 10, cover: 0 });
  const r = seq([face(5)]);
  const result = attack(atk, tgt, { random: r });
  assert.equal(result.hit, false);
  assert.equal(result.damage, 0);
  assert.equal(r.calls(), 1);
});

test("applyDamage reduces HP by damage amount", () => {
  const result = applyDamage({ hp: 20 }, 7);
  assert.equal(result.hp, 13);
});

test("applyDamage clamps HP at zero (overkill)", () => {
  assert.equal(applyDamage({ hp: 4 }, 9).hp, 0);
  assert.equal(applyDamage({ hp: 0 }, 5).hp, 0);
});

test("applyDamage with zero damage leaves HP unchanged", () => {
  assert.equal(applyDamage({ hp: 15 }, 0).hp, 15);
});

test("applyDamage with negative damage does not heal (damage floor)", () => {
  assert.equal(applyDamage({ hp: 10 }, -5).hp, 10);
  assert.equal(applyDamage({ hp: 0 }, -100).hp, 0);
});

test("applyDamage does not mutate original target", () => {
  const original = { hp: 20 };
  const result = applyDamage(original, 5);
  assert.equal(original.hp, 20);
  assert.equal(result.hp, 15);
  assert.notStrictEqual(result, original);
});

test("exact lethal damage brings HP to exactly zero", () => {
  assert.equal(applyDamage({ hp: 7 }, 7).hp, 0);
});

test("attack with advantage uses higher d20 for hit determination", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const r = seq([face(5), face(15), face(4, 6)]);
  const result = attack(atk, tgt, { mode: "advantage", random: r });
  assert.equal(result.die.total, 15);
  assert.equal(result.hit, true);
  assert.equal(result.attackTotal, 15);
});

test("attack with disadvantage uses lower d20 for hit determination", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const r = seq([face(15), face(5)]);
  const result = attack(atk, tgt, { mode: "disadvantage", random: r });
  assert.equal(result.die.total, 5);
  assert.equal(result.hit, false);
});

test("attack with advantage crits on natural 20 from either die", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 30, armor: 10, cover: 0 });
  const r = seq([face(20), face(1), face(1, 6), face(1, 6)]);
  const result = attack(atk, tgt, { mode: "advantage", random: r });
  assert.equal(result.critical, true);
  assert.equal(result.hit, true);
});

test("attack with disadvantage does not crit when lower die is not 20", () => {
  const atk = makeAttacker({ attackBonus: 0 });
  const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const r = seq([face(20), face(5), face(3, 6)]);
  const result = attack(atk, tgt, { mode: "disadvantage", random: r });
  assert.equal(result.critical, false);
  assert.equal(result.die.total, 5);
});

test("attack hit consumes d20 + damage random; miss consumes only d20", () => {
  const atk = makeAttacker({ attackBonus: 5 });
  const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
  const rHit = seq([face(15), 0.5]);
  attack(atk, tgt, { random: rHit });
  assert.equal(rHit.calls(), 2, "hit: d20 + 1 d6");

  const rMiss = seq([face(2)]);
  attack(atk, tgt, { random: rMiss });
  assert.equal(rMiss.calls(), 1, "miss: d20 only");

  const rCrit = seq([face(20), 0.3, 0.7]);
  attack(atk, tgt, { random: rCrit });
  assert.equal(rCrit.calls(), 3, "crit: d20 + 2 d6");
});

test("property: enumerate AC vs attack bonus to verify hit boundary", () => {
  for (let die = 2; die <= 19; die++) {
    for (let bonus = 0; bonus <= 10; bonus++) {
      for (let ac = 8; ac <= 25; ac++) {
        const atk = makeAttacker({ attackBonus: bonus, highGround: false });
        const tgt = makeTarget({ dexterity: 10, armor: ac - 10, cover: 0 });
        const hits = die + bonus >= ac;
        const r = hits
          ? seq([face(die), 0.5])
          : seq([face(die)]);
        const result = attack(atk, tgt, { random: r });
        assert.equal(result.hit, hits,
          `die=${die} bonus=${bonus} ac=${ac}: hit=${result.hit} expected=${hits}`);
      }
    }
  }
});

test("property: critical damage is in [5,15] (2d6+3 range) with seeded random", () => {
  for (let i = 0; i < 100; i++) {
    const atk = makeAttacker({ attackBonus: 0 });
    const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
    const r = lcg(i * 31 + 7);
    const d20r = r();
    const dmg1 = r();
    const dmg2 = r();
    const seqR = seq([face(20), dmg1, dmg2]);
    const result = attack(atk, tgt, { random: seqR });
    assert.ok(result.damage >= 5 && result.damage <= 15,
      `crit damage ${result.damage} outside [5,15]`);
  }
});

test("property: normal hit damage is in [4,9] (1d6+3 range)", () => {
  for (let die = 10; die <= 19; die++) {
    const atk = makeAttacker({ attackBonus: 0 });
    const tgt = makeTarget({ dexterity: 10, armor: 0, cover: 0 });
    const r = seq([face(die), face(1, 6)]);
    const result = attack(atk, tgt, { random: r });
    assert.ok(result.damage >= 4 && result.damage <= 9,
      `damage ${result.damage} outside [4,9] for die=${die}`);
  }
});

test("property: increasing AC never turns a miss into a hit (same random)", () => {
  for (let die = 1; die <= 20; die++) {
    for (let bonus = 0; bonus <= 8; bonus++) {
      let prevHit = true;
      for (let ac = 8; ac <= 30; ac++) {
        const atk = makeAttacker({ attackBonus: bonus });
        const tgt = makeTarget({ dexterity: 10, armor: ac - 10, cover: 0 });
        const willCrit = die === 20;
        const willHit = willCrit || (die !== 1 && die + bonus >= ac);
        const r = willHit
          ? (willCrit ? seq([face(die), 0.5, 0.5]) : seq([face(die), 0.5]))
          : seq([face(die)]);
        const result = attack(atk, tgt, { random: r });
        if (ac > 8) {
          assert.ok(!(prevHit === false && result.hit === true),
            `hit went false->true as AC increased: die=${die} bonus=${bonus} ac=${ac}`);
        }
        prevHit = result.hit;
      }
    }
  }
});

test("property: increasing attack bonus never turns a hit into a miss", () => {
  for (let die = 1; die <= 20; die++) {
    for (let ac = 10; ac <= 25; ac++) {
      let prevHit = false;
      for (let bonus = 0; bonus <= 15; bonus++) {
        const atk = makeAttacker({ attackBonus: bonus });
        const tgt = makeTarget({ dexterity: 10, armor: ac - 10, cover: 0 });
        const willCrit = die === 20;
        const willHit = willCrit || (die !== 1 && die + bonus >= ac);
        const r = willHit
          ? (willCrit ? seq([face(die), 0.5, 0.5]) : seq([face(die), 0.5]))
          : seq([face(die)]);
        const result = attack(atk, tgt, { random: r });
        if (bonus > 0) {
          assert.ok(!(prevHit === true && result.hit === false),
            `hit went true->false as bonus increased: die=${die} bonus=${bonus} ac=${ac}`);
        }
        prevHit = result.hit;
      }
    }
  }
});

test("property: metamorphic - advantage >= normal >= disadvantage for enumerated space", () => {
  let advHits = 0, normHits = 0, disHits = 0;
  for (let a = 1; a <= 20; a++) {
    for (let b = 1; b <= 20; b++) {
      for (const ac of [10, 13, 15, 18]) {
        const atk = makeAttacker({ attackBonus: 0 });
        const tgt = makeTarget({ dexterity: 10, armor: ac - 10, cover: 0 });

        const advWillCrit = Math.max(a, b) === 20;
        const normWillCrit = a === 20;
        const disWillCrit = Math.min(a, b) === 20;
        const advWillHit = advWillCrit || (Math.max(a, b) !== 1 && Math.max(a, b) >= ac);
        const normWillHit = normWillCrit || (a !== 1 && a >= ac);
        const disWillHit = disWillCrit || (Math.min(a, b) !== 1 && Math.min(a, b) >= ac);

        const rAdv = advWillHit
          ? (advWillCrit ? seq([face(a), face(b), 0.5, 0.5]) : seq([face(a), face(b), 0.5]))
          : seq([face(a), face(b)]);
        const rNorm = normWillHit
          ? (normWillCrit ? seq([face(a), 0.5, 0.5]) : seq([face(a), 0.5]))
          : seq([face(a)]);
        const rDis = disWillHit
          ? (disWillCrit ? seq([face(a), face(b), 0.5, 0.5]) : seq([face(a), face(b), 0.5]))
          : seq([face(a), face(b)]);

        const adv = attack(atk, tgt, { mode: "advantage", random: rAdv });
        const norm = attack(atk, tgt, { mode: "normal", random: rNorm });
        const dis = attack(atk, tgt, { mode: "disadvantage", random: rDis });

        if (adv.hit) advHits++;
        if (norm.hit) normHits++;
        if (dis.hit) disHits++;
        assert.ok(adv.hit || !norm.hit, "advantage must hit if normal hits");
        assert.ok(norm.hit || !dis.hit, "normal must hit if disadvantage hits");
      }
    }
  }
  assert.ok(advHits >= normHits, `adv ${advHits} < norm ${normHits}`);
  assert.ok(normHits >= disHits, `norm ${normHits} < dis ${disHits}`);
});

test("property: applyDamage composition when HP remains above zero", () => {
  for (let hp = 10; hp <= 50; hp += 5) {
    for (let dmg1 = 1; dmg1 <= 5; dmg1++) {
      for (let dmg2 = 1; dmg2 <= 5; dmg2++) {
        if (dmg1 + dmg2 < hp) {
          const once = applyDamage({ hp }, dmg1 + dmg2);
          const twice = applyDamage(applyDamage({ hp }, dmg1), dmg2);
          assert.equal(once.hp, twice.hp,
            `hp=${hp} dmg1=${dmg1} dmg2=${dmg2}`);
        }
      }
    }
  }
});

test("property: applyDamage is idempotent at zero HP", () => {
  for (let dmg = 0; dmg <= 20; dmg++) {
    const result = applyDamage({ hp: 0 }, dmg);
    assert.equal(result.hp, 0);
  }
});
