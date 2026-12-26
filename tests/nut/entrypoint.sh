#!/bin/sh
# Writes the configuration of the test server and runs upsd in the foreground.
# NUT_TEST_TLS=1 adds STARTTLS with a throwaway self-signed certificate.
set -eu
cd /etc/nut
printf 'MODE=netserver\n' > nut.conf
{
  printf 'pollinterval = 1\nmaxretry = 1\n'
  for name in rack office; do
    printf '[%s]\n driver = dummy-ups\n port = %s.dev\n mode = dummy-once\n desc = "Test UPS %s"\n' "$name" "$name" "$name"
  done
} > ups.conf
printf 'ups.status: OL\nbattery.charge: 100\nbattery.runtime: 1800\nups.load: 23\n' > rack.dev
# Deliberately almost empty: values a device does not report stay unknown.
printf 'ups.status: OL\n' > office.dev
printf 'LISTEN 0.0.0.0 3493\nMAXAGE 5\nMAXCONN 64\n' > upsd.conf
: > upsd.users
if [ "${NUT_TEST_TLS:-}" = 1 ]; then
  mkdir -p certs
  certutil -N -d certs --empty-password
  head -c 64 /dev/urandom > /tmp/noise
  certutil -S -d certs -n nut-test -s CN=nut-test -x -t CT,, -k rsa -g 2048 -z /tmp/noise >/dev/null
  printf 'CERTPATH /etc/nut/certs\nCERTIDENT "nut-test" ""\n' >> upsd.conf
  chmod 755 certs
  chmod 644 certs/*
fi
chmod 644 ./*.dev ./*.conf upsd.users
mkdir -p /run/nut
upsdrvctl -u root start
exec upsd -F -u root
