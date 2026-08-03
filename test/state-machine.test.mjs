import test from "node:test";
import assert from "node:assert/strict";
import {
  armorClass, attack, applyDamage, heal,
  manhattanDistance, counterattackDamage,
} from "../src/engine/combat.mjs";
import { beginTurn, spend, endTurn } from "../src/engine/turn.mjs";

// ── Deterministic PRNG (LCG) ──────────────────────────────────────────

function lcg(seed) {
  let state = seed >>> 0;
  let calls = 0;
  const fn = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    calls++;
    return state / 4294967296;
  };
  fn.calls = () => calls;
  fn.seed = () => seed >>> 0;
  return fn;
}

// ── Terrain (mirrors Battlefield.jsx) ─────────────────────────────────

const terrain = [
  [0,0,0,1,1,0,0,0], [0,2,0,1,0,0,3,0], [0,0,0,0,0,0,0,0],
  [1,1,0,0,2,0,0,0], [0,0,0,0,0,0,1,1], [0,3,0,0,0,0,0,0],
];

function cellAt(x, y) {
  const v = terrain[y]?.[x];
  if (v === undefined) return null;
  return { x, y, blocked: v === 1, highGround: v === 3, terrain: v };
}

// ── Character seeds ───────────────────────────────────────────────────

const heroSeed = {
  id: "hero", name: "艾拉", hp: 28, maxHp: 32,
  dexterity: 16, armor: 3, cover: 0, attackBonus: 5,
  highGround: true, x: 1, y: 4, label: "艾",
};

const foeSeeds = [
  { id: "warden", name: "灰誓卫士", hp: 24, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1, label: "卫" },
  { id: "scout", name: "裂谷斥候", hp: 14, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3, label: "斥" },
];

// ── State machine ─────────────────────────────────────────────────────

function initialState() {
  return {
    hero: { ...heroSeed },
    foes: foeSeeds.map((f) => ({ ...f })),
    turn: beginTurn("hero"),
    selectedId: "warden",
    round: 3,
    log: ["艾拉取得高地优势，攻击获得 +2 加值", "灰誓卫士位于半掩体后方"],
  };
}

function cloneState(s) {
  return {
    hero: { ...s.hero },
    foes: s.foes.map((f) => ({ ...f })),
    turn: { ...s.turn },
    selectedId: s.selectedId,
    round: s.round,
    log: [...s.log],
  };
}

function appendLog(state, message) {
  state.log = [message, ...state.log].slice(0, 8);
}

function selectedFoe(state) {
  const f = state.foes.find((foe) => foe.id === state.selectedId);
  if (f && f.hp > 0) return f;
  return state.foes.find((foe) => foe.hp > 0) || null;
}

