export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function scripted(values) {
  const source = Array.isArray(values) ? values.slice() : [];
  let calls = 0;
  const random = () => {
    if (calls >= source.length) {
      throw new Error(`scripted random 已耗尽：仅提供 ${source.length} 个值`);
    }
    return source[calls++];
  };
  random.calls = () => calls;
  random.remaining = () => source.length - calls;
  return random;
}

export function range(count, start = 0) {
  return Array.from({ length: count }, (_, index) => start + index);
}

export function faceValue(face, sides) {
  return (face - 0.5) / sides;
}

export function counted(random) {
  let calls = 0;
  const wrapped = (...args) => {
    calls += 1;
    return random(...args);
  };
  wrapped.calls = () => calls;
  return wrapped;
}
