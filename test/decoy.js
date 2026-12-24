const test = require('brittle')
const { page, element, row } = require('./helpers/privacy-page.js')
const { scramble, WORDS, widthOf, Words, Box, box, decoys } = require('./helpers/decoy-page.js')

const SAID = 'meet me by the river at noon'
const LONG =
  'we can talk about the budget after lunch, and then the roadmap, the hiring plan, and the long list of things nobody wanted to write down'
const BROKEN = LONG.replace('lunch', 'lunch 😀😀😀😀😀😀😀😀😀😀')

test('decoy: a text keeps its words, its spaces and its punctuation, and not its letters', (t) => {
  const text = 'Meet me by the river, at noon! Bring 2 umbrellas.'
  const out = scramble(text, widthOf)
  t.is(out.split(' ').length, text.split(' ').length, 'as many words')
  t.is(
    out
      .split(' ')
      .map((word) => word.length)
      .join(),
    text
      .split(' ')
      .map((word) => word.length)
      .join(),
    'each as long'
  )
  t.is(out.replace(/[A-Za-z0-9]/g, '_'), text.replace(/[A-Za-z0-9]/g, '_'), 'the same shape')
  t.ok(
    [...text].every((char, at) => !/[A-Za-z0-9]/.test(char) || out[at] !== char),
    'no letter is the one it was'
  )
  t.is(
    [...out]
      .filter((c) => /[A-Za-z0-9]/.test(c))
      .map(widthOf)
      .join(),
    [...text]
      .filter((c) => /[A-Za-z0-9]/.test(c))
      .map(widthOf)
      .join(),
    'and each is as wide as the one it stands for'
  )
})

test('decoy: what is wider than a letter becomes as many as it takes, and nothing has no width', (t) => {
  const wide = (char) => (char === '😀' ? 20 : widthOf(char))
  const out = scramble('😀', wide)
  t.ok(out.length >= 2 && !out.includes('😀'), 'an emoji is two letters')
  t.is(
    scramble('\u200d', () => 0),
    '',
    'a joiner is nothing'
  )
  t.is(
    scramble('a b', () => 0),
    ' ',
    'a font that measures nothing does not hang'
  )
})

test('decoy: the same words get the same decoy, every time the page draws them', (t) => {
  const d = decoys()
  const first = d.bubble(SAID)
  d.hide(first)
  const drawn = first.textContent
  t.ok(drawn !== SAID && drawn.length === SAID.length, 'a decoy of the same length')
  const again = d.bubble(SAID)
  d.hide(again)
  t.is(again.textContent, drawn, 'the same words, the same letters')
  d.show(first)
  d.hide(first)
  t.is(first.textContent, drawn, 'and after the pointer showed them and hid them')
  t.is(d.seeded('a')(), d.seeded('a')(), 'a key draws the same numbers')
  t.not(d.seeded('a')(), d.seeded('b')(), 'and another key other ones')
})

test('decoy: words that measure as the page does are one swap, and nothing is pinned', (t) => {
  const d = decoys()
  const bubble = d.bubble(LONG)
  const before = bubble.getBoundingClientRect()
  const lines = bubble.lines
  d.hide(bubble)
  t.is(bubble.writes, 1, 'one write into the bubble: the swap, no second try')
  t.alike(bubble.getBoundingClientRect(), before, 'the same box')
  t.is(bubble.lines, lines, 'in the same lines')
  t.absent(bubble.style.width || bubble.style.height, 'and no size written on it')
})

test('decoy: an emoji the canvas measures short is spaced to the width, once', (t) => {
  const d = decoys()
  const bubble = d.bubble('see you 😀😀 soon')
  const before = bubble.getBoundingClientRect()
  d.hide(bubble)
  t.is(bubble.writes, 1, 'one swap')
  t.ok(
    Math.abs(bubble.getBoundingClientRect().width - before.width) <= 0.5,
    'a line as wide as the words'
  )
  const again = d.bubble('see you 😀😀 soon')
  d.hide(again)
  t.is(
    again.firstElementChild.style.letterSpacing,
    bubble.firstElementChild.style.letterSpacing,
    'and the same spacing next time'
  )
  t.is(again.textContent, bubble.textContent)
})

