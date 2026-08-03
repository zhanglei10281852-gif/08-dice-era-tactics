import test from "node:test";
import assert from "node:assert/strict";
import {
  performAttack,
  performHeal,
  performCell,
  finishRound,
  selectedFoe,
} from "../src/engine/session.mjs";
import { attack, applyDamage, armorClass } from "../src/engine/combat.mjs";
import { beginTurn } from "../src/engine/turn.mjs";
import { dieFaces, mulberry32 } from "./helpers/random.mjs";

// A compact but faithful copy of the UI's starting state.
function baseState(overrides = {}) {
  return {
    hero: { id: "hero", name: "艾拉", hp: 20, maxHp: 32, dexterity: 16, armor: 3, cover: 0, attackBonus: 5, highGround: true, x: 1, y: 4, label: "艾" },
    foes: [
      { id: "warden", name: "灰誓卫士", hp: 24, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1, label: "卫" },
      { id: "scout", name: "裂谷斥候", hp: 14, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3, label: "斥" },
    ],
    selectedId: "warden",
    turn: beginTurn("hero"),
    round: 3,
    mode: "target",
    log: ["起始日志"],
    last: { total: 0, damage: 0, hit: false, die: 0 },
    ...overrides,
  };
}

// --- attack action mirrors the engine ------------------------------------

test("performAttack matches the engine result and spends the action", () => {
  const state = baseState();
  const target = selectedFoe(state);
  // Same faces the session will draw: one d20 then (on a hit) damage dice.
  const engine = attack(state.hero, target, { random: dieFaces([[15, 20], [4, 6]]) });
  const next = performAttack(state, dieFaces([[15, 20], [4, 6]]));

  // Turn resource consumed exactly once.
  assert.equal(next.turn.action, 0);
  assert.equal(state.turn.action, 1, "input state untouched");
  // Target hp reflects engine damage; the other foe is untouched.
  const wardenBefore = target.hp;
  const wardenAfter = next.foes.find((f) => f.id === "warden").hp;
  assert.equal(wardenAfter, applyDamage({ hp: wardenBefore }, engine.damage).hp);
  assert.equal(next.foes.find((f) => f.id === "scout").hp, 14);
  // Dice readout mirrors the engine.
  assert.deepEqual(next.last, {
    total: engine.attackTotal,
    damage: engine.damage,
    hit: engine.hit,
    die: engine.die.total,
  });
  // Log records the same outcome the engine produced.
  assert.match(next.log[0], new RegExp(`D20=${engine.die.total}`));
  assert.match(next.log[0], new RegExp(engine.hit ? "命中" : "未命中"));
});

test("performAttack refuses to act once the action is spent (no ghost damage)", () => {
  const spent = baseState({ turn: { actorId: "hero", action: 0, bonusAction: 1, movement: 6, ended: false } });
  const next = performAttack(spent, dieFaces([[15, 20], [4, 6]]));
  assert.equal(next.foes.find((f) => f.id === "warden").hp, 24, "no damage applied");
  assert.match(next.log[0], /行动资源已经用完/);
});

test("performAttack reports when there is no living target", () => {
  const state = baseState({
    selectedId: "warden",
    foes: [
      { id: "warden", name: "灰誓卫士", hp: 0, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1 },
      { id: "scout", name: "裂谷斥候", hp: 0, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3 },
    ],
  });
  const next = performAttack(state, dieFaces([[15, 20]]));
  assert.match(next.log[0], /没有可攻击的目标/);
  assert.equal(next.turn.action, 1, "no action spent");
});

// --- heal action ----------------------------------------------------------

test("performHeal restores up to 5 hp and spends the bonus action", () => {
  const state = baseState(); // hero.hp = 20, maxHp = 32
  const next = performHeal(state);
  assert.equal(next.hero.hp, 25);
  assert.equal(next.turn.bonusAction, 0);
  assert.match(next.log[0], /恢复 5 点生命值/);
});

test("performHeal clamps at maxHp and reports no effect", () => {
  const state = baseState({ hero: { ...baseState().hero, hp: 30, maxHp: 32 } });
  const next = performHeal(state);
  assert.equal(next.hero.hp, 32, "cannot exceed maxHp");
  const full = baseState({ hero: { ...baseState().hero, hp: 32, maxHp: 32 } });
  const nextFull = performHeal(full);
  assert.equal(nextFull.hero.hp, 32);
  assert.match(nextFull.log[0], /没有产生效果/);
});

// --- targeting / movement -------------------------------------------------