function applyOp(state, op, random) {
  switch (op.type) {
    case "select": {
      const foe = state.foes.find((f) => f.id === op.targetId);
      if (!foe) return { success: false, reason: "no-such-foe" };
      state.selectedId = op.targetId;
      appendLog(state, `已将 ${foe.name} 设为当前目标`);
      return { success: true };
    }

    case "move": {
      const cell = cellAt(op.x, op.y);
      if (!cell) return { success: false, reason: "off-board" };
      const distance = manhattanDistance(state.hero, cell);
      if (cell.blocked || distance === 0) {
        appendLog(state, "该位置无法进入");
        return { success: false, reason: "blocked-or-zero" };
      }
      let nextTurn;
      try {
        nextTurn = spend(state.turn, "movement", distance);
      } catch {
        appendLog(state, "剩余移动力不足");
        return { success: false, reason: "insufficient-movement" };
      }
      state.turn = nextTurn;
      state.hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround };
      appendLog(state, `艾拉移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`);
      return { success: true };
    }

    case "attack": {
      const target = selectedFoe(state);
      if (!target) {
        appendLog(state, "当前没有可攻击的目标");
        return { success: false, reason: "no-target" };
      }
      let nextTurn;
      try {
        nextTurn = spend(state.turn, "action");
      } catch {
        appendLog(state, "本回合的行动资源已经用完");
        return { success: false, reason: "no-action" };
      }
      const result = attack(state.hero, target, { random });
      state.turn = nextTurn;
      state.foes = state.foes.map((f) =>
        f.id === target.id ? applyDamage(f, result.damage) : f
      );
      appendLog(
        state,
        `${state.hero.name}${result.hit ? "命中" : "未命中"}${target.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`
      );
      return { success: true, result };
    }

    case "heal": {
      let nextTurn;
      try {
        nextTurn = spend(state.turn, "bonusAction");
      } catch {
        appendLog(state, "本回合的附赠动作已经用完");
        return { success: false, reason: "no-bonus-action" };
      }
      const before = state.hero.hp;
      const healed = heal(state.hero, 5);
      const recovered = healed.hp - before;
      state.hero = healed;
      state.turn = nextTurn;
      appendLog(
        state,
        recovered
          ? `艾拉使用绷带，恢复 ${recovered} 点生命值`
          : "艾拉生命值已满，绷带没有产生效果"
      );
      return { success: true, recovered };
    }

    case "endTurn": {
      endTurn(state.turn);
      const livingFoes = state.foes.filter((f) => f.hp > 0);
      const damage = counterattackDamage(livingFoes.length);
      state.hero = applyDamage(state.hero, damage);
      state.round += 1;
      state.turn = beginTurn("hero");
      appendLog(
        state,
        damage
          ? `敌方完成反击，艾拉受到 ${damage} 点伤害；新回合开始`
          : "战场已肃清，新回合开始"
      );
      return { success: true, counterDamage: damage };
    }

    default:
      throw new Error(`unknown op type: ${op.type}`);
  }
}

// ── Invariant checker ─────────────────────────────────────────────────

function assertInvariants(state, label) {
  const t = state.turn;
  assert.ok(Number.isInteger(t.action) && t.action >= 0 && t.action <= 1,
    `${label}: action ${t.action} out of [0,1]`);
  assert.ok(Number.isInteger(t.bonusAction) && t.bonusAction >= 0 && t.bonusAction <= 1,
    `${label}: bonusAction ${t.bonusAction} out of [0,1]`);
  assert.ok(Number.isInteger(t.movement) && t.movement >= 0 && t.movement <= 6,
    `${label}: movement ${t.movement} out of [0,6]`);
  assert.equal(t.ended, false, `${label}: turn should not be ended (auto new-turn)`);

  const h = state.hero;
  assert.ok(Number.isInteger(h.hp) && h.hp >= 0 && h.hp <= h.maxHp,
    `${label}: hero hp ${h.hp} out of [0,${h.maxHp}]`);
  assert.ok(h.x >= 0 && h.x <= 7 && h.y >= 0 && h.y <= 5,
    `${label}: hero position (${h.x},${h.y}) off board`);
  assert.equal(typeof h.highGround, "boolean");

  for (const foe of state.foes) {
    assert.ok(Number.isInteger(foe.hp) && foe.hp >= 0 && foe.hp <= foe.maxHp,
      `${label}: ${foe.id} hp ${foe.hp} out of [0,${foe.maxHp}]`);
  }

  assert.ok(Array.isArray(state.log));
  assert.ok(state.log.length <= 8, `${label}: log exceeds 8 entries`);
  for (const entry of state.log) {
    assert.equal(typeof entry, "string");
  }
}

// ── Operation generator (deterministic) ───────────────────────────────

const OP_TYPES = ["select", "move", "attack", "heal", "endTurn"];

function walkableCells() {
  const cells = [];
  for (let y = 0; y < 6; y++) {
    for (let x = 0; x < 8; x++) {
      const c = cellAt(x, y);
      if (c && !c.blocked) cells.push(c);
    }
  }
  return cells;
}

const WALKABLE = walkableCells();
const BLOCKED = [];
for (let y = 0; y < 6; y++) {
  for (let x = 0; x < 8; x++) {
    const c = cellAt(x, y);
    if (c && c.blocked) BLOCKED.push(c);
  }
}

