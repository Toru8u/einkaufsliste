# Einkaufsliste

**Version:** 1.0.4 · **Lizenz:** [MIT](LICENSE) · **GitHub:** [Toru8u/AntigravityEinkaufsliste](https://github.com/Toru8u/AntigravityEinkaufsliste)

Eine schlanke Einkaufslisten-App auf Basis von [Flet](https://flet.dev/) für Desktop und Android, die eine ausgewählte Todoist-Aufgabe und deren Unteraufgaben als Einkaufsliste verwaltet.

## Funktionen

- **In-App-Einrichtung:** Todoist API-Token eingeben, offene Aufgaben laden und die gewünschte Einkaufslisten-Aufgabe (z. B. 🛒 Einkaufswagen) bequem per Klick auswählen.
- **Automatische Produkt-Emojis:** Ergänzt bekannte Artikel beim Hinzufügen oder Sortieren automatisch um passende Emojis.
- **Supermarkt-Sortierung:** Sortiert Artikel per Todoist Sync API nach frei priorisierbaren Kategorien (Obst & Gemüse, Kühlregal, Drogerie usw.).
- **Schnellauswahl & Autovervollständigung:** Häufig gekaufte Artikel als konfigurierbare Favoriten-Chips mit einem Tipp hinzufügen oder per `+` die Menge erhöhen.
- **Aufräumen:** Abgeschlossene Unteraufgaben der Einkaufsliste bei Bedarf gesammelt und endgültig aus Todoist entfernen.

## Web-App (GitHub Pages)

Die App läuft ohne Installation direkt im Browser (inkl. iPhone/iOS „Zum Home-Bildschirm“) und kommuniziert mit deinem eigenen, lokal im Browser gespeicherten Token direkt mit der Todoist API:

- **PWA öffnen:** https://toru8u.github.io/AntigravityEinkaufsliste/

## Downloads

Fertige Builds für **Android (APK)**, **Windows**, **Linux** und **macOS** werden automatisch über GitHub Actions erstellt und unter [Releases](https://github.com/Toru8u/AntigravityEinkaufsliste/releases) bereitgestellt.

### macOS-Hinweis (Gatekeeper)

Da das macOS-App-Bundle nicht von Apple notarisiert/signiert ist, blockiert macOS Gatekeeper den ersten Start nach dem Entpacken der ZIP-Datei unter Umständen. Entferne in diesem Fall im Terminal einmalig das Quarantäne-Attribut:

```bash
xattr -drs com.apple.quarantine Einkaufsliste.app
open Einkaufsliste.app
```

## Installation & Start

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt "flet[all]==0.28.3"
python main.py
```

Alternativ mit der Flet CLI:

```bash
flet run
```

## Konfiguration

Jede Nutzerin und jeder Nutzer verwendet den eigenen persönlichen Todoist API-Token (`Todoist → Einstellungen → Integrationen → Entwickler`).

### Option 1: Direkt in der App (empfohlen für Desktop & Mobil)

1. App starten (beim ersten Start ohne Konfiguration öffnet sich der Einrichtungsdialog automatisch; später erreichbar über **Einstellungen → Todoist-Verbindung**).
2. Deinen **Todoist API-Token** eingeben und auf **„Aufgaben laden“** klicken.
3. Deine Einkaufslisten-Aufgabe aus der Liste anklicken (oder filtern) und mit **„Speichern“** übernehmen.

Die Einstellungen werden lokal in `page.client_storage` gespeichert.

### Option 2: `.env`-Datei oder Umgebungsvariablen (Desktop)

Für den Desktop-Einsatz können `TODOIST_API_TOKEN` und optional `TODOIST_SHOPPING_TASK_ID` auch über Umgebungsvariablen oder eine lokale `.env`-Datei bereitgestellt werden:

```bash
cp .env.example .env
```

Anschließend die Werte in `.env` eintragen. `.env` steht in `.gitignore` und wird nicht ins Repository übernommen. Gespeicherte Werte aus der App haben Vorrang vor `.env` bzw. Umgebungsvariablen.

## Tests ausführen

```bash
.venv/bin/python -m unittest discover -v
```

## Rechtlicher Hinweis

Dies ist ein **inoffizielles Open-Source-Community-Projekt** und steht in keiner Verbindung zu Doist Inc. oder Todoist und wird von Doist weder unterstützt noch gesponsert. Die Nutzung erfolgt über deinen eigenen Todoist-Account im Rahmen der jeweiligen Todoist-Nutzungsbedingungen.

## Lizenz

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE).
