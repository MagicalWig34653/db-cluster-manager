---
title: Benutzerhandbuch (Deutsch)
---

# Benutzerhandbuch (Deutsch)

Diese Anleitungen beschreiben, was die Software **heute** kann. Es handelt sich um Vorabsoftware: Nichts lief auf einem Produktiv-Swarm, der erste Swarm-Test hat nicht begonnen. Jede Funktion trägt eine Prüfstufe, entnommen aus [STATUS.md](../../STATUS.md) und den Laborergebnissen in [tests/p0/results](../../../tests/p0/results/e4-manager-galera.md).

English version: [User guides (English)](../en/index.md). Technische Details (englisch): [INSTALL.md](../../INSTALL.md), [KONZEPT.md](../../KONZEPT.md), [api/openapi.yaml](../../../api/openapi.yaml).

Die neueste veröffentlichte Version ist [v0.2.0](https://github.com/MagicalWig34653/db-cluster-manager/releases/tag/v0.2.0) (24.12.2026); `main` ist weiter. Downloads prüfst du nach der [Release- und Prüfregel](../../RELEASING.md).

## Manager auf einem Server installieren

Ein eigener kleiner Linux-Server (systemd, amd64 oder arm64), möglichst keiner der beobachteten. Release-Archiv dort entpacken, dann:

```sh
sudo ./deploy/setup.sh                  # installieren; aus einem neueren Archiv: aktualisieren
sudo /opt/dbcm/settings.sh              # Einstellungen ansehen
sudo /opt/dbcm/settings.sh port 8443    # eine ändern: port, backup-dir, backup-hours, backup-keep
sudo /opt/dbcm/setup.sh rollback        # zurück zur Version vor dem letzten Update
```

Vor der ersten Anmeldung sind einmalig vier Schritte nötig. `setup.sh` zeigt sie am Ende mit deinem Servernamen, der Adresse und deinem Benutzer an; unten stehen `SERVER` (Name), `ADRESSE` (IP) und `BENUTZER` (dein Login auf dem Server) als Platzhalter.

**1. Name auf den Server zeigen lassen:** im DNS eintragen. Ohne DNS auf Mac oder Linux: `echo 'ADRESSE SERVER' | sudo tee -a /etc/hosts`.

**2. Zertifikat und Wiederherstellungsschlüssel auf deinen Rechner holen.** Den Schlüssel darf auf dem Server nur root lesen, deshalb erst eine Kopie für deinen Benutzer anlegen:

```sh
# auf dem Server
sudo install -m 0600 -o BENUTZER -t ~BENUTZER /etc/dbcm/tls/ca.crt /etc/dbcm/recovery.key
# auf deinem Rechner
scp BENUTZER@ADRESSE:ca.crt BENUTZER@ADRESSE:recovery.key .
# wieder auf dem Server: Kopien entfernen
sudo rm ~BENUTZER/ca.crt ~BENUTZER/recovery.key
```

Meldest du dich direkt als `root` an, genügt auf deinem Rechner: `scp root@ADRESSE:/etc/dbcm/tls/ca.crt root@ADRESSE:/etc/dbcm/recovery.key .`

**3. Dem Zertifikat vertrauen** (ohne das geht die Anmeldung mit Passkey nicht):

- Mac (Safari, Chrome): im Ordner mit der Datei `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ca.crt`
- Windows: als Administrator `certutil -addstore -f Root ca.crt`
- iPhone und iPad: `ca.crt` hinschicken (AirDrop), unter Einstellungen > Allgemein > VPN und Geräteverwaltung installieren, danach unter Einstellungen > Allgemein > Info > Zertifikatsvertrauenseinstellungen einschalten. Der Servername muss dort über DNS auflösbar sein.

**4. `recovery.key` sicher aufheben,** an einem Ort außerhalb des Servers, zum Beispiel im Passwortmanager. Ohne ihn lässt sich keine Sicherung lesen.

Das Setup-Token für den ersten Administrator steht ebenfalls am Ende der Ausgabe von `setup.sh`.

Ein erneuter Aufruf von `setup.sh` mit derselben Version ist unbedenklich: `rollback` führt weiterhin zur Version vor dem letzten Update. Beim Zurückrollen bleiben die Daten; Einstellungen, die du nach dem Update geändert hast, gehen verloren. Sicherungen des Managers liegen in `/var/backups/dbcm`. Sicherungen aus v0.2.0 werden nach dem Update abgelehnt; das Update sichert deshalb sofort neu. Zurückspielen: [englische Anleitung](../../INSTALL.md#one-server-with-setupsh). Die veröffentlichten Versionen (bis v0.2.0) enthalten `setup.sh` noch nicht; das Release-Verzeichnis baust du bis dahin aus dem Repository.

## Prüfstufen

| Stufe | Bedeutung |
| --- | --- |
| **[Lab-VMs]** | Lief mit echtem Manager, echten mTLS-Agenten und echtem MariaDB 11.4 auf dedizierten Lima-VMs (arm64), ein- bis wenige Male beobachtet (Experimente E1-E6). Kein Produktionsnachweis. |
| **[Fakes]** | Implementiert und nur gegen Fakes unit-getestet (Fake-Docker, Fake-Agenten, In-Memory-Speicher, `httptest`). Nie gegen die echte Umgebung gelaufen. Bis zu einem Laborlauf nicht vertrauen. |
| **[Ungetestet]** | Entwurf oder Codepfad ohne jeden Test des echten Verhaltens, oder nicht implementiert. |

Haben Teile einer Funktion verschiedene Stufen, sind sie einzeln gekennzeichnet.

## Anleitungen

1. [Erste Schritte und Installation](01-getting-started.md)
2. [Hosts und Agenten einbinden](02-hosts-and-agents.md)
3. [Galera-Cluster anlegen](03-create-cluster.md)
4. [Zustand und Alarme](04-health-alerts.md)
5. [Backups und Wiederherstellung](05-backup-restore.md)
6. [Knotenersatz](06-node-replacement.md)
7. [Wiederherstellung nach Totalausfall mit Freigabe](07-full-outage-recovery.md)
8. [Sicherheitsmodell](08-security-model.md)
9. [Fehlersuche](09-troubleshooting.md)
10. [Bekannte Grenzen](10-known-limits.md)
11. [Betriebshandbuch](11-operator-runbook.md)
12. [Konfigurationsreferenz](12-configuration-reference.md)
13. [Image-Builds und Registries (Entwurf)](13-image-builds.md)
14. [Dienste (Entwurf)](13-services.md)
15. [Reaktion auf Schwachstellen](15-vulnerability-response.md)

Lesereihenfolge für einen ersten Test: 1, 2, 3, danach 10, bevor Sie irgendetwas vertrauen.

- [16 — Kubernetes-Grundlage (nur Fakes)](16-kubernetes.md)

- [17 — Manager-HTTPS und ACME](17-manager-tls.md)

- [18 — Docker-Engine-Update-Pläne (nur Fakes und Mock)](18-docker-engine-updates.md)

- [19 — Cluster-Provisionierung (experimentell)](19-provisioning.md)

- [20 — Operator-CLI (nur Fakes)](20-cli.md)

- [21 — Notfallwiederherstellung und Backup-Kopien (nur Fakes)](21-disaster-recovery.md)

- [23 — Betriebssystem-Patch-Management (experimentell)](23-patch-management.md)
- [22 — Restic-Backups einzelner Hosts (nur Fakes)](22-restic.md)
- [24 — Agent-Laufzeiten und Fähigkeiten (nur Fakes)](24-agent-runtimes.md)
- [25 — Image-Updates (nur Fakes)](25-image-updates.md)
- [26 — Image-Composer (nur Fakes und Mock)](26-image-composer.md)
- [27 — Frischen Server aufnehmen (nur Simulation)](27-fresh-server-bootstrap.md)
- [28 — Optionale Module (nur Fakes)](28-modules.md)
- [29 — USVs über NUT (simulierter NUT-Server)](29-ups.md)
