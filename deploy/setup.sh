#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
#
# Installs, updates and rolls back one cluster-manager on a Linux server with
# systemd, reachable over HTTPS. Run as root from an unpacked release archive:
#
#   sudo ./deploy/setup.sh                 install, or update if installed
#   sudo ./deploy/setup.sh rollback        back to the version before the last update
#
# Options: --host NAME           name users open the UI with (install only;
#                                default: this server's full host name)
#          --from DIR            directory holding the manager binary to
#                                install (default: the release this script is in)
#          --recovery-key-file F update only, if the key was moved off the server
set -Eeu -o pipefail
trap 'printf "setup: stopped at line %s: %s\n" "$LINENO" "$BASH_COMMAND" >&2' ERR

ETC=/etc/dbcm
DATA=/var/lib/dbcm
STATE=/var/lib/dbcm-setup
OPT=/opt/dbcm
UNIT=/etc/systemd/system/dbcm-manager.service
SERVICE=dbcm-manager

say() { printf '%s\n' "$*"; }
die() {
	printf 'setup: %s\n' "$*" >&2
	exit 1
}

# ---- configuration --------------------------------------------------------
# setup.conf is the single source; every other file is generated from it.

conf_keys="DBCM_HOST PORT BACKUP_DIR BACKUP_HOURS BACKUP_KEEP INSTALLATION RECIPIENT_KEY ORIGIN_KEY"

load_conf() {
	[ -f $ETC/setup.conf ] || die "not installed (no $ETC/setup.conf)"
	# shellcheck disable=SC1091
	. $ETC/setup.conf
}

save_conf() {
	local k
	for k in $conf_keys; do
		printf "%s='%s'\n" "$k" "${!k}"
	done >$ETC/setup.conf
	chmod 0600 $ETC/setup.conf
}

origin_url() { if [ "$PORT" = 443 ]; then echo "https://$DBCM_HOST"; else echo "https://$DBCM_HOST:$PORT"; fi; }

# write FILE: stdin to FILE, readable by the service only.
write_secret() {
	cat >"$1.new"
	chown root:dbcm "$1.new"
	chmod 0640 "$1.new"
	mv "$1.new" "$1"
}

render() {
	local origin_field=""
	[ -z "$ORIGIN_KEY" ] || origin_field=",\"origin_key\":\"$ORIGIN_KEY\""
	write_secret $ETC/backend.json <<EOF
{"type":"dir","dir":"$BACKUP_DIR"$origin_field}
EOF
	write_secret $ETC/manager.json <<EOF
{
  "auth": {"enabled": true, "rpId": "$DBCM_HOST", "rpDisplayName": "cluster-manager", "origins": ["$(origin_url)"]},
  "manager": {
    "nodeId": "manager-1",
    "dataDir": "$DATA",
    "bind": "127.0.0.1:7445",
    "bootstrap": true,
    "keyring": true,
    "tls": {"certFile": "$ETC/tls/server.crt", "keyFile": "$ETC/tls/server.key"},
    "settings": {
      "installationId": "$INSTALLATION",
      "volumeBase": "$DATA/volumes",
      "agentImage": "db-cluster-manager:local",
      "backup": {
        "jobImage": "db-cluster-manager-jobs:local",
        "backendSecret": "dbcm-$INSTALLATION-backend",
        "dbCredentialSecret": "dbcm-$INSTALLATION-backup-cred",
        "recipientKey": "$RECIPIENT_KEY",
        "keySecret": "dbcm-$INSTALLATION-recovery-key",
        "inspectionNetwork": "dbcm-$INSTALLATION-inspect"
      }
    },
    "backup": {
      "backendConfigFile": "$ETC/backend.json",
      "scheduleIntervalSeconds": 15,
      "metastoreBackupHours": $BACKUP_HOURS,
      "metastoreBackupKeep": $BACKUP_KEEP
    }
  }
}
EOF
	install -d -o dbcm -g dbcm -m 0700 "$BACKUP_DIR"
	cat >$UNIT <<EOF
[Unit]
Description=cluster-manager
Wants=network-online.target
After=network-online.target

[Service]
User=dbcm
Group=dbcm
ExecStart=$OPT/current/manager -config $ETC/manager.json -listen 0.0.0.0:$PORT
Restart=on-failure
RestartSec=5
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA $BACKUP_DIR

[Install]
WantedBy=multi-user.target
EOF
	systemctl daemon-reload
}

