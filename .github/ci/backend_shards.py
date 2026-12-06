"""Keep backend test modules intact while balancing two CI runners."""

import json
from pathlib import Path

import pytest


def split_modules(modules, timings):
    """Assign each collected module once, starting with the slowest."""
    shards = (set(), set())
    totals = [0.0, 0.0]

    def duration(module):
        return timings.get(module, 1.0)

    for module in sorted(set(modules), key=lambda name: (-duration(name), name)):
        shard = min(range(len(shards)), key=totals.__getitem__)
        shards[shard].add(module)
        totals[shard] += duration(module)
    return shards


def pytest_addoption(parser):
    parser.addoption("--backend-ci-shard", type=int, choices=(1, 2))


@pytest.hookimpl(trylast=True)
def pytest_collection_modifyitems(config, items):
    shard = config.getoption("--backend-ci-shard")
    if shard is None:
        return
    timings = json.loads(Path(__file__).with_name("backend_timings.json").read_text())
    modules = split_modules((item.path.name for item in items), timings)[shard - 1]
    if not modules:
        raise pytest.UsageError(f"Backend shard {shard} collected no test modules")
    deselected = [item for item in items if item.path.name not in modules]
    config.hook.pytest_deselected(items=deselected)
    items[:] = [item for item in items if item.path.name in modules]
