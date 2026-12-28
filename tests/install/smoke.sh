#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
#
# Deploy smokes for deploy/setup.sh and deploy/settings.sh with their default
# values. Runs as root on a DISPOSABLE Linux machine with systemd (a CI runner
# or a dbcm-lab VM) and wipes the installation between the two parts.
#
#   sudo DBCM_SMOKE_DISPOSABLE=1 tests/install/smoke.sh NEW_DIR OLD_DIR E4CLIENT
#   sudo DBCM_SMOKE_DISPOSABLE=1 tests/install/smoke.sh purge
#
# NEW_DIR: unpacked release archive of this tree; OLD_DIR: unpacked v0.2.0
# archive; E4CLIENT: tests/p0/e4client built for this machine.
set -eu -o pipefail

[ "${DBCM_SMOKE_DISPOSABLE:-}" = 1 ] || { echo "refusing: set DBCM_SMOKE_DISPOSABLE=1 on a throw-away machine" >&2; exit 1; }
purge() {
	systemctl disable --now dbcm-manager >/dev/null 2>&1 || true
	rm -rf /etc/systemd/system/dbcm-manager.service /etc/dbcm /var/lib/dbcm /var/lib/dbcm-setup /var/backups/dbcm /opt/dbcm /srv/dbcm-backups
	systemctl daemon-reload
	journalctl --rotate >/dev/null 2>&1 && journalctl --vacuum-time=1s >/dev/null 2>&1
	sleep 2
}
if [ "$1" = purge ]; then
	purge
	exit 0
fi
NEW=$(cd "$1" && pwd)
OLD=$(cd "$2" && pwd)
CLIENT=$(cd "$(dirname "$3")" && pwd)/$(basename "$3")
WORK=$(mktemp -d)
chmod 0755 "$WORK"
HOST=$(hostname -f | tr '[:upper:]' '[:lower:]')
[[ $HOST == *.* ]] || HOST="$HOST.internal"
# The one manual step of a real user: the name points to the server.
grep -qw "$HOST" /etc/hosts || echo "127.0.0.1 $HOST" >>/etc/hosts
ETC=/etc/dbcm
BACKUPS=/var/backups/dbcm
MANAGER=/opt/dbcm/current/manager
PORT=443

step() { printf '\n=== %s\n' "$*"; }
ok() { printf 'ok   %s\n' "$*"; }
die() {
	printf 'FAIL %s\n' "$*" >&2
	journalctl -u dbcm-manager -n 40 --no-pager >&2 || true
	exit 1
}

origin() { if [ "$PORT" = 443 ]; then echo "https://$HOST"; else echo "https://$HOST:$PORT"; fi; }
client() { SSL_CERT_FILE=$ETC/tls/ca.crt "$CLIENT" -state "$WORK/admin.json" -base "$(origin)" -origin "$(origin)" "$@"; }
healthy() { SSL_CERT_FILE=$ETC/tls/ca.crt "$MANAGER" -config $ETC/manager.json -healthcheck -listen "127.0.0.1:$PORT"; }
running_version() { "$MANAGER" -version; }

create_admin() {
	rm -f "$WORK/admin.json"
	for _ in $(seq 30); do
		journalctl -u dbcm-manager --no-pager | sed -n 's/.*First-run setup token.*: //p' | tail -1 >"$WORK/token"
		[ -s "$WORK/token" ] && break
		sleep 1
	done
	[ -s "$WORK/token" ] || die "no setup token in the journal"
	client setup -token-file "$WORK/token" || die "create the first administrator over HTTPS"
}

# The API answers a few seconds after /health: the manager has to lead first.
login() {
	for _ in $(seq 30); do
		client login >/dev/null 2>&1 && break
		sleep 1
	done
	client login >/dev/null || die "login over HTTPS"
	ok "passkey login over $(origin)"
}

# newest_backup prints the newest metastore backup object.
newest_backup() { find $BACKUPS -name 'metastore-*.dbcms' | sort | tail -1; }