# ---- service --------------------------------------------------------------

healthy() {
	SSL_CERT_FILE=$ETC/tls/ca.crt $OPT/current/manager -config $ETC/manager.json \
		-healthcheck -listen "127.0.0.1:$PORT" >/dev/null 2>&1
}

# start_checked restarts the service and waits until it answers over HTTPS.
start_checked() {
	systemctl enable --quiet $SERVICE
	systemctl restart $SERVICE
	local _
	for _ in $(seq 60); do
		if healthy && systemctl is-active --quiet $SERVICE; then return 0; fi
		sleep 1
	done
	journalctl -u $SERVICE -n 20 --no-pager >&2 || true
	return 1
}

# mark_backups remembers this moment; wait_for_backup waits for a backup
# written after it (its record is written last).
mark_backups() { touch $STATE/backup-mark; }

wait_for_backup() {
	local _
	for _ in $(seq 120); do
		NEW_BACKUP=$(find "$BACKUP_DIR" -name 'metastore-*.dbcms.record.json' -newer $STATE/backup-mark | head -1)
		[ -z "$NEW_BACKUP" ] || return 0
		sleep 1
	done
	return 1
}

# ---- TLS ------------------------------------------------------------------
# A private certificate authority on this server. Browsers accept passkeys
# only with a trusted certificate, so the user imports ca.crt once.

ensure_certificates() {
	local t=$ETC/tls ip san
	install -d -o root -g dbcm -m 0751 $t
	if [ ! -f $t/ca.crt ]; then
		openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 \
			-subj "/CN=cluster-manager CA $INSTALLATION" \
			-addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
			-keyout $t/ca.key -out $t/ca.crt 2>/dev/null
		chmod 0600 $t/ca.key
		chmod 0644 $t/ca.crt
	fi
	# 825 days is the longest lifetime Apple accepts; renewed by an update.
	if [ -f $t/server.crt ] && openssl x509 -checkend $((60 * 86400)) -noout -in $t/server.crt >/dev/null; then
		return 0
	fi
	san="DNS:$DBCM_HOST,DNS:localhost,IP:127.0.0.1"
	ip=$(primary_ip)
	[ -z "$ip" ] || san="$san,IP:$ip"
	# The name is in the SAN only: a common name ends at 64 characters.
	openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj "/CN=cluster-manager" \
		-keyout $t/server.key -out $t/server.csr 2>/dev/null
	printf 'subjectAltName=%s\nbasicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' "$san" >$t/server.ext
	openssl x509 -req -in $t/server.csr -CA $t/ca.crt -CAkey $t/ca.key -CAcreateserial -days 825 \
		-extfile $t/server.ext -out $t/server.crt 2>/dev/null
	rm -f $t/server.csr $t/server.ext $t/ca.srl
	chown root:dbcm $t/server.key $t/server.crt
	chmod 0640 $t/server.key
	chmod 0644 $t/server.crt
}

primary_ip() { hostname -I 2>/dev/null | awk '{print $1}'; }

# ---- releases -------------------------------------------------------------

# find_release prints the directory holding the manager binary to install.
find_release() {
	local here d
	here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
	for d in ${FROM:+"$FROM"} "$here/.." "$here"; do
		if [ -x "$d/manager" ]; then
			(cd "$d" && pwd)
			return 0
		fi
		[ -z "${FROM:-}" ] || break
	done
	die "no manager binary found; run this script from an unpacked release archive"
}

