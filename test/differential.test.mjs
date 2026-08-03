import test from "node:test";
import assert from "node:assert/strict";
// UI interaction entry: exactly what App.jsx calls per click.
import { performAttack, performHeal, performCell, finishRound } from "../src/engine/session.mjs";
// Domain engine entry: the raw combat/turn primitives, composed directly here.
import { attack, applyDamage } from "../src/engine/combat.mjs";
import { beginTurn, spend } from "../src/engine/turn.mjs";
import { mulberry32 } from "./helpers/random.mjs";

// A faithful, UI-free copy of the starting game state (hp low enough that heals
// and counterattacks actually move numbers).
function baseState() {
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
  };
}

const FOE_CELLS = [
  { x: 6, y: 1 },
  { x: 5, y: 3 },
];
const EMPTY_CELLS = [
  { x: 0, y: 0 },
  { x: 7, y: 5 },
  { x: 2, y: 2 },
  { x: 0, y: 5 },
];

// A random() that draws a fixed seeded stream and counts how many values it
// yields, so we can compare RNG consumption between the two entries.
function countingRng(seed) {
  const base = mulberry32(seed);
  let count = 0;
  return {
    fn: () => {
      count += 1;
      return base();
    },
    get count() {
      return count;
    },
  };
}

const re = (pattern) => (line) => pattern.test(line);

// ---------------------------------------------------------------------------
// UI INTERACTION ENTRY — mirror the exact click wiring in App.jsx.
// ---------------------------------------------------------------------------
function sessionStep(state, op, rng) {
  switch (op.type) {
    case "select":
      return performCell(state, { ...FOE_CELLS[op.foe], blocked: false, highGround: false });
    case "cell": // raw click on a cell in the CURRENT mode
      return performCell(state, { x: op.x, y: op.y, blocked: false, highGround: false });
    case "move": // UI: press "移动" (enter move mode) then click destination
      return performCell({ ...state, mode: "move" }, { x: op.x, y: op.y, blocked: op.blocked, highGround: op.highGround });
    case "attack":
      return performAttack(state, rng);
    case "heal":
      return performHeal(state);
    case "end":
      return finishRound(state);
    default:
      throw new Error(`unknown op ${op.type}`);
  }
}

// ---------------------------------------------------------------------------
// DOMAIN ENGINE ENTRY — an independent oracle built from the raw engine
// primitives. Returns the next canonical state plus a predicate describing what
// the newest battle-log line must convey (or null when no line is appended).
// ---------------------------------------------------------------------------
function selectFoe(state) {
  return state.foes.find((f) => f.id === state.selectedId) || state.foes.find((f) => f.hp > 0);
}

// The cell-click rule (targeting + movement), rebuilt from primitives.
function engineCell(state, cell) {
  const foe = state.foes.find((f) => f.x === cell.x && f.y === cell.y && f.hp > 0);
  if (foe) {
    return { state: { ...state, selectedId: foe.id, mode: "target" }, log: (l) => l.includes(foe.name) && l.includes("设为当前目标") };
  }
  if (state.mode !== "move") return { state, log: null }; // inert click in target mode
  const distance = Math.abs(cell.x - state.hero.x) + Math.abs(cell.y - state.hero.y);
  if (cell.blocked || distance === 0) return { state: { ...state }, log: re(/无法进入/) };
  let nextTurn;
  try {
    nextTurn = spend(state.turn, "movement", distance);
  } catch {
    return { state: { ...state }, log: re(/移动力不足/) };
  }
  const hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround };
  return { state: { ...state, turn: nextTurn, hero, mode: "target" }, log: (l) => l.includes(`移动 ${distance} 格`) };
}

