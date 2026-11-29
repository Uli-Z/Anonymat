# Anonymat 2.1.0-alpha.1

Experimental preview of the new focused three-step workflow. The stable 2.0.1 release remains available.

- **Focused editing:** the original text stays in a fixed editing view with independent text scrolling; use “Ergebnis prüfen” to advance.
- **Step-by-step review:** review and copy the pseudonymized result, then explicitly advance to the AI response and restoration view. Return to previous steps without losing the source.
- **Nested salutations:** preserve explicit PERSON matches in chained labels such as `Pat.: Herr Demir`.
- **Improved name detection:** strengthened contextual name recognition and ordinary-word filtering, including surname homonyms and standalone Müller.
- **Regression coverage:** 21 contextual detection cases plus desktop and mobile browser workflow tests.
- **One-click HTML download:** download the exact running build from the desktop header or About dialog, without copying any current text, mappings or browser-stored data.
- **About dialog:** current build version, source code, release and license links, privacy information and liability notice in German and English.
- **Documentation:** updated README, workflow illustration and standalone offline usage instructions.
- **Build reliability:** npm 11 is explicitly configured to avoid npm 10 dependency resolver crashes.

Download `anonymat-2.1.0-alpha.1.html` and open it in a modern browser. No installation is required.

**Alpha warning:** experimental software; automatic pseudonymization is not guaranteed anonymization. Review all output before external use. Text processing stays local.

Stable release: https://github.com/Uli-Z/Anonymat/releases/tag/v2.0.1
