import { t } from '../../i18n.js'
import { avatar } from '../../ui/avatar.js'
import { clock, speakingView } from '../call/insights.js'
import { who, el } from './state.js'

export function insightsView(roomId, notes) {
  const insights = notes.insights
  const view = el('div', 'notes-insights')
  const stats = el('div', 'notes-stats')
  stats.append(
    stat(t('Length'), clock(insights.durationMs)),
    stat(t('People'), String(insights.people.length)),
    stat(t('Balance'), balanceLabel(insights.balance, insights.people.length)),
    stat(
      t('Silences'),
      insights.silences.count === 0
        ? t('None|silences')
        : t('{count} · longest {time}', {
            count: insights.silences.count,
            time: clock(insights.silences.longestMs)
          })
    ),
    stat(t('Turns'), String(insights.turns))
  )
  view.append(stats)

  const share = el('div', 'call-ins__bar notes-share')
  for (const person of insights.people.filter((p) => p.talkMs > 0)) {
    const part = el('span', 'call-ins__part')
    part.style.flexGrow = String(person.share)
    part.style.background = `var(--look-${who(roomId, person.key).look ?? 0})`
    share.append(part)
  }
  view.append(share)

  const table = el('div', 'notes-people')
  for (const person of insights.people) {
    const profile = who(roomId, person.key)
    const card = el('section', 'notes-person')
    const head = el('div', 'notes-person__head')
    head.append(
      avatar({
        key: profile.key,
        name: profile.name || profile.tag,
        look: profile.look ?? 0,
        size: 34
      }),
      el(
        'span',
        'notes-person__name',
        profile.me
          ? t('{name} (you)', { name: profile.name || '#' + profile.tag })
          : profile.name || '#' + profile.tag
      ),
      el('span', 'notes-person__share mono', Math.round(person.share * 100) + '%')
    )
    const facts = el('dl', 'notes-facts')
    const fact = (label, value) => facts.append(el('dt', '', label), el('dd', 'mono', value))
    fact(t('Talked'), clock(person.talkMs))
    // — for someone with none, never 0
    const known = (value) => (value === null || value === undefined ? '—' : String(value))
    fact(t('Words'), known(person.words))
    // the worker works out nobody else's pace
    if (profile.me) {
      fact(t('Pace'), person.wpm ? t('{count} words a minute', { count: person.wpm }) : '—')
    }
    fact(t('Turns'), String(person.turns))
    fact(t('Longest turn'), clock(person.longestTurnMs))
    fact(t('Questions'), known(person.questions))
    // the voice detectors' overlaps: sound over someone else's
    fact(t('Started over someone'), String(person.interruptions))
    fact(t('Talked over'), String(person.interrupted))
    fact(
      t('Starts after the last speaker'),
      person.avgResponseMs ? (person.avgResponseMs / 1000).toFixed(1) + ' s' : '—'
    )
    card.append(head, facts)
    table.append(card)
  }
  view.append(table)
  if (notes.you) view.append(speakingView(notes.you))
  view.append(
    el(
      'p',
      'call-ins__note',
      t(
        'Talk and turns come from when each mic picked up sound over its room’s noise; words and pace from the transcript.'
      )
    )
  )
  return view
}

function stat(label, value) {
  const box = el('div', 'notes-stat')
  box.append(el('span', 'notes-stat__label', label), el('strong', 'notes-stat__value', value))
  return box
}

// 1 is everyone talking as much; 0 is one voice
function balanceLabel(balance, people) {
  if (people < 2) return '—'
  if (balance >= 0.75) return t('Even')
  if (balance >= 0.45) return t('Uneven')
  return t('One voice mostly')
}
