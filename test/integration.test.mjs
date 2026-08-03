import test from "node:test";
import assert from "node:assert/strict";
import { armorClass, attack, applyDamage, heal, manhattanDistance, counterattackDamage } from "../src/engine/combat.mjs";
import { beginTurn, spend, endTurn } from "../src/engine/turn.mjs";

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

const heroSeed = {
  id: "hero", name: "艾拉", hp: 28, maxHp: 32,
  dexterity: 16, armor: 3, cover: 0, attackBonus: 5,
  highGround: true, x: 1, y: 4, label: "艾",
};

const foeSeeds = [
  { id: "warden", name: "灰誓卫士", hp: 24, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1, label: "卫" },
  { id: "scout", name: "裂谷斥候", hp: 14, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3, label: "斥" },
];

function cloneChar(c) {
  return { ...c };
}

function simulateStrike(hero, foes, selectedId, turn, random) {
  const selected = foes.find((f) => f.id === selectedId && f.hp > 0);
  if (!selected) return { hero, foes, turn, log: "当前没有可攻击的目标", success: false };
  let nextTurn;
  try {
    nextTurn = spend(turn, "action");
  } catch {
    return { hero, foes, turn, log: "本回合的行动资源已经用完", success: false };
  }
  const result = attack(hero, selected, { random });
  const newFoes = foes.map((f) =>
    f.id === selected.id ? applyDamage(f, result.damage) : f
  );
  const log = `${hero.name}${result.hit ? "命中" : "未命中"}${selected.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`;
  return { hero, foes: newFoes, turn: nextTurn, result, log, success: true };
}

function simulateUseItem(hero, turn) {
  let nextTurn;
  try {
    nextTurn = spend(turn, "bonusAction");
  } catch {
    return { hero, turn, log: "本回合的附赠动作已经用完", success: false };
  }
  const healed = heal(hero, 5);
  const recovered = healed.hp - hero.hp;
  const log = recovered
    ? `艾拉使用绷带，恢复 ${recovered} 点生命值`
    : "艾拉生命值已满，绷带没有产生效果";
  return { hero: healed, turn: nextTurn, log, success: true, recovered };
}

function simulateMove(hero, turn, cell) {
  const distance = manhattanDistance(hero, cell);
  if (cell.blocked || distance === 0) {
    return { hero, turn, log: "该位置无法进入", success: false };
  }
  let nextTurn;
  try {
    nextTurn = spend(turn, "movement", distance);
  } catch {
    return { hero, turn, log: "剩余移动力不足", success: false };
  }
  const moved = { ...hero, x: cell.x, y: cell.y, highGround: cell.highGround ?? false };
  const log = `艾拉移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`;
  return { hero: moved, turn: nextTurn, log, success: true };
}

function simulateEndTurn(hero, foes, turn) {
  endTurn(turn);
  const livingFoes = foes.filter((f) => f.hp > 0);
  const damage = counterattackDamage(livingFoes.length);
  const damagedHero = applyDamage(hero, damage);
  const newTurn = beginTurn("hero");
  const log = damage
    ? `敌方完成反击，艾拉受到 ${damage} 点伤害；新回合开始`
    : "战场已肃清，新回合开始";
  return { hero: damagedHero, foes, turn: newTurn, log, counterDamage: damage };
}

test("integration: engine provides heal function for bandage item", () => {
  const hero = cloneChar(heroSeed);
  const result = heal(hero, 5);
  assert.equal(result.hp, 32);
  assert.equal(hero.hp, 28, "original unchanged");
});

test("integration: heal caps at maxHp", () => {
  const hero = { ...cloneChar(heroSeed), hp: 30, maxHp: 32 };
  const result = heal(hero, 5);
  assert.equal(result.hp, 32);
});

test("integration: heal at full HP recovers zero", () => {
  const hero = { ...cloneChar(heroSeed), hp: 32, maxHp: 32 };
  const result = heal(hero, 5);
  assert.equal(result.hp, 32);
});

