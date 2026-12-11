"""Podium end to end on studio-dev with real consensus (about 15 minutes).

Deploys the contract, opens an event with a 10 GEN pool, has three teams submit real public
repositories at fixed commits, scores each one with real validators (GitHub/jsDelivr fetch +
LLM bands, exact agreement), finalizes and checks every balance to the wei.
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
POOL = 10 * GEN
TEAMS = [
    ("Recount", "moltaphet/Recount", "16ea96dde2eb04b1afbc54da60b38f8ed3897ea3"),
    ("Boilerplate", "genlayerlabs/genlayer-project-boilerplate", "e685f1f12c4c357787d48390692a654baf576f03"),
    ("Hello", "octocat/Hello-World", "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d"),
]
RUBRIC = json.loads((ROOT / "fixtures" / "rubric.json").read_text())
TRANSIENT = ("Rate limit", "Internal error", "Connection", "timed out", "Max retries", "RemoteDisconnected")

chain = {"studio-dev": studio_devnet, "studionet": studionet}[sys.argv[1] if len(sys.argv) > 1 else "studio-dev"]
organizer = create_account()
teams = [create_account() for _ in TEAMS]
c = create_client(chain=chain, account=organizer)


def retry(fn, tries=60):
    for i in range(tries):
        try:
            return fn()
        except Exception as e:
            if i == tries - 1 or not any(w in str(e) for w in TRANSIENT):
                raise
            time.sleep(60)


def view(fn, *a):
    return retry(lambda: c.read_contract(address=addr, function_name=fn, args=list(a), account=organizer))


def bal(a) -> int:
    return int(retry(lambda: c.w3.eth.get_balance(c.w3.to_checksum_address(a))))


def send(who, fn, args, value=0, fees=None, landed=None):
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
                return None
    r = retry(lambda: c.wait_for_transaction_receipt(transaction_hash=tx, wait_until="finalized", interval=10000, retries=180))
    ok = is_successful(r)
    print(fn, tx, "OK" if ok else "FAILED", flush=True)
    return r if ok else None


def until(ts):
    while view("get_time") <= ts:
        time.sleep(30)


for a in [organizer, *teams]:
    retry(lambda: c.fund_account(a.address, 5 * GEN if a is not organizer else 20 * GEN))
tx = c.deploy_contract(account=organizer, code=(ROOT / "contracts/podium.py").read_text(), args=[], fees=retry(lambda: generic(c)))
addr = retry(lambda: c.wait_for_transaction_receipt(transaction_hash=tx, interval=8000))["data"]["contract_address"]
print("contract", addr, flush=True)

now = view("get_time")
submit_ends, judge_ends = now + 240, now + 240 + 1500
cfg = {"title": "Podium e2e", "description": "Build something where GenLayer validators have to reason.",
       "rubric": RUBRIC, "split": [5000, 3000, 2000], "min_score_bps": 0, "max_files": 4, "max_file_chars": 4000,
       "submit_ends": submit_ends, "judge_ends": judge_ends}
assert send(organizer, "create_event", [json.dumps(cfg)], POOL), "create_event failed"
print("CHECK pool", "PASS" if bal(addr) == POOL else "FAIL", bal(addr), flush=True)

for acct, (name, repo, commit) in zip(teams, TEAMS):
    assert send(acct, "submit", [1, name, repo, commit, ""]), f"submit {name} failed"
until(submit_ends)

for sid in (1, 2, 3):
    for attempt in range(3):
        send(organizer, "score", [sid])
        s = view("get_submission", sid)
        if s["status"] != "SUBMITTED":
            break
        print("score", sid, "no consensus yet, retrying", flush=True)
        time.sleep(30)
    print("SCORE", sid, s["name"], s["status"], s["bands"], s["total"], s["providers"], json.dumps(s["reasons"])[:400], flush=True)

board = view("leaderboard", 1)
print("BOARD", [(r["name"], r["total"], r["place"], r["prize"]) for r in board], flush=True)
plan = view("payout_plan", 1)
until(judge_ends)
before = {r["to"].lower(): bal(r["to"]) for r in plan["recipients"]}
recips = [r["to"] for r in plan["recipients"]]
send(organizer, "finalize", [1], fees=lambda: retry(lambda: transfer_fees(c, recips)),
     landed=lambda: view("get_event", 1)["finalized"])
for _ in range(12):
    if bal(addr) == 0:
        break
    time.sleep(15)
e = view("get_event", 1)
print("CHECK finalize", "PASS" if e["finalized"] and bal(addr) == 0 else "FAIL", "contract", bal(addr), flush=True)
for r in plan["recipients"]:
    got = bal(r["to"]) - before[r["to"].lower()]
    # The organizer also pays the finalize fees, so only teams are checked to the wei.
    if r["place"]:
        print("CHECK prize place", r["place"], "PASS" if got == int(r["amount"]) else "FAIL", got, r["amount"], flush=True)
