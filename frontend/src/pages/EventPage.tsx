import { useCallback, useEffect, useRef, useState } from "react";
import type { BoardRow, PodiumEvent, Submission, Wallet } from "../lib/genlayer";
import { addTestGen, explain, getBalance, getEvent, getTime, latestCommit, leaderboard, listSubmissions, payoutRecipients } from "../lib/genlayer";
import { PHASE_LABEL, date, gen, phaseOf, placeName, until } from "../lib/format";
import { STAGE_TEXT, useWrite } from "../lib/useWrite";
import Connect from "../components/Connect";
import Scorecard from "../components/Scorecard";
import Stage from "../components/Stage";

const BAND_NAME = ["Low", "Mid", "High"];

export default function EventPage({ id, wallet, onWallet }: { id: number; wallet: Wallet | null; onWallet: (w: Wallet) => void }) {
  const [event, setEvent] = useState<PodiumEvent | null>(null);
  const [subs, setSubs] = useState<Submission[]>([]);
  const [board, setBoard] = useState<BoardRow[]>([]);
  const [now, setNow] = useState(0);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scoring, setScoring] = useState<number | null>(null);
  const loading = useRef(false);

  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const [e, t] = await Promise.all([getEvent(id), getTime()]);
      const [s, b] = [await listSubmissions(id), await leaderboard(id)];
      setEvent(e); setNow(t); setSubs(s); setBoard(b); setLoadError(null);
    } catch (err) {
      setLoadError(explain(err));
    } finally {
      loading.current = false;
    }
  }, [id]);

  useEffect(() => {
    load();
    // Refresh while someone is looking, for 20 minutes at most: Studio allows 500 reads an hour per IP,
    // and a forgotten tab must not use them up.
    const started = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started > 20 * 60_000) clearInterval(t);
      else if (!document.hidden) load();
    }, 60_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (wallet) getBalance(wallet.address).then(setBalance).catch(() => setBalance(null));
  }, [wallet, subs]);

  const w = useWrite(wallet, load);

  if (!event) {
    return <main className="page">{loadError ? <p className="error" role="alert">{loadError}</p> : <p className="muted">Loading the event from the contract…</p>}</main>;
  }

  const phase = phaseOf(event, now);
  const mine = wallet ? subs.find((s) => s.team.toLowerCase() === wallet.address.toLowerCase()) : undefined;
  const rankOf = new Map(board.map((r) => [r.submission_id, r]));
  const ordered = [
    ...board.map((r) => subs.find((s) => s.id === r.submission_id)!).filter(Boolean),
    ...subs.filter((s) => s.status !== "SCORED"),
  ];
  const unscored = subs.filter((s) => s.status === "SUBMITTED");
  const lowOnGen = balance !== null && balance < 3n * 10n ** 17n;

  async function score(sid: number) {
    setScoring(sid);
    await w.run("Scored. Every validator agreed on every band.", "score", [sid]);
    setScoring(null);
  }

  async function finalize() {
    const recipients = await payoutRecipients(id);
    await w.run("Paid out. The prizes are on their way.", "finalize", [id], 0n, recipients);
  }

  async function topUp() {
    if (!wallet) return;
    try { await addTestGen(wallet.address); w.setNotice("Added 2 test GEN to your account."); await load(); }
    catch (e) { w.setError(explain(e)); }
  }

  return (
    <main className="page">
      <section className="event-head">
        <div>
          <p className="eyebrow"><span className={`pill pill-${phase}`}>{PHASE_LABEL[phase]}</span></p>
          <h1>{event.title}</h1>
          {event.description && <p className="lede">{event.description}</p>}
          <dl className="facts">
            <div><dt>Prize pool</dt><dd>{gen(event.pool)}</dd></div>
            <div><dt>Split</dt><dd>{event.split.map((b, i) => `${placeName(i + 1)} ${b / 100}%`).join(" · ")}</dd></div>
            <div><dt>Submissions close</dt><dd>{date(event.submit_ends)}{phase === "submissions" && <span className="muted"> · in {until(event.submit_ends, now)}</span>}</dd></div>
            <div><dt>Judging ends</dt><dd>{date(event.judge_ends)}{phase === "judging" && <span className="muted"> · in {until(event.judge_ends, now)}</span>}</dd></div>
            {event.min_score_bps > 0 && <div><dt>To win a prize</dt><dd>at least {event.min_score_bps / 100}% of the maximum</dd></div>}
          </dl>
        </div>
        <Stage board={board} maxTotal={event.max_total} judging={scoring !== null} />
      </section>

      {event.finalized && (
        <section className="banner banner-gold">
          <h2>Paid out</h2>
          <p>
            {event.winners.length
              ? event.winners.map((wn) => `${placeName(wn.place)}: ${subs.find((s) => s.id === wn.submission_id)?.name ?? "#" + wn.submission_id} (${gen(wn.amount)})`).join(" · ")
              : "No team reached the prize threshold."}
            {event.returned > 0n && ` · ${gen(event.returned)} returned to ${event.sponsored ? "the organizer and sponsors" : "the organizer"}.`}
          </p>
        </section>
      )}

      <div className="event-grid">
        <section aria-labelledby="board-title">
          <h2 id="board-title">Scoreboard</h2>
          {ordered.length === 0 && <p className="muted">No teams yet.</p>}
          {ordered.map((s) => {
            const r = rankOf.get(s.id);
            return (
              <Scorecard key={s.id} s={s} rubric={event.rubric} maxTotal={event.max_total} rank={r?.rank}
                prize={r && r.prize > 0n ? `${placeName(r.place)} · ${gen(r.prize, 1)}` : undefined}>
                {s.status === "SUBMITTED" && phase === "judging" && (
                  <div className="card-action">
                    {wallet ? (
                      <button className="btn btn-gold" disabled={w.busy} onClick={() => score(s.id)}>
                        {scoring === s.id && w.stage ? STAGE_TEXT[w.stage] + "…" : "Ask validators to score"}
                      </button>
                    ) : <span className="muted small">Connect to trigger scoring. Anyone can.</span>}
                    {scoring === s.id && w.stage === "deciding" && (
                      <p className="small muted">Each validator is fetching this commit and scoring it against the rubric. Usually 1 to 3 minutes.</p>
                    )}
                  </div>
                )}
              </Scorecard>
            );
          })}
        </section>

        <aside className="side">
          <section className="panel" aria-labelledby="rubric-title">
            <h2 id="rubric-title">Rubric</h2>
            <p className="small muted">Frozen when the event opened. Validators pick a band per criterion; the lower one when in doubt.</p>
            {event.rubric.map((c) => (
              <div key={c.id} className="criterion">
                <h3>{c.name} <span className="muted">× {c.weight}</span></h3>
                <ol start={0}>
                  {c.levels.map((l, i) => <li key={i}><span className={`band band-${i}`}>{BAND_NAME[i]}</span> {l}</li>)}
                </ol>
              </div>
            ))}
          </section>

          <section className="panel" aria-labelledby="act-title">
            <h2 id="act-title">{phase === "submissions" ? "Submit your project" : "Take part"}</h2>
            {!wallet && phase !== "finalized" && phase !== "cancelled" && (
              <Connect onWallet={onWallet} why={phase === "submissions" ? "Connect to submit a repository." : "Connect to trigger scoring or pay out."} />
            )}
            {wallet && lowOnGen && (
              <p className="small">Low on test GEN for fees. <button className="link" onClick={topUp}>Add 2 test GEN</button></p>
            )}
            {wallet && phase === "submissions" && (
              <SubmitForm key={mine?.id ?? 0} mine={mine} busy={w.busy} stageText={w.stage ? STAGE_TEXT[w.stage] : null}
                onSubmit={(name, repo, commit, demo) => w.run(mine ? "Updated. Your latest submission counts." : "Submitted. Scoring starts after the deadline.", "submit", [id, name, repo, commit, demo])} />
            )}
            {phase === "judging" && (
              <p className="small">
                Submissions are closed. {unscored.length
                  ? `${unscored.length} team${unscored.length === 1 ? " is" : "s are"} waiting to be scored: anyone can trigger it from the scoreboard.`
                  : "Every team has been scored."} Prizes are paid after {date(event.judge_ends)}.
              </p>
            )}
            {phase === "ready" && wallet && (
              <>
                <p className="small">Judging is over. Anyone can pay out: the contract ranks the scored teams and sends the prizes.</p>
                <button className="btn btn-gold" disabled={w.busy} onClick={finalize}>{w.stage ? STAGE_TEXT[w.stage] + "…" : "Pay the podium"}</button>
              </>
            )}
            {wallet && (phase === "submissions" || phase === "judging") && (
              <FundForm busy={w.busy} onFund={(v) => w.run("Thanks. The pool grew.", "fund_event", [id], v)} />
            )}
            {w.notice && <p className="notice" role="status">{w.notice}</p>}
            {w.error && <p className="error" role="alert">{w.error}</p>}
          </section>
        </aside>
      </div>
    </main>
  );
}