api_backup() {
	sleep 1 # object names have a one second resolution
	client req POST /api/v1/settings/metastore-backups >"$WORK/backup.out" || { cat "$WORK/backup.out"; die "create a backup"; }
	ok "backup created: $(basename "$(newest_backup)")"
}

# import FILE BINARY: stop, move the data away, import, start again. Prints the
# importer's output; on failure the old data is put back.
import() {
	local file=$1 bin=$2 rc=0
	systemctl stop dbcm-manager
	mv /var/lib/dbcm "$WORK/data.aside"
	install -d -o dbcm -g dbcm -m 0700 /var/lib/dbcm
	install -o dbcm -m 0400 $ETC/recovery.key "$WORK/key"
	runuser -u dbcm -- "$bin" metastore-import -config $ETC/manager.json -in "$file" -recovery-key-file "$WORK/key" 2>&1 || rc=$?
	rm -f "$WORK/key"
	if [ $rc = 0 ]; then
		rm -rf "$WORK/data.aside"
	else
		rm -rf /var/lib/dbcm
		mv "$WORK/data.aside" /var/lib/dbcm
	fi
	systemctl start dbcm-manager
	for _ in $(seq 60); do healthy 2>/dev/null && return $rc; sleep 1; done
	die "manager not healthy after import"
}

step "case 1: new installation with defaults"
"$NEW/deploy/setup.sh" | tee "$WORK/setup.out" || die "setup.sh"
healthy || die "not healthy over HTTPS"
ok "setup.sh, healthy over HTTPS, version $(running_version)"
runuser -u nobody -- cat $ETC/tls/ca.crt >/dev/null || die "the CA file cannot be fetched without root"
for f in recovery.key setup.conf backend.json manager.json tls/ca.key tls/server.key; do
	! runuser -u nobody -- cat "$ETC/$f" >/dev/null 2>&1 || die "$f is readable by everyone"
done
ok "CA file readable, secrets are not"
help=$("$NEW/deploy/setup.sh" --help)
[[ $help == *rollback* && $help != *pipefail* && $help != *trap* ]] || die "--help shows code: $help"
missing=$("$NEW/deploy/setup.sh" update --from "$WORK" 2>&1) && die "an update without a binary reported success"
[[ $missing != *"stopped at line"* ]] || die "unclear error: $missing"
ok "help and errors contain no code"
# The closing output says how the two files reach the user's computer: run the
# server-side lines exactly as printed. The scp line needs a second machine.
for f in "scp " "ca.crt" "recovery.key" "add-trusted-cert"; do
	grep -q -- "$f" "$WORK/setup.out" || die "closing output lacks '$f'"
done
if [ "${SUDO_USER:-root}" != root ]; then
	bash -c "$(grep -o 'sudo install .*' "$WORK/setup.out")" || die "the printed copy command failed"
	home=$(getent passwd "$SUDO_USER" | cut -d: -f6)
	runuser -u "$SUDO_USER" -- cat "$home/ca.crt" "$home/recovery.key" >/dev/null || die "the copies are not readable by $SUDO_USER"
	bash -c "$(grep -o 'sudo rm .*' "$WORK/setup.out")" || die "the printed clean-up command failed"
	[ ! -e "$home/recovery.key" ] || die "the recovery key copy was left behind"
	ok "printed commands hand the files to $SUDO_USER"
fi
create_admin
login
api_backup
grep -q '"origin_key":"dbcmok1:' $ETC/backend.json || die "no origin_key in backend.json"
import "$(newest_backup)" $MANAGER || die "restore the backup of a new installation"
ok "backup restored into an empty manager"
login

