---
title: Hosts und Agenten einbinden
---

# Hosts und Agenten einbinden

[Übersicht](index.md) | Zurück: [Erste Schritte](01-getting-started.md) | Weiter: [Galera-Cluster anlegen](03-create-cluster.md)

Der Manager führt nie selbst Befehle auf Hosts aus. Auf jedem eingebundenen Host läuft ein kleiner **Agent** als vom Manager bereitgestellter Swarm-Global-Service. Er führt abgesicherte Befehle aus einer Positivliste aus (Volume anlegen, Datenbankdienst starten, `grastate.dat` lesen usw.) und fasst nur Objekte an, die die Installation selbst angelegt hat (Besitz-Label).

## Swarm anbinden

In der Oberfläche: Seite **Swarms**, Abschnitt „Swarm verbinden“: Anzeigename und Docker-Endpunkt (`unix:///var/run/docker.sock`), **Verbinden**, danach in der Tabelle **Synchronisieren**. Der Zustand wechselt von „Unbekannt“ auf „Gesund“, und die Seite **Server** zeigt jeden Knoten als „noch nicht eingerichtet“ [Lab-VMs]. Dasselbe über die API:

`POST /api/v1/swarms` mit dem Docker-Endpunkt (E4: `unix:///var/run/docker.sock` auf einem Swarm-Manager-Knoten), dann `POST /api/v1/swarms/{id}/sync`. Der Swarm steht auf `healthy`, `GET /api/v1/hosts` listet Knoten mit Rolle, CPUs, Speicher und Docker-Version [Lab-VMs] (3 Knoten). Die Anbindung an eine entfernte, gegenseitig authentifizierte Docker-API ist ein offener Entwurfspunkt (P04) [Ungetestet]. Eine Docker-Version außerhalb der Kompatibilitätsmatrix (nur Docker 29.x) wird markiert [Fakes].

## Die Seite Server

Die Server sieht, wer mindestens die Rolle **Betrachter** hat. Ohne sie sagt die Seite das und wer die Rolle vergibt (`GET /api/v1/hosts` antwortet dann mit `withheld: true`).

Die Seite **Server** (früher „Hosts“) zeigt alle Server als Karte mit ihren Diensten und Verbindungen: gemeinsames Netz, Datenbank-Abgleich und von außen erreichbare Ports. Ab fünf Servern steht statt einer Linie je Paar eine nummerierte Linie je Gruppe verbundener Server neben der Liste. Der Reiter **Auslastung** zeigt, wann die Server in den letzten 24 Stunden zu tun hatten; eine angetippte oder mit den Pfeiltasten gewählte Stunde nennt ihren Wert. Ein Klick auf einen Server öffnet seine Seite: Zustand, was darauf läuft, offene Updates, Verwaltung (Einrichten, Wartung, Agent anzeigen, Server trennen) und die Auslastung im Verlauf.

Auslastung, Festplatte und Container meldet der Agent des Servers. Der Bericht ist rein lesend und enthält weder Umgebungsvariablen noch Startbefehle, Einhängepfade oder Labels. Kommt länger als eine Minute kein Bericht, steht am Server „meldet sich nicht“, und die letzten Werte sind als alt gekennzeichnet. Unbekannte Werte werden als „unbekannt“ gezeigt, nie als null. Die Berichte liegen nur im Speicher des führenden Managers; nach einem Führungswechsel kommen sie mit der nächsten Abfrage wieder. Ein Agent einer älteren Version kann nicht berichten; die Seite weist darauf hin.

Unter „Technische Angaben“ stehen Agent-Version und der Zeitpunkt, zu dem der Manager zuletzt eine Antwort dieses Agents erhalten hat (`agentVersion`, `agentSeenAt` in `GET /api/v1/hosts`, höchstens etwa einmal pro Minute gespeichert) [Fakes].

## Voraussetzungen, die Sie selbst schaffen müssen

Der Manager legt sie noch nicht an und prüft sie nicht. Fehlendes führt zu verwirrenden Fehlern (siehe [Fehlersuche](09-troubleshooting.md)).

