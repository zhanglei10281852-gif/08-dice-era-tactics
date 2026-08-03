import test from "node:test";
import assert from "node:assert/strict";
import {
  armorClass, attack, applyDamage, heal,
  manhattanDistance, counterattackDamage,
} from "../src/engine/combat.mjs";
import { beginTurn, spend, endTurn } from "../src/engine/turn.mjs";

// ── Deterministic PRNG ────────────────────────────────────────────────

function lcg(seed) {
  let state = seed >>> 0;
  let calls = 0;
  const fn = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    calls++;
    return state / 4294967296;
  };
  fn.calls = () => calls;
  fn.reset = () => { calls = 0; };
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
  return { x, y, blocked: v === 1, highGround: v === 3 };
}

// ── Seeds ─────────────────────────────────────────────────────────────

const heroSeed = {
  id: "hero", name: "艾拉", hp: 28, maxHp: 32,
  dexterity: 16, armor: 3, cover: 0, attackBonus: 5,
  highGround: true, x: 1, y: 4, label: "艾",
};

const foeSeeds = [
  { id: "warden", name: "灰誓卫士", hp: 24, maxHp: 24, dexterity: 12, armor: 4, cover: 2, x: 6, y: 1, label: "卫" },
  { id: "scout", name: "裂谷斥候", hp: 14, maxHp: 14, dexterity: 14, armor: 2, cover: 0, x: 5, y: 3, label: "斥" },
];

// ── Engine adapter: direct composition of engine functions ────────────

function createEngineAdapter(random) {
  const state = {
    hero: { ...heroSeed },
    foes: foeSeeds.map((f) => ({ ...f })),
    turn: beginTurn("hero"),
    selectedId: "warden",
    round: 3,
    log: ["艾拉取得高地优势，攻击获得 +2 加值", "灰誓卫士位于半掩体后方"],
  };

  function appendLog(msg) {
    state.log = [msg, ...state.log].slice(0, 8);
  }

  function selectedFoe() {
    return state.foes.find((foe) => foe.id === state.selectedId)
      || state.foes.find((foe) => foe.hp > 0)
      || null;
  }

  return {
    state,
    select(foeId) {
      const foe = state.foes.find((f) => f.id === foeId);
      if (!foe) return { success: false, reason: "no-such-foe" };
      if (foe.hp <= 0) return { success: false, reason: "foe-dead" };
      state.selectedId = foeId;
      appendLog(`已将 ${foe.name} 设为当前目标`);
      return { success: true };
    },
    move(x, y) {
      const cell = cellAt(x, y);
      if (!cell) return { success: false, reason: "off-board" };
      const distance = manhattanDistance(state.hero, cell);
      if (cell.blocked || distance === 0) {
        appendLog("该位置无法进入");
        return { success: false, reason: "blocked-or-zero" };
      }
      let nextTurn;
      try {
        nextTurn = spend(state.turn, "movement", distance);
      } catch {
        appendLog("剩余移动力不足");
        return { success: false, reason: "insufficient-movement" };
      }
      state.turn = nextTurn;
      state.hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround };
      appendLog(`艾拉移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`);
      return { success: true };
    },
    attack() {
      const target = selectedFoe();
      if (!target || target.hp <= 0) {
        appendLog("当前没有可攻击的目标");
        return { success: false, reason: "no-target" };
      }
      let nextTurn;
      try {
        nextTurn = spend(state.turn, "action");
      } catch {
        appendLog("本回合的行动资源已经用完");
        return { success: false, reason: "no-action" };
      }
      const result = attack(state.hero, target, { random });
      state.turn = nextTurn;
      state.foes = state.foes.map((f) =>
        f.id === target.id ? applyDamage(f, result.damage) : f
      );
      appendLog(
        `${state.hero.name}${result.hit ? "命中" : "未命中"}${target.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`
      );
      return { success: true, result };
    },
    heal() {
      let nextTurn;
      try {
        nextTurn = spend(state.turn, "bonusAction");
      } catch {
        appendLog("本回合的附赠动作已经用完");
        return { success: false, reason: "no-bonus-action" };
      }
      const before = state.hero.hp;
      state.hero = heal(state.hero, 5);
      const recovered = state.hero.hp - before;
      state.turn = nextTurn;
      appendLog(
        recovered
          ? `艾拉使用绷带，恢复 ${recovered} 点生命值`
          : "艾拉生命值已满，绷带没有产生效果"
      );
      return { success: true, recovered };
    },
    endTurn() {
      endTurn(state.turn);
      const livingFoes = state.foes.filter((f) => f.hp > 0);
      const damage = counterattackDamage(livingFoes.length);
      state.hero = applyDamage(state.hero, damage);
      state.round += 1;
      state.turn = beginTurn("hero");
      appendLog(
        damage
          ? `敌方完成反击，艾拉受到 ${damage} 点伤害；新回合开始`
          : "战场已肃清，新回合开始"
      );
      return { success: true, counterDamage: damage };
    },
  };
}