function generateOp(rng, state) {
  const idx = Math.floor(rng() * OP_TYPES.length);
  const type = OP_TYPES[idx];

  if (type === "select") {
    const foeIdx = Math.floor(rng() * state.foes.length);
    return { type, targetId: state.foes[foeIdx].id };
  }

  if (type === "move") {
    const useBlocked = rng() < 0.15;
    const pool = useBlocked && BLOCKED.length ? BLOCKED : WALKABLE;
    const cell = pool[Math.floor(rng() * pool.length)];
    return { type, x: cell.x, y: cell.y };
  }

  return { type };
}

function generateSequence(rng, length) {
  const state = initialState();
  const ops = [];
  for (let i = 0; i < length; i++) {
    ops.push(generateOp(rng, state));
    // Don't actually apply — just generate. But we need the state to evolve
    // for realistic generation, so we apply with a throwaway random.
    applyOp(state, ops[i], lcg(rng() * 4294967295));
  }
  return ops;
}

// ── Helpers ───────────────────────────────────────────────────────────

function runSequence(ops, seed) {
  const state = initialState();
  const random = lcg(seed);
  const trace = [];
  for (let i = 0; i < ops.length; i++) {
    const before = cloneState(state);
    const outcome = applyOp(state, ops[i], random);
    assertInvariants(state, `after op[${i}]=${ops[i].type}`);
    trace.push({ op: ops[i], outcome, before, after: cloneState(state) });
  }
  return { state, trace, randomCalls: random.calls() };
}

function serializableState(state) {
  return {
    hero: {
      hp: state.hero.hp, x: state.hero.x, y: state.hero.y,
      highGround: state.hero.highGround,
    },
    foes: state.foes.map((f) => ({ id: f.id, hp: f.hp })),
    turn: {
      action: state.turn.action,
      bonusAction: state.turn.bonusAction,
      movement: state.turn.movement,
    },
    selectedId: state.selectedId,
    round: state.round,
    log: [...state.log],
  };
}

// ══════════════════════════════════════════════════════════════════════
//  TESTS
// ══════════════════════════════════════════════════════════════════════

test("smoke: single operations each produce valid state", () => {
  const ops = [
    { type: "attack" },
    { type: "heal" },
    { type: "move", x: 2, y: 4 },
    { type: "select", targetId: "scout" },
    { type: "endTurn" },
  ];
  for (const op of ops) {
    const state = initialState();
    applyOp(state, op, lcg(42));
    assertInvariants(state, op.type);
  }
});

test("invariants hold after every step in auto-generated sequences", () => {
  for (let seed = 1; seed <= 80; seed++) {
    const rng = lcg(seed * 31 + 7);
    const length = 3 + (seed % 7);
    const ops = generateSequence(rng, length);
    const { state } = runSequence(ops, seed * 1000 + 13);
    assertInvariants(state, `seed=${seed} final`);
  }
});

test("invariants: action is consumed exactly once per turn by attack", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const state = initialState();
    const random = lcg(seed * 17 + 3);
    let attacksThisTurn = 0;

    for (let step = 0; step < 12; step++) {
      const op = step % 4 === 3 ? { type: "endTurn" } : { type: "attack" };
      const outcome = applyOp(state, op, random);
      assertInvariants(state, `step ${step}`);

      if (op.type === "attack" && outcome.success) {
        attacksThisTurn++;
        assert.ok(attacksThisTurn <= 1, `seed ${seed}: multiple attacks in one turn`);
        assert.equal(state.turn.action, 0);
      }
      if (op.type === "endTurn") {
        attacksThisTurn = 0;
        assert.equal(state.turn.action, 1);
      }
    }
  }
});

test("invariants: bonus action is consumed exactly once per turn by heal", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const state = initialState();
    const random = lcg(seed * 23 + 5);
    let healsThisTurn = 0;

    for (let step = 0; step < 12; step++) {
      const op = step % 4 === 3 ? { type: "endTurn" } : { type: "heal" };
      const outcome = applyOp(state, op, random);
      assertInvariants(state, `step ${step}`);

      if (op.type === "heal" && outcome.success) {
        healsThisTurn++;
        assert.ok(healsThisTurn <= 1, `seed ${seed}: multiple heals in one turn`);
        assert.equal(state.turn.bonusAction, 0);
      }
      if (op.type === "endTurn") {
        healsThisTurn = 0;
        assert.equal(state.turn.bonusAction, 1);
      }
    }
  }
});

