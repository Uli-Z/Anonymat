# Anonymat 2.1.0-alpha.8

## Deutsch

Alpha 8 ist eine Vorabversion zur Erprobung der transparenten Rückübersetzung und der verbesserten Erkennung.

- **Nachvollziehbare Rückübersetzung.** Fundstellen sind in der KI-Antwort und im Ergebnis als wiederhergestellt, abgeleitet, prüfbedürftig oder manuell bearbeitet gekennzeichnet. Die Markierung öffnet die Zuordnung. Einzelne Stellen können auf den KI-Text zurückgesetzt, einer anderen Zuordnung zugewiesen oder frei korrigiert werden. Beim Kopieren gilt der bearbeitete Text.
- **Datumsangaben.** Bekannte verschobene Daten werden auch ohne Klammern zurückgeführt. Neue Daten werden nur mit eindeutiger Markierung abgeleitet. Unabhängige und mehrdeutige Daten bleiben zur Prüfung stehen. Gekürzte KI-Antworten dürfen Platzhalter auslassen.
- **Erkennung.** Mehrteilige Namen behalten bei synthetischen Ersetzungen nur Namenspartikeln wie „von“ oder „de“. Eindeutige Namensvarianten, zusätzliche strukturierte Kennungen und Kontextregeln für medizinische Fachbegriffe und Messwerte verbessern die Erkennung. Sichtbare Reste überlappender Fundstellen werden zur Prüfung angeboten.
- **Offline-Nutzung.** Die Anwendung bleibt eine einzelne HTML-Datei. Texte, Zuordnungen und Korrekturen bleiben im aktuellen Fenster. Bewusst gemerkte Originalbegriffe liegen unverschlüsselt im jeweiligen Browserprofil. Der optionale Versionscheck fragt ausschließlich öffentliche Release-Daten bei GitHub ab.

**Grenzen.** Automatische Erkennung und Rückführung können Informationen übersehen oder falsch zuordnen. Eine neu geschriebene Angabe kann mit einem exportierten Pseudonym oder verschobenen Datum identisch sein. Vor einer Weitergabe den gesamten Text prüfen. Browser- und IT-Richtlinien können dauerhaft gemerkte Begriffe löschen oder deren Zugriff einschränken.

**Freigabeprüfung.** Die Veröffentlichung setzt erfolgreiche Typprüfung, synthetische Regressionstests, einen Einzeldatei-Build und Browsertests mit kleinen und vollständigen Wörterbüchern voraus.

## English

Alpha 8 is a preview release for testing reviewable restoration and improved detection.

- **Reviewable restoration.** Highlights distinguish restored, derived, unresolved and manually edited occurrences in the AI reply and the result. Select a highlight to inspect its mapping, keep the AI wording, choose a different mapping or edit the occurrence directly. Copy uses the edited result.
- **Dates.** Known shifted dates can be reversed with or without delimiters. New dates require an unambiguous marker for derivation. Independent or ambiguous dates stay visible for review. Shortened AI replies may omit placeholders.
- **Detection.** Synthetic replacements for multipart names retain only name particles such as “von” or “de”. Clear spelling variants, additional structured identifiers and context rules for clinical terms and measurements improve detection. Visible remnants of overlapping findings are offered for review.
- **Offline use.** The app remains a single HTML file. Texts, mappings and corrections stay in the current window. Explicitly remembered terms are stored unencrypted in the browser profile. The optional update check only requests public release information from GitHub.

**Limitations.** Automatic detection and restoration can miss or misidentify information. Newly written text may coincide with an exported alias or shifted date. Review the whole document before sharing. Browser or IT policies may remove access to remembered terms.

**Release verification.** Publication requires passing type checks, synthetic regression tests, the standalone HTML build and browser tests with both bundled and full dictionaries.

## Download / Herunterladen

Open `anonymat-2.1.0-alpha.8.html` in a modern browser. / `anonymat-2.1.0-alpha.8.html` in einem aktuellen Browser öffnen.

Die SHA-256-Prüfsumme liegt beim Download. / A SHA-256 checksum accompanies the download.

[Stable / Stabil](https://uli-z.github.io/Anonymat/) · [Preview / Vorschau](https://uli-z.github.io/Anonymat/alpha/)