// ── UI adapter: faithful replica of App.jsx event handlers ────────────

function createUIAdapter(random) {
  const state = {
    hero: { ...heroSeed },
    foes: foeSeeds.map((f) => ({ ...f })),
    turn: beginTurn("hero"),
    selectedId: "warden",
    round: 3,
    mode: "target",
    log: ["艾拉取得高地优势，攻击获得 +2 加值", "灰誓卫士位于半掩体后方"],
  };

  function appendLog(msg) {
    state.log = [msg, ...state.log].slice(0, 8);
  }

  // Exact replica of App.jsx line 16:
  // const selected = foes.find(f => f.id === selectedId) || foes.find(f => f.hp > 0);
  function selected() {
    return state.foes.find((f) => f.id === state.selectedId)
      || state.foes.find((f) => f.hp > 0);
  }

  // Exact replica of App.jsx strike()
  function strike() {
    const sel = selected();
    if (!sel || sel.hp <= 0) {
      appendLog("当前没有可攻击的目标");
      return { success: false, reason: "no-target" };
    }
    let nextTurn;
    try {
      nextTurn = spend(state.turn, "action");
    } catch {
      appendLog("本回合的行动资源已经用完");
      return { success: false, reason: "no-action" };
    }
    // App.jsx calls attack(hero, selected) without { random };
    // adapter injects random for deterministic comparison.
    const result = attack(state.hero, sel, { random });
    state.turn = nextTurn;
    state.foes = state.foes.map((f) =>
      f.id === sel.id ? applyDamage(f, result.damage) : f
    );
    appendLog(
      `${state.hero.name}${result.hit ? "命中" : "未命中"}${sel.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit ? `，造成 ${result.damage} 点伤害` : ""}${result.critical ? "，触发重击" : ""}`
    );
    return { success: true, result };
  }

  // Exact replica of App.jsx useItem()
  function useItem() {
    let nextTurn;
    try {
      nextTurn = spend(state.turn, "bonusAction");
    } catch {
      appendLog("本回合的附赠动作已经用完");
      return { success: false, reason: "no-bonus-action" };
    }
    const healedHero = heal(state.hero, 5);
    const recovered = healedHero.hp - state.hero.hp;
    state.turn = nextTurn;
    state.hero = healedHero;
    appendLog(
      recovered
        ? `艾拉使用绷带，恢复 ${recovered} 点生命值`
        : "艾拉生命值已满，绷带没有产生效果"
    );
    return { success: true, recovered };
  }

  // Exact replica of App.jsx handleCell(cell)
  function handleCell(cell) {
    const foe = state.foes.find(
      (item) => item.x === cell.x && item.y === cell.y && item.hp > 0
    );
    if (foe) {
      state.selectedId = foe.id;
      state.mode = "target";
      appendLog(`已将 ${foe.name} 设为当前目标`);
      return { success: true, action: "select" };
    }
    if (state.mode !== "move") {
      return { success: false, reason: "not-in-move-mode" };
    }
    const distance = manhattanDistance(state.hero, cell);
    if (cell.blocked || distance === 0) {
      appendLog("该位置无法进入");
      return { success: false, reason: "blocked-or-zero" };
    }
    let nextTurn;
    try {
      nextTurn = spend(state.turn, "movement", distance);
    } catch {
      appendLog("剩余移动力不足");
      return { success: false, reason: "insufficient-movement" };
    }
    state.turn = nextTurn;
    state.hero = { ...state.hero, x: cell.x, y: cell.y, highGround: cell.highGround };
    state.mode = "target";
    appendLog(`艾拉移动 ${distance} 格${cell.highGround ? "并占据高地" : ""}`);
    return { success: true, action: "move" };
  }

  // Exact replica of App.jsx finishRound()
  function finishRound() {
    endTurn(state.turn);
    const attackers = state.foes.filter((f) => f.hp > 0).length;
    const damage = counterattackDamage(attackers);
    state.hero = applyDamage(state.hero, damage);
    state.round += 1;
    state.turn = beginTurn("hero");
    state.mode = "target";
    appendLog(
      damage
        ? `敌方完成反击，艾拉受到 ${damage} 点伤害；新回合开始`
        : "战场已肃清，新回合开始"
    );
    return { success: true, counterDamage: damage };
  }

  // Mode toggle (the move button in the UI)
  function setMoveMode() {
    state.mode = state.mode === "move" ? "target" : "move";
    return { success: true, mode: state.mode };
  }

  return {
    state,
    select(foeId) {
      const foe = state.foes.find((f) => f.id === foeId);
      if (!foe) return { success: false, reason: "no-such-foe" };
      state.mode = "target";
      return handleCell({ x: foe.x, y: foe.y, blocked: false, highGround: false });
    },
    move(x, y) {
      const cell = cellAt(x, y);
      if (!cell) return { success: false, reason: "off-board" };
      // UI requires move mode; set it then click the cell
      state.mode = "move";
      return handleCell(cell);
    },
    attack: strike,
    heal: useItem,
    endTurn: finishRound,
    setMoveMode,
    handleCell,
  };
}