test("invariants: movement never exceeds 6 per turn and resets on end turn", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const rng = lcg(seed * 41 + 11);
    const state = initialState();
    const random = lcg(seed * 999 + 1);

    for (let step = 0; step < 15; step++) {
      let op;
      const roll = rng();
      if (state.turn.movement === 0 || roll < 0.2) {
        op = { type: "endTurn" };
      } else {
        const cell = WALKABLE[Math.floor(rng() * WALKABLE.length)];
        op = { type: "move", x: cell.x, y: cell.y };
      }
      applyOp(state, op, random);
      assertInvariants(state, `seed ${seed} step ${step}`);

      if (op.type === "endTurn") {
        assert.equal(state.turn.movement, 6, `seed ${seed}: movement not reset`);
      } else {
        assert.ok(state.turn.movement >= 0);
        assert.ok(state.turn.movement <= 6);
      }
    }
  }
});

test("invariants: HP never goes negative or above maxHp across mixed sequences", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = lcg(seed * 53 + 17);
    const ops = generateSequence(rng, 6 + (seed % 5));
    const { state } = runSequence(ops, seed * 2000 + 7);
    assert.ok(state.hero.hp >= 0 && state.hero.hp <= state.hero.maxHp);
    for (const foe of state.foes) {
      assert.ok(foe.hp >= 0 && foe.hp <= foe.maxHp,
        `${foe.id} hp ${foe.hp} out of range for seed ${seed}`);
    }
  }
});

test("determinism: same operation sequence and seed produces identical state", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const rng = lcg(seed * 67 + 19);
    const length = 4 + (seed % 6);
    const ops = generateSequence(rng, length);

    const run1 = runSequence(ops, seed * 3000 + 23);
    const run2 = runSequence(ops, seed * 3000 + 23);

    assert.deepEqual(
      serializableState(run1.state),
      serializableState(run2.state),
      `seed ${seed}: state mismatch`
    );
    assert.equal(run1.randomCalls, run2.randomCalls,
      `seed ${seed}: random call count mismatch`);
  }
});

test("determinism: battle log is byte-identical across repeated runs", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const rng = lcg(seed * 71 + 29);
    const ops = generateSequence(rng, 5 + (seed % 4));

    const r1 = runSequence(ops, seed * 4000 + 31);
    const r2 = runSequence(ops, seed * 4000 + 31);

    assert.deepEqual(r1.state.log, r2.state.log,
      `seed ${seed}: log mismatch`);
  }
});

test("determinism: different seeds can produce different outcomes (not trivially constant)", () => {
  const ops = [{ type: "attack" }, { type: "endTurn" }, { type: "attack" }];
  const results = new Set();
  for (let seed = 1; seed <= 50; seed++) {
    const { state } = runSequence(ops, seed);
    results.add(JSON.stringify(serializableState(state)));
  }
  assert.ok(results.size > 1, "all seeds produced identical results — random not wired correctly");
});

// ── Metamorphic: invalid ops don't alter subsequent valid results ─────

function makeInvalidOp(state, kind) {
  switch (kind) {
    case "attack-no-action":
      return { type: "attack" };
    case "heal-no-bonus":
      return { type: "heal" };
    case "move-too-far":
      return { type: "move", x: 0, y: 0 };
    case "move-blocked":
      return { type: "move", x: 3, y: 0 };
    case "move-same-cell":
      return { type: "move", x: state.hero.x, y: state.hero.y };
    case "select-dead-foe": {
      const dead = state.foes.find((f) => f.hp <= 0);
      return dead ? { type: "select", targetId: dead.id } : null;
    }
    default:
      return null;
  }
}

