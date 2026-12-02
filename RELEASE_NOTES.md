# Anonymat 2.1.0-alpha.4

Fourth experimental preview for manual acceptance testing. The stable 2.0.1 release remains unchanged.

## Changes

- Preserves the focused three-step workflow, downloadable HTML, localized About dialog, reset confirmation and debounced analysis introduced in alpha.1–3.
- Improved clinical abbreviation, measurement, name and institution/location recognition. General number detection is opt-in for new settings.
- Improved date round-trips across German, English (including US formats), French, Spanish and Russian; vague month periods are reversible tokens, not guessed dates.
- Reopened review controls; omitted placeholders are informational rather than errors.
- Optional English AI instructions when copying the pseudonymized text.
- Local re-screening of restored responses highlights potentially new or unresolved information without modifying it.
- Explicit per-mark choice of document-only versus persistent learning; clearer storage status and recovery.
- Automated checks cover full offline dictionaries, single-file builds, browser interactions and offline launch.

Download `anonymat-2.1.0-alpha.4.html` and open it directly in a modern browser. No installation required.

**Alpha warning:** experimental software, not a guarantee of anonymization. Always verify the entire text before external use. Remembered terms are stored unencrypted in the local browser profile only with consent. Browser storage may be deleted by the browser or user.

Stable: https://uli-z.github.io/Anonymat/
Alpha: https://uli-z.github.io/Anonymat/alpha/
