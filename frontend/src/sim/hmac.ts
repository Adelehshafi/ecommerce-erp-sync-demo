/** HMAC-SHA256 in plain TypeScript: the browser's own version is asynchronous, a signature check here is not. */

const bytes = (text: string): number[] => [...new TextEncoder().encode(text)];

const isPrime = (n: number): boolean => {
  for (let i = 2; i * i <= n; i++) if (n % i === 0) return false;
  return true;
};
const PRIMES = Array.from({ length: 312 }, (_, i) => i).filter((n) => n > 1 && isPrime(n)).slice(0, 64);
const fraction = (value: number): number => ((value - Math.floor(value)) * 2 ** 32) | 0;
const K = PRIMES.map((prime) => fraction(Math.cbrt(prime)));
const START = PRIMES.slice(0, 8).map((prime) => fraction(Math.sqrt(prime)));

const rotate = (value: number, by: number): number => (value >>> by) | (value << (32 - by));

function sha256(message: number[]): number[] {
  const length = message.length;
  const padded = [...message, 0x80, ...new Array<number>((119 - (length % 64)) % 64).fill(0)];
  const bits = length * 8;
  padded.push(...[2 ** 56, 2 ** 48, 2 ** 40, 2 ** 32, 2 ** 24, 2 ** 16, 2 ** 8, 1].map((unit) => Math.floor(bits / unit) & 255));

  const hash = [...START];

  for (let block = 0; block < padded.length; block += 64) {
    const w = Array.from({ length: 16 }, (_, i) => {
      const at = block + i * 4;
      return (padded[at] << 24) | (padded[at + 1] << 16) | (padded[at + 2] << 8) | padded[at + 3];
    });

    let [a, b, c, d, e, f, g, h] = hash;

    for (let i = 0; i < 64; i++) {
      if (i >= 16) {
        const x = w[i - 15];
        const y = w[i - 2];
        w[i] = (w[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + w[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10))) | 0;
      }

      const t1 = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
    }

    [a, b, c, d, e, f, g, h].forEach((value, i) => {
      hash[i] = (hash[i] + value) | 0;
    });
  }

  return hash.flatMap((word) => [word >>> 24, (word >>> 16) & 255, (word >>> 8) & 255, word & 255]);
}

export function hmacSha256(secret: string, message: string): string {
  const key = bytes(secret);
  const block = [...(key.length > 64 ? sha256(key) : key), ...new Array<number>(64).fill(0)].slice(0, 64);
  const inner = sha256([...block.map((byte) => byte ^ 0x36), ...bytes(message)]);

  return sha256([...block.map((byte) => byte ^ 0x5c), ...inner]).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