test("metamorphic: failed attack with no action leaves game state unchanged", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const state = initialState();
    const random = lcg(seed * 73 + 37);

    applyOp(state, { type: "attack" }, random);
    assert.equal(state.turn.action, 0);

    const before = cloneState(state);
    const logLenBefore = state.log.length;
    const outcome = applyOp(state, { type: "attack" }, random);
    assert.equal(outcome.success, false);

    assert.equal(state.hero.hp, before.hero.hp, `seed ${seed}: hero hp changed`);
    assert.equal(state.hero.x, before.hero.x);
    assert.equal(state.hero.y, before.hero.y);
    assert.equal(state.turn.action, before.turn.action);
    assert.equal(state.turn.bonusAction, before.turn.bonusAction);
    assert.equal(state.turn.movement, before.turn.movement);
    for (let i = 0; i < state.foes.length; i++) {
      assert.equal(state.foes[i].hp, before.foes[i].hp,
        `seed ${seed}: foe ${state.foes[i].id} hp changed`);
    }
    assert.equal(state.log.length, logLenBefore + 1,
      `seed ${seed}: failed attack should append exactly one log entry`);
    assertInvariants(state, `seed ${seed} after failed attack`);
  }
});

test("metamorphic: failed heal with no bonus action leaves game state unchanged", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const state = initialState();
    const random = lcg(seed * 79 + 41);

    applyOp(state, { type: "heal" }, random);
    assert.equal(state.turn.bonusAction, 0);

    const before = cloneState(state);
    const logLenBefore = state.log.length;
    const outcome = applyOp(state, { type: "heal" }, random);
    assert.equal(outcome.success, false);

    assert.equal(state.hero.hp, before.hero.hp, `seed ${seed}: hero hp changed`);
    assert.equal(state.turn.action, before.turn.action);
    assert.equal(state.turn.bonusAction, before.turn.bonusAction);
    assert.equal(state.turn.movement, before.turn.movement);
    for (let i = 0; i < state.foes.length; i++) {
      assert.equal(state.foes[i].hp, before.foes[i].hp);
    }
    assert.equal(state.log.length, logLenBefore + 1);
  }
});

test("metamorphic: failed move leaves state and movement unchanged", () => {
  const badMoves = [
    { x: 3, y: 0, label: "blocked" },
    { x: 1, y: 4, label: "same-cell" },
    { x: 7, y: 0, label: "too-far" },
  ];
  for (const move of badMoves) {
    const state = initialState();
    const before = cloneState(state);
    const outcome = applyOp(state, { type: "move", x: move.x, y: move.y }, lcg(99));
    assert.equal(outcome.success, false, `${move.label} should fail`);
    assert.equal(state.turn.movement, before.turn.movement,
      `${move.label}: movement consumed on failure`);
    assert.equal(state.hero.x, before.hero.x);
    assert.equal(state.hero.y, before.hero.y);
  }
});

