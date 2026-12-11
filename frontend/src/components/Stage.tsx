import type { BoardRow } from "../lib/genlayer";
import { gen, pct } from "../lib/format";

// A podium in CSS 3D. Block heights follow the live scores; empty places stay as plinths.
const ORDER = [2, 1, 3]; // left to right: 2nd, 1st, 3rd

export default function Stage({ board, maxTotal, judging = false }: { board: BoardRow[]; maxTotal: number; judging?: boolean }) {
  const byPlace = new Map(board.slice(0, 3).map((r, i) => [i + 1, r]));
  return (
    <div className={`stage${judging ? " stage-judging" : ""}`} aria-label="Podium: the current top three">
      <div className="stage-floor" aria-hidden="true" />
      <div className="stage-row">
        {ORDER.map((place) => {
          const row = byPlace.get(place);
          const share = row ? pct(row.total, maxTotal) : 0;
          const height = 46 + [0, 120, 84, 60][place] * (row ? 0.55 + share / 220 : 0.45);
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
