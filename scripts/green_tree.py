#!/usr/bin/env python3
"""Finds the green pull request run that already tested exactly the files now on main.

A branch that contained main when it was merged puts the same files on main that its pull request
run has just tested. Running everything again takes the same runner time and cannot find anything
new, so the jobs of a main run are skipped when this script names such a run.

    green_tree.py [--unused JOB ...] [--unless-changed FILE ...]

writes `run=<address of that run, or nothing>` to GITHUB_OUTPUT. The output stays empty, and the
main run does everything itself, whenever anything is unclear: no such run, a job that was skipped
or not green (except --unused), a run older than a day, or an error from GitHub. --unless-changed
names files whose change always gets a full run on main, because only main stores the caches built
from them.
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import subprocess
import sys
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

MAX_AGE = timedelta(hours=24)
Get = Callable[[str], Any]


def github(path: str) -> Any:
    connection = http.client.HTTPSConnection("api.github.com", timeout=20)
    headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}",
        "User-Agent": "green-tree",
    }
    connection.request("GET", path, headers=headers)
    response = connection.getresponse()
    body = response.read()
    if response.status != 200:
        raise OSError(f"GitHub answered {response.status} to {path.partition('?')[0]}")
    return json.loads(body)


def all_green(answer: Any, unused: set[str]) -> bool:
    jobs = [job for job in answer["jobs"] if job["name"] not in unused]
    complete = len(answer["jobs"]) == answer["total_count"]
    return complete and bool(jobs) and all(job["conclusion"] == "success" for job in jobs)


def find(
    get: Get,
    repository: str,
    workflow: str,
    before: str,
    tree: str,
    now: datetime,
    unused: set[str],
    unless_changed: set[str],
) -> str:
    """The address of the run that tested `tree`, or an empty string."""

    base = f"/repos/{repository}"
    runs = get(
        f"{base}/actions/workflows/{workflow}/runs?event=pull_request&status=success&per_page=50"
    )
    for run in runs["workflow_runs"]:
        if run["head_commit"]["tree_id"] != tree:
            continue
        if run["head_repository"]["full_name"] != repository:
            continue
        if now - datetime.fromisoformat(run["updated_at"]) > MAX_AGE:
            continue
        # A pull request run tests the merge with main. That is the branch itself only if the
        # branch already contained the main this push replaced.
        change = get(f"{base}/compare/{before}...{run['head_sha']}")
        if change["status"] != "ahead":
            continue
        # GitHub lists at most 300 files.
        files = {file["filename"] for file in change["files"]}
        if len(files) >= 300 or files & unless_changed:
            continue
        if all_green(get(f"{base}/actions/runs/{run['id']}/jobs?per_page=100"), unused):
            return str(run["html_url"])
    return ""


def main(arguments: list[str]) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--unused", nargs="*", default=[])
    parser.add_argument("--unless-changed", nargs="*", default=[])
    options = parser.parse_args(arguments)
    environment = os.environ
    run = ""
    try:
        event = json.loads(Path(environment["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        tree = subprocess.run(
            ["git", "rev-parse", "HEAD^{tree}"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
        run = find(
            github,
            environment["GITHUB_REPOSITORY"],
            # owner/repository/.github/workflows/ci.yml@refs/heads/main
            environment["GITHUB_WORKFLOW_REF"].partition("@")[0].rpartition("/")[2],
            event["before"],
            tree,
            datetime.now(UTC),
            {environment["GITHUB_JOB"], *options.unused},
            set(options.unless_changed),
        )
    except (OSError, KeyError, TypeError, ValueError, subprocess.CalledProcessError) as error:
        print(f"Full run, the earlier runs could not be read: {error!r}")
    note = f"These files were already tested by {run}" if run else "Full run."
    print(note)
    with Path(environment["GITHUB_STEP_SUMMARY"]).open("a", encoding="utf-8") as summary:
        summary.write(note + "\n")
    with Path(environment["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as output:
        output.write(f"run={run}\n")


if __name__ == "__main__":
    main(sys.argv[1:])
