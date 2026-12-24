/** Encode / decode widget state as a URL hash: #k=v&k2=v2. Pure functions (tested). */
export type UrlValue = string | number | boolean;
export type UrlState = Record<string, UrlValue>;

/**
 * Integers (seeds, shot counts, step indices) are written exactly, so a copied link reproduces the
 * same samples. Other numbers are written with 10 significant digits.
 */
function fmt(v: UrlValue): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(10)));
  if (typeof v === 'boolean') return v ? '1' : '0';
  return v;
}

export function encodeState(state: Readonly<UrlState>, defaults?: Readonly<UrlState>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(state)) {
    if (defaults && fmt(defaults[k] as UrlValue) === fmt(v)) continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(fmt(v))}`);
  }
  return parts.join('&');
}

/**
 * Unknown keys and malformed values are ignored; the result always has the shape of `defaults`.
 * The values come from a URL anybody can type or share, so they are NOT range-checked here:
 * a widget must clamp / validate every value before using it.
 */
export function decodeState<T extends UrlState>(hash: string, defaults: T): T {
  const out: UrlState = { ...defaults };
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  for (const [k, raw] of params) {
    const d = defaults[k];
    if (d === undefined) continue;
    if (typeof d === 'number') {
      const n = Number(raw);
      if (Number.isFinite(n)) out[k] = n;
    } else if (typeof d === 'boolean') out[k] = raw === '1' || raw === 'true';
    else out[k] = raw;
  }
  return out as T;
}

/**
 * Does this URL hash carry widget state? Yes when it is empty (all defaults) or contains a
 * `key=value` pair. A bare fragment such as `#main` is an in-page anchor: a widget must keep its
 * state when the hash changes to one, instead of falling back to the defaults.
 */
export function isStateHash(hash: string): boolean {
  const body = hash.replace(/^#/, '');
  return body === '' || body.includes('=');
}
