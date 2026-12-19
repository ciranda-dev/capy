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
const ROUTES = ['direct', 'relay', 'mixed', 'maybe']
const NATS = ['open', 'consistent', 'random']
const HOLDS = ['video', 'lower', 'voice', 'none']

export const SHAPE = {
  audio: BITRATE,
  video: CAMERA.bitrate,
  start: CAMERA.start,
  min: CAMERA.min,
  fps: CAMERA.framerate
}

const levelOf = (level) => (typeof level === 'string' && Object.hasOwn(LIT, level) ? level : null)
const finite = (value) => (Number.isFinite(value) ? value : null)

export function wordOf(level, reading = null) {
  const known = levelOf(level)
  if (known) return WORDS[known]()
  return reading?.kind === 'test' ? t('Not tested') : t('Checking')
}

export function fromLink(quality) {
  if (!quality || typeof quality !== 'object') return null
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

export function yourRoute(reading, links) {
  if (!reading) return reading
  const known = listOf(links).filter((quality) => quality && typeof quality === 'object')
  const relayed = known.filter((quality) => quality.relayed === true).length
  if (relayed === 0) return reading
  return { ...reading, route: 'relay', relayed, links: known.length }
}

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

function untested(reading, why) {
  if (why.includes('old')) return t('People here have an older Capy, so no call could be tested.')
  if (why.includes('busy')) return t('People here couldn’t take a test just now. Try again soon.')
  if (reading.nat === 'random') {
    return t('Nobody here to test with. Your network may need a relay for calls.')
  }
  if (reading.nat) return t('Nobody here to test with. Your network lets direct links through.')
  return t('Nobody here to test with yet.')
}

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

export function emptySlot() {
  const slot = el('li', 'conn-slot')
  slot.append(
    el('span', 'conn-slot__dot'),
    el('span', 'conn-slot__text', t('Others show up here when they join.'))
  )
  return slot
}

export function createSection() {
  const section = el('section', 'call-ins__section conn')
  section.append(el('h3', 'call-ins__label', t('Connection')))
  const list = el('ul', 'conn-list')
  section.append(list)
  const cards = new Map()
  const broken = new Map()
  const slot = emptySlot()
  return {
    element: section,
    get count() {
      return cards.size
    },
    update(given) {
      try {
        updateCards(given)
      } catch (err) {
        report(err)
      }
    }
  }

  function updateCards(given) {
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
    const same =
      list.children.length === nodes.length && nodes.every((node, i) => list.children[i] === node)
    if (!same) list.replaceChildren(...nodes)
  }
}

export function labelOf(profile, key, me) {
  if (me) return t('You')
  return textOf(profile?.name, 80) || '#' + (textOf(profile?.tag, 16) || tagOf(key))
}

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
    set(measured, '')
    const sentence = explainLobby(reading)
    set(words, sentence)
    words.title = sentence
    const measuredFacts = detailsOf(reading)
    set(detailsLabel, t('Details'))
    set(facts, measuredFacts)
    facts.title = measuredFacts
    details.classList.toggle('is-empty', measuredFacts === '')
    button.title = t('Test the connection again')
    root.dataset.source = reading?.source || ''
  }

  async function test() {
    if (testing || closed) return
    testing = true
    const mine = ++turn
    button.disabled = true
    button.classList.add('is-busy')
    button.setAttribute('aria-busy', 'true')
    label.show(t('Testing…'))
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
