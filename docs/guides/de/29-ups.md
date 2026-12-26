---
title: USVs über NUT
---

# USVs über NUT [Geprüft gegen einen simulierten NUT-Server, nicht gegen eine echte USV]

Der Manager liest USVs (Akku-Puffer) über das Netzwerk von einem [NUT](https://networkupstools.org/)-Server ab: Netz oder Akku, Akkustand, Restlaufzeit, Auslastung, „Akku fast leer“ und „Akku tauschen“. Er **liest nur**. Der Client kennt `STARTTLS`, `USERNAME`, `PASSWORD`, `LIST UPS`, `LIST VAR` und `LOGOUT`; es gibt keinen Befehl, der einen Wert setzt, einen USV-Befehl auslöst oder etwas herunterfährt.

Nicht enthalten: USVs, die ohne NUT per USB angeschlossen sind, und das Herunterfahren von Servern.

## USV einbinden

**USVs** öffnen und **USV einbinden** wählen. Adresse und Port (Vorgabe 3493) des NUT-Servers eingeben, suchen, die gewünschten USVs ankreuzen und je USV die Server, die daran hängen; weitere Geräte (Router, Switch) kommen in das freie Feld. Der NUT-Server muss Verbindungen vom Rechner des Managers annehmen.

Einbinden, ändern und entfernen dürfen Administratoren. Betreiber und Betrachter können nur ansehen: Die Seite bietet ihnen keine Aktionen an und sagt, wer ändern darf. `GET /api/v1/ups` nennt dafür `canCreate`, `canUpdate` und `canDelete`.

## Benutzer, Passwort und Verschlüsselung

Beides ist freiwillig. Die meisten NUT-Server lassen jeden lesen und prüfen beim Lesen kein Passwort. Eine gelungene Suche beweist also nicht, dass das Passwort stimmt.

- Das Passwort wird nur gesendet, wenn der Server ohne es das Ablesen verweigert.
- Das Passwort wird mit dem Datenschlüssel des Managers verschlüsselt gespeichert. Es wird nie von der API geliefert, in der Oberfläche gezeigt, protokolliert oder über MCP weitergegeben.
- Bietet der Server `STARTTLS` an, nutzt der Manager es und merkt sich das Zertifikat vom Speichern. Ein anderes Zertifikat oder ein Server ohne Verschlüsselung beendet das Ablesen. Ein neues Zertifikat (oder der Wegfall der Verschlüsselung) gilt erst, wenn du es unter „Ändern“ ausdrücklich bestätigst; ein gespeichertes Passwort muss dabei neu eingegeben werden. Beim allerersten Speichern kann der Manager das Zertifikat nicht prüfen: Wer in diesem Moment im Netz dazwischensitzt, wird als Server angenommen.
- Ohne Verschlüsselung fragt die Oberfläche, bevor ein Passwort gespeichert wird.
- Ein gespeichertes Passwort wird nur für dieselbe Adresse, denselben Port und Benutzer verwendet.

## Benachrichtigungen

Die eingebauten Alarmregeln `ups-on-battery`, `ups-battery-low`, `ups-battery-replace` und `ups-unreachable` nutzen die normalen Benachrichtigungswege. Ein Stromausfall wird mit der ersten Ablesung gemeldet, die ihn zeigt (der Manager liest alle 5 Sekunden). „Strom ist wieder da“ kommt nach einer Minute stabilem Strom und nennt die Zahl der kurzen Unterbrechungen dazwischen, damit Flackern den Eingang nicht füllt.

## MCP

`cli mcp` ist ein Model-Context-Protocol-Server über stdio mit der Sitzung des aktuellen CLI-Kontexts (siehe [CLI-Anleitung](20-cli.md)) und damit mit den Rechten dieses Kontos. Werkzeuge: `ups_list`, `ups_discover`, `ups_add`, `ups_update`, `ups_remove`. `ups_discover` lässt die Beschreibungstexte des NUT-Servers weg, weil fremder Text keinen Assistenten steuern soll. Lehnt der Manager ab (zum Beispiel, weil der Server schon eingebunden ist), nennt die Antwort den Grund und den nächsten Schritt. Keines nimmt ein Passwort an; Server mit Passwort werden in der Oberfläche eingebunden.

## API

`GET /api/v1/ups`, `POST /api/v1/ups/probe`, `POST /api/v1/ups`, `PUT` und `DELETE /api/v1/ups/{id}`; siehe `api/openapi.yaml`.

## Test

`tests/nut/run.sh` startet zwei NUT-Server mit dem Treiber `dummy-ups` auf `127.0.0.1` (einer mit `STARTTLS`), ohne Benutzerkonten, und entfernt sie danach.
