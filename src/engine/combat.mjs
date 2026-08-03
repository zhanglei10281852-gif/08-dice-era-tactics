import { roll, rollD20 } from "./dice.mjs";

export function armorClass(character) {
  return 10 + Math.floor((character.dexterity - 10) / 2) + (character.armor ?? 0) + (character.cover ?? 0);
}

export function attack(attacker, target, options = {}) {
  const die = rollD20(options.mode, options.random);
  const attackTotal = die.total + attacker.attackBonus + (attacker.highGround ? 2 : 0);
  const naturalOne = die.total === 1;
  const critical = die.total === 20;
  const hit = !naturalOne && (critical || attackTotal >= armorClass(target));
  const damageRoll = hit ? roll(critical ? "2D6+3" : "1D6+3", options.random) : { rolls: [], modifier: 0, total: 0 };
  return { hit, critical, die, attackTotal, targetAc: armorClass(target), damage: damageRoll.total };
}

export function applyDamage(target, amount) {
  return { ...target, hp: Math.max(0, target.hp - Math.max(0, amount)) };
}

export function applyHealing(target, amount) {
  return { ...target, hp: Math.min(target.maxHp, target.hp + Math.max(0, amount)) };
}

export function counterattackDamage(foes) {
  const attackers = foes.filter((foe) => foe.hp > 0).length;
  return Math.min(6, attackers * 2);
}
