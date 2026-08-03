import { roll, rollD20 } from "./dice.mjs";

export function armorClass(character) {
  return 10 + Math.floor((character.dexterity - 10) / 2) + (character.armor ?? 0) + (character.cover ?? 0);
}

export function attack(attacker, target, options = {}) {
  const die = rollD20(options.mode, options.random);
  const attackTotal = die.total + attacker.attackBonus + (attacker.highGround ? 2 : 0);
  const critical = die.total === 20;
  const fumble = die.total === 1;
  const hit = !fumble && (critical || attackTotal >= armorClass(target));
  const damageRoll = hit ? roll(critical ? "2D6+3" : "1D6+3", options.random) : { rolls: [], modifier: 0, total: 0 };
  return { hit, critical, die, attackTotal, targetAc: armorClass(target), damage: damageRoll.total };
}

export function applyDamage(target, amount) {
  return { ...target, hp: Math.max(0, target.hp - Math.max(0, amount)) };
}

export function heal(character, amount) {
  const healed = Math.max(0, amount);
  return { ...character, hp: Math.min(character.maxHp, character.hp + healed) };
}

export function manhattanDistance(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function counterattackDamage(livingFoeCount) {
  return Math.min(6, Math.max(0, livingFoeCount) * 2);
}
