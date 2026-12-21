import { useEffect, useState } from "react";
import type { BoardRow, EventSummary, PodiumEvent } from "../lib/genlayer";
import { explain, getEvent, getTime, leaderboard, listEvents } from "../lib/genlayer";
import { PHASE_LABEL, gen, phaseOf, until } from "../lib/format";
import { href } from "../lib/route";
import Stage from "../components/Stage";

export default function Home() {
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [featured, setFeatured] = useState<PodiumEvent | null>(null);
  const [board, setBoard] = useState<BoardRow[]>([]);
  const [now, setNow] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [list, t] = await Promise.all([listEvents(), getTime()]);
        if (!live) return;
        setEvents(list);
        setNow(t);
        // Feature the newest event with a full podium (three scored teams), else the newest with any
        // score. Reads are sequential and stop early: Studio limits requests per IP.
        let pick: { id: number; rows: BoardRow[] } | null = null;
        for (const e of list.slice(0, 6)) {
          const rows = await leaderboard(e.id);
          if (rows.length >= 3) { pick = { id: e.id, rows }; break; }
          if (rows.length && !pick) pick = { id: e.id, rows };
        }
        if (pick && live) {
          setBoard(pick.rows);
          setFeatured(await getEvent(pick.id));
        }
      } catch (e) {
        if (live) setError(explain(e));
      }
    })();
    return () => { live = false; };
  }, []);

  return (
    <main>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Hackathon judging on GenLayer</p>
          <h1>Judged by the rubric.<br /><em>Not by who you know.</em></h1>
          <p className="lede">
            Organizers lock the prize pool and a written rubric. Teams submit a GitHub repo at a fixed commit.
            GenLayer validators read every submission the same way and must agree on every score before it counts.
            Then the contract ranks the teams and pays the podium.
          </p>
          <div className="row">
            <a className="btn btn-gold" href={featured ? href.event(featured.id) : "#events"}>See the scores</a>
            <a className="btn" href={href.open}>Run your hackathon</a>
          </div>
        </div>
        <div className="hero-stage">
          <Stage board={board} maxTotal={featured?.max_total ?? 12} />
          {featured && <p className="stage-caption"><a href={href.event(featured.id)}>{featured.title}</a> · live from the contract</p>}
        </div>
      </section>

      <section className="how" aria-label="How it works">
        <ol>
          <li><strong>Lock the rules.</strong> Pool, rubric with three written levels per criterion, prize split and deadlines are frozen on-chain.</li>
          <li><strong>Freeze the code.</strong> Each team submits a repository and a full commit SHA. Later pushes change nothing.</li>
          <li><strong>Agree on every band.</strong> Each validator fetches the same files at that commit and scores them. A band counts only if every validator chose it.</li>
          <li><strong>Pay automatically.</strong> Weighted totals, rank, tie-break by earliest submission, prizes sent. Every team sees its scores and the reasons.</li>
        </ol>
      </section>

      <section id="events" className="events">
        <h2>Events</h2>
        {error && <p className="error" role="alert">{error}</p>}
        {!events && !error && <p className="muted">Loading events from the contract…</p>}
        {events && events.length === 0 && <p className="muted">No events yet. <a href={href.open}>Open the first one.</a></p>}
        <ul className="event-list">
          {events?.map((e) => {
            const phase = phaseOf(e, now);
            return (
              <li key={e.id}>
                <a href={href.event(e.id)} className="event-row">
                  <span className="event-title">{e.title}</span>
                  <span className={`pill pill-${phase}`}>{PHASE_LABEL[phase]}</span>
                  <span className="event-meta">
                    {gen(e.pool)} pool · {e.submission_count} team{e.submission_count === 1 ? "" : "s"}
                    {phase === "submissions" && ` · closes in ${until(e.submit_ends, now)}`}
                    {phase === "judging" && ` · judging for ${until(e.judge_ends, now)}`}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
