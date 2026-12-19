import { avatar } from '../../ui/avatar.js'
import { tagOf } from '../../me.js'
import { t } from '../../i18n.js'
import { report, attempt, each, listOf, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

const ROW = 28
const GAP = 12
const BAR = 12
const BODY_GAP = 14

export function renderInsights(panel, insights, who, connection = null) {
  try {
    drawInsights(panel, insights, who, connection)
  } catch (err) {
    report(err)
    const head = el('header', 'call-ins__head')
    head.append(el('h2', 'call-ins__title', t('Live insights')))
    panel.replaceChildren(head, brokenItem('p', 'call-ins__empty'))
  }
}

function drawInsights(panel, insights, who, connection) {
  const profileOf = (key) => attempt(() => who(key), null) || {}
  const people = listOf(insights?.people).filter((person) => person && typeof person === 'object')
  const talked = people.filter((person) => numberOf(person.talkMs) > 0)

  const head = el('header', 'call-ins__head')
  head.append(
    el('h2', 'call-ins__title', t('Live insights')),
    el('span', 'call-ins__since mono', t('this meeting · {time}', { time: clock(insights?.ms) }))
  )

  const rows = Math.max(people.length, numberOf(connection?.count), 1)
  const list = rows * ROW + (rows - 1) * GAP

  const share = el('section', 'call-ins__section')
  const shareBody = el('div', 'call-ins__body')
  shareBody.style.minHeight = BAR + BODY_GAP + list + 'px'
  share.append(el('h3', 'call-ins__label', t('Talk share')), shareBody)
  if (talked.length === 0) {
    shareBody.append(el('p', 'call-ins__empty', t('Shares show up as people talk.')))
  } else {
    const bar = el('div', 'call-ins__bar')
    bar.setAttribute('aria-hidden', 'true')
    const sum = talked.reduce((all, person) => all + Math.max(0, numberOf(person.share)), 0)
    bar.append(
      ...each(talked, (person) => {
        const part = el('span', 'call-ins__part')
        part.style.flexGrow = String(sum > 0 ? Math.max(0, numberOf(person.share)) : 1)
        part.style.background = `var(--look-${lookOf(profileOf(person.key))})`
        return part
      })
    )
    const rowsList = el('ul', 'call-ins__list')
    rowsList.append(
      ...each(
        people,
        (person) => shareRow(person, profileOf(person.key)),
        () => brokenItem('li', 'call-ins__row')
      )
    )
    shareBody.append(bar, rowsList)
  }

  const parts = [head, share]
  if (connection?.element instanceof Node) parts.push(connection.element)

  const cuts = el('section', 'call-ins__section')
  const cutsBody = el('div', 'call-ins__body')
  cutsBody.style.minHeight = list + 'px'
  cuts.append(el('h3', 'call-ins__label', t('Overlaps')), cutsBody)
  const counted = people.filter(
    (person) => numberOf(person.interruptions) || numberOf(person.interrupted)
  )
  if (counted.length === 0) {
    cutsBody.append(
      el('p', 'call-ins__empty', t('Nobody’s sound has overlapped anyone else’s yet.'))
    )
  } else {
    const cutList = el('ul', 'call-ins__list')
    cutList.append(
      ...each(
        counted,
        (person) => cutRow(person, profileOf(person.key)),
        () => brokenItem('li', 'call-ins__row')
      )
    )
    cutsBody.append(cutList)
  }
  parts.push(cuts)
  if (insights?.you && typeof insights.you === 'object') parts.push(speakingView(insights.you))
  if (talked.length > 0) {
    parts.push(
      el(
        'p',
        'call-ins__note',
        insights?.shared === false
          ? t(
              'From when each mic picked up sound over its room’s noise, as this device heard it, never what was said.'
            )
          : t(
              'From when each mic picked up sound over its room’s noise, never what was said. Everyone sees the same numbers.'
            )
      )
    )
  }
  parts.push(
    el(
      'p',
      'call-ins__foot',
      insights?.shared === false
        ? t('Measured on each device and shared only with people in this call.')
        : t('Measured on each device and kept in the room: everyone in it can see these numbers.')
    )
  )
  panel.replaceChildren(...parts)
}

export function speakingView(you) {
  try {
    return drawSpeaking(you)
  } catch (err) {
    report(err)
    return brokenItem('section', 'call-ins__section speak')
  }
}

function drawSpeaking(you) {
  const section = el('section', 'call-ins__section speak')
  section.append(
    el('h3', 'call-ins__label', t('Your speaking')),
    el(
      'p',
      'speak__lede',
      t('From {count} of your words, as transcribed on this computer.', {
        count: numberOf(you.words)
      })
    )
  )
  const list = el('dl', 'speak__list')
  const counts = you.counts && typeof you.counts === 'object' ? you.counts : {}
  const entries = (value) => listOf(value).filter((one) => one && typeof one === 'object')
  const said = [...entries(you.repetitions), ...entries(you.phrases)].sort(
    (a, b) => numberOf(b.count) - numberOf(a.count)
  )
  const fillers = Object.entries(you.fillers && typeof you.fillers === 'object' ? you.fillers : {})
    .map(([text, count]) => ({ text, count: numberOf(count) }))
    .sort((a, b) => b.count - a.count || (a.text < b.text ? -1 : 1))
  const restarts = [...new Set(entries(you.partWords).map((part) => textOf(part.text, 80)))]
  const longest = Math.max(0, ...entries(you.pauses).map((pause) => numberOf(pause.ms)))
  const pace = you.pace && typeof you.pace === 'object' ? you.pace : { wpm: 0, level: null }
  const hits = listOf(you.fillerHits)
  const marks = hits.slice(0, 5).map((hit) => clock(hit?.at))
  if (hits.length > 5) marks.push('+' + (hits.length - 5))
  const counted = numberOf(you.counted, numberOf(you.words))
  const english = listOf(you.langs).includes('en')
  const shown = (text) => (english ? capitalI(text) : textOf(text, 80))
  const signal = (name, line, count, examples, extra = '') =>
    counted > 0
      ? item(list, name, line, count, examples, extra)
      : item(list, name, line, null, [t('Not available in this language')])
  if (numberOf(pace.wpm) > 0) {
    item(
      list,
      t('Pace'),
      t('Words a minute across the parts you spoke'),
      numberOf(pace.wpm),
      typeof pace.level === 'string' && pace.level ? [t(pace.level)] : []
    )
  }
  signal(
    t('Repeated words'),
    t('Words or phrases you may have said twice in a row'),
    numberOf(counts.repetitions) + numberOf(counts.phrases),
    said.slice(0, 3).map(({ text, count }) => shown(text) + ' ×' + (numberOf(count) + 1))
  )
  signal(
    t('Filler words'),
    t('Sounds like “um” and words like “like” that may be fillers'),
    numberOf(counts.fillers),
    [
      ...(numberOf(counts.fillers) > 0 && typeof you.fillersPerMinute === 'number'
        ? [t('{count} a minute', { count: numberOf(you.fillersPerMinute).toFixed(1) })]
        : []),
      ...fillers.slice(0, 3).map(({ text, count }) => shown(text) + ' ×' + count)
    ],
    marks.join(' · ')
  )
  signal(
    t('Restarted words'),
    t('Words that may have started over, like “b-but”'),
    numberOf(counts.partWords),
    restarts.slice(0, 3).map(shown)
  )
  item(
    list,
    t('Long pauses'),
    t('Pauses of a second or more that may be mid-sentence'),
    numberOf(counts.pauses),
    longest ? [t('longest {time}', { time: (longest / 1000).toFixed(1) + ' s' })] : []
  )
  section.append(list)
  if (counted > 0 && listOf(you.others).length > 0) {
    section.append(
      el(
        'p',
        'speak__note',
        t(
          'Repeated words, fillers and restarts are counted only in what you said in English, Portuguese or Spanish.'
        )
      )
    )
  }
  section.append(
    el(
      'p',
      'speak__note',
      t(
        'Signals, not a diagnosis: the transcript leaves out many “um”s and may miss or add a word. Capy shows them only to you.'
      )
    )
  )
  return section
}

function capitalI(text) {
  return textOf(text, 80).replace(/(^|[\s-])i(?=$|[\s-])/g, '$1I')
}

function item(list, name, line, count, examples, marks = '') {
  const term = el('dt', 'speak__term')
  term.append(el('span', 'speak__name', name), el('span', 'speak__line', line))
  const value = el('dd', 'speak__value')
  value.append(
    count === null
      ? el('b', 'speak__count mono is-zero', '—')
      : el('b', 'speak__count mono' + (count ? '' : ' is-zero'), String(numberOf(count)))
  )
  for (const example of examples) value.append(el('span', 'chip speak__chip', textOf(example, 120)))
  if (marks) value.append(el('span', 'speak__marks mono', marks))
  list.append(term, value)
}

function shareRow(person, profile) {
  const row = el('li', 'call-ins__row' + (person.speaking === true ? ' is-speaking' : ''))
  row.append(
    face(profile, person.key),
    name(profile, person.key, person.here === false),
    el('span', 'call-ins__pct mono', Math.round(numberOf(person.share) * 100) + '%'),
    el('span', 'call-ins__time mono', clock(person.talkMs))
  )
  return row
}

function lookOf(profile) {
  const look = profile.look
  return Number.isInteger(look) && look >= 0 && look < 10 ? look : 0
}

function cutRow(person, profile) {
  const row = el('li', 'call-ins__row')
  const counts = el('span', 'call-ins__counts')
  counts.append(
    count(person.interruptions, t('started over someone')),
    count(person.interrupted, t('talked over'))
  )
  row.append(face(profile, person.key), name(profile, person.key, person.here === false), counts)
  return row
}

function count(value, label) {
  const chip = el('span', 'chip call-ins__count' + (numberOf(value) ? ' chip--warn' : ' is-zero'))
  chip.append(el('b', 'mono', String(numberOf(value))), document.createTextNode(' ' + label))
  return chip
}

function face(profile, key) {
  return avatar({
    key,
    name: textOf(profile.name, 80) || tagOf(key),
    look: lookOf(profile),
    size: 28
  })
}

function name(profile, key, left) {
  const label = textOf(profile.name, 80) || '#' + (textOf(profile.tag, 16) || tagOf(key))
  return el(
    'span',
    'call-ins__name',
    profile.me
      ? t('{name} (you)', { name: label })
      : left
        ? t('{name} · left', { name: label })
        : label
  )
}

export function clock(ms) {
  const seconds = Math.floor(Math.max(0, numberOf(ms)) / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const ss = String(seconds % 60).padStart(2, '0')
  if (hours > 0) return hours + ':' + String(minutes % 60).padStart(2, '0') + ':' + ss
  return minutes + ':' + ss
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