test("integration: heal does not mutate original", () => {
  const hero = cloneChar(heroSeed);
  const result = heal(hero, 5);
  assert.notStrictEqual(result, hero);
  assert.equal(hero.hp, 28);
});

test("integration: engine provides manhattanDistance for movement", () => {
  const from = { x: 1, y: 4 };
  assert.equal(manhattanDistance(from, { x: 1, y: 4 }), 0);
  assert.equal(manhattanDistance(from, { x: 2, y: 4 }), 1);
  assert.equal(manhattanDistance(from, { x: 1, y: 5 }), 1);
  assert.equal(manhattanDistance(from, { x: 6, y: 1 }), 8);
  assert.equal(manhattanDistance(from, { x: 0, y: 0 }), 5);
});

test("integration: manhattanDistance is symmetric across full board", () => {
  for (let x1 = 0; x1 <= 7; x1++) {
    for (let y1 = 0; y1 <= 5; y1++) {
      for (let x2 = 0; x2 <= 7; x2++) {
        for (let y2 = 0; y2 <= 5; y2++) {
          const a = manhattanDistance({ x: x1, y: y1 }, { x: x2, y: y2 });
          const b = manhattanDistance({ x: x2, y: y2 }, { x: x1, y: y1 });
          assert.equal(a, b);
        }
      }
    }
  }
});

test("integration: engine provides counterattackDamage", () => {
  assert.equal(counterattackDamage(0), 0);
  assert.equal(counterattackDamage(1), 2);
  assert.equal(counterattackDamage(2), 4);
  assert.equal(counterattackDamage(3), 6);
  assert.equal(counterattackDamage(4), 6);
  assert.equal(counterattackDamage(10), 6);
});

test("integration: strike spends action and applies damage to selected target", () => {
  const hero = cloneChar(heroSeed);
  const foes = foeSeeds.map(cloneChar);
  const turn = beginTurn("hero");
  const r = seq([face(15), face(4, 6)]);
  const { foes: newFoes, turn: newTurn, result, success } =
    simulateStrike(hero, foes, "warden", turn, r);
  assert.equal(success, true);
  assert.equal(newTurn.action, 0);
  assert.equal(result.hit, true);
  const warden = newFoes.find((f) => f.id === "warden");
  const originalWarden = foes.find((f) => f.id === "warden");
  assert.equal(warden.hp, originalWarden.hp - result.damage);
});

test("integration: strike on miss deals no damage and still spends action", () => {
  const hero = cloneChar(heroSeed);
  const foes = foeSeeds.map(cloneChar);
  const turn = beginTurn("hero");
  const r = seq([face(1)]);
  const { foes: newFoes, turn: newTurn, result } =
    simulateStrike(hero, foes, "warden", turn, r);
  assert.equal(result.hit, false);
  assert.equal(result.damage, 0);
  assert.equal(newTurn.action, 0);
  const warden = newFoes.find((f) => f.id === "warden");
  assert.equal(warden.hp, 24);
});

test("integration: strike with no action left fails and does not attack", () => {
  const hero = cloneChar(heroSeed);
  const foes = foeSeeds.map(cloneChar);
  let turn = beginTurn("hero");
  turn = spend(turn, "action");
  const r = seq([face(20), face(1, 6), face(1, 6)]);
  const { success, result } = simulateStrike(hero, foes, "warden", turn, r);
  assert.equal(success, false);
  assert.equal(result, undefined);
  assert.equal(r.calls(), 0, "random should not be consumed when action unavailable");
});

test("integration: strike critical hit deals extra damage dice", () => {
  const hero = cloneChar(heroSeed);
  const foes = foeSeeds.map(cloneChar);
  const turn = beginTurn("hero");
  const r = seq([face(20), face(1, 6), face(1, 6)]);
  const { result } = simulateStrike(hero, foes, "scout", turn, r);
  assert.equal(result.critical, true);
  assert.equal(result.damage, 5);
});

test("integration: useItem spends bonus action and heals", () => {
  const hero = cloneChar(heroSeed);
  const turn = beginTurn("hero");
  const { hero: healed, turn: next, success } = simulateUseItem(hero, turn);
  assert.equal(success, true);
  assert.equal(next.bonusAction, 0);
  assert.equal(healed.hp, 32);
});

