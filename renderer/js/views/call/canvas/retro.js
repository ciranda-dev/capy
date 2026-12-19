// The retro's round, over the top of the board while the board has one: notes stay on each device
// until everyone is ready, or a countdown anyone starts runs out; then every device shows them all
// at once. Nobody runs it
import { LOOK_COLORS, colorOf } from './model.js'
import {
  DOTS,
  RETRO,
  allReady,
  countdownLeft,
  readyId,
  readyOf,
  revealPlaces,
  tally
} from './boards.js'
import { each, numberOf, safely, textOf } from '../../../safe.js'
import { brokenItem } from '../../../ui/broken.js'
import { t } from '../../../i18n.js'
import { el } from './ui.js'
import { clockOf } from './chrome.js'

const REVEAL_WAIT = 4000 // ms a revealed retro waits for everyone's notes before tidying them
const COUNTDOWNS = [1, 2, 3, 5] // minutes a retro's countdown can run

// people() → the keys of everyone in the call, who all have to be ready; publish() sends your
// notes once they show; repaint() draws every element again
export function createRetro({
  me,
  who,
  people,
  readOnly,
  root,
  elements,
  live,
  entries,
  ordered,
  change,
  settle,
  batch,
  lockedOut,
  publish,
  repaint
}) {
  let revealedAt = 0 // when this device saw the retro's notes shown, for the tidy-up
  let laidOut = false
  const retroBar = el('div', 'cv-retro')
  retroBar.hidden = true
  // It sits top left, where the problem and the pieces are: while it shows, they
  // move down by its height, so neither covers the other
  if (typeof window.ResizeObserver === 'function') {
    new window.ResizeObserver(
      safely(() => {
        const h = retroBar.hidden ? 0 : retroBar.offsetHeight
        root.style.setProperty('--retro-h', h ? h + 12 + 'px' : '0px')
      })
    ).observe(retroBar)
  }
  retroBar.setAttribute('role', 'region')
  retroBar.setAttribute('aria-label', t('Retro'))

  function retroState() {
    const data = live(RETRO)
    if (!data) return null
    const element = elements.get(RETRO)
    const since = element.by === me.key ? element.at : element.localAt
    const left = countdownLeft(data.countdown, Date.now(), since)
    return { data, left, ready: readyOf(entries()), people: people() }
  }

  function myNotes() {
    let n = 0
    for (const element of elements.values()) {
      if (element.local && !element.deleted) n++
    }
    return n
  }

  function setReady(ready) {
    const id = readyId(me.key)
    change(id, { type: 'ready', ready, count: myNotes() })
    settle([id])
  }

  function setCountdown(countdown) {
    const data = live(RETRO)
    if (!data || data.revealed) return
    change(RETRO, { ...data, countdown })
    settle([RETRO])
  }

  // Every 250 ms: say how many notes you wrote, show them all when it's time, then put yours
  // in their place
  function retroTick() {
    const state = retroState()
    if (!state || readOnly) return
    // On a board someone else locked, your notes wait here until it's unlocked
    if (lockedOut()) return paintRetro()
    const { data } = state
    if (!data.revealed) {
      const mine = state.ready.get(me.key)
      if (mine && mine.count !== myNotes()) setReady(mine.ready)
      else if (!mine && myNotes() > 0) setReady(false)
      const everyone = allReady(state.people, state.ready)
      if (everyone || state.left === 0) {
        change(RETRO, { ...data, revealed: true, countdown: null })
        settle([RETRO])
      }
      paintRetro()
      return
    }
    // Shown: your notes go out, and once everyone's are here, each device tidies its own
    if (publish()) repaint()
    if (!revealedAt) revealedAt = Date.now()
    if (!laidOut) {
      const list = entries()
      const expected = [...state.ready].every(
        ([key, { count }]) =>
          list.filter((item) => item.by === key && item.data.type === 'sticky').length >= count
      )
      if (expected || Date.now() - revealedAt > REVEAL_WAIT) {
        laidOut = true
        tidy()
      }
    }
    paintRetro()
  }

  // The retro's notes in a grid in each column, in one order on every device; each device
  // moves only the notes it wrote, so nothing is said twice
  function tidy(all = false) {
    const list = ordered().map(({ id, data }) => ({ id, data, by: elements.get(id).by }))
    const columns = list.filter((item) => item.data.type === 'frame' && item.data.column)
    const stickies = list.filter((item) => item.data.type === 'sticky' && !item.data.goal)
    const places = revealPlaces(columns, stickies)
    batch((set) => {
      for (const place of places) {
        const item = list.find((entry) => entry.id === place.id)
        if (!all && item.by !== me.key) continue
        if (item.data.x === place.x && item.data.y === place.y) continue
        set(place.id, { ...item.data, x: place.x, y: place.y })
      }
    })
  }

  function paintRetro() {
    const state = retroState()
    retroBar.hidden = !state
    if (!state) root.style.setProperty('--retro-h', '0px')
    root.classList.toggle('has-retro', !!state)
    if (!state) return
    const { data, ready, left } = state
    const inCall = state.people.length ? state.people : [me.key]
    const votes = data.revealed ? tally(entries(), me.key) : null
    const key = JSON.stringify([
      data.revealed,
      data.countdown?.running,
      left === null ? null : Math.ceil(left / 1000),
      inCall.map((k) => [k, ready.get(k), who(k)?.name]),
      votes?.left,
      myNotes(),
      readOnly
    ])
    if (retroBar.dataset.key === key) return
    retroBar.dataset.key = key
    retroBar.replaceChildren()
    retroBar.dataset.revealed = String(!!data.revealed)
    const head = el('div', 'cv-retro__head')
    head.append(el('span', 'cv-retro__label', t('Retro')))
    const status = el('span', 'cv-retro__status')
    if (data.revealed) {
      status.textContent = t("Everyone's notes are showing. Vote, group them, make tasks.")
    } else {
      const done = inCall.filter((k) => ready.get(k)?.ready).length
      status.textContent = t('Your notes stay hidden until everyone is ready ({done} of {all})', {
        done,
        all: inCall.length
      })
    }
    head.append(status)
    const peopleRow = el('div', 'cv-retro__people')
    // one person's chip that can't be drawn is a note in its place, the others still show
    const chips = each(
      inCall,
      (k) => {
        const person = k === me.key ? { ...me, me: true } : who(k) || {}
        const mark = ready.get(k)
        const chip = el('span', 'cv-retro__person' + (mark?.ready ? ' is-ready' : ''))
        chip.dataset.key = k
        const said = textOf(person.name, 120)
        const dot = el('span', 'cv-retro__avatar', (said || '?').slice(0, 1).toUpperCase())
        const look = numberOf(person.look, 0)
        dot.style.setProperty('--look', colorOf(LOOK_COLORS[look % LOOK_COLORS.length]))
        const name = k === me.key ? t('You') : said || t('Someone')
        chip.append(dot, el('span', 'cv-retro__name', name))
        const count = k === me.key ? myNotes() : mark?.count || 0
        chip.append(
          el(
            'span',
            'cv-retro__count mono',
            data.revealed ? '' : mark?.ready ? '✓ ' + count : String(count)
          )
        )
        chip.title = mark?.ready
          ? t('{name} is ready, {n} notes', { name, n: count })
          : t('{name} is writing, {n} notes', { name, n: count })
        return chip
      },
      () => brokenItem('span', 'cv-retro__person')
    )
    peopleRow.append(...chips)
    const actions = el('div', 'actions actions--tight cv-retro__actions')
    if (!data.revealed && !readOnly) {
      const mine = ready.get(me.key)?.ready
      // lit (aria-pressed) while you are ready: a toggle, pressed again to write on
      const readyButton = el(
        'button',
        'btn btn--sm btn--primary cv-retro__ready',
        mine ? t('Ready ✓') : t('I’m ready')
      )
      readyButton.type = 'button'
      readyButton.setAttribute('aria-pressed', String(!!mine))
      readyButton.addEventListener('click', () => setReady(!mine))
      actions.append(readyButton)
      if (data.countdown?.running) {
        const clock = el('span', 'cv-retro__clock mono', clockOf(left + 999))
        clock.title = t('The notes show when the countdown ends')
        const stop = el('button', 'btn btn--sm btn--quiet cv-retro__small', t('Stop'))
        stop.type = 'button'
        stop.addEventListener('click', () => setCountdown(null))
        actions.append(clock, stop)
      } else {
        const label = el('span', 'cv-retro__or', t('or show in'))
        actions.append(label)
        for (const minutes of COUNTDOWNS) {
          const start = el('button', 'btn btn--sm cv-retro__small', minutes + ':00')
          start.type = 'button'
          start.title = t('Show everyone’s notes in {n} min', { n: minutes })
          start.addEventListener('click', () =>
            setCountdown({ ms: minutes * 60000, running: true, elapsedMs: 0 })
          )
          actions.append(start)
        }
      }
    } else if (votes) {
      const dots = el('span', 'cv-retro__dots')
      dots.setAttribute('aria-label', t('{n} dots left', { n: votes.left }))
      for (let i = 0; i < DOTS; i++) dots.append(el('i', i < votes.left ? 'is-left' : ''))
      actions.append(dots, el('span', 'cv-retro__left mono', t('{n} left', { n: votes.left })))
      if (!readOnly) {
        const tidyButton = el('button', 'btn btn--sm cv-retro__small', t('Tidy up'))
        tidyButton.type = 'button'
        tidyButton.title = t('Put every note in a grid in its column')
        tidyButton.setAttribute('aria-label', tidyButton.title)
        tidyButton.addEventListener('click', () => tidy(true))
        actions.append(tidyButton)
      }
    }
    retroBar.append(head, peopleRow, actions)
  }

  function retroHidden() {
    const data = live(RETRO)
    return !!data && !data.revealed
  }

  return { bar: retroBar, tick: retroTick, paint: paintRetro, hidden: retroHidden }
}
