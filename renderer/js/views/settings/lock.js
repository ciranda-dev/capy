// Lock Capy, in Privacy & security → This device: Off · Touch ID · PIN, one segmented pill, and the line under it
// that says what the pick means, with Change PIN and Remove PIN while a PIN is on. The pill moves only once the
// method really works: Touch ID answered, or the PIN was set (twice the same) in main. Leaving the lock in use
// proves it first (the PIN or Touch ID), and so does Change PIN; a cancel changes nothing. A computer with no
// Touch ID keeps the segment in its place, dimmed. The PIN never stays in this page: each field hands it to main
// (bridge.pinSet, pinVerify, pinChange, pinRemove) and empties
import { t } from '../../i18n.js'
import * as settings from '../../settings.js'
import { lockMethod } from '../../lock.js'
import { icon } from '../../ui/icons.js'
import { pinInput } from '../../ui/pin-input.js'
import { showTip } from '../../ui/soon.js'
import { showAnswer } from '../lock.js'
import { attempt, report, settle, within } from '../../safe.js'
import { el, tile } from './ui.js'

const bridge = window.bridge

// Touch ID that doesn't answer is Touch ID that isn't there
async function touchHere() {
  if (!bridge.canPromptTouchID) return false
  return Boolean(
    await settle(
      within(
        Promise.resolve(attempt(() => bridge.canPromptTouchID(), false)),
        20000,
        'Touch ID did not answer'
      ),
      false
    )
  )
}

function pinHere() {
  if (!bridge.pinStatus) return null
  return settle(Promise.resolve(attempt(() => bridge.pinStatus(), null)), null)
}

// The row, then the line: both go in the This device card
export function lockRows() {
  const row = el('div', 'set-item')
  row.append(tile('lock', 2))
  const info = el('div', 'set-item__info')
  const name = el('div', 'set-item__name')
  const saved = el('span', 'chip chip--ok lock-saved')
  saved.append(icon('check'), el('span', '', t('Saved')))
  saved.hidden = true
  name.append(el('span', '', t('Lock Capy')), saved)
  info.append(
    name,
    el('div', 'set-item__sub', t('When Capy opens, and before your recovery words are shown.'))
  )
  const pick = el('div', 'seg seg--pills lock-method')
  pick.setAttribute('role', 'radiogroup')
  pick.setAttribute('aria-label', t('Lock Capy'))
  const options = [
    ['off', 'lockOff', t('Off')],
    ['touchid', 'fingerprint', t('Touch ID')],
    ['pin', 'pinDots', t('PIN')]
  ].map(([value, iconName, label]) => {
    const option = el('button', 'seg__item')
    option.type = 'button'
    option.setAttribute('role', 'radio')
    option.dataset.method = value
    option.append(icon(iconName), el('span', '', label))
    option.addEventListener('click', () => choose(value, option))
    pick.append(option)
    return option
  })
  // Left and Right move along the pill, as a radiogroup's arrows do
  pick.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const usable = options.filter((option) => !option.disabled)
    const at = usable.indexOf(document.activeElement)
    const rtl = document.documentElement.dir === 'rtl'
    const step = (event.key === 'ArrowRight') !== rtl ? 1 : -1
    usable[(at + step + usable.length) % usable.length]?.focus()
  })
  const actions = el('div', 'actions set-item__actions')
  actions.append(pick)
  row.append(info, actions)

  const note = el('p', 'lock-line')
  note.setAttribute('aria-live', 'polite')
  const noteText = el('span', 'lock-line__text')
  const tools = el('span', 'lock-line__tools')
  const change = el('button', 'btn btn--sm btn--quiet', t('Change PIN'))
  change.type = 'button'
  const remove = el('button', 'btn btn--sm btn--quiet', t('Remove PIN'))
  remove.type = 'button'
  tools.append(change, remove)
  note.append(noteText, tools)

  let method = 'off'
  let touch = false
  let keychain = true
  let busy = false
  let savedTimer = null

  change.addEventListener('click', async () => {
    if (busy || method !== 'pin') return
    busy = true
    try {
      if (await pinDialog('change')) flashSaved()
    } finally {
      busy = false
      paint()
    }
  })
  remove.addEventListener('click', () => choose('off', options[0]))

  async function refresh() {
    touch = await touchHere()
    const status = await pinHere()
    keychain = status ? status.keychain !== false : true
    method = lockMethod({ pin: status?.set === true, lock: settings.lock(), touch })
    paint()
  }

  function paint() {
    for (const option of options) {
      const value = option.dataset.method
      option.setAttribute('aria-checked', String(value === method))
      option.tabIndex = value === method ? 0 : -1
      if (value === 'touchid') {
        option.disabled = !touch
        option.setAttribute('aria-disabled', String(!touch))
      }
    }
    note.classList.toggle('lock-line--on', method !== 'off')
    note.classList.toggle('lock-line--pin', method === 'pin')
    tools.setAttribute('aria-hidden', String(method !== 'pin'))
    const [iconName, text] =
      method === 'touchid'
        ? [
            'fingerprint',
            t('Touch ID is asked when Capy opens and before your recovery words are shown.')
          ]
        : method === 'pin'
          ? [
              'pinDots',
              t('Your PIN is asked when Capy opens and before your recovery words are shown.')
            ]
          : touch
            ? ['lockOff', t('Capy opens straight to your rooms on this computer.')]
            : ['laptop', t('This computer has no Touch ID. A PIN locks Capy here.')]
    noteText.replaceChildren(icon(iconName), text)
    // No keychain here (Linux's basic_text, or none at all): the record is a plain file
    if (method === 'pin' && !keychain) {
      noteText.append(
        ' ',
        t(
          'This computer has no keychain Capy can use, so the PIN’s record is a file only you can read here.'
        )
      )
    }
  }

  function flashSaved() {
    clearTimeout(savedTimer)
    saved.hidden = false
    savedTimer = setTimeout(() => (saved.hidden = true), 2000)
  }

  async function choose(next, option) {
    if (busy || next === method) return
    busy = true
    try {
      if (await move(next, option)) {
        settings.setLock(next)
        flashSaved()
      }
    } catch (err) {
      report(err)
    } finally {
      busy = false
      await refresh()
    }
  }

  // Each move only once its method works, and every move away
  // from the lock in use proves it first: the PIN in main, with its tries counted, or Touch ID.
  // Cancelling either leaves the lock as it was
  async function move(next, option) {
    if (next === 'touchid' && !(await touchHere())) {
      attempt(() => showTip(option, t("Touch ID isn't available on this computer")), null)
      return false
    }
    if (method === 'pin') {
      if (next === 'off') return pinDialog('remove')
      // PIN → Touch ID: the PIN first, then Touch ID, and only then the PIN goes
      const current = await pinDialog('check')
      if (!current) return false
      if (!(await touchId(t('turn on the Touch ID lock')))) return false
      const gone = await bridge.pinRemove(current).catch(() => null)
      return gone?.ok === true
    }
    if (method === 'touchid') {
      // Touch ID → Off, or → PIN: the finger first, then (for the PIN) the new PIN, set twice
      const reason = next === 'off' ? t('turn off the lock') : t('change the lock to a PIN')
      if (!(await touchId(reason))) return false
      return next === 'off' ? true : pinDialog('set')
    }
    if (next === 'off') return true
    if (next === 'touchid') return touchId(t('turn on the Touch ID lock'))
    return pinDialog('set')
  }

  // Touch ID's answer: true only for a finger it knows; a cancel, a failure or no answer is false
  function touchId(reason) {
    return settle(
      attempt(() => bridge.promptTouchID(reason), false),
      false
    ).then((ok) => ok === true)
  }

  refresh().catch(report)
  return { row, note, refresh }
}

