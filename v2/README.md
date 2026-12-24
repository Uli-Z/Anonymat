# Anonymat 2 — source and development

This directory contains the current Anonymat application (Svelte 5, TypeScript, CodeMirror). **[Use the app](https://uli-z.github.io/Anonymat/)** · [Project overview](../README.md) · [Stable release](https://github.com/Uli-Z/Anonymat/releases/latest).

Anonymat pseudonymizes text entirely in the browser. Automatic detections can be corrected manually. Unsupported or uncertain findings require human review; pseudonymization is not a guarantee of anonymity.

## Build and test

Requires Node.js 22.12+.

```sh
cd v2
npm install
npm run dev       # local development
npm run check     # Svelte/TypeScript checks
npm test          # Vitest unit and regression tests
npm run build     # standalone HTML in dist/index.html
npm run test:e2e  # Playwright browser tests (requires Chrome)
```

`npm run verify` combines checks, unit tests, and the standalone build. The distribution embeds application code, styles, Web Worker, and available offline dictionaries in a **single HTML file**, which can be opened without a server.

The GitHub Actions release and Pages builds generate extended lexica first:

```sh
python3 scripts/generate-city-lexicon.py
python3 scripts/generate-ambiguity-lexicon.py
python3 scripts/generate-person-street-lexica.py
npm run verify
```

The generator scripts fetch reference data **at build time only**. The shipped application does not fetch dictionary data or send entered text to a remote service.

## Behavior and privacy

- English and German interface; browser language selected by default, with manual override.
- Automatic detection with distinguishable pending review suggestions and editable replacement types.
- Per-category detection settings, optional synthetic pseudonyms for supported names and places, and reversible date shifting.
- Valid dd.mm dates without a final dot are recognized at line starts and in German prose. After shifting an exact day, review also reverses unmarked derived dates by default. Check independent dates individually or disable this option in the review panel.
- Restoring values from edited text uses the session mapping associated with the reply. Highlighted occurrences can be inspected and edited in either the reply or the output. Copy uses the edited output.
- Entire texts and mappings are not persistently saved. The “Remember permanently” checkbox selects individual terms for storage only after consent; otherwise manual rules apply just to the current document. Stored terms remain unencrypted in browser-local IndexedDB and can be removed via Settings or the relevant term menu. Persistent storage protection can be requested if the browser supports it; IT policies, private mode, changing the file location or browser profile, and clearing site data can remove access to stored terms. Maps and corrections must be used within the current session.
- The response is screened locally. Confirmed restorations, derived restorations, unresolved findings and manual changes have distinct highlights. A shortened reply may omit any number of placeholders. Optional English AI instructions can be included in the clipboard export.

## Technical documentation

[Architecture](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) · [Realistic test corpus](docs/REALISTIC_TEST_CORPUS.md) · [Dictionary sources, licenses and performance](docs/PERFORMANCE_AND_LEXICA.md) · [Location-name ambiguity](docs/COMMON_WORDS.md).

License: [GPL-3.0](../LICENSE).
