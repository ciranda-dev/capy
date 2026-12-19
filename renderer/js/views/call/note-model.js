// The pure side of a call's shared notes: a document of blocks that everyone in the call edits together. It has no DOM and imports nothing (the templates take `t`), so it runs as it is in the tests. A block is { id, kind, text, done, owner, task, pos, deleted, base, at, by } as the worker sends it (workers/lib/account.js getNote): `by` the identity that wrote this version of it, `at` when, `base` the `at` of the version its writer was looking at.
//
// How two people typing in the same block are kept from losing words:
//  1. While someone types in a block, their app tells the others over presence; the others' apps lock that block (read-only, "Ana is typing…") for LOCK_FOR after the last word.
//  2. If two people start in the same moment, the one with the smaller identity key keeps the block and the other's app moves what they typed into a new line right below (`yields`).
//  3. When there was no presence (someone joined late, a link dropped) and two edits of one block still crossed, the room keeps the newer one; the app of the one that lost sees that the block that replaced theirs was written without having seen theirs (`base`) and puts their words in a new line (`lostEdit`, `rescued`).

export const KINDS = ['heading', 'text', 'bullet', 'check']
export const MAX_TEXT = 500 // characters of a block (workers/lib/rules.js MAX_NOTE_TEXT)
export const MAX_BLOCKS = 200 // lines of a document (MAX_NOTE_BLOCKS)
export const LOCK_FOR = 6000 // ms a block stays locked after the last word someone typed in it
export const SAVE_AFTER = 800 // ms of quiet before what was typed goes to the room
export const DRAFT_EVERY = 150 // ms between the live drafts sent while typing

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz'

// A place between two others, as the worker's rules.noteBetween (the same function: places are
// strings of 0-9a-z that sort as text); null when the gap is used up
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

// `count` places in order, none ending in 0 (as rules.noteSpread)
export function spread(count) {
  const places = []
  for (let i = 0; i < count; i++) places.push((i * 1296 + 1314).toString(36).padStart(4, '0'))
  return places
}

// The blocks to show: not removed, by place (then id, so every device agrees)
export function lines(blocks) {
  return [...blocks]
    .filter((block) => !block.deleted)
    .sort((a, b) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : a.id < b.id ? -1 : 1))
}

// How many lines of `list` stand at or before `block` (by place, then id): the index a block that goes after it takes. A removed block still has its place
export function afterIndex(list, block) {
  if (!block) return 0
  return list.filter(
    (item) => item.pos < block.pos || (item.pos === block.pos && item.id <= block.id)
  ).length
}

// A place for a block that goes after `block` (null: first) among `list`; null when the two
// places around it are the same or used up, and the document's places are spread again
export function placeAfter(list, block) {
  const at = afterIndex(list, block)
  return between(at === 0 ? null : list[at - 1].pos, list[at]?.pos ?? null)
}

// Whether a version of a block already says what `fields` (a change of yours) says
export function covers(block, fields) {
  return Object.keys(fields).every((key) => block[key] === fields[key])
}

// The block kinds a few typed characters stand for, at the start of an empty-so-far block:
// '# ' a heading, '- ' or '* ' a bullet, '[] ' or '[ ] ' a checkbox. Null when it isn't one
export function shortcut(text) {
  const match = /^(#{1,3} |[-*] |\[ ?\] )/.exec(text)
  if (!match) return null
  const mark = match[1]
  const kind = mark[0] === '#' ? 'heading' : mark[0] === '[' ? 'check' : 'bullet'
  return { kind, text: text.slice(mark.length) }
}

// The '@word' that ends at the caret, for the people picker: { start, query } or null
export function mentionAt(text, caret) {
  const head = text.slice(0, caret)
  const match = /(?:^|\s)@([^\s@]{0,24})$/.exec(head)
  return match ? { start: head.length - match[1].length - 1, query: match[1] } : null
}

// People that fit what was typed after the '@', the ones whose name starts with it first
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

// The owner an '@name' made stays while that name is still in the text
export function ownerKept(text, owner, people) {
  if (!owner) return ''
  const person = people.find((item) => item.key === owner)
  return person?.name && text.includes('@' + person.name) ? owner : ''
}

// The drafts of the others: from (identity) -> { id, text, until }
export function takeDraft(drafts, from, note, now) {
  if (note === null) drafts.delete(from)
  else drafts.set(from, { id: note.id, text: note.text, until: now + LOCK_FOR })
}

// Who holds a block now (the smallest key of those typing in it), or null
export function holder(drafts, id, now) {
  let best = null
  for (const [from, draft] of drafts) {
    if (draft.id !== id || draft.until <= now) continue
    if (best === null || from < best.from) best = { from, text: draft.text }
  }
  return best
}

// Two people started typing in the same block at once: the smaller key keeps it. True when
// `me` is the one who gives it up to `other`
export function yields(me, other) {
  return other < me
}

// My last write of a block, { text, base, at }: `at` once I saw it land, else null. A block that someone else wrote replaced it without having seen it when it was written from a version no newer than the one mine was written from (`base`), or older than mine (`at`)
export function lostEdit(mine, block, me) {
  if (!mine || block.by === me || block.text === mine.text) return false
  if (mine.at !== null) return block.at >= mine.at && block.base < mine.at // a tie goes to a key
  return block.base <= mine.base
}

// Whether the block moved on past my write for good (someone saw it), so it is safe to forget
export function seenBySomeone(mine, block, me) {
  if (!mine || block.by === me) return false
  return mine.at !== null ? block.base >= mine.at : block.base > mine.base
}

// The document as plain text, to copy or save: headings as '# ', bullets '- ', checkboxes
// '[ ] ' / '[x] ', and the owner after the words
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

// Templates, one per kind of meeting. `t` is the app's translator

export const TEMPLATE_IDS = ['daily', 'one-on-one', 'planning', 'interview', 'retro']

// The template a scheduled meeting's kind starts from (rules.js TEMPLATES), or null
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

// The blocks that start a document from a template: the same ids on every device (`tpl-0`…),
// so two devices that start it at once make one document, and new (base 0)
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

// A new block id: nobody else picks the same (the room keeps the first copy of an id)
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return 'b' + [...bytes].map((byte) => byte.toString(36).padStart(2, '0')).join('')
}
