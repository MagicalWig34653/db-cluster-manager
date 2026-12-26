#!/bin/sh
# Starts two NUT test servers (one plain, one with STARTTLS) on 127.0.0.1,
# runs the given command against them and removes them again.
#
#   tests/nut/run.sh go test -count=1 -run Real ./internal/nut/
#
# The command sees NUT_TEST_ADDR / NUT_TEST_CONTAINER (plain) and
# NUT_TEST_TLS_ADDR / NUT_TEST_TLS_CONTAINER.
set -eu
dir=$(cd "$(dirname "$0")" && pwd)
plain=dcm-nut-test-$$
tls=dcm-nut-test-tls-$$
trap 'docker rm -fv "$plain" "$tls" >/dev/null 2>&1 || true' EXIT INT TERM
docker build -q -t dcm-nut-test "$dir" >/dev/null
docker run -d --name "$plain" -p 127.0.0.1:13493:3493 dcm-nut-test >/dev/null
docker run -d --name "$tls" -e NUT_TEST_TLS=1 -p 127.0.0.1:13494:3493 dcm-nut-test >/dev/null
for c in "$plain" "$tls"; do
  for _ in $(seq 1 60); do
    if docker exec "$c" upsc rack@127.0.0.1 ups.status >/dev/null 2>&1; then continue 2; fi
    sleep 1
  done
  docker logs "$c" >&2
  exit 1
done
NUT_TEST_ADDR=127.0.0.1:13493 NUT_TEST_CONTAINER=$plain \
NUT_TEST_TLS_ADDR=127.0.0.1:13494 NUT_TEST_TLS_CONTAINER=$tls "$@"