release_id() { echo "$("$1/manager" -version)-$(sha256sum "$1/manager" | cut -c1-12)"; }

# install_release DIR: copy the binaries and make them current.
install_release() {
	local src=$1 id
	"$src/manager" -version >/dev/null || die "$src/manager does not run on this machine"
	id=$(release_id "$src")
	install -d -m 0755 $OPT $OPT/releases "$OPT/releases/$id"
	local c
	for c in manager agent cli; do
		[ ! -f "$src/$c" ] || install -m 0755 "$src/$c" "$OPT/releases/$id/$c"
	done
	ln -sfn "$OPT/releases/$id" $OPT/current
	# The newest scripts stay on the server, also after a rollback.
	local here
	here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
	[ "$here" = "$OPT" ] || install -m 0755 "$here/setup.sh" "$here/settings.sh" $OPT/
}

# Versions before the origin proof (v0.2.0) reject "origin_key" in the backend
# config, and started as a server on the unknown subcommand: ask the file.
has_origin_proof() { grep -qa 'backup-origin-key' $OPT/current/manager; }

set_origin_key() {
	if ! has_origin_proof; then
		ORIGIN_KEY=""
		return 0
	fi
	[ -z "$ORIGIN_KEY" ] || return 0
	local key=${RECOVERY_KEY_FILE:-$ETC/recovery.key}
	[ -f "$key" ] || return 1
	ORIGIN_KEY=$($OPT/current/manager backup-origin-key -recovery-key-file "$key")
}

# ---- actions --------------------------------------------------------------

require_tools() {
	[ "$(id -u)" = 0 ] || die "run as root (sudo)"
	[ -d /run/systemd/system ] || die "this server does not use systemd"
	local t
	for t in openssl sha256sum useradd; do
		command -v $t >/dev/null || die "$t is missing; install it and run again"
	done
}