// What this computer's keychain may ask when a PIN is kept (electron/pin.js seals it with safeStorage): the
// Keychain on a Mac (its password, when it asks), Windows' account (no prompt), Linux's keyring (unlocked, when it
// asks) or, with no keyring (basic_text), a plain file. Never "only because of the PIN": a secure room's file is
// sealed the same way (electron/secure.js)
export function keeperText(platform, keychain) {
  if (platform === 'darwin') {
    return t(
      'Your Mac may ask for your keychain password so Capy can keep the PIN safe. That is normal.'
    )
  }
  if (platform === 'win32') {
    return t('Capy keeps the PIN protected by your Windows account. You will not see any prompt.')
  }
  if (!keychain) {
    return t(
      'This computer has no keychain Capy can use, so the PIN’s record is a file only you can read here.'
    )
  }
  return t(
    'Your system may ask to unlock the password keyring so Capy can keep the PIN. That is normal.'
  )
}

// Set a PIN, Change PIN, Remove PIN, and 'check' (the current PIN, before Touch ID takes its
// place: resolves the PIN itself, for the remove that follows Touch ID). The others resolve true
// once done. Escape, Cancel and the close button resolve false. 'reset' is Set a
// PIN right after a reset with proof: "Choose a new PIN", and Skip leaves Capy unlocked
export function pinDialog(mode) {
  const reset = mode === 'reset'
  if (reset) mode = 'set'
  return new Promise((resolve) => {
    const dialog = el('dialog', 'set-modal pin-dialog')
    dialog.setAttribute('aria-labelledby', 'pin-dialog-title')
    const close = el('button', 'btn btn--icon btn--quiet set-modal__close')
    close.type = 'button'
    close.setAttribute('aria-label', t('Close'))
    close.append(icon('x'))
    const title = {
      set: reset ? t('Choose a new PIN') : t('Set a PIN'),
      change: t('Change PIN'),
      remove: t('Remove PIN'),
      check: t('Lock Capy')
    }[mode]
    const heading = el('h2', 'set-modal__title', title)
    heading.id = 'pin-dialog-title'
    const step = el('p', 'pin-step')
    step.setAttribute('aria-live', 'polite')
    const pin = pinInput({ onComplete: (value) => entered(value) })
    const cancel = el('button', 'btn btn--quiet', reset ? t('Skip') : t('Cancel'))
    cancel.type = 'button'
    const primary = el(
      'button',
      'btn btn--primary',
      mode === 'remove' ? t('Remove PIN') : t('Continue')
    )
    primary.type = 'button'
    primary.disabled = true
    const actions = el('div', 'actions')
    actions.append(cancel, primary)
    // A new PIN is sealed by this computer's keychain: what the system may ask, said before it
    // asks (its height reserved, the same on every system and in every language)
    const keeper = el('p', 'pin-keeper')
    keeper.setAttribute('aria-live', 'polite')
    if (mode === 'set' || mode === 'change') {
      keeper.textContent = keeperText(window.bridge?.platform, true)
      if (window.bridge?.platform === 'linux') {
        pinHere().then((status) => {
          if (status) keeper.textContent = keeperText('linux', status.keychain !== false)
        })
      }
    } else {
      keeper.hidden = true
    }
    dialog.append(
      close,
      heading,
      el(
        'p',
        'set-modal__sub',
        reset
          ? t(
              'The old PIN is gone and Capy is open. Six digits lock this computer’s copy again; Skip leaves it unlocked (Settings → Privacy & security sets one later).'
            )
          : t(
              'Six digits, kept on this computer only. It locks Capy here and doesn’t encrypt your files; your recovery words are sealed by this computer’s keychain where it has one, not by the PIN.'
            )
      ),
      step,
      pin.element,
      keeper,
      actions
    )

    let answer = mode === 'check' ? null : false
    let first = null // the new PIN, between its two entries
    let current = null // the current one, for Change
    let stop = () => {}
    let stage = mode === 'set' ? 'new' : 'current'

    const show = (text, label = text) => {
      step.textContent = text
      pin.setLabel(label)
    }
    const toStage = (next) => {
      stage = next
      if (next === 'current') show(t('Enter your current PIN'))
      if (next === 'new') {
        show(mode === 'change' ? t('Enter the new PIN') : t('Enter a PIN'))
        if (mode === 'set') pin.say(t('Type the digits, or paste them.'))
      }
      if (next === 'again') show(t('Enter it again'))
    }
    toStage(stage)

    const finish = (value) => {
      answer = value
      dialog.close()
    }

    async function entered(value) {
      pin.input.readOnly = true
      try {
        await step_(value)
      } catch (err) {
        report(err)
        pin.setState('wrong')
        pin.say(t('Couldn’t save the PIN. Try again.'), 'wrong')
      } finally {
        pin.input.readOnly = false
      }
    }

    async function step_(value) {
      if (stage === 'current') {
        const verdict =
          mode === 'remove' ? await bridge.pinRemove(value) : await bridge.pinVerify(value)
        if (verdict?.ok !== true) {
          stop()
          stop = showAnswer(pin, verdict, { wrong: t('That’s not your current PIN.') })
          return
        }
        if (mode === 'remove') return finish(true)
        if (mode === 'check') return finish(value)
        current = value
        pin.setState('')
        pin.say('')
        return toStage('new')
      }
      if (stage === 'new') {
        first = value
        pin.setState('')
        pin.say('')
        return toStage('again')
      }
      // again
      if (value !== first) {
        first = null
        toStage('new')
        pin.setState('wrong')
        pin.say(t('The two PINs don’t match. Start again.'), 'wrong')
        return
      }
      const result =
        mode === 'change' ? await bridge.pinChange(current, first) : await bridge.pinSet(first)
      first = current = null
      if (result?.ok !== true) {
        if (mode === 'change' && (result?.waitMs > 0 || result?.broken)) {
          toStage('current')
          stop = showAnswer(pin, result)
          return
        }
        pin.setState('wrong')
        pin.say(t('Couldn’t save the PIN. Try again.'), 'wrong')
        toStage('new')
        return
      }
      pin.setState('ok')
      pin.say(t('Your PIN is set.'), 'ok')
      primary.textContent = t('Done')
      primary.disabled = false
      answer = true
      setTimeout(() => {
        if (dialog.open) dialog.close()
      }, 1200)
    }

    cancel.addEventListener('click', () => dialog.close())
    close.addEventListener('click', () => dialog.close())
    primary.addEventListener('click', () => dialog.close())
    dialog.addEventListener('close', () => {
      stop()
      first = current = null
      dialog.remove()
      resolve(answer)
    })
    document.body.append(dialog)
    try {
      dialog.showModal()
      pin.focus()
    } catch (err) {
      report(err)
      dialog.remove()
      resolve(mode === 'check' ? null : false)
    }
  })
}
