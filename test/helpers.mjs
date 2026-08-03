// 测试专用的确定性随机源：不依赖 Math.random，也不依赖真实时间。

// mulberry32：小而稳定的种子伪随机数发生器，输出 [0, 1)。
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 按给定序列依次产出随机值；序列用尽后重复最后一个值，便于只关心前几次掷骰的场景。
export function sequence(values) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}

// 用于穷举的边界栅格：恰好 0、接近 0、中间、接近 1。
export const GRID = [0, 1e-9, 0.25, 0.5, 0.75, 0.999999];
