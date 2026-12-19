import { t } from '../i18n.js'
import * as events from '../events.js'
import { versionOf, downloadDetail } from '../update.js'

const HOLDING = new Set(['checking', 'downloading', 'ready'])

export function holds(chain) {
  return !!chain && HOLDING.has(chain.state)
}

export function mount(splash, { skip = () => {} } = {}) {
  const line = splash.querySelector('#splash-status')
  let chain = null
  let update = null
  let release = null
  let box = null

  events.on('update-status', (status) => {
    chain = status?.chain || null
    if (!release) return
    if (holds(chain)) draw()
    else end()
  })
  events.on('update', (next) => {
    update = next
    if (release) draw()
  })

  function hold() {
    if (!holds(chain)) return Promise.resolve()
    return new Promise((resolve) => {
      release = resolve
      draw()
    })
  }

  function end({ go = true } = {}) {
    if (!release) return
    const done = release
    release = null
    box?.remove()
    box = null
    if (!go) return
    if (line) line.textContent = ''
    done()
  }

  function draw() {
    if (!box) box = build()
    const version = versionOf(chain.version)
    const state = chain.state
    if (line) {
      line.textContent =
        state === 'ready'
          ? version
            ? t('Restarting into {version}…', { version })
            : t('Restarting…')
          : state === 'downloading' && version
            ? t('Updating to {version}…', { version })
            : t('Looking for a newer version…')
    }
    const downloading = state === 'downloading'
    const bar = box.querySelector('.splash__chain-bar')
    const detail = box.querySelector('.splash__chain-detail')
    bar.hidden = !downloading
    detail.hidden = !downloading
    const percent = downloading && update?.state === 'updating' ? update.percent || 0 : 0
    bar.classList.toggle('is-unknown', !(percent > 0))
    if (percent > 0) {
      bar.setAttribute('aria-valuenow', String(percent))
      bar.firstElementChild.style.width = percent + '%'
    } else {
      bar.removeAttribute('aria-valuenow')
      bar.firstElementChild.style.width = ''
    }
    const words = downloading && update?.state === 'updating' ? downloadDetail(update) : ''
    detail.textContent = words
    if (words) bar.setAttribute('aria-valuetext', words)
    else bar.removeAttribute('aria-valuetext')
    box.querySelector('.splash__chain-open').hidden = state === 'ready'
  }

  function build() {
    const el = document.createElement('div')
    el.className = 'splash__chain'
    const bar = document.createElement('div')
    bar.className = 'splash__chain-bar'
    bar.setAttribute('role', 'progressbar')
    bar.setAttribute('aria-label', t('Update download'))
    bar.setAttribute('aria-valuemin', '0')
    bar.setAttribute('aria-valuemax', '100')
    bar.append(document.createElement('span'))
    const detail = document.createElement('p')
    detail.className = 'splash__chain-detail mono'
    const open = document.createElement('button')
    open.type = 'button'
    open.className = 'btn btn--quiet splash__chain-open'
    open.textContent = t('Open Capy now')
    open.title = t('The update goes on in the sidebar, and a restart applies it.')
    open.addEventListener('click', () => {
      skip()
      end()
    })
    el.append(bar, detail, open)
    splash.append(el)
    return el
  }

  return { hold, end, holding: () => !!release }
}