test("integration: useItem at full HP still spends bonus action", () => {
  const hero = { ...cloneChar(heroSeed), hp: 32 };
  const turn = beginTurn("hero");
  const { hero: healed, turn: next, success } = simulateUseItem(hero, turn);
  assert.equal(success, true);
  assert.equal(healed.hp, 32);
  assert.equal(next.bonusAction, 0);
});

test("integration: useItem without bonus action fails", () => {
  const hero = cloneChar(heroSeed);
  let turn = beginTurn("hero");
  turn = spend(turn, "bonusAction");
  const { success } = simulateUseItem(hero, turn);
  assert.equal(success, false);
});

test("integration: move spends movement resource and updates position", () => {
  const hero = cloneChar(heroSeed);
  const turn = beginTurn("hero");
  const cell = { x: 3, y: 4, blocked: false, highGround: false };
  const { hero: moved, turn: next, success } = simulateMove(hero, turn, cell);
  assert.equal(success, true);
  assert.equal(moved.x, 3);
  assert.equal(moved.y, 4);
  assert.equal(next.movement, 4);
});

test("integration: move to high ground updates highGround flag", () => {
  const hero = cloneChar(heroSeed);
  const turn = beginTurn("hero");
  const cell = { x: 2, y: 3, blocked: false, highGround: true };
  const { hero: moved, success } = simulateMove(hero, turn, cell);
  assert.equal(success, true);
  assert.equal(moved.highGround, true);
});

test("integration: move to non-high-ground clears highGround flag", () => {
  const hero = { ...cloneChar(heroSeed), highGround: true };
  const turn = beginTurn("hero");
  const cell = { x: 2, y: 4, blocked: false, highGround: false };
  const { hero: moved } = simulateMove(hero, turn, cell);
  assert.equal(moved.highGround, false);
});

test("integration: move beyond available movement fails without consuming", () => {
  const hero = cloneChar(heroSeed);
  const turn = beginTurn("hero");
  const cell = { x: 7, y: 1, blocked: false, highGround: false };
  const { success, turn: next } = simulateMove(hero, turn, cell);
  assert.equal(success, false);
  assert.equal(next.movement, 6, "movement not consumed on failure");
});

test("integration: move to blocked cell fails", () => {
  const hero = cloneChar(heroSeed);
  const turn = beginTurn("hero");
  const cell = { x: 3, y: 0, blocked: true, highGround: false };
  const { success } = simulateMove(hero, turn, cell);
  assert.equal(success, false);
});

test("integration: move to same cell (distance 0) fails", () => {
  const hero = cloneChar(heroSeed);
  const turn = beginTurn("hero");
  const cell = { x: 1, y: 4, blocked: false, highGround: false };
  const { success } = simulateMove(hero, turn, cell);
  assert.equal(success, false);
});

test("integration: endTurn resets resources and applies counterattack damage", () => {
  const hero = cloneChar(heroSeed);
  const foes = foeSeeds.map(cloneChar);
  const turn = beginTurn("hero");
  const { hero: damaged, turn: next, counterDamage } = simulateEndTurn(hero, foes, turn);
  assert.equal(next.action, 1);
  assert.equal(next.bonusAction, 1);
  assert.equal(next.movement, 6);
  assert.equal(next.ended, false);
  assert.equal(counterDamage, 4);
  assert.equal(damaged.hp, 24);
});

test("integration: endTurn with no living foes deals no counter damage", () => {
  const hero = cloneChar(heroSeed);
  const foes = foeSeeds.map((f) => ({ ...f, hp: 0 }));
  const turn = beginTurn("hero");
  const { counterDamage, hero: result } = simulateEndTurn(hero, foes, turn);
  assert.equal(counterDamage, 0);
  assert.equal(result.hp, hero.hp);
});

