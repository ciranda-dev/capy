// Recovery words, as a credentials card (after Lario's passphrase display): an eyebrow line, the 24
// words numbered 01–24 in mono, a short note and the actions. The words stay blurred until Touch ID
// (or a long press where there is no Touch ID) reveals them; with a PIN set the cover first asks
// for it (main checks it and counts the tries, one count with the lock screen), or Touch ID where
// there is one, and then the long press reveals them, and hide again after 60 s with a countdown.
// They're only asked from the worker after that, and leave the page when they hide. While they
// show, "Save as a text file" keeps them in a file saved where you pick (ui/words-file.js). "Check
// 3 words" asks for 3 of them, unseen.
// Touch ID first, wherever this computer has it: the gate asks for the finger at once when the tab
// opens, and the PIN's cells show only after "Use PIN instead" (or with no Touch ID here). A device
// linked from another one has no words: the tab says where they are and shows, copies and saves
// nothing; a device that keeps them can forget them here and go on as a linked one.
// This is the one place that shows, copies or saves the words (the first run doesn't show them):
// the hero's pill says where the person is (Not saved yet, Shown, Checked), the window is kept out
// of screenshots and recordings while the words show and while three are asked, and the sidebar's
// reminder opens it at the reveal or at the check (chat/nudges.js; js/reminders.js keeps when the
// words last showed here). Copy words goes through main, which clears the clipboard a minute later
// if they are still on it (electron/wordsclip.js), and the card says so; and the tab says how the
// words are kept here: sealed by this computer's keychain, or in a plain file where there is none
// (me.wordsSealed).
import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { getMe, onMe } from '../../me.js'
import * as reminders from '../../reminders.js'
import { shield } from '../chat/secure.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import { wordsFileWarning, saveWordsFile } from '../../ui/words-file.js'
import { keychainHeld } from '../../media/snap.js'
import { canCopy, copyButton } from '../../copy.js'
import { pinInput } from '../../ui/pin-input.js'
import { showAnswer } from '../lock.js'
import { confirmDialog } from './dialog.js'
import { getDevices, onDevices, askDevices } from './device-list.js'
import { wordsDeviceOf, dateOf } from './device-facts.js'
import { attempt, safely } from '../../safe.js'
import {
  el,
  append,
  hero,
  pill,
  panel,
  rows,
  row,
  button,
  capyTip,
  ago,
  backupCheckedAt,
  markBackupChecked
} from './ui.js'

export const id = 'recovery'
export const label = () => t('Recovery words')
export const blurb = () => t('Your 24 words')
export const navIcon = 'key'
export const tone = 2

const SHOWN_FOR = 60 // seconds
const HOLD_FOR = 650 // ms, to reveal without Touch ID (the fill animation's length)
// Widths of the blurred placeholders, so the hidden grid looks like words (no real word
// is in the page until they are revealed)
const PLACEHOLDER = [5, 5, 6, 6, 6, 6, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 5, 4, 6, 6, 6]