test('decoy: a text that breaks elsewhere is drawn again a few times, and then it stands', (t) => {
  const d = decoys()
  const bubble = d.bubble(BROKEN)
  d.hide(bubble)
  t.ok(bubble.writes >= 2 && bubble.writes <= 4, `a few tries, then it stands (${bubble.writes})`)
  const kept = bubble.textContent
  const writes = bubble.writes
  d.hide(bubble)
  t.is(bubble.writes, writes, 'a hidden bubble is left as it is')
  t.is(bubble.textContent, kept)
  const again = d.bubble(BROKEN)
  d.hide(again)
  t.is(again.textContent, kept, 'and a page drawn again gets the very same decoy')
})

test('decoy: what the page writes into a hidden bubble is hidden, and nothing is lost', (t) => {
  const d = decoys()
  const bubble = d.bubble(SAID)
  d.hide(bubble)
  const first = bubble.firstElementChild
  bubble.replaceChildren(new Words('see you at noon tomorrow'))
  d.rewrite(bubble)
  t.ok(bubble.firstElementChild !== first, 'a decoy of the new words')
  t.is(bubble.textContent.length, 'see you at noon tomorrow'.length)
  const drawn = bubble.textContent
  d.rewrite(bubble)
  t.is(bubble.textContent, drawn, 'nothing new, nothing redrawn')
  d.show(bubble)
  t.is(
    bubble.textContent,
    'see you at noon tomorrow',
    'and the words that come back are the new ones'
  )
})

test('decoy: a person’s name is hidden wherever their face is', (t) => {
  const listed = WORDS.split(', ')
  for (const name of [
    '.member__name',
    '.mention-list__name',
    '.side__me-name',
    '.call-ins__name',
    '.call-hands__name',
    '.call-msg__who',
    '.call-live__who',
    '.call-caption__who',
    '.reply-bar__name',
    '.who__name',
    '.decision__name',
    '.trust-person__who',
    '.trust-person__status',
    '.trust-person__also',
    '.member__tag',
    '.mention-list__tag',
    '.call__meta',
    '.profile-hero__name',
    '.profile-hero__tag',
    '.profile-key-pill',
    '.profile-key',
    '.profile-status__text:not(.profile-status__text--empty)',
    '.pop__name',
    '.pop__room .pop__label',
    '.conn-card__name',
    '.side__me-meta'
  ]) {
    t.ok(listed.includes(name), `${name} is a decoy while the screen is on`)
  }
  t.ok(listed.includes('.call__name-text'), 'a call tile’s words are a decoy')
  t.absent(listed.includes('.call__name'), 'and not the name with its icon')
})

test('decoy: a member’s name and a picture avatar’s letter are decoys, and come back', (t) => {
  const d = decoys()
  const list = new Box()
  const row = new Box()
  row.className = 'member'
  const face = new Box()
  face.className = 'avatar avatar--photo'
  const picture = new Box()
  picture.className = 'avatar__photo'
  const letter = new Words('A')
  face.append(picture, letter)
  const name = new Box()
  name.className = 'member__name'
  name.append(new Words('Ana Souza'))
  row.append(face, name)
  list.append(row)

  d.hide(row)
  t.ok(d.hidden(name), 'the name is hidden')
  t.ok(
    name.textContent !== 'Ana Souza' && name.textContent.length === 'Ana Souza'.length,
    `a decoy as long ("${name.textContent}")`
  )
  t.ok(d.hidden(face), 'the avatar under the picture too')
  t.not(letter.data, 'A', 'its letter is a decoy, should the picture go')
  t.is(face.childNodes[0], picture, 'and the picture stays where it is (the stylesheet hides it)')

  d.show(row)
  t.is(name.textContent, 'Ana Souza', 'the pointer brings the name back')
  t.is(letter.data, 'A', 'and the letter')
  t.absent(d.hidden(face) || d.hidden(name))

  const other = new Box()
  other.className = 'ask-hit__who ask-hit__who--field'
  other.append(new Words('Minutes'))
  list.append(other)
  d.hide(other)
  t.is(other.textContent, 'Minutes', 'what names a field of the notes, and nobody, stays')
})

