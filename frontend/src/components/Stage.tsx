import type { BoardRow } from "../lib/genlayer";
import { gen, pct } from "../lib/format";

// A podium in CSS 3D. Block heights follow the live scores; empty places stay as plinths.
const ORDER = [2, 1, 3]; // left to right: 2nd, 1st, 3rd

export default function Stage({ board, maxTotal, judging = false }: { board: BoardRow[]; maxTotal: number; judging?: boolean }) {
  // Only teams that hold a prize place stand on the podium: a team under the event's minimum score
  // ranks on the scoreboard but wins nothing, so it must not look like a medallist.
  const byPlace = new Map(board.filter((r) => r.place >= 1 && r.place <= 3).map((r) => [r.place, r]));
  return (
    <div className={`stage${judging ? " stage-judging" : ""}`} aria-label="Podium: the current top three">
      <div className="stage-floor" aria-hidden="true" />
      <div className="stage-row">
        {ORDER.map((place) => {
          const row = byPlace.get(place);
          const share = row ? pct(row.total, maxTotal) : 0;
          // Empty plinths keep podium proportions; filled blocks grow with the score.
          const height = row ? 46 + [0, 120, 84, 60][place] * (0.55 + share / 220) : [0, 150, 112, 82][place];
          return (
            <div key={place} className={`block block-${place}${row ? "" : " block-empty"}`} style={{ ["--h" as string]: `${height}px` }}>
              <div className="block-label">
                {row ? (
                  <>
                    <strong>{row.name}</strong>
                    <span>{row.total}/{maxTotal}{row.prize > 0n ? ` · ${gen(row.prize, 1)}` : ""}</span>
                  </>
                ) : (
                  <span className="muted">open</span>
                )}
              </div>
              <div className="block-body">
                <div className="block-top" />
                <div className="block-front"><span>{place}</span></div>
                <div className="block-side" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
