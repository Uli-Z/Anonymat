# Testkonzept – Anonymat 2.0

## Bestehender automatisierter Testaufbau

**Vitest:** Alle Tests unter \`tests/**/*.test.ts\` laufen mit \`npm test\` in GitHub Actions. Sie testen Datenverarbeitung ohne DOM und ohne echte Personendaten.

**Playwright:** \`tests/e2e/*.spec.ts\` starten den tatsächlich erzeugten **file://-Single-HTML-Build** unter Chrome. Der Workflow baut zuerst die HTML-Datei, prüft Einzeldatei/keine CDN-Skripte, und testet erst danach Auswahl, Menü, Ignorieren, Mehrfachnamen und Rückübersetzung.

**Übersetzungsverträge:** \`tests/fixtures/translation/roundtrip.json\` enthält eigens erstellte deutsche Quellen und **simulierte** englische/französische/spanische KI-Antworten. Die Rückübersetzung muss die genauen Originalwerte in der veränderten Satzreihenfolge, Grammatik und Zeichensetzung wiederherstellen. Das überprüft Tokenstabilität und Mapping; es führt **keine reale KI-Übersetzung** aus und bewertet keine sprachliche Qualität.

**Datumstests:** \`tests/fixtures/translation/future-date-cases.json\` ist ein fachlicher Abnahmekatalog für DE/EN/FR/ES mit Schaltjahr, Jahreswechsel und sprachabhängigen Datumsformaten. \`tests/dates.test.ts\` führt diese Fälle jetzt aus und prüft zusätzlich mehrsprachige Wochentage, Mehrdeutigkeit, manuelle Regeln und den Umgang mit abgeleiteten oder mehrdeutigen Datumsangaben. \`tests/partial-dates.test.ts\` testet Tag/Monat ohne Jahr, Monat/Jahr, Monatsnamen, explizite Bezugsjahre, sichere Token-Fallbacks, mehrsprachige Rückführung und Zählung fehlender/doppelter Angaben.

**Last- und Unicode-Tests:** \`tests/term-index.test.ts\` misst künstliche längere Texte und viele Begriffe. Die Zeitschranke ist großzügig, um CI-Schwankungen zu tolerieren; engeres Performanceprofiling soll gesondert erfolgen.

## Prüfschwerpunkte

- Erkennung und bewusst nicht automatisch ersetzte, unsichere Vorschläge; korrekte Kategorien und Zeichenpositionen.
- Manuelle Auswahl, Terminologie-Regeln, Ausschlüsse und Konflikte zwischen Fundstellen.
- Platzhalter, synthetische Pseudonyme und wiederherstellbare Datumsverschiebungen einschließlich unvollständiger Angaben.
- KI-Antworten, in denen ursprüngliche Werte fehlen oder neue, aus verschobenen Daten abgeleitete Daten vorkommen.
- Realistische synthetische Korpora, Lasttests, Mehrsprachigkeit und Browserinteraktionen.

## Sicherheit

Nur synthetische Daten für Tests verwenden. Keine medizinischen Originaldaten in Repository, Logausgaben oder CI. Änderungen an Ersetzungslogik brauchen mindestens einen Rückübersetzungs- und einen Konflikttest. Auf Fehler *sichtbar hinweisen*, nicht raten. Tests von verschiedenen Sprachen sind Pflicht vor Einführung weiterer Formate.

## Stabilitätsupdate: zusätzliche Regressionen

- `clinical-stability.test.ts`: medizinische Kürzel, Messwerte, Anreden, Komposita und Ortsnamen im Klinikkontext.
- `date-stability-next.test.ts`: russische Datumsangaben, ungenaue Monatsperioden, zweistellige Jahreszahlen, US-/DMY-Formate sowie klinische Dezimalwerte.
- `restore-review.test.ts`: wiederhergestellte Werte werden anhand ihrer Ausgabe-Offsets ausgeschlossen; neue Angaben, ungeklärte Platzhalter und mehrdeutige Daten bleiben markiert und unverändert. Auslassungen sind keine Warnung.
- `ai-instructions.test.ts`: optionaler englischer Clipboard-Präfix ohne Änderung des reinen Textes.
- `release-stabilization.test.ts`: Datenschutzleck im Export, unerwünschte Rückführung und Provenienz pro Fundstelle getrennt prüfen. Synthetische Fälle decken Namensvarianten, sechs Sprach-/Datumskontexte, Marker-Kollisionen und lange KI-Antworten ab. Die CI führt den Korpus mit kleinen und vollständigen Wörterbüchern aus.
- Browser: Prüfung der tatsächlichen portablen HTML-Datei inklusive Rückübersetzungsmarkierungen, erneuter Analyse bei Änderungen und selektiver Begriffs-Speicherung über Dokumentwechsel und Reload.

Die Testkorpora sind ausschließlich synthetisch. Auch bestandene Tests garantieren keine vollständige Erkennung privater Informationen. Ein persistenter Speicherstatus ist vom jeweiligen Browser abhängig; die App zeigt nur an, was die Storage API tatsächlich bestätigt.

## Lernen ohne zusätzlichen Dialog

Die Wahl „Dauerhaft merken“ ist bei der Markierung sichtbar; der Originalbegriff und die Kategorie werden erst nach ausdrücklicher Übernahme im lokalen IndexedDB-Speicher abgelegt. Ohne Auswahl gelten Markierungen nur im aktuellen Text. Eine alte Auswahl darf bei deaktiviertem Gedächtnis keine Zustimmung ersetzen. Browser-Tests prüfen die erste Speicherung, die Sammelübernahme, Dokumentwechsel, Reload und Löschen. Keine Texte oder Zuordnungstabellen werden gespeichert.

## Portabler Einstellungsspeicher

Bei file:// kann localStorage trotz erfolgreichem Schreiben nach Reload leer sein (beobachtet in CI). Der KI-Hinweis-Schalter wird deshalb zusätzlich als boolescher Wert in der getrennten IndexedDB `anonymat-preferences` gespeichert; der erfolgreich geladene IndexedDB-Wert hat Vorrang. Der Test entfernt den localStorage-Wert absichtlich vor Reload und prüft auch deaktivierte Einstellungen gegen veraltete Legacy-Werte. Bei blockiertem Speicher bleibt die Einstellung im aktuellen Fenster verwendbar. Die Datenbank enthält keine Texte, Namen oder Zuordnungen. Andere lokale Einstellungen bleiben in diesem Schritt unverändert; Browser-/Workstation-übergreifende Persistenz ist nicht garantiert.
