"""Shared helpers for Podium direct-mode tests (genlayer-test 0.30.x).

Do not import `genlayer` at module level: the SDK is only on sys.path after
`direct_deploy(...)` has run.
"""

import datetime
import json
import re
from urllib.parse import quote

import pytest

CONTRACT = "contracts/podium.py"
GEN = 10**18
DAY = 86400

T0 = datetime.datetime(2026, 12, 1, tzinfo=datetime.timezone.utc)
T0_TS = int(T0.timestamp())
SUBMIT_ENDS = T0_TS + 7 * DAY
JUDGE_ENDS = SUBMIT_ENDS + 3 * DAY

REPO = "acme/zk-voting"
COMMIT = "a" * 40


def warp(vm, timestamp: str) -> None:
    """vm.warp plus gl.message.raw["datetime"], which the contract reads."""
    import sys
    vm.warp(timestamp)
    msg = sys.modules.get("genlayer.message")
    if msg is not None and isinstance(getattr(msg, "raw", None), dict):
        msg.raw["datetime"] = timestamp


def iso(ts: int) -> str:
    return datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


RUBRIC = [
    {"id": "genlayer", "name": "Uses GenLayer", "weight": 3, "levels": [
        "No Intelligent Contract.", "A contract exists but GenLayer is incidental.",
        "GenLayer consensus is central to the product."]},
    {"id": "complete", "name": "Completeness", "weight": 2, "levels": [
        "A sketch or broken code.", "Works for the main path.", "Complete, tested and documented."]},
    {"id": "docs", "name": "Documentation", "weight": 1, "levels": [
        "No README.", "A README explains what it does.", "A README explains why, how and how to run it."]},
]


def event_config(**overrides) -> dict:
    cfg = {
        "title": "GenLayer Winter Hack",
        "description": "Build something that needs validators to reason.",
        "rubric": RUBRIC,
        "split": [5000, 3000, 2000],
        "min_score_bps": 0,
        "max_files": 3,
        "max_file_chars": 2000,
        "submit_ends": SUBMIT_ENDS,
        "judge_ends": JUDGE_ENDS,
    }
    cfg.update(overrides)
    return cfg


def repo_files(repo: str = REPO) -> dict:
    return {
        "README.md": f"# {repo}\nPrivate voting with GenLayer validators.",
        "contracts/voting.py": "import genlayer as gl\n" + "# logic\n" * 50,
        "frontend/src/App.tsx": "export default function App() { return null }\n" * 20,
        "scripts/deploy.py": "print('deploy')\n",
        "node_modules/react/index.js": "x" * 900,
        "docs/notes.md": "notes",
    }


def mock_repo(vm, repo: str = REPO, commit: str = COMMIT, files: dict | None = None,
              tree_status: int = 200, github_status: int = 200, file_status: int = 200) -> dict:
    """Mock jsDelivr (tree + CDN) and GitHub (tree + raw) for one repo at one commit."""
    files = repo_files(repo) if files is None else files
    flat = {"type": "gh", "name": repo, "version": commit,
            "files": [{"name": "/" + p, "hash": "x", "size": len(t.encode())} for p, t in files.items()]}
    vm.mock_web(rf".*data\.jsdelivr\.com/v1/packages/gh/{repo}@{commit}.*",
                {"status": tree_status, "body": json.dumps(flat) if tree_status == 200 else "{}"})
    gh = {"sha": commit, "truncated": False,
          "tree": [{"path": p, "type": "blob", "size": len(t.encode())} for p, t in files.items()]}
    vm.mock_web(rf".*api\.github\.com/repos/{repo}/git/trees/{commit}.*",
                {"status": github_status, "body": json.dumps(gh) if github_status == 200 else "{}"})
    for p, t in files.items():
        esc = re.escape(quote(p, safe="/"))  # providers are asked for the encoded path
        vm.mock_web(rf".*cdn\.jsdelivr\.net/gh/{repo}@{commit}/{esc}$", {"status": file_status, "body": t})
        vm.mock_web(rf".*raw\.githubusercontent\.com/{repo}/{commit}/{esc}$", {"status": file_status, "body": t})
    return files


# genlayer-test 0.30 json.loads every string mock; the v0.4 SDK expects the raw
# model text, so wrap once more.
def llm_json(obj) -> str:
    return json.dumps(json.dumps(obj))


def mock_bands(vm, bands: dict, reasons: dict | None = None, pattern: str = r".*impartial hackathon judge.*") -> None:
    reasons = reasons or {}
    vm.mock_llm(pattern, llm_json({"scores": {k: {"band": v, "reason": reasons.get(k, "test")} for k, v in bands.items()}}))


@pytest.fixture
def setup(direct_vm, direct_deploy, direct_owner):
    """Deploy at T0 and create an event funded with 100 GEN by direct_owner."""
    direct_vm.warp(iso(T0_TS))
    contract = direct_deploy(CONTRACT)
    warp(direct_vm, iso(T0_TS))
    direct_vm.sender = direct_owner
    direct_vm.value = 100 * GEN
    event_id = contract.create_event(json.dumps(event_config()))
    direct_vm.value = 0
    return contract, event_id


def submit(vm, contract, sender, event_id: int, name: str = "Team", repo: str = REPO, commit: str = COMMIT,
           demo: str = "") -> int:
    vm.sender = sender
    return contract.submit(event_id, name, repo, commit, demo)


def score(vm, contract, sid: int, bands: dict, repo: str = REPO, commit: str = COMMIT, files: dict | None = None) -> None:
    vm.clear_mocks()
    mock_repo(vm, repo, commit, files)
    mock_bands(vm, bands)
    contract.score(sid)