test("performCell on a living foe selects it as target", () => {
  const state = baseState();
  const next = performCell(state, { x: 5, y: 3, blocked: false, highGround: false }); // scout
  assert.equal(next.selectedId, "scout");
  assert.equal(next.mode, "target");
  assert.match(next.log[0], /裂谷斥候.*设为当前目标/);
});

test("performCell moves the hero and spends movement equal to manhattan distance", () => {
  const state = baseState({ mode: "move" });
  // hero at (1,4) -> (3,4): distance 2, empty non-blocked cell.
  const next = performCell(state, { x: 3, y: 4, blocked: false, highGround: false });
  assert.equal(next.hero.x, 3);
  assert.equal(next.hero.y, 4);
  assert.equal(next.turn.movement, 4); // 6 - 2
  assert.equal(next.hero.highGround, false);
  assert.equal(next.mode, "target");
  assert.match(next.log[0], /移动 2 格/);
});

test("performCell refuses moves that are blocked or exceed movement", () => {
  const blocked = performCell(baseState({ mode: "move" }), { x: 1, y: 5, blocked: true, highGround: false });
  assert.match(blocked.log[0], /无法进入/);
  assert.equal(blocked.hero.y, 4, "hero did not move");
  // Distance 6 from (1,4) to (1,4)+... choose a far empty cell needing >6.
  const far = performCell(baseState({ mode: "move" }), { x: 7, y: 5, blocked: false, highGround: false });
  assert.match(far.log[0], /移动力不足/); // distance 6+1=7 > 6
  assert.equal(far.hero.x, 1);
});

test("performCell ignores empty-cell clicks when not in move mode", () => {
  const state = baseState({ mode: "target" });
  const next = performCell(state, { x: 3, y: 4, blocked: false, highGround: false });
  assert.equal(next, state, "state returned unchanged");
});

// --- end of round ---------------------------------------------------------

test("finishRound applies enemy counterattack, resets the turn, advances round", () => {
  const state = baseState(); // 2 living foes -> min(6, 2*2)=4 damage
  const next = finishRound(state);
  assert.equal(next.hero.hp, 16); // 20 - 4
  assert.equal(next.round, 4);
  assert.deepEqual(next.turn, beginTurn("hero"));
  assert.equal(next.mode, "target");
  assert.match(next.log[0], /受到 4 点伤害/);
});

test("finishRound reports a cleared field when no foes remain", () => {
  const state = baseState({
    foes: [
      { id: "warden", name: "灰誓卫士", hp: 0, maxHp: 24, dexterity: 12, x: 6, y: 1 },
      { id: "scout", name: "裂谷斥候", hp: 0, maxHp: 14, dexterity: 14, x: 5, y: 3 },
    ],
  });
  const next = finishRound(state);
  assert.equal(next.hero.hp, state.hero.hp, "no counterattack damage");
  assert.match(next.log[0], /战场已肃清/);
});

// --- multi-turn invariants ------------------------------------------------

test("attacks stop mattering after the action is gone within a round", () => {
  let state = baseState();
  const rng = dieFaces([[15, 20], [6, 6], [15, 20], [6, 6]]);
  const first = performAttack(state, rng);
  assert.equal(first.turn.action, 0);
  const hpAfterFirst = first.foes.find((f) => f.id === "warden").hp;
  // Second attack in the same turn is refused; hp must not change further.
  const second = performAttack(first, rng);
  assert.equal(second.foes.find((f) => f.id === "warden").hp, hpAfterFirst);
  assert.match(second.log[0], /行动资源已经用完/);
});

test("consecutive rounds preserve invariants (property over a seeded playthrough)", () => {
  const rng = mulberry32(20260801);
  let state = baseState();
  for (let round = 0; round < 12; round++) {
    // One attack + one heal per round, then end the round.
    state = performAttack(state, rng);
    state = performHeal(state);

    // Invariants that must hold every round:
    assert.ok(state.turn.action >= 0 && state.turn.bonusAction >= 0 && state.turn.movement >= 0, "no negative resources");
    assert.ok(state.hero.hp >= 0 && state.hero.hp <= state.hero.maxHp, `hero hp ${state.hero.hp} in range`);
    for (const foe of state.foes) {
      assert.ok(foe.hp >= 0 && foe.hp <= foe.maxHp, `foe ${foe.id} hp ${foe.hp} in range`);
    }
    assert.ok(state.log.length <= 8, "log stays capped");

    const before = state.round;
    state = finishRound(state);
    assert.equal(state.round, before + 1, "round advances by one");
    assert.deepEqual(state.turn, beginTurn("hero"), "fresh resources each round");
  }
  assert.equal(state.round, 3 + 12);
});
