---
title: UPS devices through NUT
---

# UPS devices through NUT [Tested against a simulated NUT server, not a real UPS]

The manager reads UPS devices (battery backups) over the network from a [NUT](https://networkupstools.org/) server: mains or battery, battery charge, remaining runtime, load, "battery low" and "replace battery". It **only reads**. The client knows `STARTTLS`, `USERNAME`, `PASSWORD`, `LIST UPS`, `LIST VAR` and `LOGOUT`; there is no command that sets a value, runs a UPS command or shuts anything down.

Not included: UPSes attached by USB without NUT, and shutting down servers.

## Add a UPS

Open **UPS** and choose **Add UPS**. Enter the address and port (default 3493) of the NUT server, search, tick the UPSes you want and the servers each one powers; other devices (router, switch) go into the free text field. The NUT server must accept connections from the host the manager runs on.

Administrators add, change and remove. Operators and viewers can only look: the page offers them no actions and says who may change. `GET /api/v1/ups` reports this as `canCreate`, `canUpdate` and `canDelete`.

## User, password and encryption

Both are optional. Most NUT servers let anyone read and check no password for reading, so a successful search does not prove that the password is right.

- The password is only sent if the server refuses to be read without it.
- The password is stored sealed with the manager's data key. It is never returned by the API, shown in the interface, logged or passed through MCP.
- If the server offers `STARTTLS`, the manager uses it and pins the certificate it saw when the server was saved. A different certificate, or a server that stops offering encryption, stops the reading. A new certificate (or the loss of encryption) counts only after you confirm it under "Change"; a stored password has to be entered again then. At the very first save the manager cannot verify the certificate: whoever sits between it and the server at that moment is taken for the server.
- Without encryption the interface asks for consent before a password is saved.
- A stored password is reused only for the same address, port and user name.

## Notifications

The built-in alert rules `ups-on-battery`, `ups-battery-low`, `ups-battery-replace` and `ups-unreachable` use the normal notification channels. A power failure is reported with the first reading that shows it (the manager reads every 5 seconds). "Power is back" is reported after one minute of stable power and counts the short interruptions in between, so a flickering supply does not flood the inbox.

## MCP

`cli mcp` is a Model Context Protocol server on stdio with the session of the current CLI context (see [the CLI guide](20-cli.md)), so it has the rights of that account. Tools: `ups_list`, `ups_discover`, `ups_add`, `ups_update`, `ups_remove`. `ups_discover` leaves out the description texts of the NUT server, so foreign text cannot steer an assistant. A refusal (for example a server that is already watched) names the reason and the next step. None of them accepts a password; add password-protected servers in the web interface.

## API

`GET /api/v1/ups`, `POST /api/v1/ups/probe`, `POST /api/v1/ups`, `PUT` and `DELETE /api/v1/ups/{id}`; see `api/openapi.yaml`.

## Test

`tests/nut/run.sh` starts two NUT servers with the `dummy-ups` driver on `127.0.0.1` (one with `STARTTLS`), without user accounts, and removes them afterwards.
