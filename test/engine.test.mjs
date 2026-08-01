import test from "node:test";
import assert from "node:assert/strict";
import { parseDice, roll, rollD20 } from "../src/engine/dice.mjs";
import { armorClass, applyDamage } from "../src/engine/combat.mjs";
import { beginTurn, spend } from "../src/engine/turn.mjs";

test("parses and rolls deterministic dice notation",()=>{assert.deepEqual(parseDice("2d6+3"),{count:2,sides:6,modifier:3});assert.deepEqual(roll("2D6+3",()=>0),{rolls:[1,1],modifier:3,total:5});});
test("advantage keeps the higher d20",()=>{const values=[0,.95];assert.equal(rollD20("advantage",()=>values.shift()).total,20);});
test("armor and damage respect bounds",()=>{assert.equal(armorClass({dexterity:14,armor:3,cover:2}),17);assert.equal(applyDamage({hp:4},9).hp,0);});
test("turn resource spending is immutable",()=>{const turn=beginTurn("hero");const next=spend(turn,"action");assert.equal(turn.action,1);assert.equal(next.action,0);});
