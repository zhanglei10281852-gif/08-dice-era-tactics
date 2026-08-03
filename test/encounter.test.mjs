import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { armorClass, attack, applyDamage } from "../src/engine/combat.mjs";
import { beginTurn } from "../src/engine/turn.mjs";
import {
  createEncounterState,
  finishRound,
  getSelected,
  move,
  selectTarget,
  setMode,
  strike,
  useItem,
} from "../src/engine/encounter.mjs";
import { scripted, mulberry32, faceValue, counted } from "./helpers/random.mjs";

const appSource = readFileSync(
  fileURLToPath(new URL("../src/App.jsx", import.meta.url)),
  "utf8"
);

function readyState(random = Math.random) {
  return setMode(createEncounterState(random), "move");
}

function findFoe(state, id) {
  return state.foes.find((foe) => foe.id === id);
}

test("界面初始状态与引擎种子、护甲权威实现一致", () => {
  const state = createEncounterState();
  assert.equal(state.hero.hp, 28);
  assert.equal(state.turn.action, 1);
  assert.equal(state.turn.bonusAction, 1);
  assert.equal(state.turn.movement, 6);
  assert.equal(state.round, 3);
  assert.equal(getSelected(state).id, "warden");
  assert.equal(armorClass(getSelected(state)), 17);
  assert.deepEqual(state.turn, beginTurn("hero"));
});

test("攻击按钮流程：消耗 1 行动、调用引擎攻击、更新目标生命、最近日志与引擎结果一致", () => {
  const random = scripted([faceValue(10, 20), faceValue(4, 6)]);
  const state = createEncounterState(random);
  const engineResult = attack(state.hero, getSelected(state), { random: scripted([faceValue(10, 20), faceValue(4, 6)]) });
  const next = strike(state);

  assert.equal(state.turn.action, 1);
  assert.equal(next.turn.action, 0);
  assert.equal(next.turn.bonusAction, 1);
  assert.equal(next.last.die, engineResult.die.total);
  assert.equal(next.last.total, engineResult.attackTotal);
  assert.equal(next.last.damage, engineResult.damage);
  assert.equal(next.last.hit, engineResult.hit);
  const warden = findFoe(next, "warden");
  assert.equal(warden.hp, 24 - engineResult.damage);
  assert.match(next.log[0], /命中/);
  assert.match(next.log[0], /D20=10/);
  assert.match(next.log[0], /造成 7 点伤害/);
});

test("攻击自然 1 大失误：不造成伤害但仍消耗行动，日志显示未命中", () => {
  const random = counted(scripted([faceValue(1, 20)]));
  const state = createEncounterState(random);
  const before = findFoe(state, "warden").hp;
  const next = strike(state);
  assert.equal(next.turn.action, 0);
  assert.equal(findFoe(next, "warden").hp, before);
  assert.equal(next.last.hit, false);
  assert.equal(next.last.damage, 0);
  assert.match(next.log[0], /未命中/);
  assert.equal(random.calls(), 1);
});

test("行动用尽后再次攻击不会改变角色和回合，只会追加资源日志", () => {
  const random = scripted([faceValue(15, 20), faceValue(3, 6)]);
  let state = createEncounterState(random);
  state = strike(state);
  const snapshot = { hp: getSelected(state).hp, turn: state.turn, foes: state.foes };
  const next = strike(state);
  assert.equal(next.turn.action, 0);
  assert.equal(findFoe(next, "warden").hp, snapshot.hp);
  assert.deepEqual(next.turn, snapshot.turn);
  assert.match(next.log[0], /行动资源已经用完/);
});

test("使用绷带：消耗附赠动作、恢复最多 5 点且不超过最大生命", () => {
  let state = createEncounterState();
  state = { ...state, hero: { ...state.hero, hp: 25 } };
  const next = useItem(state);
  assert.equal(state.turn.bonusAction, 1);
  assert.equal(next.turn.bonusAction, 0);
  assert.equal(next.hero.hp, 30);
  assert.match(next.log[0], /恢复 5 点/);

  let fullState = createEncounterState();
  fullState = { ...fullState, hero: { ...fullState.hero, hp: 30 } };
  const full = useItem(fullState);
  assert.equal(full.hero.hp, 32);
  assert.match(full.log[0], /恢复 2 点/);

  const noBonus = useItem(full);
  assert.equal(noBonus.hero.hp, 32);
  assert.match(noBonus.log[0], /附赠动作已经用完/);
});

test("移动流程：按曼哈顿距离消耗移动力、更新坐标和高地状态、恢复目标模式", () => {
  const state = readyState();
  const next = move(state, { x: 1, y: 5, blocked: false, highGround: true });
  assert.equal(next.hero.x, 1);
  assert.equal(next.hero.y, 5);
  assert.equal(next.hero.highGround, true);
  assert.equal(next.turn.movement, 5);
  assert.equal(next.mode, "target");
  assert.match(next.log[0], /移动 1 格并占据高地/);
});

