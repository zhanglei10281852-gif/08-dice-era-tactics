import test from "node:test";
import assert from "node:assert/strict";
import { applyDamage, attack, counterattackDamage } from "../src/engine/combat.mjs";
import { beginTurn } from "../src/engine/turn.mjs";
import { createInitialBattle, finishRound, moveHero, selectTarget, strike, useBandage } from "../src/interactions.mjs";
import { mulberry32 } from "./helpers.mjs";

function assertInvariants(state) {
  assert.ok(state.hero.hp >= 0 && state.hero.hp <= state.hero.maxHp, `英雄生命越界：${state.hero.hp}`);
  for (const foe of state.foes) {
    assert.ok(foe.hp >= 0 && foe.hp <= foe.maxHp, `敌人生命越界：${foe.hp}`);
  }
  assert.ok(state.turn.action >= 0 && state.turn.action <= 1);
  assert.ok(state.turn.bonusAction >= 0 && state.turn.bonusAction <= 1);
  assert.ok(state.turn.movement >= 0 && state.turn.movement <= 6);
  assert.ok(state.log.length <= 8, "战斗日志最多保留 8 条");
  assert.ok(state.hero.x >= 0 && state.hero.x < 8 && state.hero.y >= 0 && state.hero.y < 6, "英雄不能离开棋盘");
}

test("界面攻击与引擎结果一致：消耗行动、扣减目标生命、写入日志", () => {
  const state = createInitialBattle();
  const target = selectTarget(state);
  assert.equal(target.id, "warden");
  // 同一颗种子分别驱动界面交互与引擎直接调用，结果必须相同
  const next = strike(state, mulberry32(42));
  const expected = attack(state.hero, target, { random: mulberry32(42) });
  assert.equal(next.turn.action, 0, "攻击必须消耗行动");
  assert.equal(next.turn.bonusAction, 1);
  const after = next.foes.find((foe) => foe.id === target.id);
  assert.equal(after.hp, target.hp - expected.damage);
  assert.deepEqual(next.last, { total: expected.attackTotal, damage: expected.damage, hit: expected.hit, die: expected.die.total });
  assert.ok(next.log[0].includes(target.name));
  assert.ok(next.log[0].includes(expected.hit ? "命中" : "未命中"));
  if (expected.hit) assert.ok(next.log[0].includes(`${expected.damage} 点伤害`));
  if (expected.critical) assert.ok(next.log[0].includes("重击"));
  assertInvariants(next);
});

test("行动耗尽后界面攻击被拒绝，战场状态不变", () => {
  const state = createInitialBattle();
  const first = strike(state, mulberry32(7));
  const second = strike(first, mulberry32(8));
  assert.equal(second.turn.action, 0);
  assert.deepEqual(second.foes, first.foes, "没有行动资源时不应再次造成伤害");
  assert.ok(second.log[0].includes("行动资源已经用完"));
  assertInvariants(second);
});

test("选中的目标已死亡时界面攻击不生效", () => {
  const state = createInitialBattle();
  const dead = { ...state.foes[0], hp: 0 };
  const withDead = { ...state, foes: [dead, state.foes[1]] };
  const next = strike(withDead, mulberry32(1));
  assert.ok(next.log[0].includes("没有可攻击的目标"));
  assert.equal(next.turn.action, 1, "没有有效目标时不应消耗行动");
});

test("界面绷带与引擎治疗一致：消耗附赠动作、恢复不超过上限", () => {
  const state = createInitialBattle();
  const hurt = { ...state, hero: applyDamage(state.hero, 9) }; // 28 → 19
  const next = useBandage(hurt);
  assert.equal(next.turn.bonusAction, 0);
  assert.equal(next.hero.hp, 24, "绷带恢复 5 点");
  assert.ok(next.log[0].includes("恢复 5 点生命值"));
  const again = useBandage(next);
  assert.equal(again.hero.hp, 24, "附赠动作用尽后不能再次治疗");
  assert.ok(again.log[0].includes("附赠动作已经用完"));
  assertInvariants(again);
});

test("生命已满时使用绷带不产生治疗", () => {
  const full = { ...createInitialBattle(), hero: { ...createInitialBattle().hero, hp: 32 } };
  const next = useBandage(full);
  assert.equal(next.hero.hp, 32);
  assert.ok(next.log[0].includes("没有产生效果"));
});