test('decoy: a person’s card hides who they are, what they wrote and where else', (t) => {
  const d = decoys()
  const page = new Box()
  const head = box('trust-person__head', undefined, 'div')
  const face = box('avatar avatar--letter', 'R')
  const heading = box('trust-person__name', undefined, 'h2')
  const who = box('trust-person__who', 'Rory Adams')
  const chip = box('member__you member__owner', 'owner')
  heading.append(who, chip)
  const meta = box('trust-person__meta', undefined, 'div')
  const presence = box('trust-person__presence', 'Online')
  const status = box('trust-person__status', 'Back on Monday')
  meta.append(presence, status)
  const also = box('trust-person__also', 'Also with you in Design and Ops', 'p')
  head.append(face, heading, meta, also)
  page.append(head)

  d.hide(head)
  for (const [what, element, text] of [
    ['their name', who, 'Rory Adams'],
    ['their status', status, 'Back on Monday'],
    ['the rooms you share', also, 'Also with you in Design and Ops']
  ]) {
    t.ok(d.hidden(element), `${what} is hidden`)
    t.ok(
      element.textContent !== text && element.textContent.length === text.length,
      `${what}: a decoy as long ("${element.textContent}")`
    )
  }
  t.ok(d.hidden(face), 'the letter of their face too')
  t.is(chip.textContent, 'owner', 'Capy’s chip stays')
  t.is(presence.textContent, 'Online', 'and Capy’s word for the link')

  d.show(head)
  t.is(who.textContent, 'Rory Adams', 'the pointer on the head shows it all')
  t.is(status.textContent, 'Back on Monday')
  t.is(also.textContent, 'Also with you in Design and Ops')
  t.is(face.textContent, 'R')
})

test('decoy: your profile’s hero hides your name, #tag, key and status, not Capy’s words', (t) => {
  const d = decoys()
  const page = new Box()
  const hero = box('set-hero profile-hero', undefined, 'header')
  const lead = box('profile-hero__avatar')
  const face = box('avatar', 'D')
  lead.append(face)
  const name = box('profile-hero__name', 'Daniel')
  const tag = box('profile-hero__tag mono', '#i1hp55')
  const lede = box('set-hero__lede', 'Shipping 1.0.18', 'p')
  const key = box('chip chip--mono profile-key-pill', 'i1hp55ab…x9z2')
  const backup = box('chip chip--ok', 'Backup tested 2 days ago')
  const eyebrow = box('set-hero__eyebrow', 'Settings · Profile', 'p')
  hero.append(lead, eyebrow, name, tag, lede, key, backup)
  page.append(hero)

  d.hide(hero)
  for (const [what, element] of [
    ['your name', name],
    ['your #tag', tag],
    ['your status', lede],
    ['your key', key],
    ['your letter', face]
  ]) {
    t.ok(d.hidden(element), `${what} is hidden`)
  }
  t.not(name.textContent, 'Daniel')
  t.not(lede.textContent, 'Shipping 1.0.18')
  t.is(backup.textContent, 'Backup tested 2 days ago', 'the backup pill stays')
  t.is(eyebrow.textContent, 'Settings · Profile', 'and the eyebrow')

  const empty = box('set-hero__lede profile-hero__status--empty', 'No status yet', 'p')
  hero.append(empty)
  d.hide(hero)
  t.absent(d.hidden(empty), '“No status yet” stays')
  t.is(empty.textContent, 'No status yet')

  lede.className = 'set-hero__lede profile-hero__status--empty'
  lede.replaceChildren(new Words('No status yet'))
  d.rewrite(lede)
  t.absent(d.hidden(lede), 'a status cleared: the lede is Capy’s words again')
  t.is(lede.textContent, 'No status yet')
})

test('decoy: your tile’s mic-off icon stays beside your hidden name', (t) => {
  const d = decoys()
  const page = new Box()
  const tile = box('call__tile is-me', undefined, 'div')
  const name = box('call__name')
  const words = box('call__name-text', 'Daniel (you)')
  const off = box('icon call__muted', undefined, 'svg')
  off.setAttribute('role', 'img')
  off.setAttribute('aria-label', 'Muted')
  name.append(words, off)
  tile.append(name)
  page.append(tile)

  d.hide(tile)
  t.ok(d.hidden(words), 'the words are a decoy')
  t.absent(d.hidden(name), 'and not the name with its icon')
  t.is(name.childNodes[1], off, 'the icon is the same node, where it was')
  t.is(off.getAttribute('aria-label'), 'Muted', 'still saying Muted')

  const line = box('call-card__meta')
  const icon = box('icon icon--clock', undefined, 'svg')
  const art = box('capy-inline')
  line.append(new Words('Daniel · '), icon, art)
  page.append(line)
  d.hide(line)
  const [decoy] = line.childNodes
  const kept = decoy.childNodes.find((node) => node.localName === 'svg')
  t.ok(kept && kept !== icon, 'the icon is drawn again in the decoy')
  t.ok(kept.classes.has('icon') && kept.classes.has('icon--clock'), 'the same icon')
  t.is(kept.getAttribute('aria-hidden'), 'true', 'and out of what a screen reader reads')
  const empty = decoy.childNodes.find((node) => node.nodeType === 1 && node.localName !== 'svg')
  t.ok(/display:inline-block;width:/.test(empty.style.cssText), 'the art: a box of its size')
  t.is(empty.childNodes.length, 0, 'with nothing in it')
})

