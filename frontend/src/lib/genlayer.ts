// GenLayer access for Podium (genlayer-js 2.0.0, Consensus v0.6).
//
// - every write carries fees from estimateTransactionFeesForWrite;
// - a transaction counts as done only when isSuccessful(tx): status
//   ACCEPTED/FINALIZED and execution FINISHED_WITH_RETURN;
// - time comes from the contract's get_time() view, never the local clock.

import { createAccount, createClient, encodeExternalMessageFeeParams, generatePrivateKey, isSuccessful } from "genlayer-js";
import { studioDevnet, studionet } from "genlayer-js/chains";

export const CONTRACT = import.meta.env.VITE_PODIUM_ADDRESS as `0x${string}`;
export const GEN = 10n ** 18n;
export const NETWORK = (import.meta.env.VITE_PODIUM_NETWORK as string) === "studio-dev" ? "studio-dev" : "studionet";
const CHAIN = NETWORK === "studio-dev" ? studioDevnet : studionet;
export const EXPLORER = NETWORK === "studio-dev" ? "https://explorer-studio-dev.genlayer.com" : "https://explorer-studio.genlayer.com";

const BURNER_KEY = "podium.burnerKey";

type Client = ReturnType<typeof createClient>;
export type WalletKind = "metamask" | "temporary";

export interface Wallet {
  kind: WalletKind;
  address: `0x${string}`;
  client: Client;
}

const reader = createClient({ chain: CHAIN, account: createAccount(generatePrivateKey()) });

declare global {
  interface Window {
    ethereum?: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };
  }
}

export function hasInjectedWallet(): boolean {
  return typeof window !== "undefined" && !!window.ethereum;
}

export async function connectMetaMask(): Promise<Wallet> {
  if (!window.ethereum) throw new Error("No browser wallet found. Install MetaMask or use a temporary account.");
  const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
  const address = accounts[0] as `0x${string}`;
  const client = createClient({ chain: CHAIN, account: address, provider: window.ethereum as never });
  await client.connect(NETWORK === "studio-dev" ? "studioDevnet" as never : "studionet");
  return { kind: "metamask", address, client };
}

export function openTemporaryAccount(): Wallet {
  let key = localStorage.getItem(BURNER_KEY) as `0x${string}` | null;
  if (!key) {
    key = generatePrivateKey();
    localStorage.setItem(BURNER_KEY, key);
  }
  const account = createAccount(key);
  return { kind: "temporary", address: account.address, client: createClient({ chain: CHAIN, account }) };
}

// ---------------------------------------------------------------- reads

const RATE_LIMITED = /rate limit|-32029|-32429|\b429\b/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Studio limits requests per IP (about 30 a minute). Reads are safe to repeat, so a rate-limited
// read waits and tries again instead of failing the page.
async function read<T>(functionName: string, args: unknown[] = []): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await reader.readContract({ address: CONTRACT, functionName, args: args as never })) as T;
    } catch (err) {
      if (attempt >= 4 || !RATE_LIMITED.test(String(err))) throw err;
      await sleep(8000 * (attempt + 1));
    }
  }
}

export interface Criterion { id: string; name: string; weight: number; levels: string[] }
export interface Winner { submission_id: number; place: number; amount: bigint; team: string }
export interface PodiumEvent {
  id: number; organizer: string; title: string; description: string; rubric: Criterion[]; max_total: number;
  split: number[]; min_score_bps: number; max_files: number; max_file_chars: number;
  submit_ends: number; judge_ends: number; pool: bigint; paid_out: bigint; returned: bigint;
  finalized: boolean; cancelled: boolean; sponsored: boolean; winners: Winner[]; submission_count: number;
}
export interface EventSummary {
  id: number; title: string; pool: bigint; submit_ends: number; judge_ends: number;
  finalized: boolean; cancelled: boolean; submission_count: number;
}
export interface Digest { file_count: number; readme_path: string; readme_chars: number; files: { path: string; size: number; chars: number }[] }
export type SubmissionStatus = "SUBMITTED" | "SCORED" | "INVALID";
export interface Submission {
  id: number; event_id: number; team: string; name: string; repo: string; commit: string; demo_url: string;
  submitted_at: number; status: SubmissionStatus; bands: Record<string, number>; reasons: Record<string, string>;
  total: number; digest_hash: string; digest: Digest | null; invalid_reason: string; providers: Record<string, string>;
}
export interface BoardRow { rank: number; submission_id: number; name: string; team: string; total: number; place: number; prize: bigint }

function plain(value: unknown): unknown {
  if (value instanceof Map) return Object.fromEntries([...value.entries()].map(([k, v]) => [k, plain(v)]));
  if (Array.isArray(value)) return value.map(plain);
  return value;
}
const big = (v: unknown) => (typeof v === "bigint" ? v : BigInt(String(v ?? 0)));
const num = (v: unknown) => Number(v ?? 0);

