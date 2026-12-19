// The live poll's card: built once per poll and painted in place, so a vote that arrives never
// moves a box; only starting a poll, or closing it, builds it again
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { attempt, each, listOf, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import {
  MAX_PEOPLE,
  cardNote,
  consensusLine,
  el,
  extremesText,
  faceList,
  faceOf,
  fingers,
  kindLabel,
  nameOf,
  personOf,
  spreadText
} from './poll-result.js'

// refOf(ref) → the chip of what the poll is about
export function liveCard(roomId, ctx, refOf) {
  const element = el('section', 'poll-card')
  element.hidden = true
  let built = null
  let parts = null

  function update(poll) {
    if (!poll) {
      element.hidden = true
      built = null
      return
    }
    element.hidden = false
    const key = poll.id + ':' + poll.done
    try {
      if (built !== key) {
        // the button that was pressed goes with the old body: focus stays on the card
        const focused = element.contains(document.activeElement)
        built = null
        parts = make(poll)
        built = key
        if (focused) element.querySelector('.poll-card__q')?.focus()
      }
      parts.paint(poll)
    } catch (err) {
      // a poll that can't be drawn says so in the card's place; the next state tries again
      report(err)
      built = null
      element.className = 'poll-card'
      element.replaceChildren(brokenItem('p', 'poll-card__broken'))
    }
  }

  function make(poll) {
    const hides = poll.kind !== 'poll'
    element.className = 'poll-card is-' + poll.kind + (poll.done ? ' is-closed' : ' is-open')
    const eyebrow = el('span', 'poll-card__eyebrow mono')
    const end = el('button', 'btn btn--sm poll-card__end')
    end.type = 'button'
    end.textContent = hides ? t('Reveal votes') : t('End poll')
    end.addEventListener(
      'click',
      safely(() => bus.send('poll-end', { roomId }))
    )
    end.hidden = poll.done
    const head = el('div', 'poll-card__head')
    head.append(eyebrow, end)

    const question = el('h3', 'poll-card__q', poll.question)
    question.tabIndex = -1
    const by = el('p', 'poll-card__by')
    const starter = personOf(ctx.who, poll.by)
    by.append(
      el(
        'span',
        'poll-card__by-text',
        starter.me ? t('You started it') : t('{name} started it', { name: nameOf(starter) })
      )
    )
    if (poll.ref) by.append(refOf(poll.ref))

    const body = el('div', 'poll-card__body')
    const foot = el('p', 'poll-card__foot mono')
    const status = el('p', 'visually-hidden')
    status.setAttribute('aria-live', 'polite')
    element.replaceChildren(head, question, by, body, foot, status)

    const paints = []
    if (poll.kind === 'poll') paints.push(optionsBody(roomId, poll, body, ctx))
    else paints.push(deckBody(roomId, poll, body, ctx))

    let announced = null
    return {
      paint(next) {
        const total = Math.max(next.total, next.voters)
        eyebrow.textContent = next.done
          ? hides
            ? t('{kind} · REVEALED', { kind: kindLabel(next.kind) })
            : t('{kind} · CLOSED', { kind: kindLabel(next.kind) })
          : t('{kind} · LIVE', { kind: kindLabel(next.kind) })
        foot.textContent = next.done
          ? next.voters === 1
            ? t('1 voted')
            : t('{count} voted', { count: next.voters })
          : t('{count} of {total} voted', { count: next.voters, total })
        for (const paint of paints) attempt(() => paint(next))
        const line = next.done ? 'done' : next.voters + '/' + total
        if (announced !== line) {
          announced = line
          status.textContent = next.done
            ? hides
              ? t('The votes are revealed')
              : t('The poll is closed')
            : foot.textContent
        }
      }
    }
  }

  return { element, update }
}

// A poll's options: a button for each, with its count, a bar and the faces of who chose it
function optionsBody(roomId, poll, body, ctx) {
  const list = el('ul', 'poll-opts')
  // an option that can't be drawn is a note in its place, and has no row to paint
  const rows = poll.options.map((label, i) => {
    const row = attempt(() => {
      const item = el('li', 'poll-opt')
      // an option is a button of the standard, lit (aria-pressed) for your vote
      const button = el('button', 'btn poll-opt__button')
      button.type = 'button'
      button.disabled = poll.done
      button.addEventListener(
        'click',
        safely(() => bus.send('poll-vote', { roomId, choice: i }))
      )
      const bar = el('span', 'poll-opt__bar')
      const fill = el('i')
      bar.append(fill)
      const text = el('span', 'poll-opt__label', label)
      const count = el('span', 'poll-opt__count mono')
      button.append(bar, text, count)
      const who = el('span', 'poll-opt__who')
      item.append(button, who)
      return { item, button, fill, count, who }
    }, null)
    list.append(row ? row.item : brokenItem('li', 'poll-opt'))
    return row
  })
  body.append(list)
  if (poll.anon) {
    list.classList.add('is-anon')
    // What is true of it: a hidden poll this app started seals every vote until it
    // closes; one an older app started sends its votes in the clear, and only the screen and the
    // record leave the names out
    body.append(
      el(
        'p',
        'poll-card__note',
        poll.sealed
          ? t(
              'Hidden poll: each vote stays sealed until the poll ends. Capy shows and keeps only the counts.'
            )
          : t('Hidden poll: Capy shows and keeps only the counts.')
      )
    )
  }
  return (next) => {
    const total = next.counts.reduce((sum, n) => sum + n, 0)
    const most = Math.max(1, ...next.counts)
    rows.forEach((row, i) => {
      if (!row) return
      row.button.setAttribute('aria-pressed', String(next.mine === i))
      row.button.classList.toggle('is-mine', next.mine === i)
      // sealed until it closes: no count to show (the box keeps its place)
      row.fill.style.width = next.counted ? (next.counts[i] / most) * 100 + '%' : '0%'
      row.count.textContent = next.counted ? String(next.counts[i]) : ''
      const percent = total ? Math.round((next.counts[i] / total) * 100) : 0
      row.button.setAttribute(
        'aria-label',
        next.counted
          ? t('{option}: {count} ({percent}%)', {
              option: next.options[i],
              count: next.counts[i],
              percent
            })
          : next.options[i]
      )
      if (next.votes) {
        const faces = next.votes.filter(([, v]) => v === i).map(([key]) => key)
        row.who.replaceChildren(...attempt(() => faceList(faces, ctx.who), []))
      }
    })
  }
}

// Poker and fist of five: the cards, who has voted, and (once revealed) the votes with their
// spread. The stats are reserved from the start so the reveal moves nothing
function deckBody(roomId, poll, body, ctx) {
  const hint = el('p', 'poll-card__note')
  const deck = el('div', 'poll-deck poll-deck--' + poll.kind)
  deck.setAttribute('role', 'group')
  deck.setAttribute('aria-label', t('Your card'))
  const cards = poll.options.map((label, i) => {
    const button = attempt(() => {
      const button = el('button', 'btn btn--lg poll-deck__card', label)
      button.type = 'button'
      button.disabled = poll.done
      const note = poll.kind === 'fist' ? fingers(i) : cardNote(label)
      if (note) button.title = note
      button.setAttribute('aria-label', note ? `${label}: ${note}` : label)
      button.addEventListener(
        'click',
        safely(() => bus.send('poll-vote', { roomId, choice: i }))
      )
      return button
    }, null)
    deck.append(button || brokenItem('span', 'poll-deck__card'))
    return button
  })
  const meaning = el('p', 'poll-card__meaning')
  const people = el('ul', 'poll-people')
  people.setAttribute('aria-label', t('Who has voted'))
  const stats = el('div', 'poll-stats')
  const numbers = el('p', 'poll-stats__numbers mono')
  const extremes = el('p', 'poll-stats__extremes')
  const read = el('p', 'poll-stats__read')
  read.setAttribute('aria-live', 'polite')
  stats.append(numbers, extremes, read)
  hint.textContent =
    poll.kind === 'fist'
      ? t(
          'Show your fingers: 5 fully behind it, 0 I block this. Hidden until everyone voted or anyone reveals.'
        )
      : t('Pick a card. Votes stay hidden until everyone voted or anyone reveals.')
  body.append(hint, deck, meaning, people, stats)

  return (next) => {
    cards.forEach((button, i) => {
      if (!button) return
      button.setAttribute('aria-pressed', String(next.mine === i))
      button.classList.toggle('is-mine', next.mine === i)
    })
    meaning.textContent =
      next.mine === null
        ? ''
        : (poll.kind === 'fist' ? fingers(next.mine) : cardNote(poll.options[next.mine])) || ' '
    const values = new Map(next.votes || [])
    const inCall = attempt(() => listOf(ctx.people()), []).filter((key) => typeof key === 'string')
    const keys = [...new Set([...inCall, ...next.voted])].sort().slice(0, MAX_PEOPLE)
    people.replaceChildren(
      ...each(
        keys,
        (key) => {
          const person = personOf(ctx.who, key)
          const voted = next.voted.includes(key)
          const item = el('li', 'poll-person' + (voted ? ' has-voted' : ''))
          const value = el('span', 'poll-person__value mono')
          if (next.done) {
            value.textContent = values.has(key) ? poll.options[values.get(key)] : voted ? '…' : '–'
          } else if (voted) {
            value.append(icon('check'))
          } else {
            value.textContent = '·'
          }
          const words = nameOf(person)
          item.title = words
          item.setAttribute(
            'aria-label',
            words +
              ' · ' +
              (next.done
                ? values.has(key)
                  ? poll.options[values.get(key)]
                  : t('did not vote')
                : voted
                  ? t('voted')
                  : t('has not voted'))
          )
          item.append(faceOf(person, 32), value)
          return item
        },
        () => brokenItem('li', 'poll-person')
      )
    )
    stats.classList.toggle('is-shown', next.done)
    if (next.done) {
      numbers.textContent = spreadText(next.spread)
      extremes.textContent = extremesText(next.spread, ctx.who)
      read.textContent =
        poll.kind === 'fist'
          ? consensusLine(next.consensus) || ''
          : next.spread?.agree
            ? t('Everyone who voted chose the same card.')
            : ''
    }
  }
}
