const STROOPS = 10_000_000n;

export function xlmFromStroops(s: string | bigint): string {
  const v = BigInt(s);
  const whole = v / STROOPS;
  const frac = (v % STROOPS).toString().padStart(7, "0").slice(0, 2);
  return `${whole.toLocaleString("en-US")}.${frac}`;
}

export const fmtXlm = (s: string) => {
  const [w, f = ""] = s.split(".");
  return `${Number(w).toLocaleString("en-US")}.${(f + "00").slice(0, 2)}`;
};

export const short = (s: string, n = 4) => (s.length > n * 2 + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);
export const when = (unix: number) =>
  new Date(unix * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** "12.5" XLM -> 125000000n stroops. Throws on anything that is not a plain decimal. */
export function toStroops(xlm: string): bigint {
  const m = xlm.trim().match(/^(\d+)(?:\.(\d{0,7}))?$/);
  if (!m) throw new Error(`invalid amount: ${xlm}`);
  return BigInt(m[1]) * STROOPS + BigInt((m[2] ?? "").padEnd(7, "0"));
}
