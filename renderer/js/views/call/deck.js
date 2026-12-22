import * as bus from '../../bus.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { t } from '../../i18n.js'
import { fromBase64 } from '../../media/base64.js'
import { begin, sync, turn, back, wanted, createCache, KEEP } from './deck-state.js'
import { createPdfWorker, LOST, PDF_WORKER } from './pdf-worker.js'
import { attempt, numberOf, report, safely, textOf } from '../../safe.js'

const bridge = window.bridge
const ASK_AGAIN = 5000
const MAX_PAGES = 5000
const MAX_PICTURE = 16 * 1024 * 1024
const DWELL = 3000

const REASONS = {
  'not-pdf': () => t('That file is not a PDF.'),
  'too-big': () => t('That PDF is too big to present.'),
  password: () => t('Capy can’t present a PDF that needs a password.'),
  unreadable: () => t('Capy couldn’t open that PDF.'),
  unavailable: () => t('This device can’t present a PDF.'),
  late: () => t('That PDF took too long to read, so Capy stopped reading it.')
}
const reasonOf = (reason) => (Object.hasOwn(REASONS, reason) ? REASONS[reason] : REASONS.unreadable)

function cleanView(raw) {
  if (!raw || typeof raw !== 'object') return null
  const pages = Math.min(MAX_PAGES, Math.max(1, Math.floor(numberOf(raw.pages, 1))))
  return {
    ...raw,
    deck: textOf(raw.deck, 200),
    by: textOf(raw.by, 200),
    name: textOf(raw.name, 300),
    mine: raw.mine === true,
    pages,
    page: Math.min(pages, Math.max(1, Math.floor(numberOf(raw.page, 1))))
  }
}

function pageOf(value, pages) {
  return Number.isInteger(value) && value >= 1 && value <= pages ? value : null
}

function personOf(who, key) {
  const person = attempt(() => who(key), null)
  if (person && typeof person === 'object') return person
  return { key: textOf(key, 8), name: '', tag: textOf(key, 8), look: 0, photo: null }
}