- Auf **jedem** Host: die Verzeichnisse `/var/lib/dbcm-agent` und die konfigurierte Volume-Basis (z. B. `/var/lib/dbcm/volumes`). Sonst lehnt Swarm den Agent-Task ab (`bind source path does not exist`).
- Mindestens ein eingebundener **Swarm-Manager-Knoten** mit Agent: Worker können Dienste nicht ändern, daher gehen Dienst- und Job-Befehle an den Agenten eines Manager-Knotens.
- Images auf jedem Knoten (Registry oder `docker save | docker load` wie im Labor). Images werden per Tag oder Digest referenziert.
- Die Manager-`settings` (Installations-ID, Volume-Basis, Agent-Image, Konten, Backup-Einstellungen). Ohne sie antworten die meisten Befehle mit `409 settings_incomplete`.
- Je Cluster: ein anhängbares Overlay-Netzwerk sowie die Passwort-Secrets für root, Monitoring und Backup, alle mit dem Label `dbcm.installation=<Installations-ID>`.

## Server einrichten

1. `POST /api/v1/hosts/{id}/enroll` je Host (`id` ist die Swarm-Knoten-ID). Erfordert die Berechtigung „Host ändern“, wird auditiert. In der Oberfläche öffnen Sie auf der Seite **Server** jeden Server, drücken unter „Verwaltung“ **Einrichten** und danach auf der Seite Swarms **Agenten bereitstellen** (Schritt 2); die Meldung nennt den Agent-Dienst und wie viele Hosts das Label erhielten.
2. `POST /api/v1/swarms/{id}/agents/deploy` legt bei Bedarf den Agent-Global-Service an und setzt das Einbindungs-Label je Host. Die Antwort listet `labeled`, `unlabeled` und `failed`.
3. Jeder Agent bindet sich selbst ein: Einmal-Token als Swarm-Secret, Pinning des CA-Fingerabdrucks, Zertifikatsanforderung (CSR) und Prüfung der Quelladresse. Danach spricht der Manager per **mTLS 1.3** mit dem Agenten.

Beobachtet: drei Agenten innerhalb von 2 s eingebunden, `agentIdentity: true` [Lab-VMs]. Die Server-Seiten der Oberfläche liefen mit echtem Manager und echten Agenten auf drei Lab-VMs [Lab-VMs].

![Seite „Server“: Karte mit drei Servern, ihren Diensten und Verbindungen](../../assets/screenshots/real/real-de-hosts.png)

*Echter Screenshot der deutschen Oberfläche: echter Manager und echte Agenten auf drei Lab-VMs (E23, 2026-12-29).*

## Host sperren

In der Oberfläche heißt das auf der Seite eines Servers **Server trennen**.

`POST /api/v1/hosts/{id}/revoke` markiert den Host als gesperrt und widerruft das Agentenzertifikat. Der Leader schiebt die replizierte Sperrliste (widerrufene und ersetzte Agentenzertifikate, widerrufene Manager-Zertifikate) jetzt mit dem Befehl `set-deny-list` an jeden eingebundenen Agenten; der Agent speichert sie, und sein mTLS-Listener weist gesperrte Zertifikate ab. Ein Ende-zu-Ende-Test auf Loopback (Einbindung, Erneuerung, Verteilung, ein widerrufenes Manager-Zertifikat im TLS-Handshake abgewiesen) bestand [Fakes]. Der Weg mit einem echten Agenten auf VMs und die Zertifikatserneuerung dort wurden **nicht** geprüft [Ungetestet]. Einträge der Sperrliste werden nie bereinigt.

Um ein Manager-Replikat abzuschneiden, sperrt `POST /api/v1/settings/replicas/{id}/revoke-certificates` (Berechtigung Einstellungen ändern, auditiert, nur Leader) alle seine noch nicht abgelaufenen Manager-Zertifikate; ein Replikat im Betrieb erhält bei nächster Nutzung neue [Fakes].

## Secrets erneuern

Ein neues Datenbank-Secret für die Agenten erfordert ein Update des Agent-Dienstes. Nicht geprüft [Ungetestet].
