/**
 * CPython-compatible Mersenne Twister.
 *
 * The reference engine seeds `random.seed(42 + len(S2))` inside one of its
 * transposition strategies, so byte-for-byte parity requires reproducing
 * CPython's `random` module for `randint()` and `sample()`.
 */

const N = 624;
const M = 397;
const MATRIX_A = 0x9908b0df;
const UPPER_MASK = 0x80000000;
const LOWER_MASK = 0x7fffffff;

export class PyRandom {
  private mt = new Uint32Array(N);
  private mti = N + 1;

  constructor(seed: number) {
    this.seedByArray(PyRandom.keyFromInt(seed));
  }

  /** CPython converts an integer seed to a little-endian array of 32-bit words. */
  private static keyFromInt(seed: number): Uint32Array {
    let n = Math.abs(Math.trunc(seed));
    const words: number[] = [];
    if (n === 0) words.push(0);
    while (n > 0) {
      words.push(n >>> 0 === n ? n : n % 0x100000000);
      n = Math.floor(n / 0x100000000);
    }
    return Uint32Array.from(words);
  }

  private initGenrand(s: number) {
    this.mt[0] = s >>> 0;
    for (this.mti = 1; this.mti < N; this.mti++) {
      const prev = this.mt[this.mti - 1] ^ (this.mt[this.mti - 1] >>> 30);
      // 1812433253 * prev + mti, in 32-bit arithmetic
      const lo = (prev & 0xffff) * 1812433253;
      const hi = ((prev >>> 16) * 1812433253) & 0xffff;
      this.mt[this.mti] = (((hi << 16) >>> 0) + lo + this.mti) >>> 0;
    }
  }

  private seedByArray(key: Uint32Array) {
    this.initGenrand(19650218);
    let i = 1;
    let j = 0;
    let k = Math.max(N, key.length);
    for (; k > 0; k--) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      const lo = (prev & 0xffff) * 1664525;
      const hi = ((prev >>> 16) * 1664525) & 0xffff;
      const mix = (this.mt[i] ^ (((hi << 16) >>> 0) + lo)) >>> 0;
      this.mt[i] = (mix + key[j] + j) >>> 0;
      i++;
      j++;
      if (i >= N) {
        this.mt[0] = this.mt[N - 1];
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (k = N - 1; k > 0; k--) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      const lo = (prev & 0xffff) * 1566083941;
      const hi = ((prev >>> 16) * 1566083941) & 0xffff;
      const mix = (this.mt[i] ^ (((hi << 16) >>> 0) + lo)) >>> 0;
      this.mt[i] = (mix - i) >>> 0;
      i++;
      if (i >= N) {
        this.mt[0] = this.mt[N - 1];
        i = 1;
      }
    }
    this.mt[0] = 0x80000000;
  }

  private genrandUint32(): number {
    let y: number;
    if (this.mti >= N) {
      let kk = 0;
      for (; kk < N - M; kk++) {
        y = ((this.mt[kk] & UPPER_MASK) | (this.mt[kk + 1] & LOWER_MASK)) >>> 0;
        this.mt[kk] = (this.mt[kk + M] ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0)) >>> 0;
      }
      for (; kk < N - 1; kk++) {
        y = ((this.mt[kk] & UPPER_MASK) | (this.mt[kk + 1] & LOWER_MASK)) >>> 0;
        this.mt[kk] = (this.mt[kk + (M - N)] ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0)) >>> 0;
      }
      y = ((this.mt[N - 1] & UPPER_MASK) | (this.mt[0] & LOWER_MASK)) >>> 0;
      this.mt[N - 1] = (this.mt[M - 1] ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0)) >>> 0;
      this.mti = 0;
    }
    y = this.mt[this.mti++];
    y = (y ^ (y >>> 11)) >>> 0;
    y = (y ^ ((y << 7) & 0x9d2c5680)) >>> 0;
    y = (y ^ ((y << 15) & 0xefc60000)) >>> 0;
    y = (y ^ (y >>> 18)) >>> 0;
    return y >>> 0;
  }

  /** `random.getrandbits(k)` for 0 < k <= 32. */
  getRandBits(k: number): number {
    if (k <= 0) return 0;
    return this.genrandUint32() >>> (32 - k);
  }

  /** `random._randbelow(n)` — rejection sampling on bit length. */
  randBelow(n: number): number {
    if (n <= 0) return 0;
    const k = 32 - Math.clz32(n); // bit length of n
    let r = this.getRandBits(k);
    while (r >= n) r = this.getRandBits(k);
    return r;
  }

  /** `random.randint(a, b)` inclusive. */
  randInt(a: number, b: number): number {
    return a + this.randBelow(b - a + 1);
  }

  /** `random.sample(range(n), k)` for small populations (pool algorithm). */
  sampleIndices(n: number, k: number): number[] {
    const pool = Array.from({ length: n }, (_, i) => i);
    const result: number[] = [];
    for (let i = 0; i < k; i++) {
      const j = this.randBelow(n - i);
      result.push(pool[j]);
      pool[j] = pool[n - i - 1];
    }
    return result;
  }
}
