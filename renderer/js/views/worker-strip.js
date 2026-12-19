// The main worker came back: a quiet strip across the top of the window, in the report
// strip's look. Main starts a worker that stopped on its own again by itself (electron/revive.js)
// and says so: 'worker-reconnecting' while it waits to, 'worker-restarted' once the new one
// booted (the window then loads again and attaches to it, as a reopened window does, so every
// view asks the new worker for what it shows; the strip then says "Capy reconnected" for a few
// seconds), and 'worker-gave-up' after three tries in a row, with a Restart button.
import * as events from '../events.js'
import { t } from '../i18n.js'
import { icon } from '../ui/icons.js'

const bridge = window.bridge
const FLAG = 'capy:reconnected' // this load is the one after a restart
const SHOWN = 4000 // ms "Capy reconnected" stays

export function mount(root) {
  root.className = 'report-strip worker-strip'
  root.hidden = true
  root.setAttribute('role', 'status')
  const mark = document.createElement('span')
  mark.className = 'report-strip__icon'
  const text = document.createElement('span')
  text.className = 'report-strip__text'
  const restart = document.createElement('button')
  restart.type = 'button'
  // A small primary of the standard (the report strip's classes stay as hooks)
  restart.className = 'btn btn--sm btn--primary'
  restart.textContent = t('Restart')
  root.append(mark, text, restart)

  let timer = null
  const show = (state, line) => {
    clearTimeout(timer)
    root.dataset.state = state
    root.classList.toggle('report-strip--sent', state === 'reconnected')
    mark.replaceChildren(icon(state === 'reconnected' ? 'check' : 'alert'))
    text.textContent = line
    restart.hidden = state !== 'gave-up'
    restart.disabled = false
    root.hidden = false
    if (state === 'reconnected') timer = setTimeout(() => (root.hidden = true), SHOWN)
  }

  events.on('worker-reconnecting', () => show('reconnecting', t('Reconnecting…')))
  events.on('worker-gave-up', () => show('gave-up', t('Capy stopped working in the background.')))
  events.on('worker-restarted', () => {
    try {
      sessionStorage.setItem(FLAG, '1')
    } catch {}
    location.reload()
  })
  restart.addEventListener('click', async () => {
    restart.disabled = true
    show('reconnecting', t('Reconnecting…'))
    if (!(await bridge.restartWorker?.().catch(() => false))) {
      show('gave-up', t('Capy stopped working in the background.'))
    }
  })

  // The load after a restart: no splash to wait for, and a word that it's back
  if (reconnected()) show('reconnected', t('Capy reconnected'))
}

// Whether this load is the one after the worker came back (read once, then forgotten)
let after = null
export function reconnected() {
  if (after !== null) return after
  try {
    after = sessionStorage.getItem(FLAG) === '1'
    sessionStorage.removeItem(FLAG)
  } catch {
    after = false
  }
  return after
}