function SubmitForm({ mine, busy, stageText, onSubmit }: {
  mine?: Submission; busy: boolean; stageText: string | null;
  onSubmit: (name: string, repo: string, commit: string, demo: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(mine?.name ?? "");
  const [repo, setRepo] = useState(mine?.repo ?? "");
  const [commit, setCommit] = useState(mine?.commit ?? "");
  const [demo, setDemo] = useState(mine?.demo_url ?? "");
  const [hint, setHint] = useState<string | null>(null);

  async function fill() {
    setHint(null);
    try { setCommit(await latestCommit(repo)); setHint("Filled in the latest commit on the default branch."); }
    catch (e) { setHint(explain(e)); }
  }

  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onSubmit(name, repo, commit, demo); }}>
      {mine && <p className="small notice">You already submitted. Submitting again replaces it; only the latest counts, and it moves your tie-break time.</p>}
      <label>Team name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
      <label>Public GitHub repository<input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" required /></label>
      <label>
        Commit SHA (40 characters)
        <span className="input-row">
          <input className="mono" value={commit} onChange={(e) => setCommit(e.target.value.trim())} pattern="[0-9a-fA-F]{40}" required />
          <button type="button" className="btn btn-small" onClick={fill} disabled={!repo}>Latest</button>
        </span>
      </label>
      {hint && <p className="small muted">{hint}</p>}
      <label>Demo URL (optional, shown to people, not judged)<input value={demo} onChange={(e) => setDemo(e.target.value)} placeholder="https://" /></label>
      <button className="btn btn-gold" disabled={busy}>{stageText ? stageText + "…" : mine ? "Replace submission" : "Submit"}</button>
    </form>
  );
}

function FundForm({ busy, onFund }: { busy: boolean; onFund: (v: bigint) => Promise<boolean> }) {
  const [amount, setAmount] = useState("1");
  return (
    <form className="form form-inline" onSubmit={(e) => { e.preventDefault(); const v = parseFloat(amount); if (v > 0) onFund(BigInt(Math.round(v * 1e6)) * 10n ** 12n); }}>
      <label>Sponsor the pool (GEN)<input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <button className="btn btn-small" disabled={busy}>Add</button>
      <p className="small muted">At least 1% of the pool. Whatever isn't paid as prizes comes back to you in proportion.</p>
    </form>
  );
}
