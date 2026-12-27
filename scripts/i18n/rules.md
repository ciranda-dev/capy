# Capy's translations: the rules

What `npm run i18n:fill` follows (`scripts/i18n-fill.js`), and anyone who corrects a translation by hand. Every text is
keyed by the English the code writes; a translation says the same thing, as a native speaker would say it in that app,
never word for word. The file of the language beside this one has its terms: use a term every time the thing comes up, and
only for that thing.

## Rules for every language

- **The same meaning, never more.** Keep every hedge and every limit of the English ("about", "may", "on this
  device", "here", "can't read"). Never add a promise the English doesn't make (privacy, speed, "always", "never",
  "everything"). Nothing says Capy has no server: the team's blind peer keeps encrypted copies of the rooms and its
  relay carries encrypted traffic when two devices can't link directly, and neither can read a room.
- **Placeholders untouched**: `{name}`, `{count}`, `{time}`... stay as they are, spelled the same, each one kept.
  The order may move to suit the sentence.
- **Kept as written**: Capy, QVAC, Whisper, Parakeet, Llama, Qwen3, EmbeddingGemma, Bergamot, Touch ID, Flathub, Snap
  Store, Ubuntu, Windows, macOS, Linux, Time Machine, FFmpeg, Pear, DHT, NAT, UDP, IP, PDF, GIF, WebP, `.ics`, `.txt`,
  PIN, QR, `capy://`, file paths, shortcuts (⌘, Ctrl, Shift, Enter, Esc, Tab), and the field names in the worker's
  refusals (`role must be admin, moderator or member`: `role`, `admin`... stay, the sentence around them is translated).
- **The marks**: `·` between facts, `→` for a path in Settings, `…` for something under way, the typographic ’ “ ”.
  Arabic uses its own comma ، semicolon ؛ and question mark ؟; Chinese its full-width ，。：；？！（） and “ ”.
- **Short where the English is short**: a button, a tab, a pill or a menu row stays about as long as the English
  (`fit()` keeps the room of the longest translation, so one long label widens a whole row).
- **Capy's voice**: plain, friendly, short sentences, the reader addressed directly. No slang, no exclamation marks the English doesn't have.
- **Plurals**: a text with a `{count}` or a `%lld` that counts a noun or an adjective takes six forms in a language with more than one
  plural (Arabic, Russian, Ukrainian, Polish), as an array in the order of `Intl.PluralRules`: zero, one, two, few, many,
  other. A form the language doesn't have repeats `other`; zero, one and two may leave `{count}` out. Every other language,
  and a number that stands alone (`{count} of 24`, `{count} min`), takes a single text.
