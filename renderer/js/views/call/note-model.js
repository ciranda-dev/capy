export const KINDS = ['heading', 'text', 'bullet', 'check']
export const MAX_TEXT = 500
export const MAX_BLOCKS = 200
export const MAX_OPS = 50 // the worker's MAX_NOTE_OPS
export const MAX_RECORDS = 300 // the worker's MAX_NOTE_RECORDS
export const LOCK_FOR = 6000
export const SAVE_AFTER = 800
export const DRAFT_EVERY = 150

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz'

export function between(before, after) {
  const low = before || ''
  const append = typeof after !== 'string'
  let bounded = !append
  let out = ''
  for (let i = 0; i < 24; i++) {
    const a = i < low.length ? DIGITS.indexOf(low[i]) : 0
    const b = bounded ? (i < after.length ? DIGITS.indexOf(after[i]) : 0) : 36
    if (b - a > 1) return out + DIGITS[append ? a + 1 : (a + b) >> 1]
    out += DIGITS[a]
    if (b > a) bounded = false
  }
  return null
}

export function spread(count) {
  const places = []
  for (let i = 0; i < count; i++) places.push((i * 1296 + 1314).toString(36).padStart(4, '0'))
  return places
}

export function lines(blocks) {
  return [...blocks]
    .filter((block) => !block.deleted)
    .sort((a, b) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : a.id < b.id ? -1 : 1))
}

export function afterIndex(list, block) {
  if (!block) return 0
  return list.filter(
    (item) => item.pos < block.pos || (item.pos === block.pos && item.id <= block.id)
  ).length
}

export function placeAfter(list, block) {
  const at = afterIndex(list, block)
  return between(at === 0 ? null : list[at - 1].pos, list[at]?.pos ?? null)
}

export function appendOps(blocks, adding, id = newId) {
  if (lines(blocks).length + adding.length > MAX_BLOCKS) return null
  if (blocks.length + adding.length > MAX_RECORDS) return null
  let last = blocks.reduce((max, block) => (block.pos > max ? block.pos : max), '')
  const ops = []
  for (const { kind, text } of adding) {
    last = between(last || null, null)
    if (last === null) return null
    ops.push({
      id: id(),
      kind,
      text,
      done: false,
      owner: '',
      task: '',
      pos: last,
      deleted: false,
      base: 0
    })
  }
  return ops
}

export function covers(block, fields) {
  return Object.keys(fields).every((key) => block[key] === fields[key])
}

export function shortcut(text) {
  const match = /^(#{1,3} |[-*] |\[ ?\] )/.exec(text)
  if (!match) return null
  const mark = match[1]
  const kind = mark[0] === '#' ? 'heading' : mark[0] === '[' ? 'check' : 'bullet'
  return { kind, text: text.slice(mark.length) }
}

export function mentionAt(text, caret) {
  const head = text.slice(0, caret)
  const match = /(?:^|\s)@([^\s@]{0,24})$/.exec(head)
  return match ? { start: head.length - match[1].length - 1, query: match[1] } : null
}

export function peopleFor(people, query) {
  const wanted = query.toLowerCase()
  const nameOf = (person) => (person.name || '').toLowerCase()
  return people
    .filter(
      (person) => !wanted || nameOf(person).includes(wanted) || person.tag?.startsWith(wanted)
    )
    .sort((a, b) => {
      const starts = (person) =>
        nameOf(person).startsWith(wanted) || person.tag?.startsWith(wanted) ? 0 : 1
      const shownAs = (person) => (person.name || person.tag || '').toLowerCase()
      return starts(a) - starts(b) || shownAs(a).localeCompare(shownAs(b))
    })
}

export function ownerKept(text, owner, people) {
  if (!owner) return ''
  const person = people.find((item) => item.key === owner)
  return person?.name && text.includes('@' + person.name) ? owner : ''
}

export function takeDraft(drafts, from, note, now) {
  if (note === null) drafts.delete(from)
  else drafts.set(from, { id: note.id, text: note.text, until: now + LOCK_FOR })
}

export function holder(drafts, id, now) {
  let best = null
  for (const [from, draft] of drafts) {
    if (draft.id !== id || draft.until <= now) continue
    if (best === null || from < best.from) best = { from, text: draft.text }
  }
  return best
}

export function yields(me, other) {
  return other < me
}

export function lostEdit(mine, block, me) {
  if (!mine || block.by === me || block.text === mine.text) return false
  if (mine.at !== null) return block.at >= mine.at && block.base < mine.at
  return block.base <= mine.base
}

export function seenBySomeone(mine, block, me) {
  if (!mine || block.by === me) return false
  return mine.at !== null ? block.base >= mine.at : block.base > mine.base
}

export function plainText(blocks, nameOf, doneOf = (block) => block.done) {
  return lines(blocks)
    .map((block) => {
      if (block.kind === 'heading') return '# ' + block.text
      if (block.kind === 'bullet') return '- ' + block.text
      if (block.kind === 'check') {
        const owner =
          block.owner && !block.text.includes('@') ? ' (' + nameOf(block.owner) + ')' : ''
        return (doneOf(block) ? '[x] ' : '[ ] ') + block.text + owner
      }
      return block.text
    })
    .join('\n')
}

export const TEMPLATE_IDS = ['daily', 'one-on-one', 'planning', 'interview', 'retro']

export function templateFor(meetingTemplate) {
  return (
    { standup: 'daily', 'one-on-one': 'one-on-one', interview: 'interview' }[meetingTemplate] ||
    null
  )
}

export function templates(t) {
  const h = (text) => ({ kind: 'heading', text })
  const b = () => ({ kind: 'bullet', text: '' })
  const c = () => ({ kind: 'check', text: '' })
  return {
    daily: {
      label: t('Daily|meeting'),
      hint: t('Yesterday, today, blockers'),
      blocks: [h(t('Yesterday')), b(), h(t('Today')), b(), h(t('Blockers')), b()]
    },
    'one-on-one': {
      label: t('1:1'),
      hint: t('Topics, feedback, next steps'),
      blocks: [h(t('Topics')), b(), h(t('Feedback')), b(), h(t('Next steps')), c()]
    },
    planning: {
      label: t('Planning'),
      hint: t('Goal, scope, risks, next steps'),
      blocks: [h(t('Goal')), b(), h(t('Scope')), b(), h(t('Risks')), b(), h(t('Next steps')), c()]
    },
    interview: {
      label: t('Interview'),
      hint: t('Questions, strengths, concerns'),
      blocks: [
        h(t('Questions')),
        b(),
        h(t('Strengths')),
        b(),
        h(t('Concerns')),
        b(),
        h(t('Next steps')),
        c()
      ]
    },
    retro: {
      label: t('Retro'),
      hint: t('What went well, what to change'),
      blocks: [h(t('Went well')), b(), h(t('To improve')), b(), h(t('Actions')), c()]
    }
  }
}

export function startOps(blocks) {
  const places = spread(blocks.length)
  return blocks.map((block, i) => ({
    id: 'tpl-' + i,
    kind: block.kind,
    text: block.text,
    done: false,
    owner: '',
    task: '',
    pos: places[i],
    deleted: false,
    base: 0
  }))
}

export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return 'b' + [...bytes].map((byte) => byte.toString(36).padStart(2, '0')).join('')
}