test("界面移动：按曼哈顿距离扣移动力，占高地，落点非法时拒绝", () => {
  const state = { ...createInitialBattle(), mode: "move" };
  const moved = moveHero(state, { x: 3, y: 4, blocked: false, highGround: false });
  assert.equal(moved.hero.x, 3);
  assert.equal(moved.hero.y, 4);
  assert.equal(moved.turn.movement, 4, "移动 2 格扣 2 点移动力");
  assert.equal(moved.mode, "target", "移动结束后回到选目标模式");
  assertInvariants(moved);

  const high = moveHero({ ...state, mode: "move" }, { x: 2, y: 4, blocked: false, highGround: true });
  assert.equal(high.hero.highGround, true);
  assert.ok(high.log[0].includes("占据高地"));

  const blocked = moveHero({ ...state, mode: "move" }, { x: 3, y: 0, blocked: true, highGround: false });
  assert.equal(blocked.hero.x, state.hero.x, "受阻格不能进入");
  assert.equal(blocked.turn.movement, 6);
  assert.ok(blocked.log[0].includes("无法进入"));

  const tooFar = moveHero({ ...state, mode: "move" }, { x: 7, y: 0, blocked: false, highGround: false });
  assert.equal(tooFar.hero.x, state.hero.x, "移动力不足时位置不变");
  assert.equal(tooFar.turn.movement, 6);
  assert.ok(tooFar.log[0].includes("移动力不足"));
});

test("点击存活敌人所在格是选择目标而非移动", () => {
  const state = { ...createInitialBattle(), mode: "move" };
  const scout = state.foes.find((foe) => foe.id === "scout");
  const next = moveHero(state, { x: scout.x, y: scout.y, blocked: false, highGround: false });
  assert.equal(next.selectedId, "scout");
  assert.equal(next.mode, "target");
  assert.equal(next.hero.x, state.hero.x, "选目标不应移动英雄");
  assert.equal(next.turn.movement, 6);
});

test("非移动模式下点击空格不消耗移动力", () => {
  const state = createInitialBattle(); // mode: "target"
  const next = moveHero(state, { x: 2, y: 4, blocked: false, highGround: false });
  assert.deepEqual(next, state);
});

test("结束回合：敌方反击与引擎一致，随后新回合资源重置", () => {
  const state = createInitialBattle();
  const next = finishRound(state);
  const expectedDamage = counterattackDamage(state.foes);
  assert.equal(next.hero.hp, state.hero.hp - expectedDamage);
  assert.equal(next.round, state.round + 1);
  assert.deepEqual(
    { action: next.turn.action, bonusAction: next.turn.bonusAction, movement: next.turn.movement },
    { action: 1, bonusAction: 1, movement: 6 },
    "新回合必须重置全部资源",
  );
  assert.equal(next.turn.ended, false);
  assert.ok(next.log[0].includes(`${expectedDamage} 点伤害`));
  assertInvariants(next);
});

test("战场肃清后结束回合不再受到反击", () => {
  const state = createInitialBattle();
  const cleared = { ...state, foes: state.foes.map((foe) => ({ ...foe, hp: 0 })) };
  const next = finishRound(cleared);
  assert.equal(next.hero.hp, state.hero.hp);
  assert.ok(next.log[0].includes("战场已肃清"));
});

test("连续多回合模拟：界面操作序列全程不违反不变量", () => {
  let state = createInitialBattle();
  for (let round = 0; round < 30; round++) {
    const rng = mulberry32(1000 + round);
    state = strike(state, rng);
    assertInvariants(state);
    state = moveHero({ ...state, mode: "move" }, { x: Math.floor(rng() * 8), y: Math.floor(rng() * 6), blocked: false, highGround: round % 2 === 0 });
    assertInvariants(state);
    state = useBandage(state);
    assertInvariants(state);
    state = finishRound(state);
    assertInvariants(state);
    assert.equal(state.round, 3 + round + 1, "回合数必须连续递增");
  }
  // 30 轮后英雄承受过反击，但生命从未低于 0
  assert.ok(state.hero.hp >= 0);
});

test("同一战斗规则只有一个权威实现：界面反击伤害直接来自引擎", () => {
  const state = createInitialBattle();
  const oneDown = { ...state, foes: [{ ...state.foes[0], hp: 0 }, state.foes[1]] };
  const next = finishRound(oneDown);
  assert.equal(next.hero.hp, state.hero.hp - counterattackDamage(oneDown.foes));
});
