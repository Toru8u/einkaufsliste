# Einkaufsliste

**Version:** 1.4.1 · **Lizenz:** [MIT](LICENSE) · **GitHub:** [Toru8u/AntigravityEinkaufsliste](https://github.com/Toru8u/AntigravityEinkaufsliste)

Eine schlanke **PWA-First**-Alltags-App auf Basis von Todoist für **🛍️ Einkaufen**, **🧼 Haushalt** und **👩‍🍳 Essensplan**. Die frühere Flet-App (Desktop/Android) ist auf Stand v1.0.4 eingefroren — es werden keine neuen nativen Builds mehr erstellt.

## Funktionen (PWA)

- **Drei Bereiche unter einem Dach:** Schnelle Bottom-Tab-Navigation für **🛍️ Einkaufen**, **🧼 Haushalt** und **👩‍🍳 Essensplan** mit offenen-Aufgaben-Badges.
- **Abhaken & Wieder-Aktivieren:** Aufgaben lassen sich direkt per Kreis abhaken, landen ausgegraut im auf-/zuklappbaren Bereich **„Erledigt (N)“** und können jederzeit wieder geöffnet werden. Bereits abgehakte Einkaufsartikel werden beim erneuten Hinzufügen automatisch reaktiviert statt dupliziert.
- **In-App-Einrichtung inkl. „Neu anlegen“:** Todoist API-Token eingeben, Aufgaben & Projekte laden und die drei Elternaufgaben auswählen — oder fehlende Aufgaben direkt aus der App im gewünschten Todoist-Projekt anlegen.
- **Automatischer Einstellungs-Sync:** Listen-Zuordnungen, Favoriten, Kategorien-Reihenfolge und Auto-Sort werden als kompakter Block (`[einkaufsliste-config:v1]`) in der Beschreibung der Einkaufs-Aufgabe synchronisiert (bestehender Beschreibungstext bleibt erhalten; der API-Token wird niemals synchronisiert).
- **Einkaufen-Komfort:** Klickbares nächstes Einkaufsdatum (inkl. Uhrzeit & Wiederholung), automatische Produkt-Emojis, Supermarkt-Sortierung per Todoist Sync API, Favoriten-Chips, Autovervollständigung, Mengen-`+`, zuschaltbare Preisabschätzung (inkl. Mengen wie `2x`, `3x`, `4x` und synchronisierten eigenen Preisen) und gesammeltes endgültiges Löschen erledigter Unteraufgaben.
- **Haushalt-Komfort:** Prioritäten (P1–P4) mit farbigen Abhak-Kreisen, automatische Gruppierung (*Überfällig*, *Heute*, *Geplant*, *Ohne Datum*), Live-Filter-Chips, 1-Klick-Planen/Umplanen, mehrzeilige Beschreibungen mit klickbaren Links sowie Erstellen/Bearbeiten mit allen Details.
- **Essensplan-Komfort:** Chronologische Tages-Ansicht (plus *💡 Ideen & Ungeplant*), direkte Rezept-Buttons (`🔗 Rezept öffnen ↗`) für rohe URLs und Todoist-Markdown-Links, 7-Tage-Schnellplaner, Filter-Chips (*Alle*, *Diese Woche*, *Ideen*, *Mit Link*) und heutiges Gericht direkt im Header.

## Web-App (GitHub Pages)

Die App läuft ohne Installation direkt im Browser (inkl. iPhone/iOS „Zum Home-Bildschirm“) und kommuniziert mit deinem eigenen, lokal im Browser gespeicherten Token direkt mit der Todoist API:

- **PWA öffnen:** https://toru8u.github.io/AntigravityEinkaufsliste/

## Eingefrorene Desktop-/Android-Version (v1.0.4)

Die Flet-Version wird nicht weiterentwickelt. Ältere Builds bleiben bei Bedarf unter [Releases](https://github.com/Toru8u/AntigravityEinkaufsliste/releases) verfügbar.

## Tests ausführen

```bash
# Python-Tests (Katalog- & Regelbasis)
.venv/bin/python -m unittest discover -v

# PWA-Logik-Tests (Node.js)
node --test tests/web/*.test.js
```

Nach Änderungen an den Python-Katalogregeln oder der Version in `pyproject.toml` den Web-Katalog neu erzeugen:

```bash
.venv/bin/python web/export_catalog.py
```

## Rechtlicher Hinweis

Dies ist ein **inoffizielles Open-Source-Community-Projekt** und steht in keiner Verbindung zu Doist Inc. oder Todoist und wird von Doist weder unterstützt noch gesponsert. Die Nutzung erfolgt über deinen eigenen Todoist-Account im Rahmen der jeweiligen Todoist-Nutzungsbedingungen.

## Lizenz

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE).
