import * as events from '../events.js'
import { t } from '../i18n.js'
import { icon } from '../ui/icons.js'

const bridge = window.bridge
const FLAG = 'capy:reconnected'
const SHOWN = 4000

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

  if (reconnected()) show('reconnected', t('Capy reconnected'))
}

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
