#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
#
# Changes a setting of an installation made with setup.sh.
#
#   sudo /opt/dbcm/settings.sh                 show the settings
#   sudo /opt/dbcm/settings.sh NAME VALUE      change one and restart
#
# NAME: port          HTTPS port of the web UI
#       backup-dir    directory the backups are written to
#       backup-hours  hours between automatic backups
#       backup-keep   number of backups kept
set -eu -o pipefail

# shellcheck source=deploy/setup.sh
. "$(dirname "${BASH_SOURCE[0]}")/setup.sh"

number() { [[ $2 =~ ^[1-9][0-9]{0,4}$ ]] && [ "$2" -le "$3" ] || die "$1 must be a number from 1 to $3"; }

require_tools
load_conf
if [ $# = 0 ]; then
	printf 'port          %s\nbackup-dir    %s\nbackup-hours  %s\nbackup-keep   %s\naddress       %s\n' \
		"$PORT" "$BACKUP_DIR" "$BACKUP_HOURS" "$BACKUP_KEEP" "$(origin_url)"
	exit 0
fi
[ $# = 2 ] || die "usage: settings.sh NAME VALUE"
case $1 in
port)
	number port "$2" 65535
	PORT=$2
	;;
backup-hours)
	number backup-hours "$2" 8760
	BACKUP_HOURS=$2
	;;
backup-keep)
	number backup-keep "$2" 1000
	BACKUP_KEEP=$2
	;;
backup-dir)
	[[ $2 =~ ^/[A-Za-z0-9._/-]+$ ]] || die "backup-dir must be an absolute path without spaces"
	case $(realpath -m "$2")/ in
	/ | /home/* | /root/* | /tmp/* | /var/tmp/* | /etc/* | /usr/* | "$DATA"/*) die "backup-dir cannot be $2; use for example /srv/dbcm-backups" ;;
	esac
	[ ! -d "$2" ] || [ -z "$(ls -A "$2")" ] || [ "$(stat -c %U "$2")" = dbcm ] || die "$2 is not empty and belongs to someone else"
	BACKUP_DIR=$(realpath -m "$2")
	;;
*) die "unknown setting '$1' (port, backup-dir, backup-hours, backup-keep)" ;;
esac

cp -p $ETC/setup.conf $STATE/setup.conf.before
save_conf
render
if start_checked; then
	say "$1 is now $2: $(origin_url)"
	[ "$1" != backup-dir ] || say "earlier backups stay in their old directory"
	exit 0
fi
cp -p $STATE/setup.conf.before $ETC/setup.conf
load_conf
render
start_checked || die "the manager does not start; see: journalctl -u $SERVICE"
die "$1 $2 did not work; the old value is in effect again"