// ── State comparison ──────────────────────────────────────────────────

function snapshot(adapter) {
  const s = adapter.state;
  return {
    hero: {
      hp: s.hero.hp, x: s.hero.x, y: s.hero.y, highGround: s.hero.highGround,
    },
    foes: s.foes.map((f) => ({ id: f.id, hp: f.hp })),
    turn: {
      action: s.turn.action,
      bonusAction: s.turn.bonusAction,
      movement: s.turn.movement,
      ended: s.turn.ended,
    },
    selectedId: s.selectedId,
    round: s.round,
    log: [...s.log],
  };
}

function diffSnapshots(engine, ui) {
  const diffs = [];
  if (engine.hero.hp !== ui.hero.hp)
    diffs.push(`hero.hp: engine=${engine.hero.hp} ui=${ui.hero.hp}`);
  if (engine.hero.x !== ui.hero.x)
    diffs.push(`hero.x: engine=${engine.hero.x} ui=${ui.hero.x}`);
  if (engine.hero.y !== ui.hero.y)
    diffs.push(`hero.y: engine=${engine.hero.y} ui=${ui.hero.y}`);
  if (engine.hero.highGround !== ui.hero.highGround)
    diffs.push(`hero.highGround: engine=${engine.hero.highGround} ui=${ui.hero.highGround}`);
  for (let i = 0; i < engine.foes.length; i++) {
    if (engine.foes[i].hp !== ui.foes[i].hp)
      diffs.push(`foes[${engine.foes[i].id}].hp: engine=${engine.foes[i].hp} ui=${ui.foes[i].hp}`);
  }
  if (engine.turn.action !== ui.turn.action)
    diffs.push(`turn.action: engine=${engine.turn.action} ui=${ui.turn.action}`);
  if (engine.turn.bonusAction !== ui.turn.bonusAction)
    diffs.push(`turn.bonusAction: engine=${engine.turn.bonusAction} ui=${ui.turn.bonusAction}`);
  if (engine.turn.movement !== ui.turn.movement)
    diffs.push(`turn.movement: engine=${engine.turn.movement} ui=${ui.turn.movement}`);
  if (engine.selectedId !== ui.selectedId)
    diffs.push(`selectedId: engine=${engine.selectedId} ui=${ui.selectedId}`);
  if (engine.round !== ui.round)
    diffs.push(`round: engine=${engine.round} ui=${ui.round}`);
  if (engine.log.length !== ui.log.length || engine.log.some((e, i) => e !== ui.log[i]))
    diffs.push(`log mismatch:\n  engine: ${JSON.stringify(engine.log)}\n  ui:     ${JSON.stringify(ui.log)}`);
  return diffs;
}

// ── Sequence runner ───────────────────────────────────────────────────

function executeOp(adapter, op) {
  switch (op.type) {
    case "select": return adapter.select(op.targetId);
    case "move": return adapter.move(op.x, op.y);
    case "attack": return adapter.attack();
    case "heal": return adapter.heal();
    case "endTurn": return adapter.endTurn();
    default: throw new Error(`unknown op: ${op.type}`);
  }
}

