// The call's connection, in two places: a card for each person in the call's Insights tab, and "Your connection" in the lobby, before the call.
// In a call, each card is this device's own reading of its link to that person (the tiles' signal, workers/lib/quality.js), and
// yours is the worst of your links: nothing is sent for them. In the lobby, its Test button and your card while you're alone in a call,
// the worker runs a test that looks like a call (workers/lib/probe.js): a few seconds of the call's own datagrams at its own rates to the
// people of the room online, who send them back, and counts what came. One verdict judges both (quality.js verdict), so the lobby and
// the call can't disagree. With nobody to test with, nothing was measured and the card says so, with what the network itself knows (its NAT).
// None of it is a number on the card, except the lobby's Details line, which shows only what the test measured.
// Nothing moves: every box has a fixed size, and a new reading only changes colours and text. The cards are drawn once and updated in place.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { avatar } from '../../ui/avatar.js'
import { fitLabel } from '../../ui/fit.js'
import { tagOf } from '../../me.js'
import { report, attempt, safely, listOf, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { CAMERA } from '../../media/camera.js'
import { BITRATE } from '../../media/voice.js'

const WORDS = {
  good: () => t('Good'),
  fair: () => t('So-so'),
  poor: () => t('Poor')
}
const LIT = { good: 4, fair: 2, poor: 1 }
// The routes a test can name ('mixed': some links through a relay; 'maybe': nobody to test with,
// and this network's NAT may need a relay)
const ROUTES = ['direct', 'relay', 'mixed', 'maybe']
const NATS = ['open', 'consistent', 'random']
// Which of the call's qualities the rate that got through carries (probe.js holdsOf)
const HOLDS = ['video', 'lower', 'voice', 'none']

// What the test sends: this app's own call, the voice's bitrate and the camera's ladder
// (media/voice.js, media/camera.js), so the worker tests what this window really sends
export const SHAPE = {
  audio: BITRATE,
  video: CAMERA.bitrate,
  start: CAMERA.start,
  min: CAMERA.min,
  fps: CAMERA.framerate
}

// A level a peer's reading may name: anything else (an unknown word, an object) is no level
const levelOf = (level) => (typeof level === 'string' && Object.hasOwn(LIT, level) ? level : null)
const finite = (value) => (Number.isFinite(value) ? value : null)

// A level's word: Good, So-so or Poor. Nothing known yet reads as Checking, and a test that
// measured nothing (nobody to test with) as Not tested
export function wordOf(level, reading = null) {
  const known = levelOf(level)
  if (known) return WORDS[known]()
  return reading?.kind === 'test' ? t('Not tested') : t('Checking')
}

// A call's reading of a link (workers/lib/quality.js), as the card shows it: { level, rtt, lost,
// route, source }. `quality` is null before anything is known of the link
export function fromLink(quality) {
  if (!quality || typeof quality !== 'object') return null
  // (a reading that can't be read, a getter that throws, is no reading)
  return attempt(() => {
    const known = Number.isFinite(quality.rtt) || numberOf(quality.frames) > 0
    return {
      level: levelOf(quality.level),
      rtt: Number.isFinite(quality.rtt) ? quality.rtt : null,
      lost: Number.isFinite(quality.lost) ? quality.lost : null,
      route: known ? (quality.relayed ? 'relay' : 'direct') : null,
      source: 'peers',
      reasons: listOf(quality.reasons)
    }
  }, null)
}

// Your own reading is the worst of your links, and its route is that one link's: the route of all
// of them goes on it, so it never says direct while another link goes through a relay.
// `links`: the qualities of your links, one per person. `relayed`: how many are relayed
export function yourRoute(reading, links) {
  if (!reading) return reading
  const known = listOf(links).filter((quality) => quality && typeof quality === 'object')
  const relayed = known.filter((quality) => quality.relayed === true).length
  if (relayed === 0) return reading
  return { ...reading, route: 'relay', relayed, links: known.length }
}

// The worker's test before a call (workers/lib/quality.js ofProbe), as the card shows it: what it
// measured (loss %, jitter ms, rate and need in bits a second, round trip ms) or null where it
// measured nothing; source 'peers' (counted with the people of the room) or 'none'
export function fromTest(test) {
  if (!test || typeof test !== 'object') return null
  return attempt(
    () => ({
      kind: 'test',
      level: levelOf(test.level),
      source: test.source === 'peers' ? 'peers' : 'none',
      tested: numberOf(test.tested),
      online: numberOf(test.online),
      lost: finite(test.lost),
      jitter: finite(test.jitter),
      rate: finite(test.rate),
      need: finite(test.need),
      holds: HOLDS.includes(test.holds) ? test.holds : null,
      rtt: finite(test.rtt),
      route: ROUTES.includes(test.route) ? test.route : null,
      nat: NATS.includes(test.nat) ? test.nat : null,
      reasons: listOf(test.reasons),
      asked: numberOf(test.asked),
      answered: numberOf(test.answered)
    }),
    null
  )
}

// One plain line on what the reading means. `me`: it is your own connection. Your card while
// you're alone in a call is the test's (the people of the room online, or nobody), and says what
// the lobby says
export function explain(reading, { me = false } = {}) {
  if (reading?.kind === 'test') return explainLobby(reading)
  if (!reading || !reading.level) return t('Measuring the connection…')
  const why = listOf(reading.reasons)
  if (reading.level === 'poor' || reading.level === 'fair') {
    if (why.includes('loss')) return t('Audio is getting lost, so voices may cut out.')
    if (why.includes('video')) return t('Video is getting lost, so the picture may freeze.')
    if (why.includes('rtt')) return t('The round trip is long, so voices may lag.')
    if (why.includes('jitter')) return t('Audio arrives unevenly, so voices may stutter.')
  }
  if (reading.route === 'relay') {
    if (me && reading.relayed > 0 && reading.relayed < reading.links) {
      return t('Some of your links go through a relay, so voices may lag a little.')
    }
    return t('Not a direct connection, so voices may lag a little.')
  }
  return me ? t('A direct connection to everyone.') : t('A direct connection to you.')
}

// The lobby's line: what the test that looks like a call measured, what to expect and what
// to change. Only what was counted gets a verdict; with nobody to test with it says what the
// network itself knows (its NAT, network.js), never a level it didn't measure
export function explainLobby(reading) {
  if (!reading) return t('Measuring the connection…')
  const why = listOf(reading.reasons)
  if (why.includes('offline')) return t('Capy can’t reach the network. Check your connection.')
  if (!reading.level) return untested(reading, why)
  if (reading.level === 'poor') {
    if (reading.holds === 'none') return t('Almost nothing got through. Check your connection.')
    if (reading.holds === 'voice') return t('Only voice gets through: turn the camera off.')
    if (why.includes('loss')) {
      return t('Too much got lost: video will freeze and voices may cut out. Turn the camera off.')
    }
    if (why.includes('jitter')) return t('The test arrived very unevenly, so voices may cut out.')
    return t('The round trip is very long, so people may talk over each other.')
  }
  if (reading.level === 'fair') {
    if (why.includes('loss')) {
      return t('Some of the test got lost: video may stutter. Turning the camera off helps.')
    }
    if (why.includes('rate')) {
      return t('Not all of the video got through: the call will send it at a lower quality.')
    }
    if (why.includes('jitter')) return t('The test arrived unevenly, so voices may lag a little.')
    return t('The round trip is long, so voices may lag.')
  }
  if (reading.route === 'relay') return t('Through a relay. Voice and video should be smooth.')
  if (reading.route === 'mixed') {
    return t('Some links go through a relay. Voice and video should be smooth.')
  }
  return t('Direct to people here. Voice and video should be smooth.')
}

// What a test that measured nothing says: why, and what the network itself knows
function untested(reading, why) {
  if (why.includes('old')) return t('People here have an older Capy, so no call could be tested.')
  if (why.includes('busy')) return t('People here couldn’t take a test just now. Try again soon.')
  if (reading.nat === 'random') {
    return t('Nobody here to test with. Your network may need a relay for calls.')
  }
  if (reading.nat) return t('Nobody here to test with. Your network lets direct links through.')
  return t('Nobody here to test with yet.')
}

// The lobby's Details line: only what the test measured, each fact once: the loss, the
// jitter and the rate that got through (the worse way's), the round trip, and the path. '' when it
// measured nothing
export function detailsOf(reading) {
  if (!reading || reading.kind !== 'test') return ''
  const facts = []
  if (reading.source === 'peers') {
    if (reading.lost !== null) facts.push(t('Loss {value}%', { value: fixed(reading.lost, 1) }))
    if (reading.jitter !== null) {
      facts.push(t('Jitter {value} ms', { value: Math.round(reading.jitter) }))
    }
    if (reading.rate !== null) {
      facts.push(t('{value} Mbps', { value: fixed(reading.rate / 1e6, 2) }))
    }
  }
  if (reading.rtt !== null) {
    facts.push(t('Round trip {value} ms', { value: Math.round(reading.rtt) }))
  }
  const route = { direct: t('Direct'), relay: t('Relay|route'), mixed: t('Direct and relay') }
  if (reading.route && route[reading.route]) facts.push(route[reading.route])
  return facts.join(' · ')
}

function fixed(value, digits) {
  const out = value.toFixed(digits)
  return digits > 0 ? out.replace(/\.?0+$/, '') || '0' : out
}

export function bars(level) {
  const element = document.createElement('span')
  element.className = 'conn-bars'
  element.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < 4; i++) element.append(document.createElement('i'))
  paintBars(element, level)
  return element
}

