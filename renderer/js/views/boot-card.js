// "Capy couldn't start": the splash never waits for ever. A card takes the place of the capybara's status line when the worker says it couldn't start ('boot-failed', with why: another Capy holding the data, a copied data folder, or an error), when it stopped before it said who uses this device, or when it still hasn't after SLOW_MS. It says what happened in plain words, with the worker's own words redacted (workers/lib/bootfail.js), and offers the log on disk (electron/log.js): Show the log, Copy diagnostics (redacted tail and versions), and Try again, which has main stop the worker if it still runs and start a new one, and this page loads again to attach to it. Nothing on it moves, and nothing is sent anywhere.
import { t } from '../i18n.js'
import { copyText } from '../copy.js'
import { fitLabel } from '../ui/fit.js'

export const SLOW_MS = 45000

const bridge = window.bridge

// The words for each kind of failure
function words(kind, detail) {
  switch (kind) {
    // a lock the store couldn't take: most often another Capy left running, but nothing here
    // tells which process holds it
    case 'locked':
      return t(
        'Something else holds Capy’s data, most often another Capy left running, so this one can’t open it. Quit every Capy, or restart your computer, then try again.'
      )
    case 'moved':
      return t(
        'Capy’s data folder looks copied or restored from a backup, so Capy won’t open it: two copies of it would split your rooms.'
      )
    case 'exit':
      return t('The part of Capy that keeps your rooms stopped as it started (exit code {code}).', {
        code: detail?.code ?? '?'
      })
    case 'slow':
      return t('Capy has been opening your rooms for a long while, longer than it ever should.')
    default:
      return t('Something went wrong while Capy was opening your rooms.')
  }
}

export function mount(splash) {
  let card = null

  function show(kind, detail = {}) {
    card?.remove()
    splash.classList.remove('splash--hidden', 'splash--closing')
    splash.classList.add('splash--error', 'splash--failed')
    const status = splash.querySelector('#splash-status')
    if (status) status.textContent = ''

    card = el('div', 'boot-card')
    card.setAttribute('role', 'alert')
    const title = el(
      'h1',
      'boot-card__title',
      kind === 'slow' ? t('Capy is taking too long to start') : t('Capy couldn’t start')
    )
    const what = el('p', 'boot-card__text', words(kind, detail))
    const safe = el(
      'p',
      'boot-card__text boot-card__text--quiet',
      t(
        'Your words, rooms and messages stay where they are. The log says what happened; it stays on this computer.'
      )
    )
    card.append(title, what)
    if (typeof detail.message === 'string' && detail.message) {
      card.append(el('p', 'boot-card__detail', detail.message.slice(0, 300)))
    }
    card.append(safe)

    // An .actions row of the standard, Try again the one primary, last; a label that changes keeps the width of its longest
    const actions = el('div', 'actions boot-card__actions')
    if (bridge.showLog) {
      const open = button(t('Show the log'))
      open.addEventListener('click', () => Promise.resolve(bridge.showLog()).catch(() => false))
      actions.append(open)
    }
    if (bridge.diagnostics) {
      const label = fitLabel([t('Copy diagnostics'), t('Copied'), t('Couldn’t copy')])
      const copy = button('')
      copy.append(label.element)
      copy.addEventListener('click', async () => {
        const text = await Promise.resolve(bridge.diagnostics()).catch(() => '')
        const done = typeof text === 'string' && (await copyText(text))
        label.show(done ? t('Copied') : t('Couldn’t copy'))
      })
      actions.append(copy)
    }
    if (bridge.restartWorker) {
      const label = fitLabel([t('Try again'), t('Starting again…')])
      const again = button('', 'btn btn--primary')
      again.append(label.element)
      again.addEventListener('click', async () => {
        again.disabled = true
        label.show(t('Starting again…'))
        await Promise.resolve(bridge.restartWorker()).catch(() => false)
        location.reload()
      })
      actions.append(again)
    }
    card.append(actions)
    splash.append(card)
  }

  // The worker answered after all, or the app quits: the splash goes on as it does
  function hide() {
    card?.remove()
    card = null
    splash.classList.remove('splash--failed', 'splash--error')
  }

  return {
    show,
    hide,
    get shown() {
      return card !== null && card.isConnected
    }
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function button(label, className = 'btn') {
  const node = el('button', className, label || undefined)
  node.type = 'button'
  return node
}