function runBoth(ops, seed) {
  const engRandom = lcg(seed);
  const uiRandom = lcg(seed);
  const engine = createEngineAdapter(engRandom);
  const ui = createUIAdapter(uiRandom);

  const trace = [];
  for (let i = 0; i < ops.length; i++) {
    const engCallsBefore = engRandom.calls();
    const uiCallsBefore = uiRandom.calls();
    const engOutcome = executeOp(engine, ops[i]);
    const uiOutcome = executeOp(ui, ops[i]);
    const engSnap = snapshot(engine);
    const uiSnap = snapshot(ui);
    const diffs = diffSnapshots(engSnap, uiSnap);

    trace.push({
      op: ops[i],
      engOutcome, uiOutcome,
      engSnap, uiSnap,
      diffs,
      engRandomUsed: engRandom.calls() - engCallsBefore,
      uiRandomUsed: uiRandom.calls() - uiCallsBefore,
      diverged: diffs.length > 0,
    });

    if (diffs.length > 0) break;
  }
  return { trace, engine, ui, engCalls: engRandom.calls(), uiCalls: uiRandom.calls() };
}

// ── Shrinking: find shortest failing prefix ──────────────────────────

function shrink(ops, seed) {
  const full = runBoth(ops, seed);
  const firstBad = full.trace.findIndex((t) => t.diverged);
  if (firstBad === -1) return null;

  const prefix = ops.slice(0, firstBad + 1);

  // Greedy removal: try removing each op before the divergence point
  let minimal = [...prefix];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < minimal.length - 1; i++) {
      const candidate = minimal.slice(0, i).concat(minimal.slice(i + 1));
      const result = runBoth(candidate, seed);
      if (result.trace.some((t) => t.diverged)) {
        minimal = candidate;
        changed = true;
        break;
      }
    }
  }
  return { originalLength: ops.length, prefixLength: prefix.length, minimal, firstBadStep: firstBad };
}

function formatShrink(result) {
  if (!result) return "no divergence";
  const lines = [
    `divergence at step ${result.firstBadStep}`,
    `original: ${result.originalLength} ops, prefix: ${result.prefixLength}, minimal: ${result.minimal.length}`,
    "minimal sequence:",
  ];
  for (const op of result.minimal) {
    lines.push(`  ${JSON.stringify(op)}`);
  }
  return lines.join("\n");
}

// ── Op generation (deterministic) ────────────────────────────────────

function walkableCells() {
  const cells = [];
  for (let y = 0; y < 6; y++)
    for (let x = 0; x < 8; x++) {
      const c = cellAt(x, y);
      if (c && !c.blocked) cells.push(c);
    }
  return cells;
}

const WALKABLE = walkableCells();
const FOE_IDS = foeSeeds.map((f) => f.id);
const FOE_POSITIONS = new Set(foeSeeds.map((f) => `${f.x},${f.y}`));
const MOVE_TARGETS = WALKABLE.filter((c) => !FOE_POSITIONS.has(`${c.x},${c.y}`));

function generateOps(seed, length) {
  const rng = lcg(seed);
  const ops = [];
  for (let i = 0; i < length; i++) {
    const r = rng();
    if (r < 0.15) {
      ops.push({ type: "select", targetId: FOE_IDS[Math.floor(rng() * FOE_IDS.length)] });
    } else if (r < 0.40) {
      const cell = MOVE_TARGETS[Math.floor(rng() * MOVE_TARGETS.length)];
      ops.push({ type: "move", x: cell.x, y: cell.y });
    } else if (r < 0.60) {
      ops.push({ type: "attack" });
    } else if (r < 0.75) {
      ops.push({ type: "heal" });
    } else {
      ops.push({ type: "endTurn" });
    }
  }
  return ops;
}

// ══════════════════════════════════════════════════════════════════════
//  TESTS
// ══════════════════════════════════════════════════════════════════════

test("diff: identical initial state", () => {
  const e = createEngineAdapter(lcg(1));
  const u = createUIAdapter(lcg(1));
  assert.deepEqual(snapshot(e), snapshot(u));
});

