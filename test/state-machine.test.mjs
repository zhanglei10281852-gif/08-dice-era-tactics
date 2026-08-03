import test from "node:test";
import assert from "node:assert/strict";
import {
  performAttack,
  performHeal,
  performCell,
  finishRound,
} from "../src/engine/session.mjs";
import { beginTurn } from "../src/engine/turn.mjs";
import { mulberry32 } from "./helpers/random.mjs";

// A faithful, UI-free copy of the starting game state. Foe positions are the
// same fixed coordinates the board uses, so "select" clicks resolve like the UI.
function baseState(overrides = {}) {
  return {
    hero: { id: "hero", name: "艾拉", hp: 22, maxHp: 32, dexterity: 16, armor: 3, cover: 0, attackBonus: 5, highGround: true, x: 1, y: 4, label: "艾" },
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

const FOE_CELLS = [
  { x: 6, y: 1 },
  { x: 5, y: 3 },
];
// Grid cells that never hold a foe — clicking them in "target" mode is inert.
const EMPTY_CELLS = [
  { x: 0, y: 0 },
  { x: 7, y: 5 },
  { x: 2, y: 2 },
  { x: 0, y: 5 },
];

// Execute one operation, mirroring exactly what the UI does per click.
// `diceRng` is the single injected randomness source for attacks.
function step(state, op, diceRng) {
  switch (op.type) {
    case "select":
      return performCell(state, { ...FOE_CELLS[op.foe], blocked: false, highGround: false });
    case "cell": // a raw cell click (used for inert/empty clicks)
      return performCell(state, { x: op.x, y: op.y, blocked: false, highGround: false });
    case "move": {
      // UI flow: press "移动" (enter move mode), then click the destination.
      const moving = { ...state, mode: "move" };
      return performCell(moving, { x: op.x, y: op.y, blocked: op.blocked, highGround: op.highGround });
    }
    case "attack":
      return performAttack(state, diceRng);
    case "heal":
      return performHeal(state);
    case "end":
      return finishRound(state);
    default:
      throw new Error(`unknown op ${op.type}`);
  }
}

// Every reachable state must respect these rule boundaries.
function assertInvariants(state, context) {
  const t = state.turn;
  assert.ok(t.action >= 0 && t.action <= 1, `${context}: action ${t.action} out of [0,1]`);
  assert.ok(t.bonusAction >= 0 && t.bonusAction <= 1, `${context}: bonusAction ${t.bonusAction} out of [0,1]`);
  assert.ok(t.movement >= 0 && t.movement <= 6, `${context}: movement ${t.movement} out of [0,6]`);
  assert.equal(typeof t.action, "number");
  assert.equal(typeof t.movement, "number");
  assert.equal(t.ended, false, `${context}: turn should never be left ended between ops`);
  assert.ok(state.hero.hp >= 0 && state.hero.hp <= state.hero.maxHp, `${context}: hero hp ${state.hero.hp} out of range`);
  for (const foe of state.foes) {
    assert.ok(foe.hp >= 0 && foe.hp <= foe.maxHp, `${context}: foe ${foe.id} hp ${foe.hp} out of range`);
  }
  assert.ok(["target", "move"].includes(state.mode), `${context}: bad mode ${state.mode}`);
  assert.ok(state.log.length <= 8, `${context}: log length ${state.log.length} exceeds cap`);
}

// Blindly generate a fixed operation program from a seed. Generation never
// inspects runtime state, so the program is pure data the rules must survive.
function generateProgram(seed, length) {
  const rng = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const kinds = ["attack", "heal", "move", "select", "end", "cell"];
  const ops = [];
  for (let i = 0; i < length; i++) {
    const type = pick(kinds);
    if (type === "move") {
      ops.push({ type, x: Math.floor(rng() * 8), y: Math.floor(rng() * 6), blocked: rng() < 0.25, highGround: rng() < 0.3 });
    } else if (type === "select") {
      ops.push({ type, foe: rng() < 0.5 ? 0 : 1 });
    } else if (type === "cell") {
      const cell = pick(EMPTY_CELLS);
      ops.push({ type, x: cell.x, y: cell.y });
    } else {
      ops.push({ type });
    }
  }
  return ops;
}

function run(program, diceSeed) {
  const diceRng = mulberry32(diceSeed);
  let state = baseState();
  const trace = [];
  program.forEach((op, i) => {
    state = step(state, op, diceRng);
    assertInvariants(state, `seed step ${i} (${op.type})`);
    trace.push(state);
  });
  return { state, trace };
}

// --- 1. Generated programs never breach rule boundaries -------------------

test("generated operation programs keep every step within rule bounds", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const program = generateProgram(seed, 25);
    run(program, seed * 7 + 1); // invariants asserted inside run()
  }
});

