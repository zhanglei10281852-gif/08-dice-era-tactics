const consumableResources = new Set(["action", "bonusAction", "movement"]);

export function beginTurn(actorId) {
  return { actorId, action: 1, bonusAction: 1, movement: 6, ended: false };
}

export function spend(turn, resource, amount = 1) {
  if (turn.ended || !consumableResources.has(resource) || !Number.isInteger(amount) || amount < 1 || turn[resource] < amount) {
    throw new Error(`cannot spend ${resource}`);
  }
  return { ...turn, [resource]: turn[resource] - amount };
}

export function endTurn(turn) {
  return { ...turn, ended: true };
}