test("diff: single attack produces identical state and log", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const result = runBoth([{ type: "attack" }], seed * 101 + 1);
    assert.ok(!result.trace[0].diverged,
      `seed ${seed}: ${result.trace[0].diffs.join("; ")}`);
    assert.equal(result.trace[0].engRandomUsed, result.trace[0].uiRandomUsed,
      `seed ${seed}: random call count mismatch`);
  }
});

test("diff: single heal produces identical state and log", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const result = runBoth([{ type: "heal" }], seed * 103 + 2);
    assert.ok(!result.trace[0].diverged,
      `seed ${seed}: ${result.trace[0].diffs.join("; ")}`);
  }
});

test("diff: single move to walkable cell produces identical state and log", () => {
  for (const cell of MOVE_TARGETS) {
    if (cell.x === 1 && cell.y === 4) continue;
    const result = runBoth([{ type: "move", x: cell.x, y: cell.y }], cell.x * 100 + cell.y);
    if (result.trace[0].diverged) {
      const shrinkResult = shrink([{ type: "move", x: cell.x, y: cell.y }], cell.x * 100 + cell.y);
      assert.fail(`cell (${cell.x},${cell.y}): ${result.trace[0].diffs.join("; ")}\n${formatShrink(shrinkResult)}`);
    }
  }
});

test("diff: single select produces identical state and log", () => {
  for (const foeId of FOE_IDS) {
    const result = runBoth([{ type: "select", targetId: foeId }], foeId.length * 107);
    assert.ok(!result.trace[0].diverged,
      `select ${foeId}: ${result.trace[0].diffs.join("; ")}`);
  }
});

test("diff: single endTurn produces identical state and log", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const result = runBoth([{ type: "endTurn" }], seed * 109 + 3);
    assert.ok(!result.trace[0].diverged,
      `seed ${seed}: ${result.trace[0].diffs.join("; ")}`);
  }
});

test("diff: generated short sequences match across both paths", () => {
  for (let seed = 1; seed <= 100; seed++) {
    const length = 3 + (seed % 6);
    const ops = generateOps(seed * 13 + 5, length);
    const result = runBoth(ops, seed * 200 + 7);

    for (let i = 0; i < result.trace.length; i++) {
      if (result.trace[i].diverged) {
        const shrinkResult = shrink(ops, seed * 200 + 7);
        assert.fail(
          `seed ${seed} step ${i}: ${result.trace[i].diffs.join("; ")}\n${formatShrink(shrinkResult)}`
        );
      }
      assert.equal(
        result.trace[i].engRandomUsed,
        result.trace[i].uiRandomUsed,
        `seed ${seed} step ${i}: random calls differ (engine=${result.trace[i].engRandomUsed}, ui=${result.trace[i].uiRandomUsed})`
      );
    }
  }
});

test("diff: full round — attack, heal, move, endTurn — matches", () => {
  const moveTargets = MOVE_TARGETS.filter((c) => !(c.x === 1 && c.y === 4)).slice(0, 10);
  for (const cell of moveTargets) {
    for (let seed = 1; seed <= 10; seed++) {
      const ops = [
        { type: "attack" },
        { type: "heal" },
        { type: "move", x: cell.x, y: cell.y },
        { type: "endTurn" },
      ];
      const result = runBoth(ops, seed * 300 + cell.x * 7 + cell.y);
      for (let i = 0; i < result.trace.length; i++) {
        assert.ok(!result.trace[i].diverged,
          `cell(${cell.x},${cell.y}) seed ${seed} step ${i}: ${result.trace[i].diffs.join("; ")}`);
      }
    }
  }
});

test("diff: 5-round mixed sequences match across both paths", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const ops = generateOps(seed * 17 + 11, 25);
    const result = runBoth(ops, seed * 400 + 13);
    for (let i = 0; i < result.trace.length; i++) {
      if (result.trace[i].diverged) {
        const shrinkResult = shrink(ops, seed * 400 + 13);
        assert.fail(
          `seed ${seed} step ${i}: ${result.trace[i].diffs.join("; ")}\n${formatShrink(shrinkResult)}`
        );
      }
    }
    assert.equal(result.engCalls, result.uiCalls,
      `seed ${seed}: total random calls differ`);
  }
});

test("diff: both paths consume same total random numbers across generated sequences", () => {
  for (let seed = 1; seed <= 80; seed++) {
    const length = 2 + (seed % 8);
    const ops = generateOps(seed * 19 + 17, length);
    const result = runBoth(ops, seed * 500 + 19);
    assert.equal(result.engCalls, result.uiCalls,
      `seed ${seed}: engine consumed ${result.engCalls}, ui consumed ${result.uiCalls}`);
  }
});