function engineStep(state, op, rng) {
  switch (op.type) {
    case "select":
      return engineCell(state, { ...FOE_CELLS[op.foe], blocked: false, highGround: false });
    case "cell":
      return engineCell(state, { x: op.x, y: op.y, blocked: false, highGround: false });
    case "move":
      return engineCell({ ...state, mode: "move" }, { x: op.x, y: op.y, blocked: op.blocked, highGround: op.highGround });
    case "attack": {
      const target = selectFoe(state);
      if (!target || target.hp <= 0) return { state: { ...state }, log: re(/没有可攻击的目标/) };
      let nextTurn;
      try {
        nextTurn = spend(state.turn, "action");
      } catch {
        return { state: { ...state }, log: re(/行动资源已经用完/) };
      }
      const result = attack(state.hero, target, { random: rng });
      const foes = state.foes.map((f) => (f.id === target.id ? applyDamage(f, result.damage) : f));
      const next = { ...state, turn: nextTurn, foes, last: { total: result.attackTotal, damage: result.damage, hit: result.hit, die: result.die.total } };
      const log = (l) =>
        l.includes(`D20=${result.die.total}`) &&
        l.includes(result.hit ? "命中" : "未命中") &&
        (!result.hit || l.includes(`造成 ${result.damage}`)) &&
        (!result.critical || l.includes("重击"));
      return { state: next, log };
    }
    case "heal": {
      let nextTurn;
      try {
        nextTurn = spend(state.turn, "bonusAction");
      } catch {
        return { state: { ...state }, log: re(/附赠动作已经用完/) };
      }
      const recovered = Math.min(5, state.hero.maxHp - state.hero.hp);
      const hero = { ...state.hero, hp: state.hero.hp + recovered };
      const log = recovered ? (l) => l.includes(`恢复 ${recovered} 点生命值`) : re(/没有产生效果/);
      return { state: { ...state, turn: nextTurn, hero }, log };
    }
    case "end": {
      const attackers = state.foes.filter((f) => f.hp > 0).length;
      const damage = Math.min(6, attackers * 2);
      const hero = applyDamage(state.hero, damage);
      const log = damage ? (l) => l.includes(`受到 ${damage} 点伤害`) : re(/战场已肃清/);
      return { state: { ...state, hero, round: state.round + 1, turn: beginTurn(state.turn.actorId), mode: "target" }, log };
    }
    default:
      throw new Error(`unknown op ${op.type}`);
  }
}

// Fields that MUST agree between the two entries (log is checked separately).
function canonical({ hero, foes, selectedId, turn, round, mode, last }) {
  return { hero, foes, selectedId, turn, round, mode, last };
}

// Run a program through both entries in lockstep. Returns null when the two
// agree at every step, otherwise the first diverging step and why.
function runDifferential(program, seed) {
  const sRng = countingRng(seed);
  const eRng = countingRng(seed);
  let s = baseState();
  let e = baseState();
  for (let i = 0; i < program.length; i++) {
    const op = program[i];
    const sPrev = s;
    const sBefore = sRng.count;
    s = sessionStep(s, op, sRng.fn);
    const sUsed = sRng.count - sBefore;

    const eBefore = eRng.count;
    const { state: eNext, log } = engineStep(e, op, eRng.fn);
    const eUsed = eRng.count - eBefore;
    e = eNext;

    let reason = null;
    try {
      assert.deepEqual(canonical(s), canonical(e));
    } catch {
      reason = "state";
    }
    if (!reason && sUsed !== eUsed) reason = `rng ${sUsed} vs ${eUsed}`;
    if (!reason) {
      if (log === null) {
        // No line should have been appended; the log is unchanged.
        if (!deepEqualSafe(s.log, sPrev.log)) reason = "log-should-be-unchanged";
      } else if (!log(s.log[0])) {
        reason = `log "${s.log[0]}"`;
      }
    }
    if (reason) return { index: i, op, reason, session: canonical(s), engine: canonical(e) };
  }
  return null;
}

function deepEqualSafe(a, b) {
  try {
    assert.deepEqual(a, b);
    return true;
  } catch {
    return false;
  }
}

// Blindly generate a program from a seed (pure data, no state inspection).
function generateProgram(seed, length) {
  const rng = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const kinds = ["attack", "heal", "move", "select", "end", "cell"];
  const ops = [];
  for (let i = 0; i < length; i++) {
    const type = pick(kinds);
    if (type === "move") ops.push({ type, x: Math.floor(rng() * 8), y: Math.floor(rng() * 6), blocked: rng() < 0.25, highGround: rng() < 0.3 });
    else if (type === "select") ops.push({ type, foe: rng() < 0.5 ? 0 : 1 });
    else if (type === "cell") { const c = pick(EMPTY_CELLS); ops.push({ type, x: c.x, y: c.y }); }
    else ops.push({ type });
  }
  return ops;
}

// Generic shrinker: shortest prefix for which `fails(prefix)` is true. Because a
// step-by-step divergence is stable under truncation, the first failing prefix
// is the minimal reproducer.
function shortestFailingPrefix(program, fails) {
  for (let k = 1; k <= program.length; k++) {
    const prefix = program.slice(0, k);
    if (fails(prefix)) return prefix;
  }
  return null;
}

