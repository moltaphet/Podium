"""Deploy Podium and open the three demo events the live site shows (about 45 minutes).

Usage:  ~/.venvs/genlayer/bin/python -u scripts/deploy_demo.py [studio-dev|studionet]

1. "Podium launch cup": three sample entries, scored by real validators, paid out. A sponsor adds a
   third of the pool and gets a third of the unpaid prize back.
2. "GenLayer builders cup": five sample entries, three scored (one checks that a file whose name
   holds a # is judged by its own bytes); the other two wait for a
   visitor to press "Ask validators to score" (judging stays open for 60 days).
3. "Open call": taking submissions for 60 days, so visitors can enter a repo.

Entries are public repositories entered by demo accounts, not by their authors; every name says
"sample". The organizer key is kept in `.env` (git-ignored) as PODIUM_DEMO_KEY. The contract
address is written to frontend/.env.local and frontend/.env.production.
Every write carries estimated fees and is checked with `is_successful`.
"""
import json
import pathlib
import sys
import time

from genlayer_py import create_account, create_client
from genlayer_py.chains import studio_devnet, studionet
from genlayer_py.transactions import is_successful

from podium_fees import generic, transfer_fees

ROOT = pathlib.Path(__file__).resolve().parent.parent
GEN = 10**18
DAY = 86400
RUBRIC = json.loads((ROOT / "fixtures" / "rubric.json").read_text())
TRANSIENT = ("Rate limit", "Internal error", "Connection", "timed out", "Max retries", "RemoteDisconnected")
NOTE = "Sample event on a GenLayer test network: entries are public repositories entered by demo accounts, not by their authors."

CUP = [  # finalized
    ("Recount (sample)", "moltaphet/Recount", "16ea96dde2eb04b1afbc54da60b38f8ed3897ea3"),
    ("Project boilerplate (sample)", "genlayerlabs/genlayer-project-boilerplate", "e685f1f12c4c357787d48390692a654baf576f03"),
    ("Hello World (sample)", "octocat/Hello-World", "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d"),
]
BUILDERS = [  # first three scored by this script, last two left for visitors
    ("Intelligent Oracle (sample)", "genlayerlabs/intelligent-oracle", "01e327c11cf0cf0677a57e00988844cb2312d7ba"),
    ("Hello World (sample)", "octocat/Hello-World", "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d"),
    ("URL path check (sample)", "moltaphet/Podium", "6d5575e2935aceadfe09cb1a9a0f096a33349d7a"),   # branch fixture/url-paths
    ("Trivia Faucet (sample)", "genlayerlabs/trivia-faucet", "6bb92a1817f1d9f48d5734b889897dd2e0509494"),
    ("Project boilerplate (sample)", "genlayerlabs/genlayer-project-boilerplate", "e685f1f12c4c357787d48390692a654baf576f03"),
]

network = sys.argv[1] if len(sys.argv) > 1 else "studio-dev"
chain = {"studio-dev": studio_devnet, "studionet": studionet}[network]


def load_or_create_key() -> str:
    env = ROOT / ".env"
    lines = env.read_text().splitlines() if env.exists() else []
    for line in lines:
        if line.startswith("PODIUM_DEMO_KEY="):
            return line.split("=", 1)[1].strip()
    key = create_account().key.hex()
    key = key if key.startswith("0x") else "0x" + key
    env.write_text("\n".join([*lines, f"PODIUM_DEMO_KEY={key}"]) + "\n")
    return key


organizer = create_account(load_or_create_key())
c = create_client(chain=chain, account=organizer)
addr = None


def retry(fn, tries=60):
    for i in range(tries):
        try:
            return fn()
        except Exception as e:
            if i == tries - 1 or not any(w in str(e) for w in TRANSIENT):
                raise
            print("  waiting 60 s:", str(e)[:100], flush=True)
            time.sleep(60)


def view(fn, *a):
    return retry(lambda: c.read_contract(address=addr, function_name=fn, args=list(a), account=organizer))


def send(who, fn, args, value=0, fees=None, landed=None, wait="decided"):
    """Write with fees; a dropped connection is resent only if `landed()` says it did not land."""
    for attempt in range(5):
        f = fees() if fees else retry(lambda: generic(c))
        try:
            tx = c.write_contract(account=who, address=addr, function_name=fn, args=args, value=value, fees=f)
            break
        except Exception as e:
            if landed is None or "Connection" not in str(e) or attempt == 4:
                raise
            print(fn, "send dropped, checking chain:", str(e)[:120], flush=True)
            time.sleep(90)
            if retry(landed):
                return True
    r = retry(lambda: c.wait_for_transaction_receipt(transaction_hash=tx, wait_until=wait, interval=10000, retries=180))
    ok = is_successful(r)
    print(fn, args[:2], tx, "OK" if ok else "FAILED", flush=True)
    return ok


def until(ts):
    """Wait for chain time to pass ts. Studio's clock tracks real time (checked to 1 s), so sleep on the
    local clock and confirm with one read: polling get_time burns Studio's 500-requests-an-hour quota."""
    time.sleep(max(0, ts - time.time()) + 5)
    while view("get_time") <= ts:
        time.sleep(30)