test("diff: failed attack (no action) leaves both states identical and consumes zero random", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const ops = [{ type: "attack" }, { type: "attack" }];
    const result = runBoth(ops, seed * 600 + 23);
    assert.equal(result.trace[1].engRandomUsed, 0,
      `seed ${seed}: engine consumed random on failed attack`);
    assert.equal(result.trace[1].uiRandomUsed, 0,
      `seed ${seed}: ui consumed random on failed attack`);
    assert.ok(!result.trace[1].diverged,
      `seed ${seed}: ${result.trace[1].diffs.join("; ")}`);
  }
});

test("diff: failed heal (no bonus action) leaves both states identical", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const ops = [{ type: "heal" }, { type: "heal" }];
    const result = runBoth(ops, seed * 700 + 29);
    assert.ok(!result.trace[1].diverged,
      `seed ${seed}: ${result.trace[1].diffs.join("; ")}`);
    assert.equal(result.trace[1].engRandomUsed, 0);
    assert.equal(result.trace[1].uiRandomUsed, 0);
  }
});

test("diff: failed move (blocked cell) leaves both states identical", () => {
  const blockedCells = [];
  for (let y = 0; y < 6; y++)
    for (let x = 0; x < 8; x++) {
      const c = cellAt(x, y);
      if (c && c.blocked) blockedCells.push(c);
    }
  for (const cell of blockedCells) {
    const ops = [{ type: "move", x: cell.x, y: cell.y }];
    const result = runBoth(ops, cell.x * 800 + cell.y);
    assert.ok(!result.trace[0].diverged,
      `blocked (${cell.x},${cell.y}): ${result.trace[0].diffs.join("; ")}`);
    assert.equal(result.trace[0].engRandomUsed, 0);
    assert.equal(result.trace[0].uiRandomUsed, 0);
  }
});

test("diff: move beyond movement range fails identically in both paths", () => {
  // (7,0) is distance 10 from hero (1,4) — exceeds 6
  const ops = [{ type: "move", x: 7, y: 0 }];
  const result = runBoth(ops, 42);
  assert.equal(result.trace[0].engOutcome.success, false);
  assert.equal(result.trace[0].uiOutcome.success, false);
  assert.ok(!result.trace[0].diverged, result.trace[0].diffs.join("; "));
});

test("diff: move to same cell (distance 0) fails identically", () => {
  const ops = [{ type: "move", x: 1, y: 4 }];
  const result = runBoth(ops, 42);
  assert.equal(result.trace[0].engOutcome.success, false);
  assert.equal(result.trace[0].uiOutcome.success, false);
  assert.ok(!result.trace[0].diverged, result.trace[0].diffs.join("; "));
});

test("diff: invalid op does not change random call count in either path", () => {
  for (let seed = 1; seed <= 30; seed++) {
    // Spend action then attempt invalid attack
    const ops = [
      { type: "attack" },
      { type: "attack" },
      { type: "heal" },
      { type: "endTurn" },
      { type: "attack" },
    ];
    const result = runBoth(ops, seed * 900 + 31);

    // Step 1 (invalid attack): 0 random
    assert.equal(result.trace[1].engRandomUsed, 0,
      `seed ${seed}: engine invalid attack used random`);
    assert.equal(result.trace[1].uiRandomUsed, 0,
      `seed ${seed}: ui invalid attack used random`);

    // Step 3 (heal after attack): 0 random (heal is deterministic)
    assert.equal(result.trace[2].engRandomUsed, 0);
    assert.equal(result.trace[2].uiRandomUsed, 0);

    // All states match
    for (let i = 0; i < result.trace.length; i++) {
      assert.ok(!result.trace[i].diverged,
        `seed ${seed} step ${i}: ${result.trace[i].diffs.join("; ")}`);
    }
  }
});

