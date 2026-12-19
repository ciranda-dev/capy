// What an editor does to the board's elements: a system design piece added, the selection
// removed, duplicated, reordered, locked, grouped or restyled, a reaction or a dot vote given
import { LINES, boundsOf, defaults, lineEnds, newId, textBox } from './model.js'
import { DOTS, reactId, reactionsOf, tally, voteId } from './boards.js'
import { t } from '../../../i18n.js'
import { clone } from './view.js'

// freeAreas(box): where the board shows between the panels; toolTo(tool) picks a tool and nothing
// else
export function createEdits({
  me,
  root,
  style,
  selection,
  elements,
  live,
  ordered,
  drawn,
  topZ,
  entries,
  change,
  settle,
  batch,
  schedule,
  flash,
  rect,
  toWorld,
  freeAreas,
  toolTo
}) {
  // A new element where the view's middle is, a little apart from the last one added there
  function addComponent(kind, at = null) {
    const data = defaults('component', { kind })
    const [x, y] = at ? [at[0] - data.w / 2, at[1] - data.h / 2] : freeSpot(data.w, data.h)
    data.x = Math.round(x)
    data.y = Math.round(y)
    data.z = topZ() + 1
    const id = newId()
    batch((set) => set(id, data))
    selection.clear()
    selection.add(id)
    toolTo('select')
    schedule()
    root.focus()
    return id
  }

  // A piece added with a click: the middle of what you see between the panels, or the
  // nearest spot around it where it doesn't cover another shape
  function freeSpot(w, h) {
    const box = rect()
    const free = freeAreas(box).reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a))
    const [cx, cy] = toWorld(box.left + free.x + free.w / 2, box.top + free.y + free.h / 2)
    const shapes = ordered()
      .filter(({ data }) => !LINES.has(data.type) && data.type !== 'pen')
      .map(({ data }) => boundsOf(data))
    const margin = 20
    const clear = (x, y) =>
      shapes.every(
        (b) =>
          x + w + margin <= b.x ||
          b.x + b.w + margin <= x ||
          y + h + margin <= b.y ||
          b.y + b.h + margin <= y
      )
    const spots = []
    for (let i = -4; i <= 4; i++) {
      for (let j = -4; j <= 4; j++) {
        spots.push([cx - w / 2 + i * (w + margin * 2), cy - h / 2 + j * (h + margin * 2)])
      }
    }
    const away = ([x, y]) => Math.hypot(x + w / 2 - cx, y + h / 2 - cy)
    spots.sort((a, b) => away(a) - away(b))
    return spots.find(([x, y]) => clear(x, y)) || spots[0]
  }

  function removeSelected() {
    const all = drawn()
    const ids = [...selection].filter((id) => !live(id)?.locked)
    batch((set) => {
      for (const id of ids) set(id, null)
      // arrows that were attached to what's gone keep their place, now free
      for (const [id, data] of all) {
        if (!LINES.has(data.type) || ids.includes(id)) continue
        const startGone = data.start && ids.includes(data.start.id)
        const endGone = data.end && ids.includes(data.end.id)
        if (!startGone && !endGone) continue
        const [start, end] = lineEnds(data, all)
        set(id, {
          ...data,
          points: [start, end],
          start: startGone ? null : data.start,
          end: endGone ? null : data.end
        })
      }
    })
    selection.clear()
  }

  // Copies of the selection, offset, arrows between copied shapes attached to the copies
  function duplicate(source = null, offset = 24) {
    const list =
      source || [...selection].map((id) => ({ id, data: live(id) })).filter((item) => item.data)
    if (list.length === 0) return []
    const ids = new Map(list.map((item) => [item.id, newId()]))
    let z = topZ()
    batch((set) => {
      for (const { id, data } of list) {
        const copy = clone(data)
        copy.z = ++z
        if (LINES.has(copy.type) || copy.type === 'pen') {
          const all = drawn()
          const ends = LINES.has(copy.type) ? lineEnds(data, all) : copy.points
          copy.points = (LINES.has(copy.type) ? ends : copy.points).map(([x, y]) => [
            x + offset,
            y + offset
          ])
          if (copy.start) {
            copy.start = ids.has(copy.start.id) ? { id: ids.get(copy.start.id) } : null
          }
          if (copy.end) copy.end = ids.has(copy.end.id) ? { id: ids.get(copy.end.id) } : null
        } else {
          copy.x += offset
          copy.y += offset
        }
        set(ids.get(id), copy, { local: !!elements.get(id)?.local })
      }
    })
    selection.clear()
    for (const id of ids.values()) selection.add(id)
    return [...ids.values()]
  }

  // Bring forward (1) or send backward (-1) past the next element that overlaps nothing selected
  function reorder(step) {
    const list = ordered()
    const z = new Map(list.map(({ id }, i) => [id, i]))
    const ids = list.map((item) => item.id)
    if (step > 0) {
      for (let i = ids.length - 2; i >= 0; i--) {
        if (selection.has(ids[i]) && !selection.has(ids[i + 1])) {
          ;[ids[i], ids[i + 1]] = [ids[i + 1], ids[i]]
        }
      }
    } else {
      for (let i = 1; i < ids.length; i++) {
        if (selection.has(ids[i]) && !selection.has(ids[i - 1])) {
          ;[ids[i], ids[i - 1]] = [ids[i - 1], ids[i]]
        }
      }
    }
    batch((set) => {
      ids.forEach((id, i) => {
        if (z.get(id) === i) return
        set(id, { ...live(id), z: i })
      })
    })
  }

  function setLocked(locked) {
    batch((set) => {
      for (const id of selection) {
        const data = live(id)
        if (data) set(id, { ...data, locked })
      }
    })
    if (locked) selection.clear()
    style.dataset.key = ''
    schedule()
  }

  function setGroup(on) {
    const ids = [...selection].filter((id) => live(id) && !live(id).locked)
    if (on && ids.length < 2) return
    const groupId = on ? newId() : null
    batch((set) => {
      for (const id of ids) {
        const data = { ...live(id) }
        if (groupId) data.group = groupId
        else delete data.group
        set(id, data)
      }
    })
    style.dataset.key = ''
  }

  function restyle(props) {
    batch((set) => {
      for (const id of selection) {
        const data = live(id)
        if (!data || data.locked) continue
        const next = { ...data, ...props }
        if (data.type === 'text' && props.font) Object.assign(next, textBox(next.text, next.font))
        set(id, next)
      }
    })
    style.dataset.key = ''
  }

  // Your reaction to an element, on or off
  function react(target, emoji) {
    const id = reactId(me.key, emoji, target)
    if (id.length > 40) return
    const mine = (reactionsOf(entries(), me.key).get(target) || []).find(
      (item) => item.emoji === emoji
    )?.mine
    change(id, { type: 'react', target, emoji, on: !mine })
    settle([id])
    style.dataset.key = ''
  }

  // A dot more (or, with back, one less) of yours on an element
  function vote(id, back = false) {
    const votes = tally(entries(), me.key)
    const mine = votes.on.get(id)?.mine || 0
    if (!back && votes.left <= 0) {
      flash(t('You have used your {n} dots', { n: DOTS }))
      return
    }
    if (back && mine === 0) return
    const n = back ? mine - 1 : mine + 1
    const vid = voteId(me.key, id)
    if (vid.length > 40) return
    change(vid, { type: 'vote', on: id, n })
    settle([vid])
  }

  return {
    addComponent,
    removeSelected,
    duplicate,
    reorder,
    setLocked,
    setGroup,
    restyle,
    react,
    vote
  }
}