test('decoy: an organisation’s name, mark and empty line are hidden, Capy’s Personal is not', (t) => {
  const d = decoys()
  const page = new Box()
  const org = box('side-group side-group--org', undefined, 'li')
  const head = box('side-group__head', undefined, 'div')
  const toggle = box('side-group__toggle', undefined, 'button')
  const mark = box('side-group__mark', 'A')
  const name = box('side-group__name', 'Acme')
  const count = box('side-group__count mono', '3')
  toggle.append(mark, name, count)
  head.append(toggle)
  const empty = box('side-group__empty', 'No rooms of Acme here yet.', 'li')
  org.append(head, empty)
  const personal = box('side-group', undefined, 'li')
  const own = box('side-group__toggle', undefined, 'button')
  const icon = box('side-group__mark side-group__mark--personal')
  const word = box('side-group__name', 'Personal')
  const none = box('side-group__empty', 'No personal rooms yet.', 'li')
  own.append(icon, word)
  personal.append(own, none)
  const rail = box('rail-group', undefined, 'li')
  const railMark = box('rail-group__mark', 'A')
  rail.append(railMark)
  const tag = box('org-tag')
  const tagMark = box('org-tag__mark', 'A')
  const tagName = box('org-tag__name', 'Room of Acme')
  tag.append(tagMark, tagName)
  const shared = box('org-tag org-tag--shared')
  const marks = box('org-tag__marks')
  const host = box('org-tag__mark', 'A')
  const guest = box('org-tag__mark org-tag__mark--guest', 'B')
  marks.append(host, guest)
  const sharedName = box('org-tag__name', 'Room of Acme, shared with Beta')
  shared.append(marks, sharedName)
  const mine = box('org-tag org-tag--personal')
  const mineMark = box('org-tag__mark')
  const mineName = box('org-tag__name', 'Personal')
  mine.append(mineMark, mineName)
  page.append(org, personal, rail, tag, shared, mine)

  d.hide(page)
  for (const [what, element, text] of [
    ['its name in the sidebar', name, 'Acme'],
    ['its empty line', empty, 'No rooms of Acme here yet.'],
    ['its tag in the header', tagName, 'Room of Acme'],
    ['a shared room’s tag', sharedName, 'Room of Acme, shared with Beta']
  ]) {
    t.ok(d.hidden(element), `${what} is hidden`)
    t.ok(
      element.textContent !== text && element.textContent.length === text.length,
      `${what}: a decoy as long ("${element.textContent}")`
    )
  }
  for (const [what, element, letter] of [
    ['its mark in the sidebar', mark, 'A'],
    ['its mark in the rail', railMark, 'A'],
    ['its mark in the header', tagMark, 'A'],
    ['the host’s mark', host, 'A'],
    ['a guest’s mark', guest, 'B']
  ]) {
    t.ok(d.hidden(element), `${what} is hidden`)
    t.not(element.textContent, letter, `${what}: another letter`)
  }
  t.is(count.textContent, '3', 'the count of rooms stays')
  for (const element of [icon, word, none, mineMark, mineName]) {
    t.absent(d.hidden(element), 'Capy’s own Personal stays as it is')
  }
  t.is(word.textContent, 'Personal')
  t.is(none.textContent, 'No personal rooms yet.')

  d.show(page)
  t.is(name.textContent, 'Acme', 'the pointer brings the name back')
  t.is(mark.textContent, 'A', 'and the mark')
  t.is(railMark.textContent, 'A')
  t.is(tagName.textContent, 'Room of Acme')
  t.is(guest.textContent, 'B')
  t.is(empty.textContent, 'No rooms of Acme here yet.')
})