test("integration: full round — attack, heal, move, then end turn", () => {
  let hero = cloneChar(heroSeed);
  let foes = foeSeeds.map(cloneChar);
  let turn = beginTurn("hero");

  const strikeResult = simulateStrike(hero, foes, "scout", turn, seq([face(15), face(4, 6)]));
  assert.equal(strikeResult.success, true);
  foes = strikeResult.foes;
  turn = strikeResult.turn;
  assert.equal(turn.action, 0);

  const itemResult = simulateUseItem(hero, turn);
  hero = itemResult.hero;
  turn = itemResult.turn;
  assert.equal(turn.bonusAction, 0);

  const moveResult = simulateMove(hero, turn, { x: 2, y: 4, blocked: false, highGround: false });
  hero = moveResult.hero;
  turn = moveResult.turn;
  assert.equal(turn.movement, 5);

  assert.throws(() => spend(turn, "action"));
  assert.throws(() => spend(turn, "bonusAction"));

  const endResult = simulateEndTurn(hero, foes, turn);
  hero = endResult.hero;
  turn = endResult.turn;
  assert.equal(turn.action, 1);
  assert.equal(turn.bonusAction, 1);
  assert.equal(turn.movement, 6);
  assert.equal(turn.ended, false);
});

test("integration: cannot act after ending turn within same round", () => {
  let turn = beginTurn("hero");
  turn = endTurn(turn);
  assert.throws(() => spend(turn, "action"));
  assert.throws(() => spend(turn, "bonusAction"));
  assert.throws(() => spend(turn, "movement", 1));
});

test("integration: 5 consecutive rounds maintain all character and resource invariants", () => {
  let hero = cloneChar(heroSeed);
  let foes = foeSeeds.map(cloneChar);

  for (let round = 0; round < 5; round++) {
    let turn = beginTurn("hero");

    assert.equal(turn.action, 1);
    assert.equal(turn.bonusAction, 1);
    assert.equal(turn.movement, 6);
    assert.equal(turn.ended, false);

    const livingFoes = foes.filter((f) => f.hp > 0);
    if (livingFoes.length > 0 && turn.action > 0) {
      const target = livingFoes[0];
      const faceVal = ((round * 7 + 3) % 19) + 2;
      const willHit = faceVal + hero.attackBonus + (hero.highGround ? 2 : 0) >= armorClass(target);
      const willCrit = faceVal === 20;
      const randomValues = [face(faceVal)];
      if (willCrit) {
        randomValues.push(0.3, 0.7);
      } else if (willHit) {
        randomValues.push(0.5);
      }
      const strike = simulateStrike(hero, foes, target.id, turn, seq(randomValues));
      if (strike.success) {
        foes = strike.foes;
        turn = strike.turn;
      }
    }

    if (hero.hp < hero.maxHp && turn.bonusAction > 0) {
      const item = simulateUseItem(hero, turn);
      if (item.success) {
        hero = item.hero;
        turn = item.turn;
      }
    }

    if (turn.movement > 0) {
      const dist = Math.min(2, turn.movement);
      const move = simulateMove(hero, turn, {
        x: hero.x + dist, y: hero.y, blocked: false, highGround: false,
      });
      if (move.success) {
        hero = move.hero;
        turn = move.turn;
      }
    }

    assert.ok(turn.action >= 0 && turn.action <= 1);
    assert.ok(turn.bonusAction >= 0 && turn.bonusAction <= 1);
    assert.ok(turn.movement >= 0 && turn.movement <= 6);

    const end = simulateEndTurn(hero, foes, turn);
    hero = end.hero;
    turn = end.turn;

    assert.ok(hero.hp >= 0 && hero.hp <= hero.maxHp);
    for (const foe of foes) {
      assert.ok(foe.hp >= 0 && foe.hp <= foe.maxHp,
        `${foe.id} hp ${foe.hp} out of bounds in round ${round}`);
    }
  }
});

