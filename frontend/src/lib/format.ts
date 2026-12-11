import { GEN } from "./genlayer";

export function gen(amount: bigint, digits = 2): string {
  const whole = amount / GEN;
  const frac = Number(amount % GEN) / 1e18;
  return `${(Number(whole) + frac).toLocaleString("en-US", { maximumFractionDigits: digits })} GEN`;
}

export function short(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function until(target: number, now: number): string {
  const s = target - now;
  if (s <= 0) return "closed";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} day${d === 1 ? "" : "s"} ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${Math.max(m, 1)} min`;
}

export function date(ts: number): string {
  return new Date(ts * 1000).toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
  }) + " UTC";
}

export type Phase = "submissions" | "judging" | "ready" | "finalized" | "cancelled";

export function phaseOf(e: { submit_ends: number; judge_ends: number; finalized: boolean; cancelled: boolean }, now: number): Phase {
  if (e.cancelled) return "cancelled";
  if (e.finalized) return "finalized";
  if (now <= e.submit_ends) return "submissions";
  if (now <= e.judge_ends) return "judging";
  return "ready";
}

export const PHASE_LABEL: Record<Phase, string> = {
  submissions: "Taking submissions",
  judging: "Judging",
  ready: "Ready to pay",
  finalized: "Paid out",
  cancelled: "Cancelled",
};

export function placeName(place: number): string {
  return ["", "1st", "2nd", "3rd", "4th", "5th"][place] ?? `${place}th`;
}

export function pct(total: number, max: number): number {
  return max ? Math.round((total / max) * 100) : 0;
}
