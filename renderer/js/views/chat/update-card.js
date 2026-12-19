import { t } from '../../i18n.js'
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { downloadDetail, reasonText, moveFor, nextText, stallText, clock } from '../../update.js'
import { h } from './dom.js'
import { postpone, sentence, minutes, putOff, heldByCall } from '../../auto-update.js'

const bridge = window.bridge
const MILESTONES = [25, 50, 75]
const AFTER_CALL_MS = 5000

const RING = 75.4
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const versionOf = (version) => (version ? 'v' + String(version).replace(/^v/, '') : '')

const fill = (element, ...parts) =>
  element.replaceChildren(
    ...parts.filter((part) => part !== null && part !== undefined && part !== false)
  )

const SEEN = 'capy:update-back-seen'
function seenBack() {
  try {
    return localStorage.getItem(SEEN) || ''
  } catch {
    return ''
  }
}
function remember(key) {
  try {
    localStorage.setItem(SEEN, key)
  } catch {}
}

export function mountUpdate({ onReveal = () => {} } = {}) {
  let update = null
  let call = null
  let later = false
  let afterCall = false
  let applying = false
  let pending = false
  let timer = null
  let said = -1
  let shown = ''
  let held = null
  let place = null
  let stall = ''
  let hidden = seenBack()
  let moving = false
  let moveFailed = false
  let auto = null

  const card = h('div', { class: 'side__update', hidden: true })
  const live = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' })
  const dot = () => h('i', { class: 'update-chip__dot', 'aria-hidden': 'true' })
  const chip = h(
    'button',
    { type: 'button', class: 'update-chip', hidden: true },
    dot(),
    h('span', {}, t('Update'))
  )
  const rail = h('button', {
    type: 'button',
    class: 'update-chip update-chip--dot rail__update',
    hidden: true
  })
  rail.append(dot())
  const SVG = 'http://www.w3.org/2000/svg'
  const ring = document.createElementNS(SVG, 'svg')
  ring.setAttribute('class', 'update-chip__ring')
  ring.setAttribute('viewBox', '0 0 28 28')
  ring.setAttribute('aria-hidden', 'true')
  const circle = (cls) => {
    const c = document.createElementNS(SVG, 'circle')
    c.setAttribute('class', cls)
    c.setAttribute('cx', '14')
    c.setAttribute('cy', '14')
    c.setAttribute('r', '12')
    return c
  }
  const ringLeft = circle('update-chip__left')
  ring.append(circle('update-chip__track'), ringLeft)

  function restart() {
    if (applying) return
    applying = true
    pending = false
    clearTimeout(timer)
    render()
    if (counting()) say(t('Restarting…'))
    events.emit('apply-update')
  }

  function clicked() {
    if (call || counting()) {
      later = false
      render()
      onReveal()
      if (call) card.querySelector('button')?.focus()
      return
    }
    restart()
  }
  chip.addEventListener('click', clicked)
  rail.addEventListener('click', clicked)

  function say(text) {
    live.textContent = text
  }

  function render() {
    const state = update?.state
    const ready = state === 'ready'
    const problem = problemNow()
    const soon = counting()
    const showCard =
      state === 'updating' || (ready && (!later || soon)) || (!!problem && problem.key !== hidden)
    card.hidden = !showCard
    const chipOn = ready && later
    chip.hidden = !chipOn
    rail.hidden = !ready
    const label = call ? t('Update ready, it waits for your call') : t('Restart to update')
    const full =
      !call && auto?.phase === 'waiting' && auto.dueAt
        ? t('Update: restart to update · restarts by itself at a quiet moment after {time}', {
            time: clock(auto.dueAt)
          })
        : t('Update') + ': ' + label
    for (const button of [chip, rail]) {
      button.title = full
      button.setAttribute('aria-label', full)
      button.disabled = applying || pending
    }
    drawRing(soon)
    if (!showCard) {
      shown = ''
      card.replaceChildren()
      return
    }
    if (state === 'updating') return drawDownload()
    if (problem) return drawProblem(problem)
    if (soon) return drawCountdown()
    drawReady()
  }

  function drawDownload() {
    const percent = Math.max(0, Math.min(100, update.percent || 0))
    if (shown !== 'down') {
      shown = 'down'
      said = -1
      card.className = 'side__update side__update--down'
      fill(
        card,
        h(
          'div',
          { class: 'side__update-row' },
          h('span', { class: 'side__update-title' }, t('Downloading update')),
          h('span', { class: 'side__update-pct mono' })
        ),
        h(
          'div',
          {
            class: 'side__update-bar',
            role: 'progressbar',
            'aria-label': t('Update download'),
            'aria-valuemin': 0,
            'aria-valuemax': 100
          },
          h('span')
        ),
        h('p', { class: 'side__update-detail mono', hidden: true }),
        h('p', { class: 'side__update-note' }, t('You can keep chatting while it finishes.'))
      )
    }
    const detail = downloadDetail(update)
    card.title = detail
    const line = card.querySelector('.side__update-detail')
    line.textContent = detail
    line.hidden = !detail
    const note = card.querySelector('.side__update-note')
    const words = stall || t('You can keep chatting while it finishes.')
    if (note.textContent !== words) {
      note.textContent = words
      if (stall) say(stall)
    }
    const bar = card.querySelector('.side__update-bar')
    bar.classList.toggle('is-unknown', !(percent > 0))
    if (detail) bar.setAttribute('aria-valuetext', detail)
    else bar.removeAttribute('aria-valuetext')
    if (percent > 0) {
      bar.setAttribute('aria-valuenow', percent)
      bar.firstElementChild.style.width = percent + '%'
    } else {
      bar.removeAttribute('aria-valuenow')
      bar.firstElementChild.style.width = ''
    }
    card.querySelector('.side__update-pct').textContent = percent > 0 ? percent + '%' : ''
    const milestone = MILESTONES.filter((at) => percent >= at).pop() ?? 0
    if (milestone > said) {
      said = milestone
      if (milestone > 0) say(t('Downloading update, {percent}%', { percent: milestone }))
    }
  }

  function problemNow() {
    const state = update?.state
    if (state === 'failed') {
      const reason = update.reason || 'unknown'
      return {
        key: `failed|${reason}|${update.retryAt || ''}`,
        kind: 'failed',
        reason,
        version: update.version,
        retryAt: update.retryAt,
        min: update.min
      }
    }
    if (held && (!state || state === 'idle')) {
      return { key: `held|${held.reason}|${held.version}`, kind: 'held', ...held }
    }
    return null
  }

  function drawProblem(problem) {
    const move = moveFor(problem.reason, place)
    const key = `${problem.key}|${!!call}|${moving}|${moveFailed}`
    if (shown === key) return
    if (!shown.startsWith(problem.kind)) say(reasonText(problem.reason, { place, ...problem }))
    shown = key
    card.title = ''
    const back = problem.reason === 'rolled-back'
    const title = back
      ? t('Back on {version}', { version: versionOf(problem.from) })
      : problem.kind === 'failed'
        ? t('Update didn’t go in')
        : t('Update waiting')
    const said = [
      reasonText(problem.reason, { place, ...problem }),
      move ? move.text : nextText(problem.reason, problem)
    ]
    if (moveFailed) said.push(t('Capy couldn’t move itself. Try again in a moment.'))
    const actions = []
    if (move) {
      const go = h(
        'button',
        {
          type: 'button',
          class: 'btn btn--primary side__update-now',
          disabled: moving || !!call,
          title: call ? t('After your call') : ''
        },
        moving ? t('Moving…') : move.button
      )
      go.addEventListener('click', async () => {
        if (call || moving) return
        moving = true
        moveFailed = false
        render()
        const result = await bridge.moveApp?.().catch(() => null)
        moving = false
        moveFailed = !result?.ok
        render()
      })
      actions.push(go)
    }
    const away = h(
      'button',
      { type: 'button', class: 'btn side__update-later' },
      back ? t('Got it') : t('Later')
    )
    away.addEventListener('click', () => {
      hidden = problem.key
      if (back) remember(problem.key)
      render()
    })
    actions.push(away)
    card.className = 'side__update side__update--problem'
    fill(
      card,
      h(
        'div',
        { class: 'side__update-head' },
        h('span', { class: 'side__update-tile side__update-tile--problem' }, icon('alert')),
        h(
          'div',
          { class: 'side__update-who' },
          h('span', { class: 'side__update-title side__update-title--big' }, title),
          problem.version
            ? h('span', { class: 'side__update-ver mono' }, versionOf(problem.version))
            : null
        )
      ),
      h('p', { class: 'side__update-body', role: 'status' }, said.filter(Boolean).join(' ')),
      h('div', { class: 'actions actions--fill side__update-actions' }, ...actions)
    )
  }

  function drawReady() {
    const next = versionOf(update.version)
    const current = versionOf(bridge.pkg?.().version)
    const byCall = !!call && heldByCall(auto)
    const foot = call ? null : footOf(auto)
    const key =
      (call ? (byCall ? 'autocall:' : 'call:') + call.roomId : 'ready') +
      `|${applying || pending}|${applying}|${afterCall}|${next}|${foot?.key || ''}`
    if (shown === key) return
    const was = shown
    shown = key
    card.title = ''
    if (byCall) {
      if (!was.startsWith('autocall')) say(t('Restarts after your call.'))
      return drawAfterCall(next)
    }
    if (!was.startsWith(call ? 'call' : 'ready') && !was.startsWith('soon')) say(t('Update ready'))
    if (call) return drawWaiting(next)

    const tile = h('span', { class: 'side__update-tile' }, icon('download'))
    const versions = next ? (current && current !== next ? `${current} → ${next}` : next) : ''
    const now = h(
      'button',
      { type: 'button', class: 'btn btn--primary side__update-now', disabled: applying || pending },
      applying || pending ? t('Restarting…') : t('Restart now')
    )
    now.addEventListener('click', restart)
    const soon = h(
      'button',
      { type: 'button', class: 'btn side__update-later', disabled: applying },
      t('Later')
    )
    soon.addEventListener('click', () => {
      if (applying) return
      clearTimeout(timer)
      pending = false
      afterCall = false
      later = true
      render()
    })
    card.className = 'side__update side__update--ready'
    fill(
      card,
      h(
        'div',
        { class: 'side__update-head' },
        tile,
        h(
          'div',
          { class: 'side__update-who' },
          h('span', { class: 'side__update-title side__update-title--big' }, t('Update ready')),
          versions ? h('span', { class: 'side__update-ver mono' }, versions) : null
        )
      ),
      h('p', { class: 'side__update-body' }, t('Your rooms and messages stay where they are.')),
      h('div', { class: 'actions actions--fill side__update-actions' }, now, soon),
      foot
        ? h('p', { class: 'side__update-auto' }, icon('clock'), h('span', {}, ...foot.nodes))
        : null
    )
  }

  function footOf(state) {
    if (!state) return null
    if (state.phase === 'waiting' && state.dueAt) {
      const time = clock(state.dueAt)
      return {
        key: 'left|' + time,
        nodes: sentence(t('Left alone, it restarts by itself at a quiet moment after {time}.'), {
          time
        })
      }
    }
    if (putOff(state)) {
      const time = clock(state.dueAt)
      return {
        key: 'off|' + time,
        nodes: sentence(t('Put off: not before {time}, at a quiet moment.'), { time })
      }
    }
    if (state.phase === 'due') {
      return { key: 'due', nodes: [t('Waiting for a quiet moment to restart by itself.')] }
    }
    return null
  }

  function drawCountdown() {
    const left = auto.postponesLeft
    const key = `soon|${auto.canPostpone}|${left}|${applying}`
    if (shown !== key) {
      const was = shown
      shown = key
      card.title = ''
      if (!was.startsWith('soon')) {
        say(
          auto.canPostpone
            ? t('Restarting to update in a minute. Not now puts it off.')
            : t('Restarting to update in a minute.')
        )
      }
      const now = h(
        'button',
        { type: 'button', class: 'btn btn--primary side__update-now', disabled: applying },
        applying ? t('Restarting…') : t('Restart now')
      )
      now.addEventListener('click', restart)
      const actions = [now]
      if (auto.canPostpone) {
        const off = h(
          'button',
          {
            type: 'button',
            class: 'btn side__update-later side__update-notnow',
            title: t('Puts it off an hour or more'),
            disabled: applying
          },
          t('Not now')
        )
        off.addEventListener('click', async () => {
          if (applying) return
          off.disabled = true
          if (!(await postpone())) off.disabled = false
        })
        actions.push(off)
      }
      const body = !auto.canPostpone
        ? t('Put off three times, so this one goes ahead. It never restarts during a call.')
        : left === 1
          ? t('What you are writing stays through the restart. Not now works once more.')
          : t('What you are writing stays through the restart.')
      card.className = 'side__update side__update--soon'
      fill(
        card,
        h(
          'div',
          { class: 'side__update-row' },
          h('span', { class: 'side__update-title' }, t('Restarting to update')),
          h('span', { class: 'side__update-left mono', 'aria-hidden': 'true' })
        ),
        h('div', { class: 'side__update-bar', 'aria-hidden': 'true' }, h('span')),
        h('p', { class: 'side__update-body' }, body),
        h('div', { class: 'actions actions--fill side__update-actions' }, ...actions)
      )
    }
    card.querySelector('.side__update-left').textContent = minutes(auto.left)
    card.querySelector('.side__update-bar > span').style.transform = `scaleX(${share()})`
  }

  function share() {
    const total = auto?.total || 60000
    const left = Math.max(0, Math.min(total, auto?.left || 0))
    return (reduced() ? Math.ceil(left / 10000) * 10000 : left) / total
  }

  function drawRing(soon) {
    if (!soon) {
      ring.remove()
      return
    }
    if (!ring.isConnected) rail.prepend(ring)
    ringLeft.style.strokeDashoffset = String(RING * (1 - share()))
    const tens = Math.ceil((auto.left || 0) / 10000) * 10000
    const label = t('Restarting to update, {time}', { time: minutes(tens) })
    rail.title = label
    rail.setAttribute('aria-label', label)
  }

  function drawAfterCall(next) {
    const anyway = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--quiet side__update-anyway',
        disabled: applying || pending
      },
      applying || pending ? t('Restarting…') : t('Restart now anyway')
    )
    anyway.addEventListener('click', restart)
    card.className = 'side__update side__update--ready side__update--call'
    fill(
      card,
      h(
        'div',
        { class: 'side__update-head' },
        h('span', { class: 'side__update-tile side__update-tile--call' }, icon('phone')),
        h(
          'div',
          { class: 'side__update-who' },
          h(
            'span',
            { class: 'side__update-title side__update-title--big' },
            t('Restarts after your call')
          ),
          h(
            'span',
            { class: 'side__update-ver' },
            ...(next ? sentence(t('{version} ready'), { version: next }) : [t('Ready')])
          )
        )
      ),
      h(
        'p',
        { class: 'side__update-body' },
        t(
          'The countdown stopped when the call started. It looks for a quiet moment again once you hang up.'
        )
      ),
      anyway
    )
  }

  function drawWaiting(next) {
    const wait = h(
      'button',
      {
        type: 'button',
        class: 'switch-row side__update-wait',
        role: 'switch',
        'aria-checked': String(afterCall)
      },
      h(
        'span',
        { class: 'switch-row__text' },
        afterCall ? t('Restarts when the call ends') : t('Restart when the call ends')
      ),
      h('span', { class: 'switch', 'aria-hidden': 'true', 'aria-checked': String(afterCall) })
    )
    wait.addEventListener('click', () => {
      afterCall = !afterCall
      render()
      card.querySelector('.side__update-wait')?.focus()
    })
    const anyway = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--quiet side__update-anyway',
        disabled: applying || pending
      },
      applying || pending ? t('Restarting…') : t('Restart now anyway')
    )
    anyway.addEventListener('click', restart)
    card.className = 'side__update side__update--ready side__update--call'
    fill(
      card,
      h(
        'div',
        { class: 'side__update-head' },
        h('span', { class: 'side__update-tile side__update-tile--call' }, icon('phone')),
        h(
          'div',
          { class: 'side__update-who' },
          h(
            'span',
            { class: 'side__update-title side__update-title--big' },
            t('Update after your call')
          ),
          h(
            'span',
            { class: 'side__update-ver mono' },
            next ? t('{version} ready', { version: next }) : t('Ready')
          )
        )
      ),
      h(
        'p',
        { class: 'side__update-body' },
        t('Restarting now would drop you from {room}.', { room: call.name })
      ),
      wait,
      anyway
    )
  }

  events.on('update', (next) => {
    if (next.state === 'updating' && update?.state !== 'updating') later = false
    if (next.state === 'updating') applying = false
    if (next.state === 'failed') {
      applying = false
      pending = false
      clearTimeout(timer)
    }
    update = next
    render()
  })

  events.on('update-status', (status) => {
    place = status.place || null
    const next = status.held || null
    const words = stallText(status.stall)
    if (JSON.stringify(next) === JSON.stringify(held) && words === stall) return
    held = next
    stall = words
    render()
  })

  events.on('auto-update', (next) => {
    const was = auto
    auto = next
    if (next.phase === 'countdown' && was?.phase !== 'countdown') later = false
    if (was?.phase === 'countdown' && putOff(next) && !call) {
      say(t('Put off. Not before {time}.', { time: clock(next.dueAt) }))
    }
    render()
  })
  events.on('auto-update-apply', () => {
    if (call || update?.state !== 'ready') return
    restart()
  })

  events.on('call-state', (next) => {
    const ended = call && !next
    call = next
    if (next) {
      clearTimeout(timer)
      pending = false
    } else if (ended && afterCall && update?.state === 'ready' && !applying) {
      afterCall = false
      pending = true
      timer = setTimeout(restart, AFTER_CALL_MS)
    }
    render()
  })

  function counting() {
    return update?.state === 'ready' && !call && auto?.phase === 'countdown'
  }

  return { card, live, chip, rail }
}