// --- 2. Same random sequence -> identical state and log -------------------

test("replaying the same program and dice seed is fully deterministic", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const program = generateProgram(seed, 20);
    const first = run(program, seed + 1000);
    const second = run(program, seed + 1000);
    // Character state, turn resources, round, selection AND the battle log must
    // match byte-for-byte across replays.
    assert.deepEqual(second.state, first.state, `state diverged for seed ${seed}`);
    assert.deepEqual(second.state.log, first.state.log, `log diverged for seed ${seed}`);
  }
});

test("a different dice seed can change outcomes (determinism is from the seed, not luck)", () => {
  // Guards against the tests accidentally passing because attacks are no-ops.
  const program = [
    { type: "select", foe: 0 },
    { type: "attack" },
    { type: "end" },
    { type: "attack" },
    { type: "end" },
    { type: "attack" },
  ];
  const a = run(program, 11);
  const b = run(program, 987654);
  assert.notDeepEqual(a.state.log, b.state.log, "different seeds should be able to produce different logs");
});

// --- 3. Metamorphic: inert invalid ops don't change results ---------------

// Insert clicks on empty cells while in "target" mode. Those are genuine no-ops
// (performCell returns the same state), so a legal program's outcome — state
// and log — must be untouched no matter how many are interleaved.
test("interleaving inert empty-cell clicks changes nothing (state + log)", () => {
  // A legal program that stays in "target" mode at every boundary (no moves),
  // so an empty-cell click is always inert.
  const legal = [
    { type: "select", foe: 0 },
    { type: "attack" },
    { type: "heal" },
    { type: "end" },
    { type: "select", foe: 1 },
    { type: "attack" },
    { type: "end" },
    { type: "attack" },
  ];
  const invalid = () => ({ type: "cell", x: 0, y: 0 }); // (0,0) has no foe

  for (let seed = 1; seed <= 30; seed++) {
    const clean = run(legal, seed);
    // Build a polluted program: an invalid click before and after every op.
    const polluted = [];
    for (const op of legal) {
      polluted.push(invalid(), op);
    }
    polluted.push(invalid());
    const dirty = run(polluted, seed);
    assert.deepEqual(dirty.state, clean.state, `seed ${seed}: state changed by inert ops`);
    assert.deepEqual(dirty.state.log, clean.state.log, `seed ${seed}: log changed by inert ops`);
  }
});

// Rejected-with-logging invalid ops (attacks when nothing is alive to hit) must
// not change the canonical game state, and the legal ops around them must
// produce identical state transitions — only extra rejection lines appear.
test("rejected invalid attacks don't alter subsequent legal operations", () => {
  const deadFoes = [
    { id: "warden", name: "灰誓卫士", hp: 0, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1, label: "卫" },
    { id: "scout", name: "裂谷斥候", hp: 0, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3, label: "斥" },
  ];
  const start = () => baseState({ foes: deadFoes.map((f) => ({ ...f })), hero: { ...baseState().hero, hp: 20 } });

  const runFrom = (state, program) => {
    const diceRng = mulberry32(1); // no living target -> attacks draw no dice
    for (const op of program) {
      state = step(state, op, diceRng);
      assertInvariants(state, `dead-foe ${op.type}`);
    }
    return state;
  };

  const legal = [{ type: "heal" }, { type: "end" }, { type: "heal" }, { type: "end" }];
  const polluted = [
    { type: "attack" }, // rejected: no living target
    { type: "heal" },
    { type: "attack" }, // rejected
    { type: "end" },
    { type: "attack" }, // rejected
    { type: "heal" },
    { type: "end" },
  ];

  const cleanState = runFrom(start(), legal);
  const dirtyState = runFrom(start(), polluted);

  // Compare canonical game state, ignoring the append-only log journal.
  const canonical = ({ hero, foes, turn, round, selectedId, mode, last }) => ({ hero, foes, turn, round, selectedId, mode, last });
  assert.deepEqual(canonical(dirtyState), canonical(cleanState), "rejected attacks changed canonical state");

  // The extra log lines are exactly the rejection notices; removing them yields
  // the clean log, proving legal ops logged identically.
  const withoutRejections = dirtyState.log.filter((line) => !/没有可攻击的目标|行动资源已经用完/.test(line));
  assert.deepEqual(withoutRejections, cleanState.log, "legal-op log entries diverged");
});
