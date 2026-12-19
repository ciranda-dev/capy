// One restart reaches the newest version: a launch right after an update, into a version that still isn't the
// newest, goes on to the newest before the rooms (or the lock screen) show. The worker looks for it, downloads it
// and says when it is there (workers/lib/updates.js), and main applies it and relaunches (electron/autoupdate.js).
// Meanwhile the splash says what is happening, as the worker measures it. "Open Capy now" lets the person in at
// once, and the update goes on in the sidebar's card. The hold lasts only while the worker says the chain is on,
// and the worker gives up on the look after 20 s and on the download after 10 min.
import { t } from '../i18n.js'
import * as events from '../events.js'
import { versionOf, downloadDetail } from '../update.js'

const HOLDING = new Set(['checking', 'downloading', 'ready'])

// Whether the worker's chain keeps the splash up
export function holds(chain) {
  return !!chain && HOLDING.has(chain.state)
}

// skip(): tells the worker the person opened Capy (bus 'update-chain-skip')
export function mount(splash, { skip = () => {} } = {}) {
  const line = splash.querySelector('#splash-status')
  let chain = null
  let update = null // the 'update' events: the download's percent and bytes
  let release = null // ends the hold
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

  // Resolves at once when nothing holds, else once the chain is over (or skipped)
  function hold() {
    if (!holds(chain)) return Promise.resolve()
    return new Promise((resolve) => {
      release = resolve
      draw()
    })
  }

  // go: false when the app quits (the restart into the newest): the box goes, and nothing opens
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
    // bytes of the whole, speed and time left, as the worker measured them (nothing while unknown)
    const words = downloading && update?.state === 'updating' ? downloadDetail(update) : ''
    detail.textContent = words
    if (words) bar.setAttribute('aria-valuetext', words)
    else bar.removeAttribute('aria-valuetext')
    // Restarting: nothing left to skip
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
