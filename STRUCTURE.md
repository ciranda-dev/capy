# Code layout

Capy is an Electron app (Electron 45, Electron Forge, CommonJS) built on Holepunch's Pear stack. The window is plain
HTML, CSS and ES modules with no bundler. Everything peer to peer runs in a Bare worker, not in Electron.

```
electron/     the main process: windows, tray, menus, updates, the window's security rules
renderer/     the window: index.html, app.js, css/, js/ (views, ui, media, i18n), fonts, vendor, tray
workers/      one-line entry points that require the capy-worker package
scripts/      build and ops scripts: third-party notices, LGPL sources, AppImage runtime, blind peer, feedback inbox
test/         unit tests (brittle: Node with coverage, then Bare)
e2e/          end-to-end scenarios: real apps talking over the DHT (see e2e/README.md)
docs/         guides for people who use Capy (docs/ai-tools.md: AI tools over MCP)
build/        icons, the MSIX manifest, macOS entitlements, tray icons
brand/        logos and backgrounds
flatpak/      the Flatpak manifest and its metainfo
.github/      CI: lint and test, release builds, Linux store packages
forge.config.js   packaging (makers, signing, what stays out of the app)
pear.json     the Pear release line for over-the-air updates
```

## The worker is a package

The Pear-end (rooms, calls, files, devices, the AI worker, the updater) lives in
[capy-worker](https://github.com/ciranda-dev/capy-worker), the same package the phone app runs. `workers/main.js`,
`workers/qvac.js` and `workers/pdf.js` only `require` it. `package.json` pins a tag of it
(`github:ciranda-dev/capy-worker#<tag>`). To work on both at once, install a local checkout over the pinned tag:

```sh
npm install --no-save ../capy-worker
```

`.npmrc` sets `install-links=true`, so the checkout is copied with its dependencies hoisted. Never `npm link` it: a
packaged app would miss the worker's dependencies.

## electron/ and the worker

`electron/main.js` does not run the updater. It spawns the worker (`workers/main.js`) through `pear-runtime` and pipes
bytes between the window and the worker. Two contracts break silently when edited on one side only:

- The worker is started with six positional arguments (`getWorker()` in `electron/main.js`). Anything else the worker
  needs travels over the pipe, never as an argument.
- The specifier `'/workers/main.js'` names the IPC channels the renderer uses.

`electron/guard.js` cuts every file outside `renderer/` and keeps the page's Content Security Policy at `'self'`, so the
window cannot load from `node_modules`. Code the window needs from a package is vendored under `renderer/vendor/`.

The one exception is the window's extension, the counterpart of the worker's: `electron/extension.js` resolves the `./ui`
export of `capy-enterprise` when it is installed in the app's own `node_modules` (never one further up or linked from
elsewhere), and the guard lets the window load files from that export's folder only, under the same CSP.
`renderer/js/extension.js` imports it and calls its `mount(host)` with an empty place in the sidebar and in the
collapsed sidebar, the `extension` view, the worker's pipe and the language; it returns the view's `show` and `hide`.
The export is a plain path (`"./ui": "./ui/index.js"`, resolved as `require` would) and its entry sits in a folder of
its own, since that whole folder is open to the window. A package that is there but fails to resolve is logged and
the app runs without it. Without the package
nothing loads.

## renderer/

- `js/views/`: one folder or file per screen (call, chat, notes, schedule, settings, onboarding, lock).
- `js/ui/`: shared widgets. `js/media/`: camera, microphone and screen capture.
- `js/limits.js` is a copy of the worker's limits table, since the window cannot `require` CommonJS. `test/limits.js`
  fails when the two differ.
- `js/i18n/`: the translations, one file a language. English is the source text and the only one written by hand: a new
  text goes in as `t('The text')`, shows in English until it is translated, and `npm run i18n:fill` translates before a
  release whatever each language misses, with the `claude` command line and the rules and terms in `scripts/i18n/`. A new
  language is its terms file, its entry in `js/i18n.js` and `js/look.js`, its flag, and `npm run i18n:fill -- --lang <code>`.
  `node scripts/i18n-check.js` checks that every language covers every string, as packaging does, and `node scripts/rtl-check.js` checks
  the right-to-left layout.

## Packaging

- asar stays off: the workers are spawned by an external Bare binary from real file paths.
- `forge.config.js` gates every `start`, `package` and `make` on a well-formed `package.json#upgrade` pear link (or the
  `UPGRADE_KEY` environment variable). The committed value is the production line.
- macOS signing runs only when `MAC_CODESIGN_IDENTITY` is set (and `KEYCHAIN_PROFILE` for notarization).
- `scripts/notices.js` writes `THIRD-PARTY-NOTICES.txt` into each package. `npm run notices` is the check the package
  step runs.
- The MSIX version is rewritten in `build/AppxManifest.xml` at make time. The Publisher must match the signing
  certificate.
