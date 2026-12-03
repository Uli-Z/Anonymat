# Anonymat 2.1.0-alpha.6

Sechste Alpha zur praktischen Abnahme / Sixth preview for practical acceptance testing. Stable 2.0.1 remains unchanged.

## Deutsch

Diese Version konzentriert sich auf zuverlässigeres Arbeiten mit längeren medizinischen und allgemeinen Texten, weniger Unterbrechungen und sicherere Rückübersetzung.

- **Erkennung:** Verbesserte Anreden, Namen mit Initialen, Namensbestandteile und Bindestrich-Komposita. Medizinische Kürzel und typische Laborwerte werden besser vor versehentlichen Ersetzungen geschützt. Unsichere Namen bleiben Vorschläge.
- **Prüfung:** Keine automatisch aufspringenden Sammeldialoge mehr. Offene Vorschläge lassen sich einzeln, gemeinsam oder nach Kategorie übernehmen; auch einzelne Fundstellen in einer Textauswahl lassen sich bearbeiten.
- **Zahlen:** Konfigurierbare Grenze für kleine ganze Zahlen; automatische Zahlenerkennung separat abschaltbar. Manuelle Markierungen bleiben möglich.
- **Datumsverschiebung:** Auch einzelne Monatsnamen werden berücksichtigt. Verschobene Kalenderdaten werden in eckigen Klammern ausgegeben. Verbesserte Rückführung mehrsprachiger Datumsangaben; mehrdeutige oder neu hinzugekommene unmarkierte Angaben bleiben sichtbar zur Kontrolle. Fehlende Angaben in gekürzten KI-Antworten sind nicht automatisch ein Fehler.
- **KI-Anweisung:** Optionaler englischer Kopierhinweis mit Beispielen passend zu den tatsächlich verwendeten Ersetzungsarten. Standardmäßig deaktiviert. Die Einstellung wird zusätzlich lokal in IndexedDB gespeichert.
- **Lokales Lernen:** Dauerhaftes Merken unmittelbar bei der Markierung wählen, ohne zusätzlichen Dialog. Die Speicherung von Originalbegriffen wird ausdrücklich kenntlich gemacht; gespeicherte Regeln können gelöscht werden.
- **Versionsprüfung:** Im About-Dialog auf Wunsch nach stabilen Versionen oder Vorabversionen suchen. Nur ein ausdrücklicher Klick löst eine öffentliche GitHub-Abfrage aus; keine Texte, Ersetzungen oder gelernten Begriffe werden übertragen.
- **Stabilität:** Zusätzliche automatische Tests für Namen, klinische Werte, Datumsformate, Rückübersetzung, Speicherfehler, Bedienung und Offline-Nutzung.

**Prüfstatus:** Der zugrunde liegende Entwicklungsstand hat in beiden Wörterbuchvarianten die Typprüfung, 296 Unit-Tests, den Single-HTML-Build und 62 Browsertests bestanden ([CI](https://github.com/Uli-Z/Anonymat/actions/runs/46965865784)). Die Veröffentlichung des versionierten Builds setzt erneut erfolgreiche Prüfungen beider Wörterbuchvarianten voraus. Alle Testtexte sind synthetisch.

**Bekannte Einschränkungen:** Keine garantierte Anonymisierung. Automatische Erkennung und Rückführung können unvollständig sein; sämtliche Ergebnisse vor einer Weitergabe prüfen. Dauerhaft gemerkte Originalbegriffe liegen unverschlüsselt im Browserprofil. Lokale Speicherung kann je nach Browser, Datei-URL oder administrativen Vorgaben verloren gehen; vollständige Texte und Zuordnungstabellen werden nicht dauerhaft gespeichert. Die Versionsprüfung benötigt optional Internetzugang. Dies ist eine Alpha, keine stabile Freigabe.

## English

This preview focuses on reliable everyday use, fewer interruptions, and safer restoration of edited or translated texts.

- **Detection:** Improved salutations, initials, name boundaries and hyphenated compounds. Better protection against accidental masking of medical abbreviations and common lab values. Uncertain names remain review suggestions.
- **Review:** No automatic batch-review popups. Accept suggestions individually, together, or by category; edit even a single finding in a selection.
- **Numbers:** Configurable small-integer threshold and independent automatic number detection; manual markings remain possible.
- **Dates:** Standalone month names are supported; shifted calendar dates appear in square brackets. Improved multilingual restoration, with ambiguous or new unmarked dates left visible for review. Omissions in shortened AI responses are not treated as errors by themselves.
- **AI guidance:** Optional English clipboard instructions tailored to the replacement modes actually used, off by default. The preference is additionally stored in local IndexedDB.
- **Local learning:** Explicitly choose permanent remembering at the point of marking, without a second dialog. Storage of original terms is clearly disclosed, and saved rules can be deleted.
- **Version check:** Manually check stable releases or prereleases in About. Only an explicit click queries public GitHub release metadata; no text, mappings or remembered terms are transmitted.
- **Reliability:** Expanded automated regression coverage for names, clinical values, dates, restoration, storage failures, usability and offline operation.

**Verification:** The underlying development commit passed type checks, 296 unit tests, standalone HTML build and 62 browser tests in both dictionary configurations ([CI](https://github.com/Uli-Z/Anonymat/actions/runs/46965865784)). Publishing the versioned build requires fresh successful checks in both configurations. All test documents are synthetic.

**Known limitations:** Pseudonymization is not guaranteed anonymization. Detection and restoration may be incomplete; always review the entire output before external use. Explicitly remembered original terms are stored unencrypted in the browser profile. Browser, file-URL and administrative storage restrictions may cause loss of local preferences. Complete documents and replacement mappings are not persistently stored. The optional update check requires internet access. This remains an alpha preview, not a stable release.

## Download / Herunterladen

Download `anonymat-2.1.0-alpha.6.html` and open it directly in a modern browser. No installation required. A SHA-256 checksum is provided alongside the HTML.

Stable: https://uli-z.github.io/Anonymat/
Alpha: https://uli-z.github.io/Anonymat/alpha/