export async function getTime(): Promise<number> {
  return num(await read("get_time"));
}

export async function listEvents(offset = 0, limit = 50): Promise<EventSummary[]> {
  const rows = plain(await read("list_events", [offset, limit])) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: num(r.id), title: String(r.title), pool: big(r.pool), submit_ends: num(r.submit_ends),
    judge_ends: num(r.judge_ends), finalized: Boolean(r.finalized), cancelled: Boolean(r.cancelled),
    submission_count: num(r.submission_count),
  }));
}

export async function getEvent(id: number): Promise<PodiumEvent> {
  const e = plain(await read("get_event", [id])) as Record<string, unknown>;
  return {
    ...(e as unknown as PodiumEvent),
    id: num(e.id), max_total: num(e.max_total), min_score_bps: num(e.min_score_bps),
    max_files: num(e.max_files), max_file_chars: num(e.max_file_chars),
    submit_ends: num(e.submit_ends), judge_ends: num(e.judge_ends),
    sponsored: ((e.sponsors as unknown[]) ?? []).length > 0,
    pool: big(e.pool), paid_out: big(e.paid_out), returned: big(e.returned),
    submission_count: num(e.submission_count),
    split: ((e.split as unknown[]) ?? []).map(num),
    rubric: ((e.rubric as Record<string, unknown>[]) ?? []).map((c) => ({
      id: String(c.id), name: String(c.name), weight: num(c.weight), levels: ((c.levels as unknown[]) ?? []).map(String),
    })),
    winners: ((e.winners as Record<string, unknown>[]) ?? []).map((w) => ({
      submission_id: num(w.submission_id), place: num(w.place), amount: big(w.amount), team: String(w.team),
    })),
  };
}

export async function getSubmission(id: number): Promise<Submission> {
  const s = plain(await read("get_submission", [id])) as Record<string, unknown>;
  const bands = (s.bands ?? {}) as Record<string, unknown>;
  return {
    ...(s as unknown as Submission),
    id: num(s.id), event_id: num(s.event_id), submitted_at: num(s.submitted_at), total: num(s.total),
    bands: Object.fromEntries(Object.entries(bands).map(([k, v]) => [k, num(v)])),
    reasons: (s.reasons ?? {}) as Record<string, string>,
    providers: (s.providers ?? {}) as Record<string, string>,
  };
}

export async function listSubmissions(eventId: number): Promise<Submission[]> {
  const ids = (plain(await read("list_submissions", [eventId])) as unknown[]).map(num);
  // Sequential: Studio limits requests per IP, and a big burst trips it.
  const out: Submission[] = [];
  for (const id of ids) out.push(await getSubmission(id));
  return out;
}

export async function leaderboard(eventId: number): Promise<BoardRow[]> {
  const rows = plain(await read("leaderboard", [eventId])) as Record<string, unknown>[];
  return rows.map((r) => ({
    rank: num(r.rank), submission_id: num(r.submission_id), name: String(r.name), team: String(r.team),
    total: num(r.total), place: num(r.place), prize: big(r.prize),
  }));
}

export async function payoutRecipients(eventId: number): Promise<`0x${string}`[]> {
  const plan = plain(await read("payout_plan", [eventId])) as { recipients: { to: string }[] };
  return plan.recipients.map((r) => r.to as `0x${string}`);
}

export async function getSubmissionOf(eventId: number, address: string): Promise<number> {
  return num(await read("get_submission_of", [eventId, address.toLowerCase()]));
}

export async function getBalance(address: string): Promise<bigint> {
  return (await reader.getBalance({ address: address as `0x${string}` })) as bigint;
}

// ---------------------------------------------------------------- writes

export type Stage = "estimating" | "signing" | "deciding" | "done";

export interface WriteResult { ok: boolean; hash: string; error?: string }

// finalize and cancel_event send GEN with Account.emit_transfer: external messages paid from the
// transaction's message budget, one allocation per recipient, or the VM stops with
// `fee below_minimum`. Unused budget is refunded.
const TRANSFER_GAS = 100_000n;

async function transferOptions(client: Client, recipients: `0x${string}`[]) {
  if (recipients.length === 0) return {};
  const { policy } = await client.estimateTransactionFees();
  const maxGasPrice = (BigInt(policy.receiptGasPrice) * 12n) / 10n; // 20% over the live price
  const budget = TRANSFER_GAS * maxGasPrice;
  return {
    totalMessageFees: budget * BigInt(recipients.length),
    messageAllocations: recipients.map((recipient) => ({
      messageType: 0, // External
      onAcceptance: false,
      recipient,
      budget,
      feeParams: encodeExternalMessageFeeParams({ gasLimit: TRANSFER_GAS, maxGasPrice }),
    })),
  };
}

