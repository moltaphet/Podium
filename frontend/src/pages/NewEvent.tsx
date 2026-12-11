import { useEffect, useState } from "react";
import type { Criterion, Wallet } from "../lib/genlayer";
import { GEN, addTestGen, explain, getBalance, getTime, listEvents } from "../lib/genlayer";
import { href } from "../lib/route";
import { STAGE_TEXT, useWrite } from "../lib/useWrite";
import Connect from "../components/Connect";

const TEMPLATE: Criterion[] = [
  { id: "genlayer", name: "Uses GenLayer", weight: 3, levels: [
    "No GenLayer Intelligent Contract in the code.",
    "Has a GenLayer contract, but the product would work the same without validators reasoning.",
    "A GenLayer contract is central: validators fetch web data or use an LLM and must agree, and the product depends on that."] },
  { id: "complete", name: "Working product", weight: 2, levels: [
    "Placeholder, template or sample code with no real product of its own.",
    "A real product with its main path implemented, but thin.",
    "A complete product: contract, client and tests for the main flows."] },
  { id: "docs", name: "Documentation", weight: 1, levels: [
    "No README, or a README of a few lines.",
    "A README that explains what it is and how to run it.",
    "A README that explains the problem, how it works, how to run it and its limits."] },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "criterion";

export default function NewEvent({ wallet, onWallet }: { wallet: Wallet | null; onWallet: (w: Wallet) => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [rubric, setRubric] = useState<Criterion[]>(TEMPLATE);
  const [split, setSplit] = useState("50, 30, 20");
  const [minScore, setMinScore] = useState("0");
  const [pool, setPool] = useState("5");
  const [submitDays, setSubmitDays] = useState("7");
  const [judgeDays, setJudgeDays] = useState("3");
  const [balance, setBalance] = useState<bigint | null>(null);
  const [created, setCreated] = useState<number | null>(null);
  const w = useWrite(wallet, async () => { if (wallet) setBalance(await getBalance(wallet.address)); });

  useEffect(() => { if (wallet) getBalance(wallet.address).then(setBalance).catch(() => setBalance(null)); }, [wallet]);

  function edit(i: number, patch: Partial<Criterion>) {
    setRubric((r) => r.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    w.setError(null);
    const shares = split.split(",").map((x) => Math.round(parseFloat(x) * 100)).filter((x) => x > 0);
    const now = await getTime(); // chain time, not this computer's clock
    const submitEnds = now + Math.round(parseFloat(submitDays) * 86400);
    const cfg = {
      title, description,
      rubric: rubric.map((c) => ({ ...c, id: slug(c.id || c.name) })),
      split: shares, min_score_bps: Math.round(parseFloat(minScore) * 100), max_files: 6, max_file_chars: 6000,
      submit_ends: submitEnds, judge_ends: submitEnds + Math.round(parseFloat(judgeDays) * 86400),
    };
    const value = BigInt(Math.round(parseFloat(pool) * 1e6)) * 10n ** 12n;
    const ok = await w.run("Event opened.", "create_event", [JSON.stringify(cfg)], value);
    if (ok) {
      try { setCreated((await listEvents(0, 1))[0]?.id ?? null); } catch (err) { w.setError(explain(err)); }
    }
  }

  if (created) {
    return (
      <main className="page narrow">
        <h1>Your event is open</h1>
        <p className="lede">The rubric, split and pool are now frozen on-chain. Share the event page with the teams.</p>
        <a className="btn btn-gold" href={href.event(created)}>Go to the event</a>
      </main>
    );
  }

  return (
    <main className="page narrow">
      <p className="eyebrow">For organizers</p>
      <h1>Run your hackathon on Podium</h1>
      <p className="lede">Everything below is frozen once the event opens: nobody, including you, can change the rubric or take the pool back after teams submit.</p>

      {!wallet ? <Connect onWallet={onWallet} why="Connect the account that funds the prize pool." /> : (
        <form className="form big" onSubmit={create}>
          <label>Event title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required /></label>
          <label>Theme or brief (validators read it)<textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={3} /></label>

          <fieldset>
            <legend>Rubric: up to 6 criteria, each with a weight and three written levels</legend>
            {rubric.map((c, i) => (
              <div key={i} className="crit-edit">
                <div className="input-row">
                  <input aria-label="Criterion name" value={c.name} onChange={(e) => edit(i, { name: e.target.value, id: slug(e.target.value) })} maxLength={60} required />
                  <label className="weight">weight<input type="number" min={1} max={10} value={c.weight} onChange={(e) => edit(i, { weight: Number(e.target.value) })} /></label>
                  <button type="button" className="btn btn-small" onClick={() => setRubric((r) => r.filter((_, j) => j !== i))} disabled={rubric.length === 1}>Remove</button>
                </div>
                {c.levels.map((l, b) => (
                  <label key={b} className="level">
                    <span>{["Low (0)", "Mid (1)", "High (2)"][b]}</span>
                    <input value={l} onChange={(e) => edit(i, { levels: c.levels.map((x, k) => (k === b ? e.target.value : x)) })} maxLength={300} required />
                  </label>
                ))}
              </div>
            ))}
            {rubric.length < 6 && (
              <button type="button" className="btn btn-small" onClick={() => setRubric((r) => [...r, { id: `criterion-${r.length + 1}`, name: "", weight: 1, levels: ["", "", ""] }])}>Add a criterion</button>
            )}
          </fieldset>

          <div className="grid2">
            <label>Prize split, % per place<input value={split} onChange={(e) => setSplit(e.target.value)} placeholder="50, 30, 20" /></label>
            <label>Minimum score to win, %<input type="number" min={0} max={100} value={minScore} onChange={(e) => setMinScore(e.target.value)} /></label>
            <label>Submissions open for (days)<input type="number" min={0.01} step="any" value={submitDays} onChange={(e) => setSubmitDays(e.target.value)} /></label>
            <label>Judging lasts (days)<input type="number" min={0.01} step="any" value={judgeDays} onChange={(e) => setJudgeDays(e.target.value)} /></label>
            <label>Prize pool (GEN)<input type="number" min={0.01} step="any" value={pool} onChange={(e) => setPool(e.target.value)} required /></label>
          </div>
          <p className="small muted">
            Balance: {balance === null ? "…" : `${(Number(balance / 10n ** 14n) / 1e4).toLocaleString()} GEN`}.{" "}
            {balance !== null && balance < GEN * 6n && <button type="button" className="link" onClick={async () => { await addTestGen(wallet.address, 10n * GEN); setBalance(await getBalance(wallet.address)); }}>Add 10 test GEN</button>}
          </p>
          <button className="btn btn-gold" disabled={w.busy}>{w.stage ? STAGE_TEXT[w.stage] + "…" : "Lock the pool and open the event"}</button>
          {w.error && <p className="error" role="alert">{w.error}</p>}
        </form>
      )}
    </main>
  );
}
