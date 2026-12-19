// Laser pointers, Follow me and Present: whose view this board follows, or that everyone follows
// yours, and the presenter's steps through the board's frames
import { HOLDERS, boundsOf } from './model.js'
import { svg } from './draw.js'
import { attempt, textOf } from '../../../safe.js'
import { t } from '../../../i18n.js'
import { ICONS, el, iconButton } from './ui.js'
import { inView, round1, showArea, toScreen } from './view.js'

const CURSOR_EVERY = 50 // ms between your cursor's updates

// tool() is the tool in use; onCursor(cursor) sends yours, onLeader(key) says who leads now;
// stayPut() keeps the board where it is shown when something new arrives
export function createFollow({
  me,
  who,
  root,
  screen,
  shareButton,
  minimizeButton,
  view,
  rect,
  selection,
  tool,
  ordered,
  schedule,
  flash,
  fit,
  stayPut,
  onCursor,
  onLeader
}) {
  const trails = new Map() // identity key -> [{ x, y, at }] of a laser pointer
  const leaders = new Map() // identity key -> { lead, at, since }: someone asks everyone to follow
  let leaderKey = null // the one leading who started last, for the call's header
  const declined = new Set() // leaders you stopped following
  let following = null // whose view this board follows
  let leading = false // everyone follows your view
  let presenting = null // { steps, at } while you present the board's frames
  let pointer = null // where your pointer last was on the board, for the leader's heartbeat
  let leadAt = 0
  let cursorAt = 0
  const followBar = el('div', 'cv-follow')
  followBar.hidden = true
  followBar.setAttribute('role', 'status')

  function sendCursor(point, force = false) {
    const now = Date.now()
    pointer = point
    if (!force && now - cursorAt < CURSOR_EVERY) return
    cursorAt = now
    const cursor = { x: round1(point[0]), y: round1(point[1]), sel: [...selection].slice(0, 100) }
    if (tool() === 'laser') {
      cursor.laser = true
      addTrail(me.key, point)
    }
    if (leading) {
      cursor.lead = viewRect()
      leadAt = now
    }
    onCursor(cursor)
  }

  // Someone's cursor, or null when they left the board: their laser, and whether they lead
  function heard(from, cursor) {
    if (cursor === null) {
      leaders.delete(from)
      return
    }
    if (cursor.laser) addTrail(from, [cursor.x, cursor.y])
    const since = leaders.get(from)?.since ?? Date.now()
    if (cursor.lead) leaders.set(from, { lead: cursor.lead, at: Date.now(), since })
    else leaders.delete(from)
  }

  function addTrail(key, [x, y]) {
    const list = (trails.get(key) || []).filter((p) => Date.now() - p.at < 1200)
    list.push({ x, y, at: Date.now() })
    trails.set(key, list.slice(-60))
    schedule()
  }

  function paintTrails() {
    const now = Date.now()
    let any = false
    for (const [key, list] of trails) {
      const fresh = list.filter((p) => now - p.at < 1200)
      if (fresh.length === 0) {
        trails.delete(key)
        continue
      }
      any = true
      trails.set(key, fresh)
      for (let i = 1; i < fresh.length; i++) {
        const [ax, ay] = toScreen(view, [fresh[i - 1].x, fresh[i - 1].y])
        const [bx, by] = toScreen(view, [fresh[i].x, fresh[i].y])
        const life = 1 - (now - fresh[i].at) / 1200
        screen.append(
          svg('line', {
            class: 'cv__laser',
            x1: ax,
            y1: ay,
            x2: bx,
            y2: by,
            'stroke-width': 2 + 4 * life,
            opacity: life
          })
        )
      }
      const head = fresh[fresh.length - 1]
      const [hx, hy] = toScreen(view, [head.x, head.y])
      screen.append(svg('circle', { class: 'cv__laser-dot', cx: hx, cy: hy, r: 6 }))
    }
    if (any) schedule()
  }

  // The part of the board you see, in its units
  function viewRect() {
    return inView(view, rect())
  }

  // Shows a part of the board, as big as it fits
  function showRect(area, margin = 0) {
    if (!showArea(view, rect(), area, margin)) return
    stayPut()
    schedule()
  }

  function setLeading(on) {
    leading = on
    if (on) {
      following = null
      flash(t('Others in the call follow your view unless they look away'))
    }
    sendCursor(pointer || [viewRect().x, viewRect().y], true)
    paintFollow()
  }

  // You moved the view yourself: you stop following
  function looked() {
    if (!following) return
    declined.add(following)
    following = null
    paintFollow()
  }

  function followTick() {
    const now = Date.now()
    for (const [key, item] of leaders) {
      if (now - item.at > 2500) {
        leaders.delete(key)
        declined.delete(key)
        if (following === key) following = null
      }
    }
    if (!leading && !following) {
      const next = [...leaders]
        .sort((a, b) => b[1].at - a[1].at)
        .find(([key]) => !declined.has(key))
      if (next) following = next[0]
    }
    if (following && leaders.has(following)) showRect(leaders.get(following).lead)
    if (leading && now - leadAt > 500) sendCursor(pointer || [0, 0], true)
    paintFollow()
    syncLeader()
  }

  // Who leads now: the one who started last (a heartbeat doesn't reorder them), said to the call
  // when it changes, and the Minimize button while there is one
  function syncLeader() {
    let next = null
    for (const [key, item] of leaders) {
      if (!next || item.since > leaders.get(next).since) next = key
    }
    minimizeButton.hidden = next === null
    if (next === leaderKey) return
    leaderKey = next
    attempt(() => onLeader(next))
  }

  function paintFollow() {
    const name = following ? textOf(who(following)?.name, 120) || t('Someone') : ''
    const key = JSON.stringify([following, name, leading, presenting && presenting.at])
    shareButton.classList.toggle('is-on', leading || !!presenting)
    root.classList.toggle('is-presenting', !!presenting)
    if (followBar.dataset.key === key) return
    followBar.dataset.key = key
    followBar.replaceChildren()
    followBar.hidden = !following && !leading
    if (followBar.hidden) return
    if (presenting) {
      const prev = iconButton('prev-step', t('Back (←)'), ICONS.prev)
      prev.addEventListener('click', () => step(-1))
      const next = iconButton('next-step', t('Next (→)'), ICONS.next)
      next.addEventListener('click', () => step(1))
      followBar.append(
        prev,
        el(
          'span',
          'cv-follow__text mono',
          presenting.steps.length ? presenting.at + 1 + ' / ' + presenting.steps.length : '—'
        ),
        next
      )
    }
    followBar.append(
      el(
        'span',
        'cv-follow__text',
        following
          ? t('Following {name}', { name })
          : t('Others follow your view unless they look away')
      )
    )
    const stop = el(
      'button',
      'btn btn--sm cv-follow__stop',
      following ? t('Stop following') : t('Stop')
    )
    stop.type = 'button'
    stop.addEventListener('click', () => {
      if (following) looked()
      else if (presenting) stopPresenting()
      else setLeading(false)
    })
    followBar.append(stop)
  }

  // The board's frames and lanes one by one, top to bottom, left to right; everyone follows
  function present() {
    const steps = ordered()
      .filter(({ data }) => HOLDERS.has(data.type))
      .map(({ data }) => boundsOf(data))
      .sort((a, b) => a.y - b.y || a.x - b.x)
    presenting = { steps, at: 0 }
    setLeading(true)
    if (steps.length) showRect(steps[0], 32)
    else fit()
    paintFollow()
    root.focus()
  }

  function step(by) {
    if (!presenting || presenting.steps.length === 0) return
    presenting.at = Math.max(0, Math.min(presenting.steps.length - 1, presenting.at + by))
    showRect(presenting.steps[presenting.at], 32)
    sendCursor(pointer || [0, 0], true)
    paintFollow()
  }

  function stopPresenting() {
    presenting = null
    setLeading(false)
  }

  return {
    bar: followBar,
    sendCursor,
    heard,
    paintTrails,
    looked,
    tick: followTick,
    syncLeader,
    paint: paintFollow,
    setLeading,
    present,
    step,
    stopPresenting,
    leading: () => leading,
    presenting: () => !!presenting,
    following: () => following,
    leader: () => leaderKey
  }
}