function paintBars(element, level) {
  const known = levelOf(level)
  const lit = known ? LIT[known] : 0
  element.dataset.level = known || 'none'
  element.querySelectorAll('i').forEach((bar, i) => bar.classList.toggle('is-lit', i < lit))
}

function set(node, text) {
  if (node.textContent !== text) node.textContent = text
}

// A person's card: header (face, name, bars, word) and one line of words. update({ name, look,
// key, me, reading }) paints a reading in place
export function createCard() {
  const root = el('li', 'conn-card')
  const head = el('div', 'conn-card__head')
  const face = el('span', 'conn-card__face')
  const name = el('span', 'conn-card__name')
  const signal = bars(null)
  const pill = el('span', 'conn-pill')
  head.append(face, name, signal, pill)
  const words = el('p', 'conn-card__line')

  root.append(head, words)

  let faceKey = null
  return {
    element: root,
    update({ key, label, name: given, look, me, reading }) {
      look = Number.isInteger(look) && look >= 0 && look < 10 ? look : 0
      const initial = textOf(given, 80) || textOf(label, 80)
      if (faceKey !== key + '/' + look + '/' + initial) {
        faceKey = key + '/' + look + '/' + initial
        face.replaceChildren(avatar({ key, name: initial, look, size: 40 }))
      }
      label = textOf(label, 80)
      set(name, label)
      const level = levelOf(reading?.level)
      root.dataset.level = level || 'none'
      paintBars(signal, level)
      set(pill, wordOf(level, reading))
      const sentence = explain(reading, { me })
      set(words, sentence)
      words.title = sentence
      root.setAttribute(
        'aria-label',
        t('{name}: {level}', { name: label, level: wordOf(level, reading) })
      )
      root.setAttribute('role', 'group')
    }
  }
}

