"""When a main run may rely on the pull request run of the same files (scripts/green_tree.py)."""
import copy
import importlib.util
import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().with_name("green_tree.py")
spec = importlib.util.spec_from_file_location("green_tree_script", SCRIPT)
green_tree = importlib.util.module_from_spec(spec)
spec.loader.exec_module(green_tree)

NOW = datetime(2027, 1, 2, 12, 0, tzinfo=timezone.utc)
URL = "https://github.com/o/r/actions/runs/7"
ANSWERS = {
    "runs": {"workflow_runs": [{
        "id": 7, "html_url": URL, "head_sha": "head", "head_commit": {"tree_id": "tree"},
        "head_repository": {"full_name": "o/r"}, "updated_at": "2027-01-02T11:00:00Z",
    }]},
    "compare": {"status": "ahead", "files": [{"filename": "README.md"}]},
    "jobs": {"total_count": 3, "jobs": [
        {"name": "test", "conclusion": "success"},
        {"name": "container", "conclusion": "success"},
        {"name": "reuse", "conclusion": "skipped"},
    ]},
}


def answer(answers, path):
    if path.startswith("/repos/o/r/actions/workflows/ci.yml/runs?event=pull_request&status=success"):
        return answers["runs"]
    if path == "/repos/o/r/compare/before...head":
        return answers["compare"]
    if path == "/repos/o/r/actions/runs/7/jobs?per_page=100":
        return answers["jobs"]
    raise AssertionError(path)


def find(answers):
    return green_tree.find(lambda path: answer(answers, path), "o/r", "ci.yml", "before", "tree", NOW,
                           {"reuse"}, {"Cargo.lock"})


class GreenTree(unittest.TestCase):
    def test_the_green_run_of_the_same_files_is_found(self):
        self.assertEqual(find(ANSWERS), URL)

    def test_anything_else_gets_a_full_run(self):
        for path, value in [
            (("runs", "workflow_runs"), []),
            (("runs", "workflow_runs", 0, "head_commit", "tree_id"), "other files"),
            (("runs", "workflow_runs", 0, "head_repository", "full_name"), "fork/r"),
            (("runs", "workflow_runs", 0, "updated_at"), "2027-01-01T11:59:00Z"),
            # The branch did not contain main: its run tested a merge, not these files.
            (("compare", "status"), "diverged"),
            (("compare", "files", 0, "filename"), "Cargo.lock"),
            (("compare", "files"), [{"filename": str(number)} for number in range(300)]),
            (("jobs", "jobs", 1, "conclusion"), "skipped"),
            (("jobs", "jobs", 1, "conclusion"), "failure"),
            (("jobs", "total_count"), 101),
            (("jobs",), {"total_count": 1, "jobs": [{"name": "reuse", "conclusion": "success"}]}),
        ]:
            with self.subTest(path=path, value=str(value)[:40]):
                answers = copy.deepcopy(ANSWERS)
                place = answers
                for key in path[:-1]:
                    place = place[key]
                place[path[-1]] = value
                self.assertEqual(find(answers), "")

    def test_the_output_stays_empty_when_github_does_not_answer(self):
        def refuse(path):
            raise OSError("GitHub answered 403")

        for get, expected in ((lambda path: answer(ANSWERS, path), URL), (refuse, "")):
            with self.subTest(expected=expected), tempfile.TemporaryDirectory() as folder:
                event, output, summary = (Path(folder, name) for name in ("event", "output", "summary"))
                event.write_text(json.dumps({"before": "before"}), encoding="utf-8")
                environment = {
                    "GITHUB_EVENT_PATH": str(event), "GITHUB_OUTPUT": str(output), "GITHUB_STEP_SUMMARY": str(summary),
                    "GITHUB_REPOSITORY": "o/r", "GITHUB_JOB": "reuse",
                    "GITHUB_WORKFLOW_REF": "o/r/.github/workflows/ci.yml@refs/heads/main",
                }
                age = datetime.now(timezone.utc) - NOW + green_tree.MAX_AGE
                with mock.patch.dict(os.environ, environment), mock.patch.object(green_tree, "github", get), \
                        mock.patch.object(green_tree, "MAX_AGE", age), \
                        mock.patch.object(green_tree.subprocess, "run", return_value=mock.Mock(stdout="tree\n")):
                    green_tree.main([])
                self.assertEqual(output.read_text(encoding="utf-8"), f"run={expected}\n")
                self.assertTrue(summary.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
