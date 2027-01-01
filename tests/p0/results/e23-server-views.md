# E23: server map and server pages against real agents

Run: 2026-12-29, `tests/p0/e23-server-views.sh`. Three Ubuntu `dbcm-lab` VMs (arm64, 2 CPU, 3 GiB) as one Swarm, the manager on the first, one global agent service, a native patch agent per VM, one web service per VM on a shared overlay network. The browser ran on the host (`web/e2e-real/servers.spec.ts`, Playwright, virtual passkey).

## What the test checks

Passed in one run:

1. Set up a server from its page, deploy the agents from the Swarms page.
2. Map: every server with its services and memory share; connections "shared network" between the pairs and "network → server: reachable on port 8088".
3. Server page: services including the manager's own agent, the published port, waiting updates from the patch agent, three load charts over one hour.
4. Load view over 24 hours.
5. The agent of the second server is paused: map and page say the server does not report and mark the values as old.

The same test runs in CI on a two-node Swarm on one amd64 runner (`tests/servers/run.sh`, without patch agents).

## Defects the real runs found (fixed)

| Finding | Cause |
| --- | --- |
| Agent containers were replaced about every 45 s (defect that was already on `main`) | The agent service ran the manager image's `HEALTHCHECK` |
| Published port missing on a server page | Swarm publishes the port on the service, not on its containers |
| 24 h charts empty right after setup | The range ended on the last full step |
| A server with a removed agent showed a disturbed service | Dead Swarm task containers were reported |
| Connection pairs ordered by node ID, not by name | Pair order |
| "Läuft seit 1 Minuten", CPU chart zoomed to 0.65–0.75 %, raw agent service name | Wording and chart range |

## Not covered

- amd64 with three separate machines; Debian or Rocky hosts.
- A real reboot-required state, a full disk, a database cluster's containers (the mock tests cover how they are shown).
- Safari, a real phone, screen readers.
- A manager leader change while the pages are open.
