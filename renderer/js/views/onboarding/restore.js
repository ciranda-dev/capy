// Restore: type or paste the 24 words, after Lario's restore grid. Pasting several words into any box fills the boxes
// from there; 24 at once fill all of them. Nothing here knows the word list or says anything about a word while it's
// typed (privacy first): no suggestion, no box that turns green or red, no count of words that aren't on it. The count
// is of boxes with something in them, and Restore asks the worker once all 24 have; its only verdict is one sentence,
// the same whatever was wrong.
// Recovery's second step, after its warning. The words can also come from the text file Capy saved them in: main's open
// dialog gives its path (bridge.openWordsFile) and the worker reads and checks the file itself, so the words never pass
// through this window (the grid stays empty, its boxes off, while it reads).
import {
  h,
  card,
  stepper,
  actions,
  primaryButton,
  secondaryButton,
  hintLine,
  hintTone,
  pad
} from './dom.js'
import { wordInput } from './fields.js'
import { splitWords } from './words.js'
import { fitLabel } from '../../ui/fit.js'
import { icon } from '../../ui/icons.js'
import { baseName } from './linking.js'
import { t } from '../../i18n.js'

// What the worker answers for words that make no identity (workers/lib/identity.js
// checkWords): it names the boxes, which this screen never repeats
const WORDS_REFUSED = /^(Not a recovery word|Type all \d+ words)/
// ...and what it answers for a file it couldn't read (workers/lib/session.js restoreFromFile)
const FILE_UNREAD = 'That file could not be read'

