const ROOM = (h) => `Code ${h.tag}`
const INPUT = '#pane-chat form.composer textarea.composer__input'
const FORM = '#pane-chat form.composer'
const ATTACH = '#pane-chat form.composer .composer__field > .composer__icon[aria-haspopup="menu"]'
const THREAD_INPUT = '#pane-chat .thread form.composer textarea.composer__input'
const MAC = process.platform === 'darwin'
const CODE_KEY = MAC ? { metaKey: true, code: 'KeyE' } : { ctrlKey: true, code: 'KeyE' }
const BLOCK_KEY = { ...CODE_KEY, shiftKey: true }
const SEND_KEY = MAC ? { metaKey: true } : { ctrlKey: true }

const JS = 'function hi() {\n\treturn 1\n}'
const BLOCK = '```js\n' + JS + '\n```'
const INLINE = 'run `npm test` now'
const TABS = 'a\n\tb'
const PASTE = 'if (x) {\n    y()\n}'
const LONG = 'const line = "' + 'x'.repeat(320) + '"'
const LOG = Array.from({ length: 48 }, (_, i) => `[boot] step ${i + 1} of 48`).join('\n')
const OPEN = 'ls -la'
const SENT_OPEN = 'echo sent from inside'
const SELECTED = 'The hang is in swarm.join(topic) on the second device'
const DRAFT =
  'Here’s the one-liner for the tray check, the worker reads it at boot:\n```js\n' +
  'const tray = await keep.hasTray()\nif (!tray) app.quit()\nelse win.hide()'
const DRAFT_AR =
  'هذا هو السطر الذي يقرأه العامل عند الإقلاع:\n```js\n' +
  'const tray = await keep.hasTray()\nif (!tray) app.quit()\nelse win.hide()'
const TYPED_LINK = 'https://example.com/typed-in-code'
const IN_CODE = 'https://example.com/in-code'
const OUT = 'https://example.com/out'
const TRAP = (h) => `@Bruno ${h.tag} look: \`@Bruno ${h.tag}\` and \`${IN_CODE}\` and ${OUT} done`
const LAST = 'all done `ok`'

module.exports = {
  ROOM,
  INPUT,
  FORM,
  ATTACH,
  THREAD_INPUT,
  CODE_KEY,
  BLOCK_KEY,
  SEND_KEY,
  JS,
  BLOCK,
  INLINE,
  TABS,
  PASTE,
  LONG,
  LOG,
  OPEN,
  SENT_OPEN,
  SELECTED,
  DRAFT,
  DRAFT_AR,
  TYPED_LINK,
  IN_CODE,
  OUT,
  TRAP,
  LAST
}
