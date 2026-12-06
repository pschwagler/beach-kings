# Backend CI diagnostics

Backend CI splits the complete pytest suite across four jobs with separate
PostgreSQL and Redis services. The `test-backend` job combines their coverage
data and enforces the 82% threshold. To compare two and four shards, dispatch
the CI workflow twice on the same ref, choosing each shard count in turn. Use
the time from workflow start to the final job, and compare shard execution and
coverage-job queue time separately.

Pytest assigns whole modules to shards using `backend_timings.json`. The weights
are total module seconds from [this CI run](https://github.com/pschwagler/beach-kings/actions/runs/47677005300).
To refresh the weights, sum JUnit testcase times by module across all shard diagnostic
artifacts. Newly added modules participate with a one-second default weight.
Assignment is deterministic and each shard retains the original order for its
selected tests.

Each runner adds visibility without changing its check's result:

- A heartbeat every 30 seconds reports the active test and its setup/call/teardown
  phase, last completed test, counts, elapsed time, process RSS, and host available
  memory. It includes the actual checkout revision and heartbeat timestamp, so a
  stale snapshot or a PR merge revision is distinguishable from the branch head.
- The same snapshot updates the backend check's **Details** summary through the
  Checks API. That server-side breadcrumb remains available if the runner dies
  before uploading its logs. Only `output` is updated; GitHub owns the check's
  status and conclusion.
- Test parameter values are removed from these breadcrumbs. The reporting token
  is not inherited by pytest. Read-only fork tokens fall back to console and
  artifact reporting without affecting test outcomes.
- Pytest prints thread stacks for tests taking longer than 60 seconds. JUnit
  records individual test timings when pytest finishes.
- The watchdog stops the test process group after 22 minutes. A separate
  24-minute step limit leaves time for artifact upload before the 30-minute job
  limit. A child holding stdout open cannot keep the wrapper alive.

Each `backend-diagnostics-shard-*` artifact includes the console log, latest progress JSON,
resource history, final summary, and JUnit report. Verbose pytest output is
written directly to the diagnostic file rather than streamed through the Actions
runner log pipe; the console receives only progress heartbeats. The job summary includes the
final snapshot. Raw test output stays in the log; live check summaries contain
only sanitized identifiers and metrics.

To inspect a running or lost job, read its Checks **Details** summary, or use the
Checks API's `output.summary`. If it shows a long-running teardown, inspect the
last test's fixture cleanup; if host available memory is falling, investigate
resource pressure. A finished pytest phase while the job stays active points
toward process shutdown or runner handling rather than a test body.

Run helper tests locally with:

```sh
python -m unittest discover -s .github/ci -p 'test_*.py'
```
