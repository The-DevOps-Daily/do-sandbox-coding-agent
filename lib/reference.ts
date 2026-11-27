// Our own expected answers, so the verdict never depends on code or tests the agent could touch.
const UNITS = ["B", "KiB", "MiB", "GiB", "TiB"];

export function referenceFormat(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) throw new RangeError("bytes must be a non-negative number");
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  if (unit > 0 && unit < UNITS.length - 1 && Number(value.toFixed(1)) >= 1024) {
    value /= 1024;
    unit++;
  }
  return unit === 0 ? `${value} B` : `${value.toFixed(1)} ${UNITS[unit]}`;
}

function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Inputs as strings so NaN and Infinity survive JSON. Boundaries around KiB, MiB and GiB, plus random
// sizes across 0 B to 512 TiB (the tests say nothing about 1024 TiB and up) drawn from a fresh seed, so a hard-coded answer table cannot pass.
export function verifyInputs(seed: number): string[] {
  const inputs = ["0", "1", "512", "1023", "-1", "NaN", "Infinity", "1536"];
  for (let k = 1; k <= 3; k++) {
    const b = 1024 ** k;
    inputs.push(String(b - 1), String(b), String(b + 1), String(Math.round(b * 1023.96)));
  }
  const rand = mulberry32(seed);
  for (let i = 0; i < 200; i++) inputs.push(String(Math.floor(2 ** (rand() * 49))));
  return inputs;
}

export function expected(input: string): { ok: string } | { err: string } {
  try {
    return { ok: referenceFormat(Number(input)) };
  } catch (err) {
    return { err: (err as Error).name };
  }
}