def event(title, description, submit_ends, judge_ends, pool, split):
    cfg = {"title": title, "description": f"{description} {NOTE}", "rubric": RUBRIC, "split": split,
           "min_score_bps": 2500, "max_files": 4, "max_file_chars": 4000,
           "submit_ends": submit_ends, "judge_ends": judge_ends}
    n = view("event_count") + 1
    assert send(organizer, "create_event", [json.dumps(cfg)], pool, landed=lambda: view("event_count") >= n), f"create {title} failed"
    return n


def enter(event_id, entries):
    ids = []
    for name, repo, commit in entries:
        team = create_account()
        retry(lambda: c.fund_account(team.address, 2 * GEN))
        assert send(team, "submit", [event_id, name, repo, commit, ""],
                    landed=lambda: view("get_submission_of", event_id, team.address.lower()) > 0), f"submit {name} failed"
        ids.append(view("get_submission_of", event_id, team.address.lower()))
    return ids


def score(sid, deadline):
    for _ in range(4):
        if view("get_time") >= deadline - 120:
            print("score", sid, "skipped: judging closes too soon", flush=True)
            return
        send(organizer, "score", [sid], landed=lambda: view("get_submission", sid)["status"] != "SUBMITTED")
        s = view("get_submission", sid)
        if s["status"] != "SUBMITTED":
            print("SCORE", sid, s["name"], s["status"], s["bands"], s["total"], flush=True)
            return
        print("score", sid, "no consensus yet, retrying", flush=True)
        time.sleep(30)


retry(lambda: c.fund_account(organizer.address, 80 * GEN))
tx = c.deploy_contract(account=organizer, code=(ROOT / "contracts/podium.py").read_text(), args=[], fees=retry(lambda: generic(c)))
addr = retry(lambda: c.wait_for_transaction_receipt(transaction_hash=tx, interval=8000))["data"]["contract_address"]
print("contract", addr, flush=True)
for name in (".env.local", ".env.production"):
    (ROOT / "frontend" / name).write_text(f"VITE_PODIUM_ADDRESS={addr}\nVITE_PODIUM_NETWORK={network}\n")

now = view("get_time")
cup_submit = now + 600
cup = event("Podium launch cup", "Build a product where GenLayer validators have to reason, not just store data.",
            cup_submit, cup_submit + 2100, 8 * GEN, [5000, 3000, 2000])
sponsor = create_account()
retry(lambda: c.fund_account(sponsor.address, 6 * GEN))
assert send(sponsor, "fund_event", [cup], 4 * GEN, landed=lambda: int(view("get_event", cup)["pool"]) == 12 * GEN), "sponsor"
cup_ids = enter(cup, CUP)
builders_submit = view("get_time") + 720
builders = event("GenLayer builders cup", "Ship an Intelligent Contract that reads the web or uses an LLM, with a client people can use.",
                 builders_submit, builders_submit + 60 * DAY, 20 * GEN, [5000, 3000, 2000])
builders_ids = enter(builders, BUILDERS)
open_call = event("Open call: build on GenLayer", "Submit any public GenLayer project. Scoring opens when submissions close.",
                  view("get_time") + 60 * DAY, view("get_time") + 74 * DAY, 5 * GEN, [6000, 4000])
print("events", cup, builders, open_call, flush=True)

until(cup_submit)
for sid in cup_ids:
    score(sid, cup_submit + 2100)
until(builders_submit)
for sid in builders_ids[:3]:
    score(sid, builders_submit + 60 * DAY)
read = {f["path"]: (f["size"], f["chars"]) for f in view("get_submission", builders_ids[2])["digest"]["files"]}
size, chars = read.get("src/app.py#v2.py", (0, 0))
print("CHECK path with # judged by its own bytes", "PASS" if size > 1000 and chars == size else "FAIL", read, flush=True)
print("BOARD cup", [(r["name"], r["total"], r["place"], r["prize"]) for r in view("leaderboard", cup)], flush=True)
print("BOARD builders", [(r["name"], r["total"]) for r in view("leaderboard", builders)], flush=True)

until(cup_submit + 2100)
balance = lambda a: int(retry(lambda: c.w3.eth.get_balance(c.w3.to_checksum_address(a))))
sponsor_before, contract_before = balance(sponsor.address), balance(addr)
plan = view("payout_plan", cup)
recips = [r["to"] for r in plan["recipients"]]
send(organizer, "finalize", [cup], fees=lambda: retry(lambda: transfer_fees(c, recips)),
     landed=lambda: view("get_event", cup)["finalized"], wait="finalized")
e = view("get_event", cup)
print("DONE finalized", e["finalized"], "winners", e["winners"], "returned", e["returned"], flush=True)
share = int(plan["leftover"]) * 4 // 12
print("CHECK sponsor got its third of the unpaid prize", "PASS" if balance(sponsor.address) - sponsor_before == share > 0 else "FAIL", share, flush=True)
print("CHECK contract paid out exactly the cup's pool", "PASS" if contract_before - balance(addr) == 12 * GEN else "FAIL", flush=True)
