// "Your speaking" as the call's insights and the notes draw it from the worker's reading
// (voice/fluency.js): the counts where Capy has words for the language spoken, and the plain "Not
// available in this language" where it has none, never a 0 nobody counted. The whole renderer,
// booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

const base = {
  repetitions: [],
  phrases: [],
  partWords: [],
  fillers: {},
  fillerHits: [],
  pauses: [],
  counts: { repetitions: 0, phrases: 0, partWords: 0, fillers: 0, pauses: 0 },
  fillersPerMinute: null
}

test('should say what Your speaking can count in each language', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const { speakingView } = await app.load('js/views/call/insights.js')
  const values = (node) => node.querySelectorAll('.speak__value').map((value) => value.textContent)
  const notes = (node) => node.querySelectorAll('.speak__note').map((note) => note.textContent)

  // Portuguese: counted, and its pace a plain rate (the slow/fast bands are English's)
  const portuguese = speakingView({
    ...base,
    words: 120,
    counted: 120,
    langs: ['pt'],
    others: [],
    fillers: { né: 2 },
    counts: { ...base.counts, fillers: 2 },
    fillersPerMinute: 1.5,
    pace: { wpm: 130, level: null }
  })
  const pt = values(portuguese)
  t.is(pt[0], '130', 'the pace, with no verdict')
  t.ok(pt[2].startsWith('2') && pt[2].includes('né ×2'), 'the fillers counted')
  t.absent(portuguese.textContent.includes('Not available'))

  // Arabic and German: Capy has no words for them, so nothing is counted and it says so
  for (const lang of ['ar', 'de']) {
    const view = speakingView({
      ...base,
      words: 80,
      counted: 0,
      langs: [],
      others: [lang],
      pace: { wpm: 0, level: null }
    })
    const shown = values(view)
    t.is(shown.length, 4, lang + ': no pace under 10 s; three signals and the pauses')
    for (const value of shown.slice(0, 3)) {
      t.is(value, '—Not available in this language', lang + ': a dash and why, never 0')
    }
    t.is(shown[3], '0', lang + ': long pauses are read in every language')
  }

  // Some of it in a language with no words: counted only in the rest, and said
  const mixed = speakingView({
    ...base,
    words: 50,
    counted: 30,
    langs: ['es'],
    others: ['de'],
    pace: { wpm: 0, level: null }
  })
  t.ok(
    notes(mixed).some((note) => note.includes('counted only in what you said in English')),
    'it says what was counted'
  )
  // English: the "i" stands up, and the verdict is English's
  const english = speakingView({
    ...base,
    words: 60,
    counted: 60,
    langs: ['en'],
    others: [],
    repetitions: [{ text: 'i', count: 1 }],
    counts: { ...base.counts, repetitions: 1 },
    pace: { wpm: 120, level: 'steady' }
  })
  t.ok(values(english)[1].includes('I ×2'))
  t.ok(notes(english).some((note) => note.includes('Capy shows them only to you')))
})
