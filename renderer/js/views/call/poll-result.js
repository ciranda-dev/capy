import { icon } from '../../ui/icons.js'
import { avatar } from '../../ui/avatar.js'
import { t } from '../../i18n.js'
import { attempt, each, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { clock } from './insights.js'

export const KINDS = ['poll', 'poker', 'fist']
export const MAX_PEOPLE = 500
const PEOPLE_SHOWN = 6

export function isObject(value) {
  return !!value && typeof value === 'object'
}

export function personOf(who, key) {
  const person = attempt(() => who(key), null)
  if (isObject(person)) return person
  const tag = textOf(key, 8)
  return { key: tag, name: '', tag, look: 0, photo: null, me: false }
}

export function faceOf(person, size) {
  return avatar({
    key: textOf(person.key, 200),
    name: nameOf(person),
    look: numberOf(person.look, 0),
    photo: person.photo,
    size
  })
}

export function kindLabel(kind) {
  if (kind === 'poker') return t('PLANNING POKER')
  if (kind === 'fist') return t('FIST OF FIVE')
  return t('POLL')
}

export function fingers(n) {
  return [
    t('I block this'),
    t('Serious concerns'),
    t('I need to talk first'),
    t('I can live with it'),
    t('I support it'),
    t('Fully behind it')
  ][n]
}

export function cardNote(card) {
  if (card === '?') return t('Not sure')
  if (card === '☕') return t('Take a break')
  return ''
}

export function consensusLine(consensus) {
  return {
    strong: t('Strong consensus: everyone who voted is at 4 or 5.'),
    agree: t('Consensus: everyone who voted can live with it.'),
    concerns: t('Someone has concerns: talk before you go on.'),
    'not-yet': t('Not there yet: everyone who voted is at 2 or less.')
  }[consensus]
}

export function nameOf(person) {
  return textOf(person.name, 120) || '#' + textOf(person.tag, 20)
}

export function spreadText(spread) {
  if (!spread || spread.min === null) return ''
  const range = spread.min === spread.max ? String(spread.min) : `${spread.min}–${spread.max}`
  return t('Median {median} · Average {mean} · Range {range}', {
    median: spread.median,
    mean: spread.mean,
    range
  })
}

export function extremesText(spread, who) {
  if (!spread || spread.min === null || spread.min === spread.max) return ''
  const names = (keys) => keys.map((key) => nameOf(personOf(who, key))).join(', ')
  return t('Highest: {high}. Lowest: {low}.', { high: names(spread.high), low: names(spread.low) })
}

export function faceList(keys, who) {
  const shown = each(keys.slice(0, PEOPLE_SHOWN), (key) => faceOf(personOf(who, key), 22))
  if (keys.length > PEOPLE_SHOWN) {
    shown.push(el('span', 'poll-opt__more mono', '+' + (keys.length - PEOPLE_SHOWN)))
  }
  return shown
}

export function refChip(type, title) {
  const chip = el('span', 'poll-ref')
  chip.append(
    icon(type === 'task' ? 'tasks' : 'canvas'),
    el(
      'span',
      'poll-ref__text',
      title || (type === 'task' ? t('A task') : t('A card on the board'))
    )
  )
  return chip
}

export function drawResult(poll, who, refOf) {
  const card = el('article', 'poll-result is-' + poll.kind)
  const head = el('div', 'poll-result__head')
  head.append(
    el('span', 'poll-result__kind mono', kindLabel(poll.kind)),
    el('span', 'poll-result__time mono', t('at {time}', { time: clock(poll.momentMs) }))
  )
  card.append(head, el('h4', 'poll-result__q', poll.question))
  const starter = personOf(who, poll.starter)
  const sub = el('p', 'poll-card__by')
  sub.append(
    el(
      'span',
      'poll-card__by-text',
      starter.me ? t('You started it') : t('{name} started it', { name: nameOf(starter) })
    )
  )
  if (poll.ref) sub.append(refOf(poll.ref))
  card.append(sub)

  if (poll.kind === 'poll') {
    const total = poll.tally.reduce((sum, n) => sum + n, 0)
    const most = Math.max(1, ...poll.tally)
    const list = el('ul', 'poll-opts is-result')
    const rows = each(
      poll.options,
      (label, i) => {
        const item = el('li', 'poll-opt')
        const row = el('div', 'poll-opt__button poll-opt__row')
        const bar = el('span', 'poll-opt__bar')
        const fill = el('i')
        fill.style.width = (poll.tally[i] / most) * 100 + '%'
        bar.append(fill)
        row.append(
          bar,
          el('span', 'poll-opt__label', label),
          el('span', 'poll-opt__count mono', String(poll.tally[i]))
        )
        item.append(row)
        if (!poll.anon) {
          const faces = el('span', 'poll-opt__who')
          faces.append(
            ...faceList(
              poll.votes.filter((vote) => vote.v === i).map((vote) => vote.key),
              who
            )
          )
          item.append(faces)
        }
        return item
      },
      () => brokenItem('li', 'poll-opt')
    )
    list.append(...rows)
    card.append(list)
    card.append(
      el(
        'p',
        'poll-card__foot mono',
        poll.anon
          ? total === 1
            ? t('1 voted · hidden poll')
            : t('{count} voted · hidden poll', { count: total })
          : total === 1
            ? t('1 voted')
            : t('{count} voted', { count: total })
      )
    )
    return card
  }

  const people = el('ul', 'poll-people')
  const voters = each(
    poll.votes,
    (vote) => {
      const person = personOf(who, vote.key)
      const item = el('li', 'poll-person has-voted')
      const words = nameOf(person)
      item.title = words
      item.setAttribute('aria-label', words + ' · ' + poll.options[vote.v])
      item.append(faceOf(person, 32), el('span', 'poll-person__value mono', poll.options[vote.v]))
      return item
    },
    () => brokenItem('li', 'poll-person')
  )
  people.append(...voters)
  const stats = el('div', 'poll-stats is-shown')
  stats.append(el('p', 'poll-stats__numbers mono', spreadText(poll.spread)))
  const extremes = extremesText(poll.spread, who)
  if (extremes) stats.append(el('p', 'poll-stats__extremes', extremes))
  const read =
    poll.kind === 'fist'
      ? consensusLine(poll.consensus)
      : poll.spread?.agree
        ? t('Everyone who voted chose the same card.')
        : ''
  if (read) stats.append(el('p', 'poll-stats__read', read))
  card.append(people, stats)
  return card
}

export function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