step "case 2: change a setting with settings.sh"
/opt/dbcm/settings.sh port 8443 || die "settings.sh port 8443"
! healthy 2>/dev/null || die "old port still answers"
PORT=8443
healthy || die "new port does not answer"
ok "port 8443 in effect, 443 closed"
login
[[ $(client req GET /api/v1/settings/metastore-backups) == *metastore-* ]] || die "backups gone after settings.sh"
ok "account and backups kept"
"$NEW/deploy/setup.sh" || die "setup.sh on an installed manager (update to the same version)"
healthy || die "the update lost the port setting"
login
ok "running setup.sh again updates and keeps the setting"
! /opt/dbcm/setup.sh rollback || die "rollback reported success without an earlier version"
healthy || die "the refused rollback broke the manager"
ok "no rollback offered without an earlier version"
/opt/dbcm/settings.sh backup-dir /srv/dbcm-backups || die "settings.sh backup-dir"
for _ in $(seq 90); do
	[ -n "$(find /srv/dbcm-backups -name '*.record.json')" ] && break
	sleep 1
done
[ -n "$(find /srv/dbcm-backups -name '*.record.json')" ] || die "no backup in the new directory"
ok "new backup directory in use"
! /opt/dbcm/settings.sh port 99999 2>/dev/null || die "an invalid port was accepted"

step "case 3: update from v0.2.0 with an existing backup"
purge
PORT=443
"$NEW/deploy/setup.sh" --from "$OLD" || die "install v0.2.0"
old_version=$(running_version)
ok "old state installed: $old_version"
! grep -q origin_key $ETC/backend.json || die "v0.2.0 must not get origin_key"
create_admin
api_backup
old_backup=$(newest_backup)

# A release that does not start, and one whose installation breaks half way.
mkdir -p "$WORK/broken"
printf '#!/bin/sh\n# backup-origin-key\ncase "$1" in -version) echo 9.9.9 ;; backup-origin-key) "%s" "$@" ;; *) exit 1 ;; esac\n' "$NEW/manager" >"$WORK/broken/manager"
chmod 0755 "$WORK/broken/manager"
! "$NEW/deploy/setup.sh" --from "$WORK/broken" || die "a broken update reported success"
[ "$(running_version)" = "$old_version" ] && healthy || die "a failed update did not restore $old_version"
ok "an update that does not start is undone by itself"
# A directory in the way of the new configuration stops the update mid-way.
mkdir $ETC/manager.json.new
! "$NEW/deploy/setup.sh" || die "a half-way failure reported success"
rmdir $ETC/manager.json.new
for _ in $(seq 30); do healthy 2>/dev/null && break; sleep 1; done
[ "$(running_version)" = "$old_version" ] && healthy || die "a half-way failure left the manager down"
ok "an update that stops half way leaves $old_version running"
"$NEW/deploy/setup.sh" || die "update"
healthy || die "not healthy after the update"
ok "update: $old_version -> $(running_version)"
[ "$(running_version)" != "$old_version" ] || die "version unchanged"
login
new_backup=$(newest_backup)
[ "$new_backup" != "$old_backup" ] || die "the update did not back up"
ok "update backed up immediately: $(basename "$new_backup")"
if out=$(import "$old_backup" $MANAGER); then die "the old backup was accepted"; fi
[[ $out == *proof* ]] || die "unclear refusal: $out"
ok "old backup refused: $(echo "$out" | tail -1)"
import "$new_backup" $MANAGER || die "restore the backup made by the update"
ok "new backup restored"
login

step "case 4: update, setup.sh again, a failed update, rollback"
"$NEW/deploy/setup.sh" || die "setup.sh again after the update"
! "$NEW/deploy/setup.sh" --from "$WORK/broken" || die "a broken update reported success"
healthy || die "not healthy after the failed update"
/opt/dbcm/setup.sh rollback || die "rollback"
[ "$(running_version)" = "$old_version" ] || die "rollback left $(running_version)"
healthy || die "not healthy after the rollback"
ok "rollback to $old_version"
! /opt/dbcm/setup.sh rollback || die "a second rollback reported success"
[ "$(running_version)" = "$old_version" ] && healthy || die "the refused rollback changed something"
ok "a second rollback is refused"
login
api_backup
import "$(newest_backup)" $MANAGER || die "restore a backup made after the rollback"
ok "backup after rollback created and restored"
login

printf '\nall four cases passed on %s %s\n' "$(. /etc/os-release && echo "$PRETTY_NAME")" "$(uname -m)"
