import type { Criterion, Submission } from "../lib/genlayer";
import { date, short } from "../lib/format";

const BAND_NAME = ["Low", "Mid", "High"];
const MAX_REASON_LEN = 200; // the contract stores at most this many characters per reason

/** A reason the contract cut at its limit ends mid-word: trim to the last whole word and mark it. */
function reasonText(text: string): string {
  if (text.length < MAX_REASON_LEN) return text;
  const cut = text.slice(0, text.lastIndexOf(" "));
  return cut.replace(/[\s,;:]+$/, "") + "…";
}

export default function Scorecard({ s, rubric, maxTotal, rank, prize, children }: {
  s: Submission; rubric: Criterion[]; maxTotal: number; rank?: number; prize?: string; children?: React.ReactNode;
}) {
  const repoUrl = `https://github.com/${s.repo}/tree/${s.commit}`;
  return (
    <article className={`card card-${s.status.toLowerCase()}`} id={`team-${s.id}`}>
      <header className="card-head">
        {rank !== undefined && <span className={`rank rank-${rank <= 3 ? rank : "n"}`}>{rank}</span>}
        <div className="card-title">
          <h3>{s.name}</h3>
          <p className="mono small">
            <a href={repoUrl} target="_blank" rel="noreferrer">{s.repo}@{s.commit.slice(0, 7)}</a>
            {" · "}{short(s.team)}{" · "}submitted {date(s.submitted_at)}
            {s.demo_url && <> · <a href={s.demo_url} target="_blank" rel="noreferrer">demo</a></>}
          </p>
        </div>
        {s.status === "SCORED" && (
          <div className="total">
            <strong>{s.total}</strong><span>/{maxTotal}</span>
            {prize && <em>{prize}</em>}
          </div>
        )}
        {s.status === "SUBMITTED" && <span className="pill pill-submissions">Not scored yet</span>}
        {s.status === "INVALID" && <span className="pill pill-cancelled">Not scorable</span>}
      </header>

      {s.status === "SCORED" && (
        <ul className="bands">
          {rubric.map((c) => {
            const band = s.bands[c.id] ?? 0;
            return (
              <li key={c.id}>
                <div className="band-head">
                  <span>{c.name} <span className="muted">×{c.weight}</span></span>
                  <span className={`band band-${band}`} title={c.levels[band]}>
                    {[0, 1, 2].map((b) => <i key={b} className={b <= band ? "on" : ""} />)}
                    {BAND_NAME[band]}
                  </span>
                </div>
                <p className="reason">{reasonText(s.reasons[c.id] || c.levels[band])}</p>
              </li>
            );
          })}
        </ul>
      )}
      {s.status === "INVALID" && <p className="reason">{s.invalid_reason}. The repository or the commit could not be found on GitHub or jsDelivr, so it cannot win.</p>}
      {s.status === "SCORED" && s.digest && (
        <details className="digest">
          <summary>What the validators read</summary>
          <p className="small">
            {s.digest.file_count} files in the repository. README: {s.digest.readme_path || "none"}. Largest source files, truncated:
          </p>
          <ul className="mono small">
            {s.digest.files.map((f) => <li key={f.path}>{f.path} <span className="muted">({f.size.toLocaleString()} bytes, {f.chars.toLocaleString()} chars read)</span></li>)}
          </ul>
          <p className="small muted">Digest {s.digest_hash.slice(0, 18)}… identical for every validator. Files via {Object.values(s.providers).join(", ") || "n/a"}.</p>
        </details>
      )}
      {children}
    </article>
  );
}