test("integration: attack then end turn — target HP and hero resources match engine", () => {
  let hero = cloneChar(heroSeed);
  let foes = foeSeeds.map(cloneChar);
  let turn = beginTurn("hero");

  const r = seq([face(18), face(6, 6)]);
  const strike = simulateStrike(hero, foes, "warden", turn, r);
  assert.equal(strike.success, true);
  assert.equal(strike.result.hit, true);

  const expectedDamage = strike.result.damage;
  const wardenAfter = strike.foes.find((f) => f.id === "warden");
  assert.equal(wardenAfter.hp, 24 - expectedDamage);

  foes = strike.foes;
  turn = strike.turn;

  const end = simulateEndTurn(hero, foes, turn);
  assert.equal(end.turn.action, 1);
  assert.equal(end.turn.bonusAction, 1);
  assert.equal(end.turn.movement, 6);
});

test("integration: target with cover has correct AC", () => {
  const warden = foeSeeds.find((f) => f.id === "warden");
  const scout = foeSeeds.find((f) => f.id === "scout");
  assert.equal(armorClass(warden), 10 + Math.floor((12 - 10) / 2) + 4 + 2);
  assert.equal(armorClass(scout), 10 + Math.floor((14 - 10) / 2) + 2 + 0);
});

test("integration: hero with high ground gets +2 on attack rolls", () => {
  const heroWithHg = { ...cloneChar(heroSeed), highGround: true };
  const heroNoHg = { ...cloneChar(heroSeed), highGround: false };
  const target = foeSeeds.find((f) => f.id === "scout");

  const r1 = seq([face(8), face(3, 6)]);
  const r2 = seq([face(8)]);
  const withHg = attack(heroWithHg, target, { random: r1 });
  const noHg = attack(heroNoHg, target, { random: r2 });

  assert.equal(withHg.attackTotal, noHg.attackTotal + 2);
});

test("integration: all foes defeated — counterattack deals zero", () => {
  const hero = cloneChar(heroSeed);
  const foes = [
    { ...foeSeeds[0], hp: 0 },
    { ...foeSeeds[1], hp: 0 },
  ];
  const turn = beginTurn("hero");
  const end = simulateEndTurn(hero, foes, turn);
  assert.equal(end.counterDamage, 0);
  assert.equal(end.hero.hp, hero.hp);
});

test("integration: damage floor — applyDamage never heals from negative damage", () => {
  for (let hp = 0; hp <= 30; hp++) {
    for (let dmg = -10; dmg <= 10; dmg++) {
      const result = applyDamage({ hp }, dmg);
      if (dmg <= 0) {
        assert.equal(result.hp, hp, `hp=${hp} dmg=${dmg} should not change`);
      } else {
        assert.equal(result.hp, Math.max(0, hp - dmg));
      }
    }
  }
});

test("integration: metamorphic — heal then damage respects bounds", () => {
  for (let hp = 0; hp <= 32; hp++) {
    const hero = { ...cloneChar(heroSeed), hp };
    const healed = heal(hero, 5);
    assert.ok(healed.hp >= hp);
    assert.ok(healed.hp <= hero.maxHp);
    const damaged = applyDamage(healed, 5);
    assert.ok(damaged.hp <= healed.hp);
    assert.ok(damaged.hp >= 0);
    if (hp + 5 <= hero.maxHp) {
      assert.equal(damaged.hp, hp, "heal 5 then damage 5 should be identity when not capped");
    }
  }
});

test("integration: deterministic — same seed produces same results across repeated simulations", () => {
  const runSimulation = () => {
    let hero = cloneChar(heroSeed);
    let foes = foeSeeds.map(cloneChar);
    let turn = beginTurn("hero");
    const random = seq([face(15), face(4, 6), face(12), face(3, 6)]);

    const s1 = simulateStrike(hero, foes, "warden", turn, random);
    foes = s1.foes;
    turn = endTurn(s1.turn);
    turn = beginTurn("hero");

    const s2 = simulateStrike(hero, foes, "scout", turn, random);
    foes = s2.foes;

    return {
      dmg1: s1.result.damage,
      dmg2: s2.result.damage,
      hp1: s1.result ? foes.find(f => f.id === "warden").hp : null,
      hp2: s2.result ? foes.find(f => f.id === "scout").hp : null,
    };
  };

  assert.deepEqual(runSimulation(), runSimulation());
});