do_install() {
	DBCM_HOST=${HOST_ARG:-$(hostname -f 2>/dev/null || hostname)}
	DBCM_HOST=$(printf '%s' "$DBCM_HOST" | tr '[:upper:]' '[:lower:]')
	# Passkeys need a domain name: a bare server name gets the suffix reserved
	# for private networks.
	[[ $DBCM_HOST == *.* || $DBCM_HOST == localhost ]] || DBCM_HOST="$DBCM_HOST.internal"
	if ! [[ $DBCM_HOST =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
		[[ $DBCM_HOST =~ \.[0-9]+$ ]]; then
		die "'$DBCM_HOST' cannot be used for passkey logins; pass --host NAME (a host name, not an IP address)"
	fi
	PORT=443
	BACKUP_DIR=/var/backups/dbcm
	BACKUP_HOURS=24
	BACKUP_KEEP=14
	ORIGIN_KEY=""
	INSTALLATION="i$(openssl rand -hex 4)"
	local src
	src=$(find_release) || exit 1

	id dbcm >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir $DATA --shell /usr/sbin/nologin dbcm
	install -d -o root -g dbcm -m 0751 $ETC
	install -d -m 0700 $STATE
	install -d -o dbcm -g dbcm -m 0700 $DATA
	install -d -m 0755 "$(dirname /var/backups/dbcm)"
	install_release "$src"

	if [ ! -f $ETC/recovery.key ]; then
		rm -f $STATE/init.json
		$OPT/current/manager init -rp-id "$DBCM_HOST" -manager-addr 127.0.0.1 -installation "$INSTALLATION" \
			-backup -recovery-key-out $ETC/recovery.key -out $STATE/init.json 2>$STATE/init.log ||
			die "could not create the recovery key: $(tail -1 $STATE/init.log)"
		chmod 0400 $ETC/recovery.key
		RECIPIENT_KEY=$(sed -n 's/.*"recipientKey": *"\([^"]*\)".*/\1/p' $STATE/init.json)
		rm -f $STATE/init.json $STATE/init.log
		[ -n "$RECIPIENT_KEY" ] || die "could not create the recovery key"
		echo "$RECIPIENT_KEY" >$STATE/recipient-key
	else
		# A second attempt after a failed installation keeps the key.
		RECIPIENT_KEY=$(cat $STATE/recipient-key)
	fi
	set_origin_key || die "cannot derive the origin key from $ETC/recovery.key"
	save_conf
	ensure_certificates
	render
	mark_backups
	start_checked || die "the manager did not start; see: journalctl -u $SERVICE"
	say "waiting for the first backup"
	wait_for_backup || die "installed, but no backup appeared in $BACKUP_DIR; see: journalctl -u $SERVICE"
	report_installed
}

report_installed() {
	local ip token login
	ip=$(primary_ip)
	ip=${ip:-SERVER-ADDRESS}
	login=${SUDO_USER:-root}
	say ""
	say "cluster-manager $($OPT/current/manager -version) is running: $(origin_url)"
	say ""
	say "Before you open it, once:"
	say ""
	say "1. Point the name $DBCM_HOST to this server ($ip) in your DNS. Without DNS,"
	say "   on a Mac or Linux computer:  echo '$ip $DBCM_HOST' | sudo tee -a /etc/hosts"
	say ""
	say "2. Fetch the certificate and the recovery key."
	if [ "$login" != root ]; then
		say "   On this server:    sudo install -m 0600 -o $login -t ~$login $ETC/tls/ca.crt $ETC/recovery.key"
		say "   On your computer:  scp $login@$ip:ca.crt $login@$ip:recovery.key ."
		say "   On this server:    sudo rm ~$login/ca.crt ~$login/recovery.key"
	else
		say "   On your computer:  scp root@$ip:$ETC/tls/ca.crt root@$ip:$ETC/recovery.key ."
	fi
	say ""
	say "3. Trust the certificate, otherwise passkey login does not work."
	say "   Mac:     sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ca.crt"
	say "   Windows: certutil -addstore -f Root ca.crt   (as administrator)"
	say "   iPhone:  send ca.crt to it (AirDrop), install it under Settings > General > VPN & Device Management,"
	say "            then switch it on under Settings > General > About > Certificate Trust Settings."
	say ""
	say "4. Move recovery.key to a safe place away from this server, for example a password"
	say "   manager. Without it no backup can be read."
	say ""
	token=$(journalctl -u $SERVICE --no-pager 2>/dev/null | sed -n 's/.*First-run setup token.*: //p' | tail -1)
	[ -z "$token" ] || say "Setup token for the first administrator: $token"
	say "Backups go to $BACKUP_DIR. Change settings with: sudo $OPT/settings.sh"
}

# snapshot copies the running state to previous.new. keep_snapshot makes it the
# rollback point only if the release changed, so running setup.sh again with the
# same version keeps the way back to the earlier one.
snapshot() {
	local p=$STATE/previous.new
	rm -rf $p
	install -d -m 0700 $p
	cp -p $ETC/setup.conf $ETC/manager.json $ETC/backend.json $p/
	cp -p $UNIT $p/unit
	# A safety copy only: a rollback keeps the current data.
	tar -C "$(dirname $DATA)" -czf $p/data.tar.gz "$(basename $DATA)"
	# Written last: it marks the copy as complete.
	readlink $OPT/current >$p/release
}

keep_snapshot() {
	local new=$STATE/previous.new
	if [ -f $new/release ] && [ "$(cat $new/release)" != "$(readlink $OPT/current)" ]; then
		rm -rf $STATE/previous
		mv $new $STATE/previous
	else
		rm -rf $new
	fi
}

# Whatever stops an update, the manager must not stay down.
abort_update() {
	trap - EXIT ERR
	say "setup: the update stopped; bringing the previous version back" >&2
	if [ -f $STATE/previous.new/release ]; then
		restore_from $STATE/previous.new || die "the previous version did not start; see: journalctl -u $SERVICE"
	else
		systemctl start $SERVICE
	fi
}

# restore_from DIR: the release, configuration and unit saved in DIR.
restore_from() {
	local p=$1
	systemctl stop $SERVICE
	ln -sfn "$(cat $p/release)" $OPT/current
	cp -p $p/setup.conf $p/manager.json $p/backend.json $ETC/
	cp -p $p/unit $UNIT
	systemctl daemon-reload
	load_conf
	start_checked
}

do_rollback() {
	load_conf
	[ -f $STATE/previous/release ] || die "nothing to roll back to"
	restore_from $STATE/previous || die "the previous version did not start; see: journalctl -u $SERVICE"
	mv $STATE/previous/data.tar.gz $STATE/data-before-update.tar.gz
	rm -rf $STATE/previous
	say "rolled back to $($OPT/current/manager -version): $(origin_url)"
	say "data is kept; settings are those from before the update, later changes to them are undone"
}

do_update() {
	load_conf
	local src had_origin=$ORIGIN_KEY
	src=$(find_release) || exit 1
	"$src/manager" -version >/dev/null || die "$src/manager does not run on this machine"
	say "updating $($OPT/current/manager -version) to $("$src/manager" -version)"
	# Left over if an earlier update was cut off, for example by a power loss.
	keep_snapshot
	trap abort_update EXIT
	systemctl stop $SERVICE
	snapshot
	install_release "$src"
	set_origin_key || die "no origin key from the recovery key (${RECOVERY_KEY_FILE:-$ETC/recovery.key}); if it was moved away, run again with --recovery-key-file FILE"
	save_conf
	ensure_certificates
	render
	mark_backups
	start_checked || die "the new version did not start"
	trap - EXIT
	keep_snapshot
	# Backups without the origin proof are refused from now on, so the first
	# update that adds the proof waits for a new one.
	if [ -z "$had_origin" ] && [ -n "$ORIGIN_KEY" ]; then
		say "older backups cannot be restored by this version; taking a new one"
		wait_for_backup || die "the update is installed, but no new backup appeared in $BACKUP_DIR; see: journalctl -u $SERVICE, or roll back with: sudo $OPT/setup.sh rollback"
		say "new backup: ${NEW_BACKUP%.record.json}"
	fi
	say "updated to $($OPT/current/manager -version): $(origin_url)"
	[ ! -f $STATE/previous/release ] ||
		say "back to $("$(cat $STATE/previous/release)/manager" -version): sudo $OPT/setup.sh rollback"
}

main() {
	local action=""
	FROM="" HOST_ARG="" RECOVERY_KEY_FILE=""
	while [ $# -gt 0 ]; do
		case $1 in
		install | update | rollback) action=$1 ;;
		--from) FROM=${2:?--from needs a directory} && shift ;;
		--host) HOST_ARG=${2:?--host needs a name} && shift ;;
		--recovery-key-file) RECOVERY_KEY_FILE=${2:?--recovery-key-file needs a file} && shift ;;
		-h | --help)
			# The comment block at the top, without the "#".
			awk 'NR > 2 { if (!/^#/) exit; sub(/^# ?/, ""); print }' "${BASH_SOURCE[0]}"
			return 0
			;;
		*) die "unknown argument '$1' (see --help)" ;;
		esac
		shift
	done
	require_tools
	if [ -z "$action" ]; then
		if [ -f $ETC/setup.conf ] && [ -f $UNIT ]; then action=update; else action=install; fi
	fi
	[ "$action" = update ] || [ -z "$RECOVERY_KEY_FILE" ] || die "--recovery-key-file is for updates"
	[ "$action" = install ] || [ -z "$HOST_ARG" ] || die "the host name is fixed: existing passkeys depend on it"
	case $action in
	install)
		[ ! -f $UNIT ] || die "already installed"
		do_install
		;;
	update) do_update ;;
	rollback) do_rollback ;;
	esac
}

# settings.sh sources this file for the functions above.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