test("diff: metamorphic — invalid op inserted before valid op doesn't shift results", () => {
  function gameState(snap) {
    const { log, ...rest } = snap;
    return rest;
  }
  for (let seed = 1; seed <= 40; seed++) {
    const base = runBoth(
      [{ type: "endTurn" }, { type: "attack" }],
      seed * 1000 + 37
    );

    const withInvalid = runBoth(
      [{ type: "move", x: 3, y: 0 }, { type: "endTurn" }, { type: "attack" }],
      seed * 1000 + 37
    );

    assert.equal(withInvalid.trace[0].engRandomUsed, 0);
    assert.equal(withInvalid.trace[0].uiRandomUsed, 0);
    assert.equal(withInvalid.trace[0].engOutcome.success, false);
    assert.equal(withInvalid.trace[0].uiOutcome.success, false);

    assert.deepEqual(
      gameState(withInvalid.trace[2].engSnap),
      gameState(base.trace[1].engSnap),
      `seed ${seed}: engine game state after invalid op differs`
    );
    assert.deepEqual(
      gameState(withInvalid.trace[2].uiSnap),
      gameState(base.trace[1].uiSnap),
      `seed ${seed}: ui game state after invalid op differs`
    );
  }
});

test("diff: consecutive attacks across multiple turns match", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const ops = [
      { type: "attack" },
      { type: "endTurn" },
      { type: "attack" },
      { type: "endTurn" },
      { type: "attack" },
    ];
    const result = runBoth(ops, seed * 1100 + 41);
    for (let i = 0; i < result.trace.length; i++) {
      assert.ok(!result.trace[i].diverged,
        `seed ${seed} step ${i}: ${result.trace[i].diffs.join("; ")}`);
    }
  }
});

test("diff: both paths report same success/failure for every generated op", () => {
  for (let seed = 1; seed <= 100; seed++) {
    const length = 3 + (seed % 7);
    const ops = generateOps(seed * 23 + 43, length);
    const result = runBoth(ops, seed * 1200 + 47);
    for (let i = 0; i < result.trace.length; i++) {
      const e = result.trace[i].engOutcome;
      const u = result.trace[i].uiOutcome;
      assert.equal(e.success, u.success,
        `seed ${seed} op ${i} (${ops[i].type}): engine success=${e.success}, ui success=${u.success}`);
    }
  }
});

test("diff: log entries are byte-identical at every step", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const length = 4 + (seed % 5);
    const ops = generateOps(seed * 29 + 53, length);
    const result = runBoth(ops, seed * 1300 + 59);
    for (let i = 0; i < result.trace.length; i++) {
      assert.deepEqual(
        result.trace[i].engSnap.log,
        result.trace[i].uiSnap.log,
        `seed ${seed} step ${i}: log differs`
      );
    }
  }
});

test("diff: target selection divergence when selected foe dies — UI vs engine resolution", () => {
  // This test documents a known behavioral difference:
  // UI selected() returns the dead foe object (truthy), then strike checks hp<=0.
  // Engine selectedFoe() falls through to a living foe.
  // Both paths should still produce "no target" if no living foe is selected.
  // We verify that after killing the selected foe, both paths handle attack correctly.
  for (let seed = 1; seed <= 20; seed++) {
    // Kill warden (selected target), then try to attack
    const ops = [];
    // Attack warden repeatedly until dead (across multiple turns)
    for (let r = 0; r < 6; r++) {
      ops.push({ type: "attack" });
      ops.push({ type: "endTurn" });
    }
    // Now warden may be dead; try attacking
    ops.push({ type: "attack" });

    const result = runBoth(ops, seed * 1400 + 61);
    const lastStep = result.trace[result.trace.length - 1];
    // Both should agree on whether the attack succeeded or not
    assert.equal(
      lastStep.engOutcome.success,
      lastStep.uiOutcome.success,
      `seed ${seed}: attack after potential target death — engine success=${lastStep.engOutcome.success}, ui success=${lastStep.uiOutcome.success}`
    );
  }
});

test("diff: repeated runs are stable — no flaky divergence", () => {
  const ops = generateOps(777, 15);
  const results = [];
  for (let run = 0; run < 5; run++) {
    const result = runBoth(ops, 888 + run);
    const finalEngine = JSON.stringify(result.trace[result.trace.length - 1].engSnap);
    const finalUi = JSON.stringify(result.trace[result.trace.length - 1].uiSnap);
    results.push({ finalEngine, finalUi, engCalls: result.engCalls, uiCalls: result.uiCalls });
  }
  // With different seeds, results may differ, but engine and UI must match within each run
  for (const r of results) {
    assert.equal(r.finalEngine, r.finalUi, "engine and UI snapshots differ");
    assert.equal(r.engCalls, r.uiCalls, "random call counts differ");
  }
});