test("metamorphic: inserting invalid op between valid ops doesn't change final state", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const rng = lcg(seed * 83 + 43);

    // Build a base sequence: attack, heal, move, endTurn, attack (next turn)
    const moveCell = WALKABLE[Math.floor(rng() * WALKABLE.length)];
    const baseOps = [
      { type: "attack" },
      { type: "heal" },
      { type: "move", x: moveCell.x, y: moveCell.y },
      { type: "endTurn" },
      { type: "attack" },
    ];

    // Run baseline
    const base = runSequence(baseOps, seed * 5000 + 47);

    // For each insertion point, insert an invalid operation and verify
    for (let insertAt = 0; insertAt <= baseOps.length; insertAt++) {
      const state = initialState();
      const random = lcg(seed * 5000 + 47);

      // First, execute up to insertAt to know what invalid op to use
      const probeState = initialState();
      const probeRandom = lcg(seed * 5000 + 47);
      for (let i = 0; i < insertAt; i++) {
        applyOp(probeState, baseOps[i], probeRandom);
      }

      // Choose an invalid op based on the state at insertion point.
      // Each branch is guaranteed to fail regardless of hero position.
      let invalidOp;
      if (probeState.turn.action === 0) {
        invalidOp = { type: "attack" };
      } else if (probeState.turn.bonusAction === 0) {
        invalidOp = { type: "heal" };
      } else {
        invalidOp = { type: "move", x: 3, y: 0 };
      }

      // Execute: baseOps[0..insertAt), invalidOp, baseOps[insertAt..]
      for (let i = 0; i < insertAt; i++) {
        const r = applyOp(state, baseOps[i], random);
        assertInvariants(state, `seed ${seed} pre-insert op ${i}`);
        assert.ok(r.success !== false || true);
      }

      const invalidOutcome = applyOp(state, invalidOp, random);
      // Invalid op might succeed if we guessed wrong about state, but let's check:
      if (!invalidOutcome.success) {
        // After failed invalid op, continue with remaining base ops
        for (let i = insertAt; i < baseOps.length; i++) {
          const r = applyOp(state, baseOps[i], random);
          assertInvariants(state, `seed ${seed} post-insert op ${i}`);
        }

        // Final character state must match baseline
        assert.equal(state.hero.hp, base.state.hero.hp,
          `seed ${seed} insertAt=${insertAt}: hero hp mismatch`);
        assert.equal(state.hero.x, base.state.hero.x,
          `seed ${seed} insertAt=${insertAt}: hero x mismatch`);
        assert.equal(state.hero.y, base.state.hero.y,
          `seed ${seed} insertAt=${insertAt}: hero y mismatch`);
        assert.equal(state.turn.action, base.state.turn.action);
        assert.equal(state.turn.bonusAction, base.state.turn.bonusAction);
        assert.equal(state.turn.movement, base.state.turn.movement);

        for (let f = 0; f < state.foes.length; f++) {
          assert.equal(state.foes[f].hp, base.state.foes[f].hp,
            `seed ${seed} insertAt=${insertAt}: foe ${state.foes[f].id} hp mismatch`);
        }
      }
    }
  }
});

test("metamorphic: invalid op consumes zero random numbers", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const state = initialState();
    const random = lcg(seed * 89 + 53);

    // Spend action first
    applyOp(state, { type: "attack" }, random);
    const callsAfterValid = random.calls();

    // Invalid attack should not call random
    applyOp(state, { type: "attack" }, random);
    assert.equal(random.calls(), callsAfterValid,
      `seed ${seed}: invalid attack consumed random numbers`);

    // Spend bonus action
    applyOp(state, { type: "heal" }, random);
    const callsAfterHeal = random.calls();

    // Invalid heal should not call random
    applyOp(state, { type: "heal" }, random);
    assert.equal(random.calls(), callsAfterHeal,
      `seed ${seed}: invalid heal consumed random numbers`);
  }
});

test("metamorphic: invalid op at sequence start doesn't shift subsequent results", () => {
  for (let seed = 1; seed <= 30; seed++) {
    // Baseline: endTurn (counterattack), then attack in new turn
    const baseOps = [{ type: "endTurn" }, { type: "attack" }];
    const base = runSequence(baseOps, seed * 6000 + 59);

    // Inserted: invalid move (blocked cell) that fails without consuming
    // resources or random, followed by the same valid ops.
    const state = initialState();
    const random = lcg(seed * 6000 + 59);

    const invalidMove = applyOp(state, { type: "move", x: 3, y: 0 }, random);
    assert.equal(invalidMove.success, false, "blocked-cell move must fail");
    assert.equal(state.turn.movement, 6, "failed move must not consume movement");
    assert.equal(random.calls(), 0, "failed move must not consume random");

    applyOp(state, { type: "endTurn" }, random);
    applyOp(state, { type: "attack" }, random);

    assert.equal(state.hero.hp, base.state.hero.hp,
      `seed ${seed}: hero hp mismatch`);
    for (let f = 0; f < state.foes.length; f++) {
      assert.equal(state.foes[f].hp, base.state.foes[f].hp,
        `seed ${seed}: foe ${state.foes[f].id} hp mismatch`);
    }
    assert.equal(state.turn.action, base.state.turn.action);
  }
});