export async function write(
  wallet: Wallet,
  functionName: string,
  args: unknown[],
  value: bigint,
  onStage: (s: Stage) => void,
  recipients: `0x${string}`[] = [],
): Promise<WriteResult> {
  onStage("estimating");
  const options = await transferOptions(wallet.client, recipients);
  let estimate;
  try {
    estimate = await wallet.client.estimateTransactionFeesForWrite({
      address: CONTRACT, functionName, args: args as never, value, ...(options as object),
    });
  } catch (err) {
    // Studio's simulator can fail on nondeterministic writes with a server error (-32603).
    // Fall back to the generic preset: a larger deposit, the unused part is refunded.
    // Contract errors ([EXPECTED] ...) are not server errors and still stop the write.
    if (!/internal error|-32603/i.test(String(err))) throw err;
    estimate = await wallet.client.estimateTransactionFees(options as never);
  }
  onStage("signing");
  const hash = (await wallet.client.writeContract({
    address: CONTRACT, functionName, args: args as never, value,
    fees: {
      distribution: estimate.distribution,
      feeValue: estimate.feeValue,
      ...(estimate.messageAllocations ? { messageAllocations: estimate.messageAllocations } : {}),
    } as never,
  })) as string;
  onStage("deciding");
  const tx = await wallet.client.waitForTransactionReceipt({ hash: hash as never, waitUntil: "decided", interval: 3000, retries: 150 });
  onStage("done");
  const ok = isSuccessful(tx);
  return { ok, hash, error: ok ? undefined : describeFailure(tx) };
}

const MARKER = /\[(EXPECTED|EXTERNAL|TRANSIENT|LLM_ERROR)\][^\u0000"]*/;

/** The contract's own error text in a receipt: a 1-byte tag plus the message, base64, somewhere under consensus_data. */
function contractError(tx: unknown): string | null {
  const seen = new Set<unknown>();
  const stack: unknown[] = [tx];
  while (stack.length) {
    const v = stack.pop();
    if (v === null || typeof v !== "object" || seen.has(v)) {
      if (typeof v === "string") {
        const hit = v.match(MARKER);
        if (hit) return hit[0];
        if (v.length >= 8 && v.length < 4000 && /^[A-Za-z0-9+/=]+$/.test(v)) {
          try { const h = atob(v).match(MARKER); if (h) return h[0]; } catch { /* not base64 */ }
        }
      }
      continue;
    }
    seen.add(v);
    for (const child of Object.values(v as Record<string, unknown>)) stack.push(child);
  }
  return null;
}

function describeFailure(tx: unknown): string {
  const t = tx as Record<string, unknown>;
  const status = String(t.statusName ?? t.status_name ?? "");
  if (status === "UNDETERMINED") return "Validators did not agree on every band, so no score was recorded. That is by design: try again and a new round of validators judges it.";
  const err = contractError(tx);
  if (err?.startsWith("[TRANSIENT]")) return `A code host was busy (${err.replace("[TRANSIENT] ", "")}). Nothing was recorded; try again in a minute.`;
  if (err?.startsWith("[LLM_ERROR]")) return "A validator's model answered in the wrong shape. Nothing was recorded; try again.";
  if (err) return `The contract refused: ${err.replace(/^\[\w+\] /, "")}. Nothing changed.`;
  return "The network accepted the transaction, but the contract rejected it. Nothing changed.";
}

// Studio test networks fund accounts on request (sim_fundAccount). Test GEN only.
export async function addTestGen(address: string, amount = 2n * GEN): Promise<void> {
  await reader.request({ method: "sim_fundAccount", params: [address, Number(amount)] } as never);
}

export function explain(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  const m = text.match(/\[(EXPECTED|EXTERNAL|TRANSIENT|LLM_ERROR)\][^"\\]*/);
  if (m) return m[0].replace(/^\[\w+\] /, "");
  if (/user rejected|denied/i.test(text)) return "You cancelled the signature.";
  if (/rate limit|-32029|-32429|\b429\b/i.test(text)) {
    if (/per hour/i.test(text)) return "GenLayer Studio allows 500 requests an hour from one connection, and yours has used them. Reload in a few minutes.";
    return "GenLayer Studio is limiting requests from your connection right now. If your request was already sent it will still be processed: wait a minute and reload before trying again.";
  }
  return text.length > 220 ? text.slice(0, 220) + "…" : text;
}

/** Latest commit on the default branch, so teams need not copy a SHA by hand. Read-only, public API. */
export async function latestCommit(repo: string): Promise<string> {
  const clean = repo.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
  const res = await fetch(`https://api.github.com/repos/${clean}/commits?per_page=1`);
  if (!res.ok) throw new Error(res.status === 404 ? "Repository not found, or it is private." : `GitHub answered ${res.status}.`);
  const rows = (await res.json()) as { sha: string }[];
  if (!rows.length) throw new Error("The repository has no commits.");
  return rows[0].sha;
}
