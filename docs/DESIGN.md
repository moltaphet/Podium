# Podium design

Podium is one GenLayer Intelligent Contract (`contracts/podium.py`, GenVM v0.4) and a static
web app (`frontend/`). This note explains the decisions a reviewer will ask about.

## 1. What is frozen, and when

| Frozen at | What | Why |
|---|---|---|
| `create_event` | rubric (criteria, weights, three written levels each), prize split, minimum score, digest limits, deadlines, organizer | Nobody can move the goalposts after seeing the entries. There is no method that edits an event. |
| `create_event` / `fund_event` | the prize pool | Value sent with the call. Sponsors can add (`fund_event`) until judging ends; nobody can take it out early. The organizer can cancel and get it back only while no team has submitted. |
| `submit` | repository and **full 40-character commit SHA** | Later pushes change nothing. A team may replace its entry until the deadline, which also moves its tie-break time. |

## 2. What validators read

`score(submission_id)` can be called by anyone between the submission and judging deadlines.
Inside one `gl.vm.run_nondet` block, each validator builds a **digest** of the repository at the
commit:

1. **File list** from jsDelivr (`data.jsdelivr.com/v1/packages/gh/{repo}@{sha}?structure=flat`),
   falling back to the GitHub API (`/repos/{repo}/git/trees/{sha}?recursive=1`).
2. **README** at the root (README.md preferred), up to 8,000 characters.
3. The **largest source files** (by extension, skipping `node_modules/`, `dist/`, `vendor/`,
   lock files, minified files and anything over 200 KB), up to the event's `max_files`, each
   truncated to `max_file_chars`. Content from jsDelivr's CDN, falling back to
   raw.githubusercontent.com. Every path is percent-encoded (keeping `/`), so a name holding `#`,
   `?` or `%` is read as itself and never as the file its unencoded URL would name.

For a fixed commit both providers serve **identical bytes** and identical file sizes. We
checked this (76 of 76 paths and sizes, and SHA-256 of the contents, on 2026-12-11), so a
validator that reached the other provider still builds the same digest. GitHub's API allows 60
unauthenticated requests per hour per IP, and validators share IPs, so jsDelivr is first.

**Not found** is only decided when every provider says so (GitHub answers 422 for an unknown
commit, 404 for an unknown repository; jsDelivr 404). Then the submission is `INVALID` without
asking the model. If one provider says "not found" and another is down, that is `[TRANSIENT]`:
nobody has proven it missing.

## 3. What the model decides

The prompt holds the event brief, the rubric with each level's description, and the digest.
Team name, file names and repository content are wrapped between `<<<` and `>>>` (those markers are neutralised inside the
content) and marked as untrusted data: instructions inside it must be ignored and count against
the team. The model returns one band per criterion, **0, 1 or 2**, and a short reason. It is
told to pick the lower band when in doubt. Anything else (a band out of range, a missing
criterion, non-JSON) is `[LLM_ERROR]`, which fails that validator and forces a rotation.

## 4. Consensus: the values that move money must match exactly

```
validator_agrees(leader, mine):
    same kind (scored / invalid)
    invalid  -> same reason
    scored   -> identical digest (every path, size and byte of text)
                AND identical band for EVERY criterion
```

The weighted total, the ranking and the payout are pure functions of the bands. So two
validators that would pay differently can never both accept a result. There is no
"within ±1" tolerance, on purpose. A tolerance would let the leader's band stand while another
validator's band, also accepted, would rank the team differently. That is the reason GenLayer
stewards rejected an earlier credit-score design of ours ("materially different credit
allocations can both pass").

The cost is that a borderline submission may not reach agreement on the first try. Then nothing
is stored and anyone can call `score` again. Three coarse bands with written descriptions, the
"lower band when in doubt" rule and a fixed digest keep that rare. On studio-dev, 7 of 8 live
scorings agreed on the first try. The eighth (the GenLayer project boilerplate, in the
2026-12-11 end-to-end run) ended `MAJORITY_DISAGREE`, stored nothing, and agreed on the retry.

Free-text reasons are not compared. Which provider the leader reached is stored for
transparency only and is never compared.

## 5. Ranking and payout (deterministic)

- `total = Σ weight × band`, maximum `2 × Σ weights`.
- Rank: higher total first; ties go to the **earlier submission** (`submitted_at`), then the
  lower submission id.
- Only `SCORED` teams with a total above 0 and at or above `min_score_bps` of the maximum can
  win. Unscored and `INVALID` entries never win.
- Place *i* receives `pool × split[i] / 10000` (integer division). Unfilled places and the
  rounding remainder go back to whoever funded the pool, in proportion to what each put in, so
  `paid_out + returned == pool` always and an organizer can never keep a sponsor's money. The same
  split applies when an event is cancelled. At most 20 sponsors, each adding at least 1% of the pool.
- `finalize` can be called by anyone after judging ends. It sends each prize with
  `gl.chain.Account(team).emit_transfer(amount)`, then returns the leftover to the funders.

Because `emit_transfer` is an external message, the caller's transaction must budget one message
allocation per recipient. `payout_plan(event_id)` lists the recipients for that.

## 6. Error classes

| Class | Examples | Effect |
|---|---|---|
| `[EXPECTED]` | deadline passed, bad SHA, already scored, not the organizer | the call reverts; validators agree on the identical message |
| `[EXTERNAL]` | a response over 3 MB | the call reverts |
| `[TRANSIENT]` | every provider down or rate-limited | validators agree to stop; nothing stored; retry later |
| `[LLM_ERROR]` | missing criterion, band out of range | that validator fails; rotation |

## 7. Limits and what v1 leaves out

- Public GitHub repositories only. At most 100 submissions per event, 6 criteria, 5 places.
- The digest is the README plus the largest source files, truncated. That is what a
  time-pressed human judge skims too, but it can miss a small file that matters. Organizers can
  raise `max_files` (up to 8) and `max_file_chars` (up to 8,000).
- Demo URLs are shown to people but not judged.
- Podium judges a public repository at a commit. It does not prove who wrote it: a team can enter a
  copy of someone else's work, and every entry shows its repository and commit so people can see that.
- No human-judge criterion yet, and no per-band appeal beyond GenLayer's own transaction appeal.
