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


## Sprachübergreifende Datumsabnahme

`tests/multilingual-date-roundtrip.test.ts` prüft den vollständigen Ablauf Erkennen → Verschieben → simulierte anderssprachige Antwort → Rückverschieben → Rückersetzen der übrigen Tokens. Die erwarteten Datumsformen werden unabhängig vom Produktionsformatter vorgegeben.

- Alle zwölf Monate in Deutsch, Englisch, Französisch und Spanisch (48 Einzeltests).
- Französisches `1er`, Monatsabkürzungen, Unicode-Akzente und geschützte Leerzeichen, englische Ordinalzahlen und ausgeschriebene Wochentage.
- Schaltjahr, positive/negative Offsets, Jahres- und Jahrhundertwechsel sowie vollständige und unvollständige Angaben.
- Wiederholte, ausgelassene und neu aus dem Text abgeleitete Kalenderdaten; medizinische Messwerte bleiben unverändert.
- Mehrdeutige numerische Formate und widersprüchliche Wochentage werden nicht geraten; bei numerischen Formaten kann die Reihenfolge explizit eingestellt werden.

Die Browserabnahme führt zusätzlich eine simulierte französische KI-Antwort mit einem festen Versatz von 30 Tagen durch die tatsächliche Oberfläche. Die Tests simulieren KI-Antworten; sie prüfen keine Übersetzungsqualität und garantieren nicht die Erkennung beliebiger sprachlicher Datumsformulierungen. Relativausdrücke wie „gestern“, Wochen- oder Quartalsangaben sind nicht durch diesen Katalog abgedeckt.


## Internationale Kalenderdaten und negative Gegenproben

`tests/international-calendar.test.ts` ergänzt die vorherigen 69 Sprachtests um eine unabhängige Matrix für britisches Englisch (Tag–Monat), amerikanisches Englisch (Monat–Tag) und Russisch, je zwölf Monate in numerischer und ausgeschriebener Form. Die Tests verwenden den tatsächlichen Erkennungs-, Ersetzungs- und Rückersetzungsablauf, nicht nur den Parser.

- Russische Monatsnamen in Genitiv/Nominativ, Abkürzungen, Wochentage, Jahreszusätze `г.` und übliche Ordinalformen.
- ISO-Zeitstempel (nur Kalendertag wird verschoben), Jahr-zuerst-Schreibweisen, ausgeschriebene Datumsformen und eindeutige Wochentagsvalidierung.
- Verkürzte Bereiche mit gemeinsamem Monat/Jahr sowie ohne Jahr, z. B. `du 4 au 9 avril 2026`, `April 4–9, 2026`, `с 4 по 9 апреля 2026`. Beide Endpunkte werden bei Bedarf ausgeschrieben, damit Monats- und Jahresgrenzen nicht verloren gehen.
- Explizite Wochen-/Quartalsangaben mit Jahr und andere Teilperioden ohne bestimmten Tag werden als reversible Tokens geschützt, nicht willkürlich auf einen Kalendertag abgebildet.
- Gegenproben für Labor- und Messwerte, Dosierungen, Währungen, Dezimalzahlen, Brüche, Uhrzeiten, Blutdruck, Versionen, IPs, Kennnummern, Aufzählungen, Patientenzahlen und gewöhnliche Modalverben. Die DATE-Kategorie muss in diesen Fällen leer bleiben; unabhängige NUMBER-/ID-/TIME-Regeln dürfen weiterhin greifen.
- Relative Angaben wie „vor drei Tagen“, „yesterday“, „il y a 3 jours“, „hace 3 días“ und „3 дня назад“ bleiben unverändert: ohne expliziten Referenzzeitpunkt ist keine sichere Verschiebung möglich. Solche Angaben können indirekt identifizieren und müssen manuell geprüft werden.
- Mehrdeutige US-/UK-Zahlenformate bleiben unverändert mit Warnhinweis, sofern keine explizite Reihenfolge ausgewählt oder ein eindeutiger Wochentag vorhanden ist. Bei gleichem Tag/Monat kann die Format-Reihenfolge weiterhin mehrdeutig sein.

Nicht jede denkbare natürliche Datumsbeschreibung ist algorithmisch eindeutig. Ausgeschriebene Zahlwörter, Festtage, Jahreszeiten, ungefähre Zeiträume und relative Angaben sind kein garantiert abgedeckter Erkennungskatalog. Die Tests verwenden künstliche Daten und simulierte KI-Antworten; keine personenbezogenen Daten verlassen den Browser.
