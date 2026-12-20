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
