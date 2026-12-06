"""Protect complete collection and the combined backend coverage gate."""

import unittest
from types import SimpleNamespace
from unittest.mock import Mock

import backend_shards
import run_backend_tests


class BackendShardsTests(unittest.TestCase):
    def test_modules_are_balanced_without_overlap(self):
        timings = {"slow.py": 7, "medium.py": 4, "small.py": 3}
        files = ["new.py", "small.py", "slow.py", "medium.py", "slow.py"]

        first, second = backend_shards.split_modules(files, timings)

        self.assertEqual(first | second, set(files))
        self.assertFalse(first & second)
        self.assertEqual((first, second), backend_shards.split_modules(reversed(files), timings))
        self.assertEqual(first, {"slow.py", "new.py"})
        self.assertEqual(second, {"medium.py", "small.py"})

    def test_selection_keeps_all_cases_in_the_same_module(self):
        original = [
            SimpleNamespace(path=SimpleNamespace(name=name))
            for name in [
                "test_friend_service.py",
                "test_court_service.py",
                "test_friend_service.py",
            ]
        ]
        first, second = [], []
        for shard, selected in [(1, first), (2, second)]:
            config = Mock()
            config.getoption.return_value = shard
            selected.extend(original)
            backend_shards.pytest_collection_modifyitems(config, selected)
            config.hook.pytest_deselected.assert_called_once_with(
                items=[item for item in original if item not in selected],
            )
        self.assertEqual(first, [original[0], original[2]])
        self.assertEqual(second, [original[1]])

    def test_single_run_enforces_coverage_and_shards_produce_raw_data(self):
        single = run_backend_tests.pytest_command(None)
        shard = run_backend_tests.pytest_command(2)

        self.assertIn("--cov-fail-under=82", single)
        self.assertIn("--cov=backend", shard)
        self.assertIn("--cov-report=", shard)
        self.assertNotIn("--cov-fail-under=82", shard)
        self.assertEqual(shard[-2:], ["--backend-ci-shard", "2"])
