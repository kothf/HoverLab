// "No invented numbers": every number in an answer must match a number the engine produced
// (or the user typed). Others are shown as unverified.

const NUM = /[-+−]?\d+(?:[.,]\d+)?/g;

const parse = (s: string) => Number(s.replace('−', '-').replace(',', '.'));

/** All numbers found anywhere in a JSON value (keys skipped, strings scanned). */
export function numbersIn(value: unknown, out: number[] = []): number[] {
  if (typeof value === 'number' && Number.isFinite(value)) out.push(value);
  else if (typeof value === 'string') for (const m of value.match(NUM) ?? []) out.push(parse(m));
  else if (Array.isArray(value)) value.forEach((v) => numbersIn(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => numbersIn(v, out));
  return out;
}

/** Whether n is a known number rounded to the digits shown (12 matches 12.4; 99.9 does not match 100). */
export function known(n: number, pool: number[], text: string): boolean {
  const a = Math.abs(n);
  // Small counts (4 motors, 6S, 2 blades) and round guidance numbers are not results.
  if (Number.isInteger(n) && a <= 12) return true;
  const decimals = (text.split(/[.,]/)[1] ?? '').length;
  const step = 0.5 * 10 ** -decimals;
  return pool.some((p) => {
    const b = Math.abs(p);
    // Fractions (0.38) may be quoted as percentages (38 %).
    return Math.abs(a - b) <= step + 1e-9 || (b <= 1 && Math.abs(a - b * 100) <= step + 1e-9);
  });
}

export interface Segment {
  text: string;
  /** A number with no source in the engine results. */
  unverified?: boolean;
  /** A number that matches an engine result. */
  verified?: boolean;
}

/** Splits text into plain runs and numbers, marking each number verified or not. */
export function checkNumbers(text: string, pool: number[]): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(NUM)) {
    const i = m.index ?? 0;
    // Digits inside a part name or code (2207, MT2213, F60, 1045) are not claims.
    const before = text[i - 1] ?? ' ';
    const after = text[i + m[0].length] ?? ' ';
    if (/[A-Za-z×]/.test(before) || /[x×]/.test(after)) continue;
    if (i > last) out.push({ text: text.slice(last, i) });
    const n = parse(m[0]);
    out.push({ text: m[0], ...(known(n, pool, m[0]) ? { verified: true } : { unverified: true }) });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