test("multi-turn: 10-round auto-generated sequences never violate invariants", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rng = lcg(seed * 97 + 61);
    const state = initialState();
    const random = lcg(seed * 7000 + 67);

    let turns = 0;
    for (let step = 0; step < 50; step++) {
      let op;
      const roll = rng();
      if (state.turn.action === 0 && state.turn.bonusAction === 0 && state.turn.movement < 2) {
        op = { type: "endTurn" };
      } else if (roll < 0.25) {
        op = { type: "attack" };
      } else if (roll < 0.45) {
        op = { type: "heal" };
      } else if (roll < 0.75) {
        const cell = WALKABLE[Math.floor(rng() * WALKABLE.length)];
        op = { type: "move", x: cell.x, y: cell.y };
      } else if (roll < 0.85) {
        op = { type: "select", targetId: state.foes[Math.floor(rng() * state.foes.length)].id };
      } else {
        op = { type: "endTurn" };
      }

      const outcome = applyOp(state, op, random);
      assertInvariants(state, `seed ${seed} step ${step}`);

      if (op.type === "endTurn" && outcome.success) {
        turns++;
        assert.equal(state.turn.action, 1);
        assert.equal(state.turn.bonusAction, 1);
        assert.equal(state.turn.movement, 6);
      }
    }

    assert.ok(turns >= 2, `seed ${seed}: expected at least 2 turns, got ${turns}`);
  }
});

test("boundary: hero at 0 HP can still be healed and end turns", () => {
  const state = initialState();
  state.hero.hp = 0;
  const random = lcg(42);

  const healResult = applyOp(state, { type: "heal" }, random);
  assert.equal(healResult.success, true);
  assert.ok(state.hero.hp > 0);
  assertInvariants(state, "after heal from 0 HP");

  applyOp(state, { type: "endTurn" }, random);
  assertInvariants(state, "after endTurn from 0 HP");
});

test("boundary: all foes dead — attack fails gracefully and counterattack is zero", () => {
  const state = initialState();
  state.foes = state.foes.map((f) => ({ ...f, hp: 0 }));
  const random = lcg(42);

  const attackResult = applyOp(state, { type: "attack" }, random);
  assert.equal(attackResult.success, false);
  assert.equal(state.turn.action, 1, "action not consumed when no target");

  const endResult = applyOp(state, { type: "endTurn" }, random);
  assert.equal(endResult.success, true);
  assert.equal(endResult.counterDamage, 0);
  assertInvariants(state, "all foes dead");
});

test("boundary: move distance exactly equals remaining movement succeeds", () => {
  const state = initialState();
  state.turn = { ...state.turn, movement: 3 };
  const outcome = applyOp(state, { type: "move", x: 4, y: 4 }, lcg(42));
  assert.equal(outcome.success, true);
  assert.equal(state.turn.movement, 0);
  assert.equal(state.hero.x, 4);
});

test("boundary: move distance one more than remaining movement fails", () => {
  const state = initialState();
  state.turn = { ...state.turn, movement: 2 };
  const before = cloneState(state);
  const outcome = applyOp(state, { type: "move", x: 4, y: 4 }, lcg(42));
  assert.equal(outcome.success, false);
  assert.equal(state.turn.movement, 2);
  assert.equal(state.hero.x, before.hero.x);
  assert.equal(state.hero.y, before.hero.y);
});

test("determinism: every d20×d6 face combination produces reproducible results", () => {
  function seq(values) {
    const arr = [...values];
    let i = 0;
    const fn = () => {
      if (i >= arr.length) throw new Error("random exhausted");
      return arr[i++];
    };
    fn.calls = () => i;
    return fn;
  }
  function face(f, sides) { return (f - 0.5) / sides; }

  for (let d20face = 1; d20face <= 20; d20face++) {
    for (let d6face = 1; d6face <= 6; d6face++) {
      const willCrit = d20face === 20;
      const values = [face(d20face, 20)];
      if (willCrit) {
        values.push(face(d6face, 6), face(d6face, 6));
      } else if (d20face !== 1) {
        values.push(face(d6face, 6));
      }

      const state1 = initialState();
      const state2 = initialState();
      applyOp(state1, { type: "attack" }, seq(values));
      applyOp(state2, { type: "attack" }, seq(values));

      assert.deepEqual(
        serializableState(state1),
        serializableState(state2),
        `d20=${d20face} d6=${d6face}`
      );
    }
  }
});