test("移动边界：阻挡格、原地、移动力不足以及非移动模式均被拒绝", () => {
  const state = readyState();
  const blocked = move(state, { x: 3, y: 0, blocked: true, highGround: false });
  assert.equal(blocked.turn.movement, 6);
  assert.match(blocked.log[0], /无法进入/);

  const same = move(state, { x: state.hero.x, y: state.hero.y, blocked: false, highGround: false });
  assert.match(same.log[0], /无法进入/);

  const far = move(state, { x: 7, y: 5, blocked: false, highGround: false });
  assert.equal(far.turn.movement, 6);
  assert.match(far.log[0], /移动力不足/);

  const notMoving = move(createEncounterState(), { x: 1, y: 5, blocked: false, highGround: true });
  assert.equal(notMoving.hero.x, createEncounterState().hero.x);
  assert.equal(notMoving.hero.y, createEncounterState().hero.y);
  assert.equal(notMoving.mode, "target");
});

test("点击敌人会切换目标，不会消耗移动力", () => {
  const state = readyState();
  const next = move(state, { x: 5, y: 3, blocked: false, highGround: false });
  const selected = getSelected(next);
  assert.equal(selected.id, "scout");
  assert.equal(next.mode, "target");
  assert.equal(next.turn.movement, 6);
  assert.match(next.log[0], /已将 .* 设为当前目标/);
});

test("结束回合：敌方按存活人数造成最多 6 点伤害、回合数 +1、所有资源重置", () => {
  let state = createEncounterState();
  state = strike(state);
  state = useItem(state);
  const next = finishRound(state);
  const alive = state.foes.filter((foe) => foe.hp > 0).length;
  const expectedDamage = Math.min(6, alive * 2);
  assert.equal(next.hero.hp, applyDamage(state.hero, expectedDamage).hp);
  assert.equal(next.round, state.round + 1);
  assert.deepEqual(next.turn, beginTurn("hero"));
  assert.equal(next.mode, "target");
  assert.match(next.log[0], new RegExp(`受到 ${expectedDamage} 点伤害.*新回合开始`));
});

test("肃清战场后结束回合不再造成伤害，并记录无反击日志", () => {
  const state = createEncounterState();
  const defeated = {
    ...state,
    foes: state.foes.map((foe) => ({ ...foe, hp: 0 })),
  };
  const next = finishRound(defeated);
  assert.equal(next.hero.hp, defeated.hero.hp);
  assert.match(next.log[0], /战场已肃清/);
});

test("连续多回合界面操作后，状态始终满足资源、生命、日志和目标不变量", () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    let state = createEncounterState(mulberry32(seed));
    for (let round = 0; round < 8; round += 1) {
      for (let action = 0; action < 4; action += 1) {
        const choice = Math.floor(state.random() * 5);
        if (choice === 0) state = strike(state);
        else if (choice === 1) state = useItem(state);
        else if (choice === 2) state = setMode(state, "move");
        else if (choice === 3) {
          state = move(state, {
            x: state.hero.x + Math.floor(state.random() * 3) - 1,
            y: state.hero.y + Math.floor(state.random() * 3) - 1,
            blocked: state.random() < 0.2,
            highGround: state.random() < 0.2,
          });
        } else {
          const foe = state.foes[Math.floor(state.random() * state.foes.length)];
          state = selectTarget(state, foe.id);
        }
        assert.ok(state.hero.hp >= 0 && state.hero.hp <= state.hero.maxHp);
        for (const foe of state.foes) {
          assert.ok(foe.hp >= 0 && foe.hp <= foe.maxHp);
        }
        assert.ok(state.turn.action >= 0 && state.turn.action <= 1);
        assert.ok(state.turn.bonusAction >= 0 && state.turn.bonusAction <= 1);
        assert.ok(state.turn.movement >= 0 && state.turn.movement <= 6);
        assert.equal(state.turn.ended, false);
        assert.ok(state.log.length <= 8);
        assert.ok(["target", "move"].includes(state.mode));
      }
      state = finishRound(state);
      assert.deepEqual(state.turn, beginTurn("hero"));
    }
  }
});

test("界面组件不复制战斗算法，所有规则都委托给引擎模块", () => {
  assert.match(appSource, /from "\.\/engine\/combat\.mjs"/);
  assert.match(appSource, /from "\.\/engine\/encounter\.mjs"/);
  assert.doesNotMatch(appSource, /2D6|1d6|1D6|Math\.floor\([^)]*\* 20\)|highGround \? 2/);
  assert.doesNotMatch(appSource, /attackBonus\s*\+/);
});
