<h1 align="center">Podium</h1>

<p align="center"><strong>Hackathon judging that nobody can quietly rig.</strong><br>
Organizers lock the prize pool and a written rubric. Teams submit a GitHub repo at a fixed commit. GenLayer validators read every submission the same way and must agree on every score before it counts. Then the contract ranks the teams and pays the podium.</p>

<p align="center"><a href="https://podium-genlayer.vercel.app/"><strong>Live demo</strong></a> · <a href="docs/DESIGN.md">Design</a> · <a href="contracts/podium.py">Contract</a></p>

---

## The problem

Hackathon judging is where trust breaks down at web3 events:

- Judges have a few hours for dozens of repos, so most get a 90-second skim.
- Rubrics are published and then ignored. Winners turn out to be a sponsor's friends, or whoever had the slickest video.
- Payouts arrive weeks late, partly, or never.
- Teams that lose get no feedback, so they can't tell whether they lost on merit.

## What Podium does

1. **The organizer locks the rules.** One transaction deposits the prize pool and freezes the rubric (up to 6 criteria, each with a weight and three written levels), the prize split, an optional minimum score and the deadlines. There is no method that edits an event. Sponsors can add to the pool, and nobody can take it out early.
2. **Teams freeze their code.** A team submits a public GitHub repository and a full 40-character commit SHA. Pushing later changes nothing. A team can replace its entry until the deadline.
3. **Validators judge, and must agree exactly.** After submissions close, anyone can call `score`. Each validator:
   - fetches the same commit (file list from jsDelivr, or GitHub);
   - reads the README and the largest source files, truncated to the event's limits;
   - asks an LLM to pick **one of three bands per criterion**, using the rubric's own descriptions of each level.

   The score is stored only if **every validator built the identical digest and chose the identical band for every criterion**.
4. **The contract pays.** After judging ends, anyone can call `finalize`. The contract computes weighted totals, ranks the teams (ties go to the earlier submission), pays each place its share, and returns the rest to the organizer. Every team can see its bands, a reason for each, and exactly which files the validators read.

## Why exact agreement, not "close enough"

The obvious design lets validators accept a band within ±1 of the leader's. We didn't, because then two validators who would pay different teams could both accept the same result. Here the bands are the only thing the LLM decides. Totals, ranking and payouts are pure functions of the bands. So if the stored result passed consensus, every validator would have paid exactly the same amounts.

What keeps exact agreement reachable:

- three coarse bands, each with a written description;
- a "pick the lower band when in doubt" rule;
- a byte-identical, bounded digest.

If validators still disagree, nothing is stored and anyone can try again. See [docs/DESIGN.md](docs/DESIGN.md).

## Verified on GenLayer Studio

`scripts/e2e_studio.py` on studio-dev, 2026-12-11, contract `0x650bAee30F473A7481E3fC4dbA9039f8BC3493df`. This run used real validators, real fetches and real LLMs:

| Team (repo @ commit) | Bands (GenLayer / complete / docs) | Total | Result |
|---|---|---|---|
| moltaphet/Recount @ 16ea96d | 2 / 2 / 2 | 12/12 | 1st, **5 GEN** received |
| genlayerlabs/genlayer-project-boilerplate @ e685f1f | 2 / 2 / 2 | 12/12 | 2nd on the tie-break (submitted later), **3 GEN** received |
| octocat/Hello-World @ 7fd1a60 | 0 / 0 / 0 | 0/12 | no prize: a total of 0 never wins |

- Pool 10 GEN, split 50/30/20. The unfilled third place (2 GEN) went back to the organizer, and the contract ended at exactly 0. Both prizes were checked to the wei.
- Both files and tree came from jsDelivr, the first provider.
- The boilerplate's first `score` call ended `MAJORITY_DISAGREE`: validators did not all pick the same band, so nothing was stored. The second call agreed. This is the exact-agreement rule doing its job; it never stores a disputed band.

## Run it

```bash
# contract tests (GenVM direct mode, about 10 s)
python -m venv ~/.venvs/genlayer && ~/.venvs/genlayer/bin/pip install -r requirements.txt
GENVM_VERSION=v0.6.0-rc14 ~/.venvs/genlayer/bin/python -m pytest tests/direct -q

# end to end on studio-dev with real validators (about 30 minutes)
cd scripts && ~/.venvs/genlayer/bin/python -u e2e_studio.py studio-dev

# deploy your own copy with the three demo events
~/.venvs/genlayer/bin/python -u scripts/deploy_demo.py studio-dev

# frontend
cd frontend && npm install && npm run dev
```

The frontend reads `VITE_PODIUM_ADDRESS` and `VITE_PODIUM_NETWORK` (`studio-dev` or `studionet`) from `frontend/.env.local`; `deploy_demo.py` writes them for you. Visitors can use a temporary in-browser account with test GEN from Studio's faucet, or MetaMask.

## Layout

| Path | What |
|---|---|
| `contracts/podium.py` | The Intelligent Contract (GenVM v0.4) |
| `tests/direct/` | 43 direct-mode tests: config validation, deadlines, digest rules, provider fallback, every error class, validator replay, ranking, ties, rounding, payouts |
| `scripts/e2e_studio.py` | Live end to end with real consensus and wei-exact balance checks |
| `scripts/deploy_demo.py` | Deploys the contract and the demo events the live site shows |
| `fixtures/rubric.json` | The demo rubric |
| `frontend/` | Vite + React 19 + genlayer-js 2.0 |
| `docs/DESIGN.md` | Consensus, providers, digest, error classes, limits |

## Limits

- Public GitHub repositories only. At most 100 submissions per event, 6 criteria, 5 paid places.
- Validators read the README and the largest source files, truncated. Like a time-pressed human judge, they can miss a small file that matters.
- Demo URLs are shown to visitors but not judged. There is no human-judge criterion yet.
- It runs on GenLayer Studio test networks, with test GEN only.

Built with GenLayer · GenVM v0.4 · genlayer-js 2.0 · genlayer-py 0.19 · Studio v0.123