// ---------------------------------------------------------------------------
// TESTS
// ---------------------------------------------------------------------------

test("UI entry and engine entry agree step-by-step for many fixed seeds", () => {
  for (let seed = 1; seed <= 80; seed++) {
    const program = generateProgram(seed, 24);
    const diff = runDifferential(program, seed * 13 + 7);
    if (diff) {
      // Reduce to the shortest reproducing prefix before failing, for locality.
      const minimal = shortestFailingPrefix(program, (p) => runDifferential(p, seed * 13 + 7) !== null);
      assert.fail(
        `seed ${seed}: entries diverged (${diff.reason}) at step ${diff.index} (${diff.op.type}).\n` +
          `Shortest reproducing prefix (${minimal.length} ops): ${JSON.stringify(minimal)}\n` +
          `session=${JSON.stringify(diff.session)}\nengine=${JSON.stringify(diff.engine)}`,
      );
    }
  }
});

test("replaying a program through both entries with the same seed is deterministic", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const program = generateProgram(seed, 20);
    assert.equal(runDifferential(program, seed + 500), null);
    assert.equal(runDifferential(program, seed + 500), null); // second run identical
  }
});

test("the shrinker returns the shortest reproducing prefix", () => {
  // A program where a synthetic failure first appears at the third op.
  const program = [{ type: "heal" }, { type: "end" }, { type: "attack" }, { type: "heal" }, { type: "end" }];
  // Synthetic predicate: "diverges" as soon as the prefix contains an attack.
  const minimal = shortestFailingPrefix(program, (p) => p.some((op) => op.type === "attack"));
  assert.deepEqual(minimal, program.slice(0, 3), "should stop at the first prefix that reproduces");

  // Length-threshold predicate: minimal prefix is exactly the threshold length.
  const byLength = shortestFailingPrefix(program, (p) => p.length >= 2);
  assert.equal(byLength.length, 2);

  // No failure -> null (matches the real, passing differential above).
  assert.equal(shortestFailingPrefix(program, () => false), null);
});

// --- metamorphic: invalid ops don't change RNG call count -----------------

// Total RNG values consumed by the UI entry when running a program.
function sessionRngUsage(program, seed) {
  const rng = countingRng(seed);
  let s = baseState();
  const perOp = [];
  for (const op of program) {
    const before = rng.count;
    s = sessionStep(s, op, rng.fn);
    perOp.push(rng.count - before);
  }
  return { total: rng.count, perOp, state: s };
}

test("inert invalid clicks consume no randomness and don't shift later RNG usage", () => {
  // A legal program that never leaves "target" mode, so an empty-cell click is
  // genuinely inert.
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
  const invalid = { type: "cell", x: 0, y: 0 }; // no foe at (0,0), target mode -> inert

  for (let seed = 1; seed <= 30; seed++) {
    const clean = sessionRngUsage(legal, seed);
    const polluted = [];
    for (const op of legal) polluted.push(invalid, op);
    polluted.push(invalid);
    const dirty = sessionRngUsage(polluted, seed);

    // 1) Total randomness consumed is unchanged by the inert ops.
    assert.equal(dirty.total, clean.total, `seed ${seed}: total RNG usage changed`);
    // 2) Each inserted invalid op consumed exactly zero randomness.
    dirty.perOp.forEach((used, idx) => {
      if (polluted[idx] === invalid) assert.equal(used, 0, `seed ${seed}: inert op at ${idx} consumed RNG`);
    });
    // 3) The per-op usage of the legal ops is identical once inert ops are dropped.
    const legalUsage = dirty.perOp.filter((_, idx) => polluted[idx] !== invalid);
    assert.deepEqual(legalUsage, clean.perOp, `seed ${seed}: legal-op RNG usage shifted`);
  }
});

test("attacks with no valid target consume no randomness", () => {
  // Once every foe is dead, an attack op is rejected before rolling any dice.
  let state = baseState();
  state = { ...state, foes: state.foes.map((f) => ({ ...f, hp: 0 })) };
  const rng = countingRng(1);
  const before = rng.count;
  const next = performAttack(state, rng.fn);
  assert.equal(rng.count - before, 0, "rejected attack must not roll dice");
  assert.deepEqual(next.foes, state.foes);
  assert.match(next.log[0], /没有可攻击的目标/);
});
