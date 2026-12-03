# ADR 0032: Canary executor and Galera update/resize through the service API

Status: accepted for implementation (2026-12-03, W07); implemented and tested with fakes only, no Swarm run.

## Context

W07 shipped the update strategy with a `canary` field that only produced a plan blocker, and the `galera` service type refused size and image changes (`ErrGaleraScale`, not an `Updater`), although `galera.PlanOperation` (scale-out, scale-in, minor upgrade; ADR 0011 operations) already existed on the cluster route `POST /clusters/{id}/operations`.

Docker Swarm has no native canary: an `UpdateConfig` replaces tasks batch by batch with one parallelism and can only pause or roll back on failure, never stop after a first batch for a manager-side judgement.

## Decision

1. **Canary as a separate service.** A canary update plan is: `create-service` of `<name>-canary` (the new spec with `canary.replicas` tasks, same labels including the ownership label, networks, secrets and configs, no published ports), a `hold-healthy` gate (`runner.CondServiceHealthyFor`: every task of the service and its canary must keep running for `holdSeconds`; healthy is the same live type verdict as the existing health gate; a service that stops being healthy after the hold began fails the gate with `ErrConditionFatal`), `remove-cluster-service` of the canary (a missing service counts as removed), then the unchanged rolling update (`update-service`, `await-service`, `check-health`). The rollback plan removes a left-over canary first. Refused with local volumes (two tasks on one volume) and with more canary than service replicas. The hold is tracked in the leader's checker memory; a new leader starts it again (longer, never shorter). The gate gets `holdSeconds` extra polls (each waits at least the runner's base backoff of 1 s).
2. **Galera through the cluster operation.** `service.Galera.Operation` maps a changed galera spec to exactly one `galera.OperationRequest`: size ±1 is scale-out (lowest free slot `n<k>`) or scale-in (last member), an image change is the minor upgrade (`galera.PlanOperation` still refuses major/series upgrades). Any other changed field, size and image together, or a size change by more than one node is refused. `POST /services/{id}/update` then calls `Operations.PlanClusterOperation` unchanged (cluster `operate` permission, live Synced/quorum evidence, digest-bound approval); the preview uses the same preparation without storing anything. A generic strategy (400) and a rollback (409) are refused for galera.

## Alternatives considered

- Swarm-native "canary" through `UpdateConfig` (parallelism = canary replicas, long delay): no manager judgement between batches, the same parallelism and delay apply to every later batch, and nothing can stop it after the first batch except a task failure. Rejected.
- Canary with the service's routing (published ports, Traefik labels): two services cannot publish the same ingress port, and duplicate Traefik router definitions can drop the route of the running service. Rejected; the canary gets no published ports. Consequence: it proves start, health check and steady running, not correct answers under real traffic.
- Persisting the hold start in the metastore: survives leader changes, but adds a replicated write per poll for a value whose loss only lengthens the hold. Not done.
- Galera updates through the generic update strategy: would bypass the node-by-node wait-synced gates and quorum checks. Rejected (unchanged since W07).
- Multi-node galera resize in one request: one operation per node keeps each plan reviewable and every stop behind live gates; repeat for larger changes.

## Consequences

- The `canary` blocker is gone; plans with a canary are executable after approval. The UI field is now "Canary rollout".
- Evidence: Go tests with fakes (service planner, runner conversion, real agent executor with in-memory Docker, manager runner with fake agents and fake Swarm, API error codes) and a Playwright test against the mock backend. Not verified: a run on a real Swarm, canary traffic behaviour, and a galera update/resize through the service API on lab VMs.
