// Live insights beside a call: how the talking is shared and whose sound overlapped whose. The worker counts them
// (talk.js) from when each person's own voice detector heard them, never from what they said: a detector that hears
// any sound over the room's learned noise (a cough, typing and music too), so the words say sound and overlaps, not
// voices and interruptions. Each device writes its person's times in the room and everyone works the numbers out from
// those, so they are the same for all of them, from the start of the meeting (also for someone who joined late), and
// people who left keep theirs. "Your speaking" is yours alone: signals from your own transcript
// (workers/lib/fluency.js), here and in the call's notes (speakingView), never about anyone else.
import { avatar } from '../../ui/avatar.js'
import { tagOf } from '../../me.js'
import { t } from '../../i18n.js'
import { report, attempt, each, listOf, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

// insights: { ms, people: [{ key, talkMs, share, interruptions, interrupted, speaking, here }],
//   you } (you: how you spoke since you joined, or null)
// who(key) → { name, tag, look, me }
// connection: the Connection section (call/connection.js createSection), drawn once and kept up to date by the
// call, so a card isn't drawn again every second
// A row of the lists (the avatar's size), the gap between two, and the talk share's bar
const ROW = 28
const GAP = 12
const BAR = 12
const BODY_GAP = 14 // between the bar and the rows, as .call-ins__body sets it

// Peers' numbers are theirs: whatever shape they sent, the panel draws what it can, and a person
// whose record can't be drawn is a line saying so, not a blank panel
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

  // Nothing moves: Talk share and Interruptions hold the height of a row for each person in the call from the start,
  // so what comes under them (the connection cards) stays where it is when someone first talks or cuts in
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
    // A bar's parts grow by share; with every share 0 (or none a number) they split it evenly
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
  // how good the connection of each person in the call is, under the talk share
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
        // A secure room keeps no records: there the numbers are this device's own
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
  // The footer sits at the bottom of the panel. Each device writes its person's talking times in the room, so
  // everyone in the room gets them, also people who were never in the call; a secure room keeps no records, and there
  // they only go to the people in the call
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

// How you spoke, from your own transcript: { words, counted, langs, others, repetitions,
// phrases, partWords, fillers, pauses, counts } (workers/lib/fluency.js). Worded as what it
// may be, never as a verdict: the transcript leaves out many "um"s and can miss or add a word.
// Words said twice, restarts and fillers are words of a language: Capy counts them only in
// English, Portuguese and Spanish, so for what was said in another language (or one nobody could
// tell) they are "not available", never a 0 nobody measured. Nobody else's device works these out
// for you, the pace included (workers/lib/notes.js)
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
  // Pace: words over the time you spoke; slow under 110 a minute and fast over 160 only for English, where those
  // bands come from: a plain rate in any other language
  const pace = you.pace && typeof you.pace === 'object' ? you.pace : { wpm: 0, level: null }
  // Where the fillers were, as the nearest second you were speaking (at most five shown)
  const hits = listOf(you.fillerHits)
  const marks = hits.slice(0, 5).map((hit) => clock(hit?.at))
  if (hits.length > 5) marks.push('+' + (hits.length - 5))
  // What was counted in a language Capy has words for (an older worker sent no `counted`: all)
  const counted = numberOf(you.counted, numberOf(you.words))
  const english = listOf(you.langs).includes('en')
  const shown = (text) => (english ? capitalI(text) : textOf(text, 80))
  // A signal Capy can't read in the language spoken: no count, and it says why
  const signal = (name, line, count, examples, extra = '') =>
    counted > 0
      ? item(list, name, line, count, examples, extra)
      : item(list, name, line, null, [t('Not available in this language')])
  // With only a few seconds of speech there is no pace to show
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
  // Some of it was said in a language Capy has no words for: what is counted is the rest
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

// The words come lower case: English's "I" stands up again
function capitalI(text) {
  return textOf(text, 80).replace(/(^|[\s-])i(?=$|[\s-])/g, '$1I')
}

// One signal: its name, what it counts, how many (null: none was counted), a few of them, and
// (for fillers) when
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

// The look number of a profile (0 to 9 as the avatars have them)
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
  // a small status of the standard: amber with a count, plain when it is zero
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

// left: someone who was in the call and isn't any more; they keep their numbers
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

// 75000 → "1:15"
export function clock(ms) {
  // (a peer's NaN, Infinity or negative time reads as the start)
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