// The empty slot that holds the place of the people who haven't joined
export function emptySlot() {
  const slot = el('li', 'conn-slot')
  slot.append(
    el('span', 'conn-slot__dot'),
    el('span', 'conn-slot__text', t('Others show up here when they join.'))
  )
  return slot
}

// The CONNECTION section of the Insights tab: your card first, then the others', or the empty
// slot while nobody else is in. Drawn once; update(people) repaints in place.
// people: [{ key, me, name, look, reading }]
export function createSection() {
  const section = el('section', 'call-ins__section conn')
  section.append(el('h3', 'call-ins__label', t('Connection')))
  const list = el('ul', 'conn-list')
  section.append(list)
  const cards = new Map() // key -> card
  const broken = new Map() // key -> the line standing for a card that couldn't be drawn
  const slot = emptySlot()
  return {
    element: section,
    get count() {
      return cards.size
    },
    update(given) {
      // A list that can't even be read leaves the cards as they were
      try {
        updateCards(given)
      } catch (err) {
        report(err)
      }
    }
  }

  function updateCards(given) {
    // One card whose reading can't be drawn is a line saying so; the others stay as they are
    const people = listOf(given).filter((person) => person && typeof person === 'object')
    const others = people.filter((person) => !person.me).length
    const nodes = []
    for (const person of people) {
      try {
        let card = cards.get(person.key)
        if (!card) cards.set(person.key, (card = createCard()))
        card.update(person)
        nodes.push(card.element)
      } catch (err) {
        report(err)
        if (!broken.has(person.key)) broken.set(person.key, brokenItem('li', 'conn-card'))
        nodes.push(broken.get(person.key))
      }
    }
    for (const key of [...cards.keys()]) {
      if (!people.some((person) => person.key === key)) cards.delete(key)
    }
    for (const key of [...broken.keys()]) {
      if (!people.some((person) => person.key === key)) broken.delete(key)
    }
    if (others === 0) nodes.push(slot)
    // Only what changed moves: the same nodes in the same order stay where they are
    const same =
      list.children.length === nodes.length && nodes.every((node, i) => list.children[i] === node)
    if (!same) list.replaceChildren(...nodes)
  }
}