export function createDeck({ roomId, who, changed, moved = () => {}, slide = () => {} }) {
  let view = null
  let state = null
  let local = null
  let starting = false
  let reader = null
  let timer = null
  let dwell = null
  const pending = new Map()
  const pictures = createCache(KEEP, (picture) => URL.revokeObjectURL(picture.url))

  const root = el('div', 'deck')
  root.tabIndex = 0
  root.setAttribute('role', 'region')
  const stage = el('div', 'deck__stage')
  const image = el('img', 'deck__page')
  image.alt = ''
  image.draggable = false
  const failed = new Set()
  image.addEventListener(
    'error',
    safely(() => {
      const url = image.getAttribute('src')
      if (url) failed.add(url)
      paint()
    })
  )
  const loading = el('div', 'deck__loading')
  loading.setAttribute('aria-hidden', 'true')
  loading.append(el('span', 'deck__spinner'), el('span', 'deck__loading-text'))
  stage.append(image, loading)
  const title = el('div', 'deck__title')
  const titleFace = el('span', 'deck__title-face')
  const titleText = el('span', 'deck__title-text')
  title.append(icon('document'), titleFace, titleText)
  const bar = el('div', 'deck__bar')
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', t('Pages'))
  const prev = navButton('prev', 'chevronLeft', t('Previous page'))
  const next = navButton('next', 'chevronRight', t('Next page'))
  const count = el('span', 'deck__count mono')
  count.setAttribute('role', 'status')
  count.setAttribute('aria-live', 'polite')
  const follow = el('button', 'btn btn--sm btn--pill deck__follow')
  follow.type = 'button'
  follow.dataset.act = 'back'
  const stop = el('button', 'btn btn--sm btn--pill btn--hangup deck__stop')
  stop.type = 'button'
  stop.setAttribute('aria-label', t('Stop presenting'))
  stop.title = t('Stop presenting')
  stop.append(icon('x'), el('span', 'deck__label', t('Stop presenting')))
  bar.append(prev, count, next, follow, stop)
  root.append(stage, title, bar)

  root.addEventListener(
    'click',
    safely((event) => {
      const act = event.target?.closest?.('[data-act]')?.dataset.act
      if (act === 'prev') go(-1)
      else if (act === 'next') go(1)
      else if (act === 'back') comeBack()
    })
  )
  stop.addEventListener(
    'click',
    safely(() => stopPresenting())
  )
  root.addEventListener(
    'keydown',
    safely((event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || !state) return
      const keys = {
        ArrowRight: () => go(1),
        PageDown: () => go(1),
        ArrowLeft: () => go(-1),
        PageUp: () => go(-1),
        Home: () => jump(1),
        End: () => jump(state.pages)
      }
      if (!Object.hasOwn(keys, event.key)) return
      event.preventDefault()
      keys[event.key]()
    })
  )

  function navButton(act, name, label) {
    const button = el('button', 'btn btn--sm btn--icon btn--round deck__nav')
    button.type = 'button'
    button.dataset.act = act
    button.setAttribute('aria-label', label)
    button.title = label
    button.append(icon(name))
    return button
  }

  function pdf() {
    if (!reader) reader = createPdfWorker({ bridge })
    return reader
  }

  async function present(anchor, { tip }) {
    if (starting || !roomId()) return
    starting = true
    try {
      const picked = await bridge.pdfPick({
        title: t('Present a PDF'),
        filter: t('PDF documents')
      })
      if (!picked?.ok) {
        if (REASONS[picked?.reason]) tip(anchor, REASONS[picked.reason]())
        return
      }
      if (!roomId()) return
      dispose()
      const opened = await pdf().open(picked.path, picked.name)
      if (!roomId()) return pdf().close()
      local = { bytes: createCache(KEEP), jobs: new Map() }
      bus.send('deck-start', { roomId: roomId(), name: opened.name, pages: opened.pages })
    } catch (err) {
      tip(anchor, reasonOf(err?.reason)())
    } finally {
      starting = false
    }
  }

  function stopPresenting() {
    if (view?.mine && roomId()) bus.send('deck-stop', { roomId: roomId() })
  }

  function lost(reason) {
    if (!local) return
    dispose()
    stopPresenting()
    toast(
      reason === 'late'
        ? t('A page of that PDF took too long to draw, so Capy stopped presenting it.')
        : t('Capy couldn’t read that PDF any more, so it stopped presenting it.')
    )
  }

  function renderLocal(page) {
    if (!local) return Promise.reject(new Error('not presenting'))
    const have = local.bytes.get(page)
    if (have) return Promise.resolve(have)
    const mine = local
    if (mine.jobs.has(page)) return mine.jobs.get(page)
    const job = pdf()
      .page(page)
      .then((res) => {
        const entry = {
          data: fromBase64(res.data),
          base64: res.data,
          width: res.width,
          height: res.height
        }
        if (local === mine) mine.bytes.set(page, entry, [state?.page, state?.shared])
        return entry
      })
      .catch((err) => {
        if (local === mine && LOST.has(err?.reason)) lost(err.reason)
        throw err
      })
      .finally(() => mine.jobs.delete(page))
    mine.jobs.set(page, job)
    return job
  }

  async function serve(from, deck, page) {
    try {
      const entry = await renderLocal(page)
      if (!local || view?.deck !== deck || !roomId()) return
      bus.send('deck-send', {
        roomId: roomId(),
        to: from,
        deck,
        page,
        width: entry.width,
        height: entry.height,
        data: entry.base64
      })
    } catch {}
  }

  async function ensureLocal(page) {
    if (!local || pictures.has(page)) return
    try {
      const entry = await renderLocal(page)
      const mine = local
      if (!mine || pictures.has(page)) return
      pictures.set(page, pictureOf(entry), [state?.page, state?.shared])
      paint()
    } catch {}
  }

  async function prerender() {
    const shown = state
    if (!shown || !local) return
    for (const page of [shown.page + 1, shown.page + 2]) {
      if (page > shown.pages || !local) continue
      await ensureLocal(page).catch(() => {})
    }
  }

  function go(delta) {
    if (state) jump(state.page + delta)
  }

  function jump(page) {
    if (!state) return
    const step = turn(state, page)
    state = step.state
    if (step.go !== null && roomId()) bus.send('deck-go', { roomId: roomId(), page: step.go })
    paint()
    ensurePages()
  }

  function comeBack() {
    if (!state || state.mine) return
    state = back(state)
    paint()
    ensurePages()
  }

  function ensurePages() {
    if (!view || !state) return
    const now = performance.now()
    if (state.mine) {
      for (const page of [state.page, ...wanted(state, (p) => pictures.has(p))]) ensureLocal(page)
      prerender()
      return
    }
    for (const page of wanted(state, (p) => pictures.has(p))) {
      const asked = pending.get(page)
      if (asked && now - asked < ASK_AGAIN) continue
      pending.set(page, now)
      bus.send('deck-want', { roomId: roomId(), page })
    }
  }

  function handle(type, message) {
    try {
      if (!message || message.roomId !== roomId()) return
      if (type === 'deck') onView(message.deck)
      else if (type === 'deck-want') onWant(message)
      else if (type === 'deck-page') onPage(message)
    } catch (err) {
      report(err)
    }
  }

  function onWant({ from, deck, page }) {
    const wanted = pageOf(page, view?.pages ?? 0)
    if (typeof from !== 'string' || typeof deck !== 'string' || wanted === null) return
    serve(from, deck, wanted)
  }

  function onView(sent) {
    const next = cleanView(sent)
    if (sent && !next) {
      report(new Error('A presentation of a shape this app does not know'))
      return
    }
    const before = view
    view = next
    if (!next) {
      dispose()
      state = null
      stopTimer()
      if (before) changed()
      return
    }
    if (next.mine && !local) {
      bus.send('deck-stop', { roomId: roomId() })
      if (reader) reader.close()
      else attempt(() => Promise.resolve(bridge.stopWorker(PDF_WORKER)).catch(() => {}))
      return
    }
    if (!next.mine && local) {
      dispose()
      const person = personOf(who, next.by)
      toast(
        t('{name} is presenting now', {
          name: textOf(person.name, 120) || '#' + textOf(person.tag, 20)
        })
      )
    }
    if (!before || before.deck !== next.deck) {
      pictures.clear()
      pending.clear()
      state = begin(next)
    } else {
      state = sync(state, next)
    }
    startTimer()
    paint()
    ensurePages()
    // a page counts as a slide once the presenter stays on it, not while paging through
    if (next.mine && (before?.deck !== next.deck || before.page !== next.page)) {
      const { deck, page } = next
      const since = performance.now()
      clearTimeout(dwell)
      dwell = setTimeout(() => {
        if (!local || view?.deck !== deck || view.page !== page) return
        Promise.all([
          renderLocal(page),
          pdf()
            .text(page)
            .catch(() => '')
        ])
          .then(([entry, text]) => {
            if (local && view?.deck === deck) slide({ deck, page, data: entry.data, text, since })
          })
          .catch((err) => {
            if (!LOST.has(err?.reason) && local) report(err)
          })
      }, DWELL)
    }
    if (!before || before.deck !== next.deck) changed()
    else if (before.page !== next.page || before.pages !== next.pages) moved()
  }

  function onPage({ from, deck, page: sent, width, height, data }) {
    if (!view || view.mine || view.by !== from || view.deck !== deck) return
    const page = pageOf(sent, view.pages)
    if (page === null || typeof data !== 'string' || data.length > MAX_PICTURE) return
    pending.delete(page)
    let bytes
    try {
      bytes = fromBase64(data)
    } catch {
      return
    }
    pictures.set(
      page,
      pictureOf({ data: bytes, width: numberOf(width, 0), height: numberOf(height, 0) }),
      [state?.page, state?.shared]
    )
    paint()
    ensurePages()
  }

  function pictureOf({ data, width, height }) {
    return { url: URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })), width, height }
  }

  function dispose() {
    clearTimeout(dwell)
    if (!local) return
    const was = local
    local = null
    was.bytes.clear()
    if (reader) reader.close()
    pictures.clear()
  }

  function close() {
    view = null
    state = null
    stopTimer()
    dispose()
    pictures.clear()
    pending.clear()
    image.removeAttribute('src')
  }

  function startTimer() {
    if (timer) return
    timer = setInterval(() => {
      attempt(() => {
        if (view && state && !state.mine) ensurePages()
      })
    }, 2000)
  }

  function stopTimer() {
    clearInterval(timer)
    timer = null
  }

  function paint() {
    if (!view || !state) return
    const mine = view.mine
    const presenter = personOf(who, view.by)
    const label = textOf(presenter.name, 120) || '#' + textOf(presenter.tag, 20)
    root.setAttribute(
      'aria-label',
      mine
        ? t('You’re presenting {name}', { name: view.name })
        : t('{name} is presenting {file}', { name: label, file: view.name })
    )
    titleFace.replaceChildren(
      avatar({
        key: textOf(presenter.key, 200),
        name: label,
        look: numberOf(presenter.look, 0),
        photo: presenter.photo,
        size: 20
      })
    )
    titleText.textContent = mine
      ? t('You’re presenting · {file}', { file: view.name })
      : t('{name} · {file}', { name: label, file: view.name })
    const found = pictures.get(state.page)
    const picture = found && !failed.has(found.url) ? found : null
    if (picture) {
      if (image.getAttribute('src') !== picture.url) image.src = picture.url
      image.alt = t('Page {page} of {pages}', { page: state.page, pages: state.pages })
      image.dataset.page = String(state.page)
    } else if (found) {
      image.removeAttribute('src')
    }
    root.classList.toggle('is-loading', !picture)
    loading.querySelector('.deck__loading-text').textContent = t('Page {page}…', {
      page: state.page
    })
    count.textContent = ''
    const number = el('span', 'deck__count-now', String(state.page))
    count.append(number, document.createTextNode(' / ' + state.pages))
    count.setAttribute(
      'aria-label',
      t('Page {page} of {pages}', { page: state.page, pages: state.pages })
    )
    prev.disabled = state.page <= 1
    next.disabled = state.page >= state.pages
    const detached = !mine && !state.following
    follow.disabled = !detached
    follow.classList.toggle('is-away', detached)
    follow.replaceChildren()
    const words = (long, short) => {
      follow.append(el('span', 'deck__label', long), el('span', 'deck__label-short', short))
    }
    let said
    if (mine) {
      follow.append(el('span', 'deck__dot'))
      said = t('Others follow you unless they look away')
      words(said, t('Presenting'))
    } else if (detached) {
      follow.append(icon('chevronLeft'))
      said = t('Back to {name}’s page · {page}', { name: label, page: state.shared })
      words(said, t('Back to page {page}', { page: state.shared }))
    } else {
      follow.append(el('span', 'deck__dot'))
      said = t('Following {name}', { name: label })
      words(said, t('Following'))
    }
    follow.setAttribute('aria-label', said)
    follow.title = detached ? t('Back to the presenter’s page') : said
    stop.hidden = !mine
  }

  return {
    handle,
    present,
    close,
    get view() {
      return view
    },
    get presenting() {
      return !!view?.mine
    },
    element(size) {
      root.classList.toggle('deck--strip', size === 'strip')
      attempt(paint)
      return root
    },
    stop: stopPresenting
  }
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
