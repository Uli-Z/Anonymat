# Anonymat 2.1.0-alpha.5

Fünfte Alpha zur manuellen Abnahme / Fifth preview for manual acceptance testing. Stable 2.0.1 remains unchanged.

## Deutsch

- Ortsnamen in Bindestrich-Komposita wie Bremen-Ost werden erkannt. Plausible Namen in bestimmten zusammengeschriebenen Komposita werden zur Prüfung vorgeschlagen.
- Europäische Datumsreihenfolge als Standard; wahlweise US-Format ausschließlich bei hinreichend eindeutig englischem Text. Original und KI-Antwort werden unabhängig voneinander bewertet. Eindeutige bekannte Datumszuordnungen haben Vorrang; echte Mehrdeutigkeiten werden markiert.
- Ungefähre Monatsangaben wie Anfang August werden als Kalenderintervalle verschoben und in ähnlich grober Form ausgegeben. Die ursprüngliche Zuordnung bleibt im Arbeitsspeicher; Rückführung auch bei Übersetzung ins Französische, Englische, Spanische oder Russische.
- Beschleunigung der Datums- und Spracherkennung: keine erneute Sprachanalyse pro Fundstelle; effizientere Prüfung überlappender Daten. Belastungstests für große Texte und zahlreiche Monatsangaben.
- Alle Funktionen der Alpha 4 bleiben enthalten.

**Einschränkungen:** Monatsangaben bleiben gerundet; unveränderte oder nicht eindeutig reversible Perioden werden als Platzhalter geschützt. Die Heuristik erkennt nicht jede Sprache oder jeden Eigennamen sicher. Die vollständige Ausgabe stets manuell prüfen.

## English

- Recognizes place names in hyphenated compounds such as Bremen-Ost; suggests review of selected plausible unhyphenated compounds.
- European day/month/year by default; optional US ordering for confidently English text only. Source and AI response are evaluated independently. Unique known date mappings take precedence; real ambiguity is flagged.
- Approximate month expressions are shifted as calendar intervals and rendered with comparable precision. Original mappings remain in session memory, including multilingual restoration.
- Faster date and language analysis with one language inference per scan and efficient overlap checks; large-document and month-heavy regression benchmarks.
- Includes all previous alpha 4 features.

**Limitations:** Coarse dates remain approximate; unchanged or ambiguous periods use reversible tokens. Heuristics cannot guarantee complete detection or anonymization. Always review the entire output before external use. Explicitly remembered terms are stored unencrypted in the local browser profile, subject to browser storage restrictions.

Download `anonymat-2.1.0-alpha.5.html` and open it directly in a modern browser. No installation required.

Stable: https://uli-z.github.io/Anonymat/
Alpha: https://uli-z.github.io/Anonymat/alpha/
