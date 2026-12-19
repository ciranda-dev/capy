// Code in messages, two people. Ana writes code in her composer, where there is no control
// for it until she wants one: ```js and Enter opens a block instead of sending, and from then the
// draft is in mono with the block on a band (a mirror behind the field, its lines the field's) and
// the line under the composer says the block's keys in the encrypted note's place, the line
// keeping its height; Tab and Shift+Tab indent by a tab, Enter keeps the line's indentation, Enter
// on the closing fence adds a line and the next one sends. ⌘E (Ctrl+E) puts a selected word in
// inline code and takes it out again; a selection brings up the format bar over the field (Code,
// Code block; lines selected, Code block alone), and Code block takes the selected lines whole.
// Attach's menu ends with Code block, which opens an empty block with the caret in it; Esc closes
// a block left open and steps out (Enter then sends), and ⌘↩ sends from inside one. A real paste
// of indented lines offers "Paste as code" in the reply bar's slot (typing or Esc lets it go;
// ⇧⌘E takes it). An '@' in a block opens no mention list, and a link typed only in code asks her
// worker for no preview. A thread's composer does the same. She also sends, as another app could,
// a message whose mention and link preview point into code: her worker drops the card, and
// Bruno's mentions nobody in code. Bruno gets every one exactly: JetBrains Mono on its surface,
// each space and tab kept, the language in a head row with Copy, a long line scrolling sideways
// in a bubble as wide as its column, a block of 48 lines showing 12 and "Show all · 48 lines",
// Copy and the More menu's "Copy code" putting exactly the code on the clipboard; the mention and
// the link in code are plain code, and no card. The room list writes the last one without
// backticks, its code a chip, and his reply quotes code as a chip. In Arabic his window is right
// to left and the blocks stay left to right; his composer draws an Arabic line from the right
// and the block from the left on one band. Ana's light theme draws the same.
const { ana } = require('./code-blocks/ana')
const { bruno } = require('./code-blocks/bruno')

module.exports = {
  order: 38,
  plan: [['ana', 'bruno']],
  timeout: 540000,
  speech: false,
  roles: { ana, bruno }
}
