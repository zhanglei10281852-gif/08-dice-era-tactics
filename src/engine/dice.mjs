export function parseDice(notation) {
  const match = String(notation).trim().toUpperCase().match(/^(\d+)D(\d+)([+-]\d+)?$/);
  if (!match) throw new Error(`骰子表达式无效：${notation}`);
  const [, count, sides, modifier = "0"] = match;
  if (+count < 1 || +count > 100 || +sides < 2) throw new Error("骰子参数超出范围");
  return { count: +count, sides: +sides, modifier: +modifier };
}

export function roll(notation, random = Math.random) {
  const dice = parseDice(notation);
  const rolls = Array.from({ length: dice.count }, () => Math.floor(random() * dice.sides) + 1);
  return { rolls, modifier: dice.modifier, total: rolls.reduce((sum, value) => sum + value, dice.modifier) };
}

export function rollD20(mode = "normal", random = Math.random) {
  if (mode !== "normal" && mode !== "advantage" && mode !== "disadvantage") {
    throw new Error(`未知的掷骰模式：${mode}`);
  }
  const first = roll("1D20", random).total;
  if (mode === "normal") return { rolls: [first], total: first };
  const second = roll("1D20", random).total;
  return { rolls: [first, second], total: mode === "advantage" ? Math.max(first, second) : Math.min(first, second) };
}
