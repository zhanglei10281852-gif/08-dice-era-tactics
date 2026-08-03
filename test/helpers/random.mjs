// Deterministic randomness helpers for the test suite.
//
// The engine takes an injected `random` function (defaulting to Math.random),
// so tests never touch real time or the global Math.random call order. These
// helpers make every draw explicit and reproducible.

// Seeded PRNG (mulberry32). Same seed -> same stream, forever.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Returns a random() that yields the given [0,1) values in order and throws
// once exhausted, so an over-consuming call site is caught instead of silently
// falling back to a default.
export function sequence(values) {
  const queue = [...values];
  return function () {
    if (queue.length === 0) throw new Error("random sequence exhausted");
    return queue.shift();
  };
}

// The [0,1) value that makes `Math.floor(random() * sides) + 1 === face`.
// Uses the bucket midpoint to stay clear of floating-point boundaries.
export function faceValue(face, sides) {
  if (face < 1 || face > sides) throw new Error(`face ${face} out of range for d${sides}`);
  return (face - 0.5) / sides;
}

// A random() that produces the requested die faces in order. `spec` items are
// [face, sides] pairs, matching the exact draw order a call site performs.
export function dieFaces(spec) {
  return sequence(spec.map(([face, sides]) => faceValue(face, sides)));
}

// A random() pinned to a single face on a single die size (for constant draws).
export function constantFace(face, sides) {
  const value = faceValue(face, sides);
  return () => value;
}
