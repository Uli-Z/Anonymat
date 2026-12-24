# Anonymat 2.1.0-alpha.9

## Deutsch

- „PDK-Anlage“ bleibt vollständig stehen. Die Erkennung deutet „PD“ hier nicht mehr als akademischen Titel.
- Ein plausibles Datum wie „10.12“ wird auch ohne Schlusspunkt am Zeilenanfang und im deutschen Fließtext erkannt. Eindeutige Messwerte bleiben ausgenommen. Im englischen Fließtext kann „10.12“ eine Dezimalzahl bleiben.
- Wenn ein konkreter Tag verschoben wurde, rechnet Anonymat neue Daten in der KI-Antwort standardmäßig auch bei fehlenden Markierungen zurück. Bei bekannten Jahreszahlen gilt das für dasselbe und die beiden angrenzenden Kalenderjahre. Die hervorgehobenen Stellen lassen sich einzeln korrigieren. Über „Neue Daten auch ohne Markierung zurückverschieben“ lässt sich die frühere, strengere Regel wieder einschalten.

**Grenzen.** Unabhängige Termine können mitverschoben werden. Bitte abgeleitete Daten vor dem Kopieren prüfen, besonders bei fehlendem Jahr, Sprachwechseln und mehrdeutigen Zahlenformaten.

**Prüfung.** Die Veröffentlichung setzt erfolgreiche Typprüfung, Regressionstests, Einzeldatei-Build und Browsertests mit kleinen und vollständigen Wörterbüchern voraus.

## English

- “PDK-Anlage” stays intact. The name detector no longer treats “PD” in this abbreviation as an academic title.
- Valid day.month dates such as “10.12” work without a trailing period at line starts and in German prose. Explicit measurements remain excluded. English prose can retain decimal values.
- After shifting a specific day, Anonymat now reverses new dates in AI replies even if markers were dropped. When shifted years are known, this covers those years and their adjacent calendar years. Review or correct individual highlights. Turn off “Shift new dates back even without markers” to require markers for new dates again.

**Limitations.** Independent dates may also shift. Check derived dates before copying, especially when years are missing, languages change or numeric formats are ambiguous.

**Verification.** Publication requires passing type checks, regression tests, single-file builds and browser tests with both bundled and full dictionaries.
