# E22: fresh-server bootstrap on Ubuntu 22.04, Rocky Linux 10, AlmaLinux 10 and Alpine 3.21

Run: 2026-12-04, 13:47-13:57 (host time). Same harness and script as [E20](e20-bootstrap-os.md): `E20_TEMPLATES=ubuntu-22.04,rocky-10,almalinux-10,alpine-3.21 E20_LOG=tests/p0/results/e22-bootstrap-os.log tests/p0/e20-bootstrap-os.sh`. One fresh Lima VM per system from `bin/lab apply -vms 4 -cpus 1 -ram 3 -disk 15` (arm64 `vz`; the four templates were added to `bin/lab` for this run, test first red). The four bootstraps ran in parallel through `cmd/bootlab` (real `provision.BootstrapService`, real SSH runner and host-key probe; manager-side actions are stubs). Host before the run: 1-minute load 5, 46 GiB free. All VMs were removed by `bin/lab cleanup --apply`; the unrelated `colima:default`, `lima:thermoctl-e2e-basestation` and `lima:thermoctl-test-vm` were intact. Raw log [`e22-bootstrap-os.log`](e22-bootstrap-os.log).

Alpine 3.19 and 3.20 have no built-in Lima template and were not run.

## What ran

| System | Profile | Result |
| --- | --- | --- |
| Ubuntu 22.04.5 LTS | service user, ufw, unattended upgrades, Docker, Swarm init | **completed**: all seven steps `succeeded`; Docker 29.10.1, `swarm=active control=true`, user `dbcm` (uid 1000), ufw active with 22, 2377, 7946/tcp+udp, 4789/udp (v4 and v6). |
| Alpine 3.21.10 | service user, Docker, Swarm init (no firewall: ufw/firewalld only) | **completed**: Docker 27.3.1 from the Alpine community repository (OpenRC `started`), Swarm active, user `dbcm`. |
| Rocky Linux 10.3 | service user, firewalld, dnf-automatic, Docker, Swarm init | **failed**: plan not blocked, `base-packages` succeeded, then `service-user=unknown`, draft `paused` with `provision: remote outcome unknown: step service-user`. Afterwards no user `dbcm`, no Docker, firewall inactive. |
| AlmaLinux 10.2 | as Rocky | **failed** at the same step with the same error and state. |

## Finding

The bootstrap does not complete on the two EL10 systems of the support matrix (`internal/provision/bootstrap.go` lists Rocky and AlmaLinux 10). The service reports only "remote outcome unknown"; the script's error text is not kept (the gap already noted in E17/E20 for the preflight). Card "Bootstrap auf Rocky 10 / AlmaLinux 10: Schritt service-user endet „remote outcome unknown“" (496A7589). Diagnosis and rerun: below.

## Diagnosis and rerun (2026-12-05)

- Cause, from `sh -x` on a kept Rocky 10.3 VM ([log](e22-rocky10-diag.log)): `useradd` exited 16 (`Can't get unique subordinate UID range`). Lima gives its own account `524288:1073741824`, which covers the whole `SUB_UID_MIN..SUB_UID_MAX` window. `2>/dev/null || adduser -D` hid this: on EL `adduser` links to `useradd`, so only a usage text and exit 2 remained.
- Fix: `useradd -K SUB_UID_COUNT=0 -K SUB_GID_COUNT=0`, `adduser` only where `useradd` is missing.
- Rerun (`E20_TEMPLATES=rocky-10,almalinux-10`, appended to [`e22-bootstrap-os.log`](e22-bootstrap-os.log); VM disks on external storage through `LIMA_HOME`): Rocky Linux 10.3 and AlmaLinux 10.3 **completed**, all seven steps, Docker 29.10.1, Swarm active, user `dbcm`, firewalld with 22, 2377, 7946/tcp+udp, 4789/udp. VMs removed.
- Not tested: a server without such a subordinate-ID range failing or not before the fix; the other systems with the new call.

## Not covered

- amd64 (no amd64 host here), Alpine 3.19/3.20 (no Lima template).
- Native and container agent, `join-manager`/`join-worker` through the bootstrap.