export function restore(ctx) {
  const { state } = ctx
  if (!state.typed) state.typed = Array(24).fill('')
  // The button keeps the width of its longest label, so the card's row doesn't move
  const restoreLabel = fitLabel([t('Restore identity'), t('Restoring…')])
  const restoreButton = primaryButton(restoreLabel.element, () => send())
  const pasteButton = secondaryButton(t('Paste 24 words'), () => pasteFromClipboard())
  const feedback = hintLine({ 'aria-live': 'polite' })
  let kind = '' // what the line says: 'error' or ''
  let busy = false
  let reading = false // the worker reads a saved file: the grid stays empty and off
  const openFile = h(
    'button',
    { class: 'btn btn--lg', type: 'button', onclick: () => fromFile() },
    icon('folder'),
    h('span', {}, t('Open a saved file…'))
  )
  const aside = h(
    'div',
    { class: 'ob-aside' },
    h('span', { class: 'ob-row__icon ob-row__icon--quiet' }, icon('document')),
    h(
      'div',
      { class: 'ob-aside__copy' },
      h('strong', {}, t('Saved them as a text file?')),
      t('Capy reads and checks the file itself; the words never pass through this screen.')
    ),
    openFile
  )
  const grid = h('div', { class: 'ob-restore' })

  const cells = state.typed.map((word, i) => {
    const field = wordInput({ label: t('Word {number}', { number: i + 1 }), value: word })
    const cell = h(
      'label',
      { class: 'ob-restore__cell' },
      h('span', { class: 'ob-restore__num' }, pad(i + 1)),
      field.root
    )
    return { cell, field }
  })

  const filled = () => state.typed.filter((word) => word.length > 0).length

  // What the line under the grid says, and how: an error, or a plain line
  function say(text, as = '') {
    kind = as
    hintTone(feedback, as)
    feedback.textContent = text
  }

  function paint() {
    const count = filled()
    restoreButton.disabled = busy || count < 24
    restoreLabel.show(busy ? t('Restoring…') : t('Restore identity'))
    // off while the worker reads the file: each box takes its off colours (no fading)
    for (const { field } of cells) {
      field.input.disabled = reading
      field.root.classList.toggle('is-off', reading)
    }
    pasteButton.disabled = openFile.disabled = busy
    if (reading) return
    if (kind === 'error' && feedback.dataset.from === 'worker') return
    say(count > 0 && count < 24 ? t('{count} of 24', { count }) : '')
  }

  function set(i, word) {
    state.typed[i] = word
    cells[i].field.input.value = word
  }

  function clearWorkerError() {
    delete feedback.dataset.from
  }

  function fillFrom(start, words) {
    const from = words.length >= 24 ? 0 : start
    words.slice(0, 24 - from).forEach((word, k) => set(from + k, word))
    clearWorkerError()
    const next = Math.min(from + words.length, 23)
    cells[next].field.input.focus()
    paint()
  }

  cells.forEach(({ field }, i) => {
    const { input } = field
    input.addEventListener('input', () => {
      const value = input.value.toLowerCase()
      clearWorkerError()
      if (/\s/.test(value.trim())) return fillFrom(i, splitWords(value)) // several at once
      const word = value.replace(/[^a-z]/g, '')
      set(i, word)
      paint()
      // A space after a word goes on to the next box
      if (word && /\s$/.test(value) && i < 23) cells[i + 1].field.input.focus()
    })
    input.addEventListener('paste', (event) => {
      const words = splitWords(event.clipboardData.getData('text'))
      if (words.length < 2) return
      event.preventDefault()
      fillFrom(i, words)
    })
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        if (!restoreButton.disabled) send()
        else if (i < 23) cells[i + 1].field.input.focus()
      }
      if (event.key === 'Backspace' && input.value === '' && i > 0) {
        event.preventDefault()
        cells[i - 1].field.input.focus()
      }
    })
  })

  async function pasteFromClipboard() {
    try {
      const words = splitWords(await navigator.clipboard.readText())
      if (words.length === 0) throw new Error('empty')
      fillFrom(0, words)
    } catch {
      cells[0].field.input.focus()
      say(
        t('Copy your 24 words, then press {keys} in the first box.', {
          keys: window.bridge?.platform === 'darwin' ? '⌘V' : 'Ctrl+V'
        }),
        'error'
      )
    }
  }

  async function send() {
    if (busy || filled() < 24) return
    busy = true
    clearWorkerError()
    paint()
    const result = await ctx.restoreIdentity(state.typed)
    busy = false
    refused(result)
    paint()
  }

  // The saved file: its path from main's dialog, read by the worker. Cancelled, nothing happens
  async function fromFile() {
    if (busy) return
    const path = await window.bridge?.openWordsFile?.().catch(() => null)
    if (typeof path !== 'string' || !path) return
    busy = true
    reading = true
    clearWorkerError()
    say(t('Reading {file}…', { file: baseName(path) }))
    ctx.say(t('Reading the file you picked. The words don’t go through this window.'))
    paint()
    const result = await ctx.restoreFromFile(path)
    busy = false
    reading = false
    refused(result)
    paint()
  }

  function refused(result) {
    if (!result || !result.error) return
    feedback.dataset.from = 'worker'
    // One sentence for any words that open nothing: never which box, never whether a word is
    // a word. Anything else the worker says (it can't open its store) is said as it is
    const message = result.message || ''
    say(
      WORDS_REFUSED.test(message)
        ? t('Those words don’t open an identity. Check the order and the spelling.')
        : message.startsWith(FILE_UNREAD)
          ? t('Capy couldn’t read that file.')
          : result.error,
      'error'
    )
    ctx.panel.react('oops')
    ctx.say(t('Hmm, I couldn’t open an identity with those. Check your paper, no rush.'))
  }

  grid.append(...cells.map((c) => c.cell))
  paint()
  return {
    say: t('Welcome back. Type your words and I’ll find your identity.'),
    focus: cells.find((_, i) => !state.typed[i])?.field.input || cells[0].field.input,
    element: card({
      size: 'wide',
      head: stepper(t('Recovery · 24 words'), { dots: ctx.dots() }),
      title: t('Type your 24 words'),
      subtitle: t('Paste all 24 at once into any box, or type them one by one.'),
      body: [aside, grid, feedback],
      actions: actions({
        aside: [pasteButton],
        // (back to the card that said the words here didn't open, when it led here)
        back: secondaryButton(t('Back'), () => ctx.go(state.locked ? 'locked' : 'recovery')),
        primary: restoreButton
      })
    })
  }
}