export function render(root) {
  const bridge = window.bridge
  let words = null // the 24 words while they are shown
  let left = 0
  let timer = null
  let gateOpen = false // the PIN (or Touch ID) passed while this page is open
  let gatePin = null
  let stopGate = () => {}
  let pinChosen = false // "Use PIN instead" was picked while this page is open
  let devices = getDevices() // where the words are, for a linked device and the forget row

  const top = hero({
    eyebrow: t('Recovery words'),
    title: t('Your 24 words'),
    lede: t(
      'They are your account and the only way back into it. Anyone with them can be you on Capy, so keep them on paper or in a note only you can open, never in a screenshot.'
    )
  })

  // The credentials card
  const eyebrow = el('div', 'words__eyebrow')
  const who = el('span', 'words__eyebrow-id mono')
  append(
    eyebrow,
    el('span', '', t('Recovery')),
    el('span', 'words__eyebrow-dot', '·'),
    el('span', '', t('24 words')),
    el('span', 'words__eyebrow-spacer'),
    who
  )
  const grid = el('ol', 'words__grid')
  grid.setAttribute('aria-label', t('Your 24 recovery words'))
  const cover = el('div', 'words__cover')
  const reveal = el('button', 'words__reveal')
  reveal.type = 'button'
  cover.append(reveal)
  const sheet = append(el('div', 'words__sheet'), grid, cover)

  const note = el('p', 'words__note')
  note.append(el('span', 'words__note-rule'), el('span', 'words__note-text'))

  // (Copy and Save are secondaries, real ways to keep the words; Hide is the quiet way out)
  const hide = button(t('Hide words'), 'btn btn--quiet')
  hide.addEventListener('click', () => conceal())
  // The words as one line, for a note only you can open. The button keeps the width of its longest
  // label, so the row doesn't move while it says so. Main puts them on the clipboard and clears it
  // a minute later if they are still there, which the line under the buttons says
  const copyLabel = fitLabel([t('Copy words'), t('Copied ✓'), t("Couldn't copy")])
  const copy = button('', 'btn')
  copy.append(copyLabel.element)
  copy.setAttribute('aria-describedby', 'words-copied')
  copy.addEventListener('click', async () => {
    if (!words) return
    const copied = await Promise.resolve(bridge.copyWords?.(words.join(' '))).catch(() => false)
    copyLabel.show(copied === true ? t('Copied ✓') : t("Couldn't copy"))
    if (copied === true) copiedLine.classList.remove('is-off')
    setTimeout(() => {
      copyLabel.show(t('Copy words'))
    }, 1600)
  })
  // The words as a text file, through the system's save dialog; the warning says what it is
  const saveLabel = fitLabel([t('Save as a text file'), t('Saved ✓'), t("Couldn't save")])
  const save = button('', 'btn')
  save.append(saveLabel.element)
  save.setAttribute('aria-describedby', 'words-file-warning')
  save.addEventListener('click', async () => {
    if (!words) return
    save.disabled = true
    const result = await saveWordsFile(words)
    save.disabled = false
    if (result === 'cancelled') return
    saveLabel.show(result === 'saved' ? t('Saved ✓') : t("Couldn't save"))
    setTimeout(() => {
      saveLabel.show(t('Save as a text file'))
    }, 1600)
  })
  const warning = el('p', 'words__file-warning is-off')
  warning.id = 'words-file-warning'
  warning.append(icon('alert'), el('span', '', wordsFileWarning()))
  // What Copy words did with them: said once they are copied, its line kept until then
  const copiedLine = el('p', 'words__file-warning words__copied is-off')
  copiedLine.id = 'words-copied'
  copiedLine.setAttribute('aria-live', 'polite')
  copiedLine.append(
    icon('clock'),
    el('span', '', t('Capy clears the clipboard in a minute if your words are still on it.'))
  )
  const test = button(t('Check 3 words'), 'btn')
  test.addEventListener('click', () => startTest())
  const countdown = el('span', 'words__countdown mono')
  const actions = append(
    el('div', 'words__actions'),
    append(el('div', 'words__cluster'), hide, copy, save, countdown),
    test
  )

  const card = panel(
    { tone: 'warm' },
    append(el('div', 'words'), eyebrow, sheet, note, actions, warning, copiedLine)
  )

  const quiz = el('section', 'set-card words-quiz')
  quiz.hidden = true

  // how the words are kept on this computer, sealed by its keychain or not (the worker's
  // me.wordsSealed; main says whether this computer has a keychain Capy can use)
  const keptTitle = el('span')
  const keptLine = el('div', 'set-item__sub')
  const keptRow = row({ icon: 'lock', tone: 1, title: '' })
  keptRow.querySelector('.set-item__name')?.replaceChildren(keptTitle)
  // A snap of Capy keeps the words in the plain file until its keychain plug is connected (the
  // Snap Store keeps that one manual): the line says so, with the command to run
  const keptSnap = el('div', 'set-item__sub kept-snap')
  keptSnap.hidden = true
  keptRow.querySelector('.set-item__info')?.append(keptLine, keptSnap)
  const keptPanel = panel({ title: t('Kept on this computer') }, rows(keptRow))
  let keychain = null // whether main has a keychain to seal with, once it says
  let snapTurn = 0 // the newest snap keychain question, so an older answer is dropped

  // on a words device, the row that forgets the words here
  const forgetDesc = el('p', 'set-card__desc')
  const forgetLine = el('div', 'set-item__sub')
  const forget = button(t('Forget the words here'), 'btn')
  forget.addEventListener(
    'click',
    safely(() => confirmForgetWords(wordsDeviceOf(devices || [])))
  )
  const forgetRow = row({
    icon: 'logout',
    title: t('Forget the words on this device'),
    actions: [forget]
  })
  forgetRow.querySelector('.set-item__info')?.append(forgetLine)
  const forgetPanel = panel({ title: t('Keep the words on one device') }, rows(forgetRow))
  forgetPanel.querySelector('.set-card__copy')?.append(forgetDesc)

  // ...and on a linked device, where the words are instead
  const whereTitle = el('span')
  const whereLine = el('div', 'set-item__sub')
  const whereRow = row({ icon: 'key', tone: 3, title: '' })
  whereRow.querySelector('.set-item__name')?.replaceChildren(whereTitle)
  whereRow.querySelector('.set-item__info')?.append(whereLine)
  const linked = el('div', 'words-linked')
  linked.append(
    panel({ title: t('Where they are') }, rows(whereRow)),
    capyTip(
      t(
        'Only the device that keeps the words adds devices. To add one, open Settings → Devices there.'
      )
    )
  )

  root.append(top.head, card, quiz, keptPanel, forgetPanel, linked)

  settings.onChange('backupChecked', paintMeta)
  settings.onChange('wordsShown', paintMeta)
  onMe(paintMeta)
  onMe(() => attempt(paintWhere, null))
  onMe(() => attempt(paintKept, null))
  onDevices((next) => {
    devices = next
    attempt(paintWhere, null)
  })
  paintHidden()
  paintMeta()
  paintWhere()
  paintKept()

  // A linked device has no words here: the card that shows them isn't drawn at all
  function linkedHere() {
    return getMe()?.words === false
  }

  function paintWhere() {
    const isLinked = linkedHere()
    card.hidden = isLinked
    linked.hidden = !isLinked
    forgetPanel.hidden = isLinked || !getMe()
    if (isLinked) quiz.hidden = true
    const list = devices || []
    const keeper = wordsDeviceOf(list)
    const mine = list.find((device) => device.me)
    if (isLinked) {
      whereTitle.textContent = keeper
        ? t('Your 24 words aren’t on this device. They’re on {name} and on your paper.', {
            name: keeper.name
          })
        : t('Your 24 words aren’t on this device. They’re on your paper.')
      whereLine.textContent = mine?.by
        ? t(
            'This device was linked from {name} on {date}. Nothing here can show, copy or save the words.',
            { name: mine.by, date: dateOf(mine.at) }
          )
        : t('Nothing here can show, copy or save the words.')
      return
    }
    forgetDesc.textContent = keeper
      ? t(
          '{other} keeps them too. Forgetting them here keeps you signed in: this device goes on as a linked device, with a key of its own.',
          { other: keeper.name }
        )
      : t(
          'Forgetting them here keeps you signed in: this device goes on as a linked device, with a key of its own.'
        )
    forgetLine.textContent = keeper
      ? t('Adding devices and Recovery then need {other} or your paper.', { other: keeper.name })
      : t('Adding devices and Recovery then need your paper.')
  }

  // Sealed by the keychain, or in a plain file: where there's no keychain Capy can use (Linux's
  // basic_text), or for now, until the next start seals them
  function paintKept() {
    const me = getMe()
    keptPanel.hidden = !me || me.words === false
    if (keptPanel.hidden) return
    if (me.wordsSealed === true) {
      keptTitle.textContent = t('Sealed by this computer’s keychain')
      keptLine.textContent = t(
        'A copy of Capy’s files, or a backup of them, doesn’t open your words without it.'
      )
      return
    }
    keptTitle.textContent = t('In a file only you can read here')
    keptLine.textContent =
      keychain === false
        ? t(
            'This computer has no keychain Capy can use, so your words are in a file only you can read here.'
          )
        : t(
            'Capy seals them with this computer’s keychain at its next start. Until then they are in a file only you can read here.'
          )
    paintSnap()
    if (keychain === null && bridge.pinStatus) {
      keychain = undefined // asked once
      Promise.resolve(bridge.pinStatus())
        .then((status) => {
          keychain = status ? status.keychain !== false : true
          paintKept()
        })
        .catch(() => {})
    }
  }

  // In a snap whose keychain plug isn't connected, and only where main says there is no keychain
  // Capy can use: how to connect it (a note, asked each time the tab paints)
  function paintSnap() {
    const mine = ++snapTurn
    keptSnap.hidden = true
    if (
      keychain !== false ||
      bridge.platform !== 'linux' ||
      typeof bridge.snapAccess !== 'function'
    ) {
      return
    }
    Promise.resolve(bridge.snapAccess())
      .then((access) => {
        const held = keychainHeld(access)
        if (mine !== snapTurn || !held) return
        const command = el('code', 'mono', held.command)
        command.dir = 'ltr'
        keptSnap.replaceChildren(
          t(
            'Capy is a snap, and a snap can’t reach the keychain until you connect it. In a terminal, run this, then quit Capy and open it again:'
          ),
          ' ',
          command,
          ...(canCopy()
            ? [
                ' ',
                copyButton(held.command, { label: t('Copy'), text: true, className: 'btn--sm' })
              ]
            : [])
        )
        keptSnap.hidden = false
      })
      .catch(() => {})
  }

  async function canTouch() {
    return Boolean(bridge.canPromptTouchID && (await bridge.canPromptTouchID()))
  }

  async function pinSet() {
    if (!bridge.pinStatus) return null
    const status = await bridge.pinStatus().catch(() => null)
    return status?.set === true ? status : null
  }

  // Touch ID first where this computer has it: its gate asks for the finger when Reveal with Touch
  // ID is pressed, and the words show once it answers. A PIN set and no Touch ID (or "Use PIN
  // instead"): the PIN's gate, then press and hold the button. Neither: press and hold
  async function prepareReveal() {
    if (linkedHere()) return // a linked device has no words to show
    reveal.replaceChildren()
    reveal.onpointerdown = reveal.onpointerup = reveal.onpointerleave = reveal.onclick = null
    reveal.onkeydown = reveal.onkeyup = null
    cover.classList.remove('is-holding')
    const status = await pinSet()
    const touch = await canTouch()
    if (touch && !gateOpen && !pinChosen) {
      showTouchGate(status)
      return
    }
    if (status && !gateOpen) {
      showGate(status)
      return
    }
    stopGate()
    gatePin = null
    if (cover.firstChild !== reveal) cover.replaceChildren(reveal)
    reveal.append(
      el('span', 'words__reveal-fill'),
      icon('eye'),
      el('span', '', t('Hold to reveal'))
    )
    let holdTimer = null
    const start = (event) => {
      if (event) event.preventDefault()
      cover.classList.add('is-holding')
      holdTimer = setTimeout(() => {
        cover.classList.remove('is-holding')
        show()
      }, HOLD_FOR)
    }
    const stop = () => {
      clearTimeout(holdTimer)
      cover.classList.remove('is-holding')
    }
    reveal.onpointerdown = start
    reveal.onpointerup = reveal.onpointerleave = stop
    reveal.onkeydown = (event) => {
      if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) start(event)
    }
    reveal.onkeyup = stop
  }

  // "Touch ID to see the words": the system's sheet asks only when Reveal with Touch ID is pressed
  // (never by itself when the page opens), and Use PIN instead (a PIN set) gives the PIN's cells.
  // Nothing here takes the focus while the system's sheet is up
  function showTouchGate(status) {
    stopGate()
    gatePin = null
    const gate = el('div', 'words-gate')
    gate.setAttribute('role', 'group')
    gate.setAttribute('aria-labelledby', 'words-gate-title')
    const title = el('p', 'words-gate__title')
    title.id = 'words-gate-title'
    title.append(icon('fingerprint'), t('Touch ID to see the words'))
    const line = el('p', 'words-gate__line')
    line.setAttribute('aria-live', 'polite')
    const again = button('', 'btn')
    again.append(icon('fingerprint'), el('span', '', t('Reveal with Touch ID')))
    const alt = el('div', 'words-gate__alt')
    alt.append(again)
    if (status) {
      const usePin = button(t('Use PIN instead'), 'btn btn--quiet')
      usePin.addEventListener('click', () => {
        pinChosen = true
        showGate(status)
        gatePin?.focus()
      })
      alt.append(usePin)
    }
    gate.append(title, line, alt)
    cover.replaceChildren(gate)
    let asking = false
    const ask = async () => {
      if (asking) return
      asking = true
      line.textContent = t('Touch ID is asking…')
      const ok = await bridge.promptTouchID(t('show your recovery words')).catch(() => false)
      asking = false
      if (!gate.isConnected) return
      if (ok) {
        gateOpen = true
        line.textContent = ''
        show()
        return
      }
      line.textContent = t('Cancelled or not recognised.')
      attempt(() => again.focus(), null)
    }
    again.addEventListener('click', () => ask())
  }

  // "Enter your PIN to see the words": the small cells. Touch ID, where this computer has it, came
  // first (showTouchGate): no "Use Touch ID" beside the cells
  function showGate(status) {
    stopGate()
    const gate = el('div', 'words-gate')
    gate.setAttribute('role', 'group')
    gate.setAttribute('aria-labelledby', 'words-gate-title')
    const title = el('p', 'words-gate__title')
    title.id = 'words-gate-title'
    title.append(icon('lock'), t('Enter your PIN to see the words'))
    const pin = pinInput({
      small: true,
      onComplete: async (value) => {
        pin.input.readOnly = true
        const answer = await bridge.pinVerify(value).catch(() => null)
        pin.input.readOnly = false
        if (answer?.ok === true) return pass()
        stopGate()
        stopGate = showAnswer(pin, answer)
      }
    })
    gate.append(title, pin.element)
    cover.replaceChildren(gate)
    gatePin = pin
    if (status.broken || status.waitMs > 0) stopGate = showAnswer(pin, { ok: false, ...status })
  }

  function pass() {
    gateOpen = true
    prepareReveal()
  }

  async function fetchWords() {
    const reply = bus.once('words')
    bus.send('get-words')
    const message = await reply
    return Array.isArray(message.words) ? message.words : []
  }

  async function show() {
    shield('words', true) // before the words are in the page
    words = await fetchWords()
    const me = getMe()
    if (me) reminders.markShown(me.key)
    grid.replaceChildren(...words.map((text, index) => cell(index, text, false)))
    sheet.classList.add('is-shown')
    hide.hidden = copy.hidden = save.hidden = false
    warning.classList.remove('is-off')
    left = SHOWN_FOR
    tick()
    clearInterval(timer)
    timer = setInterval(() => {
      left--
      if (left <= 0) conceal()
      else tick()
    }, 1000)
  }

  function tick() {
    countdown.textContent = t('Hiding in {time}', {
      time: Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0')
    })
  }

  function conceal() {
    clearInterval(timer)
    timer = null
    words = null
    paintHidden()
    if (quiz.hidden) shield('words', false)
  }

  function paintHidden() {
    grid.replaceChildren(
      ...PLACEHOLDER.map((length, index) => cell(index, '•'.repeat(length), true))
    )
    sheet.classList.remove('is-shown')
    hide.hidden = copy.hidden = save.hidden = true
    warning.classList.add('is-off')
    copiedLine.classList.add('is-off')
    countdown.textContent = ''
    prepareReveal()
  }

  function cell(index, text, placeholder) {
    const item = el('li', 'words__cell')
    item.style.setProperty('--i', index)
    item.append(el('span', 'words__num mono', String(index + 1).padStart(2, '0')))
    const value = el('span', 'words__word mono', text)
    if (placeholder) value.setAttribute('aria-hidden', 'true')
    item.append(value)
    return item
  }

  function paintMeta() {
    const me = getMe()
    if (me && me.words === false) {
      top.copy.querySelector('.set-hero__lede').textContent = t('They aren’t on this device.')
      const where = pill(t('Linked device'), 'accent')
      where.prepend(icon('devices'))
      top.metaRow.replaceChildren(where)
      return
    }
    top.copy.querySelector('.set-hero__lede').textContent = t(
      'They are your account and the only way back into it. Anyone with them can be you on Capy, so keep them on paper or in a note only you can open, never in a screenshot.'
    )
    const checked = me ? backupCheckedAt(me.key) : null
    const seen = me ? reminders.shownAt(me.key) : null
    who.textContent = me ? me.name || t('you') : ''
    note.lastChild.textContent =
      (checked ? t('You checked these {time}.', { time: ago(checked) }) : t('Not checked yet.')) +
      ' ' +
      t('They hide again after 60 seconds. Capy cannot reset them for you.')
    // Where the person is on the path: not shown here yet, shown, checked
    top.metaRow.replaceChildren(
      checked
        ? pill(t('Checked {time}', { time: ago(checked) }), 'ok')
        : seen
          ? pill(t('Shown {time}', { time: ago(seen) }))
          : pill(t('Not saved yet|words'), 'warm'),
      pill(t('Hidden after 60 s'))
    )
  }

  // Check 3 words: 3 positions, typed from the paper, checked against the words (fetched for the
  // check only, never shown). Optional, and the only check there is
  async function startTest() {
    if (!words && !gateOpen) {
      const status = await pinSet()
      if ((await canTouch()) && !pinChosen) {
        // Touch ID first, as the gate asks it
        if (!(await bridge.promptTouchID(t('test your recovery words')).catch(() => false))) return
        gateOpen = true
      } else if (status) {
        if (gatePin) gatePin.focus() // the PIN first, from the gate
        return
      }
    }
    shield('words', true) // three are asked: out of screenshots too
    quiz.hidden = false
    const all = words || (await fetchWords())
    if (words) conceal() // the check is from the paper, so the words go away
    const positions = pick(all.length, 3)
    quiz.replaceChildren()
    const head = append(
      el('div', 'set-card__header'),
      append(
        el('div', 'set-card__copy'),
        el('h2', 'set-card__title', t('Check 3 words')),
        el(
          'p',
          'set-card__desc',
          t(
            'Type these three from your paper. Nothing here says whether a word is on the list, only whether it’s yours.'
          )
        )
      )
    )
    const form = el('form', 'words-quiz__form')
    // Each word in the standard's large field, its number at the start
    const inputs = positions.map((position) => {
      const field = el('label', 'input input--lg')
      field.append(el('span', 'words__num mono', String(position + 1).padStart(2, '0')))
      const input = el('input', 'input__control input--mono')
      input.autocomplete = 'off'
      input.spellcheck = false
      input.autocapitalize = 'off'
      input.setAttribute('autocorrect', 'off') // nothing for the system to complete or learn
      input.setAttribute('aria-label', t('Word {number}', { number: position + 1 }))
      field.append(input)
      form.append(field)
      return { input, field, position }
    })
    // The result's line is kept empty until there is one, so the card doesn't move
    const result = el('p', 'input-hint')
    result.setAttribute('aria-live', 'polite')
    // The primary says what's missing until it can check (the box keeps its longest label)
    const checkLabel = fitLabel([t('Type 3 words'), t('Type 2 more'), t('Type 1 more'), t('Check')])
    const check = button('', 'btn btn--primary')
    check.append(checkLabel.element)
    check.type = 'submit'
    const cancel = button(t('Cancel'), 'btn btn--quiet')
    cancel.addEventListener('click', closeQuiz)
    form.append(append(el('div', 'actions'), cancel, check))
    quiz.append(head, append(el('div', 'set-card__body'), form, result))
    inputs[0].input.focus()
    let checked = false
    const missing = () => inputs.filter(({ input }) => !input.value.trim()).length
    function paintCheck() {
      const left = missing()
      checkLabel.show(
        [t('Check'), t('Type 1 more'), t('Type 2 more'), t('Type 3 words')][left] || t('Check')
      )
      check.disabled = checked || left > 0
    }
    for (const { input } of inputs) input.addEventListener('input', paintCheck)
    paintCheck()

    form.addEventListener('submit', (event) => {
      event.preventDefault()
      if (checked || missing() > 0) return
      let right = 0
      for (const { input, field, position } of inputs) {
        const ok = input.value.trim().toLowerCase() === all[position]
        field.classList.toggle('is-invalid', !ok) // (the line under them says how many are right)
        if (ok) right++
      }
      if (right === inputs.length) {
        const me = getMe()
        if (me) markBackupChecked(me.key)
        result.className = 'input-hint is-ok'
        result.textContent = t('These 3 words match. Check the other 21 too.')
        checked = true
        paintCheck()
        setTimeout(closeQuiz, 2200)
      } else {
        result.className = 'input-hint is-invalid'
        result.textContent = t(
          '{count} of 3 right. Reveal the words and check your paper before you rely on it.',
          { count: right }
        )
      }
    })
  }

  function closeQuiz() {
    quiz.hidden = true
    quiz.replaceChildren()
    if (!words) shield('words', false)
  }

  return {
    // intent (from the sidebar's reminder): 'reveal' focuses the reveal (or the gate before it),
    // 'check' opens Check 3 words, after the gate as its button does
    show(intent) {
      askDevices()
      // the tab opened: the gate shows, and asks nothing until Reveal with Touch ID is pressed
      const ready = !words && !gateOpen ? prepareReveal().catch(() => {}) : Promise.resolve()
      if (linkedHere()) return
      if (intent === 'check') {
        ready.then(() => startTest()).catch(() => {})
      } else if (intent === 'reveal') {
        ready
          .then(() =>
            requestAnimationFrame(() =>
              attempt(() => {
                card.scrollIntoView?.({ block: 'start' })
                ;(cover.querySelector('button, input') || reveal).focus({ preventScroll: true })
              }, null)
            )
          )
          .catch(() => {})
      }
    },
    hide() {
      gateOpen = false // leaving the page: the PIN is asked again next time
      pinChosen = false
      conceal()
      closeQuiz()
    }
  }
}

// Forget the words on this device: this device makes a key of its own from the words, then forgets
// them, and stays signed in as a linked device. other: another device that keeps the words, or
// null: then the tick says the words are on paper, since nobody else has them
export async function confirmForgetWords(other = null) {
  const ok = await confirmDialog({
    title: t('Forget the words on this device?'),
    body: [
      t(
        'Capy first makes this device a key of its own from the words, then removes the words from this computer. You stay signed in, and your rooms stay as they are.'
      ),
      other
        ? t(
            'After this, adding a device or recovering the account needs {other}, which keeps the words, or your paper.',
            { other: other.name }
          )
        : t('After this, adding a device or recovering the account needs your paper.')
    ],
    warning: t(
      'Without your 24 words on paper or on another device, nobody can bring this account back. Not even us.'
    ),
    check: other ? null : t('I have my 24 words on paper'),
    confirmLabel: t('Forget them here'),
    danger: true
  })
  if (ok) bus.send('forget-words-here')
  return ok
}

// n different positions out of total, in order
function pick(total, n) {
  const chosen = new Set()
  while (chosen.size < Math.min(n, total)) chosen.add(Math.floor(Math.random() * total))
  return [...chosen].sort((a, b) => a - b)
}
