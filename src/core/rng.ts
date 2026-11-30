/**
 * Mulberry32 deterministic PRNG
 * Given the same seed, produces the exact same sequence across all platforms.
 */
export class PRNG {
  private state: number;

  constructor(seed: number | string) {
    if (typeof seed === 'string') {
      this.state = PRNG.hashString(seed);
    } else {
      this.state = seed >>> 0;
    }
    if (this.state === 0) {
      this.state = 0x6d2b79f5;
    }
  }

  public static hashString(str: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /** Returns a float in [0, 1) */
  public next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns an integer in [min, max] inclusive */
  public nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /** Returns a float in [min, max) */
  public nextFloat(min: number, max: number): number {
    return this.next() * (max - min) + min;
  }

  /** Deterministic 1D value noise with cosine interpolation */
  public static noise1D(x: number, seed: number): number {
    const xi = Math.floor(x);
    const xf = x - xi;
    const u = (1 - Math.cos(xf * Math.PI)) * 0.5;
    const v0 = PRNG.hashCoord(xi, 0, seed);
    const v1 = PRNG.hashCoord(xi + 1, 0, seed);
    return v0 * (1 - u) + v1 * u;
  }

  /** Deterministic 2D value noise with smoothstep interpolation */
  public static noise2D(x: number, y: number, seed: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);

    const n00 = PRNG.hashCoord(xi, yi, seed);
    const n10 = PRNG.hashCoord(xi + 1, yi, seed);
    const n01 = PRNG.hashCoord(xi, yi + 1, seed);
    const n11 = PRNG.hashCoord(xi + 1, yi + 1, seed);

    const nx0 = n00 * (1 - u) + n10 * u;
    const nx1 = n01 * (1 - u) + n11 * u;
    return nx0 * (1 - v) + nx1 * v;
  }

  /** Returns deterministic float in [0, 1) for integer grid coordinates */
  public static hashCoord(x: number, y: number, seed: number): number {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    h = Math.imul(h, 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
}