export function labelOf(profile, key, me) {
  if (me) return t('You')
  return textOf(profile?.name, 80) || '#' + (textOf(profile?.tag, 16) || tagOf(key))
}

// The card above the devices: the signal, the word, a Test button that measures again in place
// (it says "Testing…" and keeps its size), a line on what it means and the Details line with
// what the test measured (empty, its room kept, until something was). roomId: the room being
// called, whose people online the worker tests with. It measures when it opens. → { element,
// test(), close() }
export function createLobbyCard(roomId) {
  const root = el('section', 'conn-lobby')
  root.setAttribute('aria-label', t('Your connection'))
  const head = el('div', 'conn-lobby__head')
  const badge = el('span', 'conn-lobby__badge')
  const signal = bars(null)
  badge.append(signal)
  const title = el('span', 'conn-lobby__title')
  const eyebrow = el('span', 'conn-lobby__eyebrow mono', t('Your connection'))
  const level = el('span', 'conn-lobby__level')
  const word = el('b', 'conn-lobby__word')
  const measured = el('span', 'conn-lobby__measured')
  level.append(word, measured)
  title.append(eyebrow, level)
  const label = fitLabel([t('Test'), t('Testing…')])
  const button = el('button', 'btn btn--sm conn-lobby__test')
  button.type = 'button'
  button.append(label.element)
  head.append(badge, title, button)

  const words = el('p', 'conn-lobby__line')
  const details = el('p', 'conn-lobby__details')
  const detailsLabel = el('span', 'conn-lobby__details-label', t('Details'))
  const facts = el('span', 'conn-lobby__facts mono')
  details.append(detailsLabel, facts)
  root.append(head, words, details)

  let reading = null
  let testing = false
  let closed = false
  let turn = 0

  function paint() {
    const value = reading?.level || null
    root.dataset.level = value || 'none'
    paintBars(signal, value)
    set(word, wordOf(value, reading))
    set(measured, '') // the numbers stay out of the person's way: the Details line has them
    const sentence = explainLobby(reading)
    set(words, sentence)
    words.title = sentence
    const measuredFacts = detailsOf(reading)
    set(detailsLabel, t('Details'))
    set(facts, measuredFacts)
    facts.title = measuredFacts
    details.classList.toggle('is-empty', measuredFacts === '') // nothing measured: kept empty
    button.title = t('Test the connection again')
    root.dataset.source = reading?.source || ''
  }

  // Measures again, in place: a few seconds of the call's own datagrams. A test that doesn't
  // come back in 20 s gives up quietly
  async function test() {
    if (testing || closed) return
    testing = true
    const mine = ++turn
    button.disabled = true
    // loading: .is-busy with aria-busy, the label (Testing…) kept in the box
    button.classList.add('is-busy')
    button.setAttribute('aria-busy', 'true')
    label.show(t('Testing…'))
    // Whatever the reading is made of, or if sending the test fails, the button comes back: a
    // Test that stays "Testing…" for ever can't be pressed again
    try {
      const ref = 'conn-' + mine + '-' + Date.now()
      const answered = new Promise((resolve) => {
        const off = bus.on(
          'connection-test',
          safely((message) => {
            if (message?.ref !== ref) return
            off()
            resolve(message)
          })
        )
        const offError = bus.on(
          'error',
          safely((message) => {
            if (message?.request !== 'test-connection') return
            offError()
            off()
            resolve(null)
          })
        )
        setTimeout(
          safely(() => {
            off()
            offError()
            resolve(null)
          }),
          20000
        )
      })
      bus.send('test-connection', { roomId, ref, shape: SHAPE })
      const result = await answered
      if (closed) return
      if (result) reading = fromTest(result)
    } catch (err) {
      report(err)
    } finally {
      testing = false
      button.disabled = false
      button.classList.remove('is-busy')
      button.removeAttribute('aria-busy')
      label.show(t('Test'))
    }
    attempt(paint)
  }

  button.addEventListener('click', safely(test))
  attempt(paint)
  test()
  return {
    element: root,
    test,
    close() {
      closed = true
    }
  }
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
