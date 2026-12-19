const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { isEmoji } = require('capy-worker/lib/actions')

// The picker's data file: it is read, not imported, since the renderer's modules are ES modules and
// this test runs in Node and Bare. Every fully-qualified emoji Unicode lists must pass the
// reactions' check in apply, and the names and words of both languages must be there, so "beijo"
// finds 💋 in Portuguese as "kiss" does in English.
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'data', 'emoji.js')
const source = fs.readFileSync(FILE, 'utf8')

function categories() {
  const out = {}
  for (const line of source.split('\n')) {
    const match = /^  (\w+): `(.*)`[,]?$/.exec(line)
    if (!match) continue
    out[match[1]] = match[2].split('|').map((entry) => {
      const space = entry.indexOf(' ')
      const [name, words, namePt, wordsPt] = entry.slice(space + 1).split('~')
      return { char: entry.slice(0, space), name, words, namePt, wordsPt }
    })
  }
  return out
}

test('should take every emoji the picker offers as one emoji', (t) => {
  const all = categories()
  const chars = Object.values(all).flat()
  t.ok(chars.length >= 3900, `the full list (${chars.length} emoji)`)
  const bad = chars.filter((item) => !isEmoji(item.char))
  t.alike(
    bad,
    [],
    'every one passes isEmoji: ' +
      bad
        .slice(0, 5)
        .map((i) => i.char)
        .join(' ')
  )
  const nameless = chars.filter((item) => !item.name || !item.namePt || !item.words)
  t.alike(nameless, [], 'each has a name in English and Portuguese and search words')
  t.ok(new Set(chars.map((item) => item.char)).size === chars.length, 'and is listed once')
  t.alike(
    chars.filter((item) => /^E\d+\.\d+ /.test(item.name)),
    [],
    'none is only a version number for a name: no system draws it yet'
  )
})

test('should put the shelf of the others last, with its emoji', (t) => {
  const others = /const OTHERS = \[\n([\s\S]*?)\n\]/.exec(source)
  t.ok(others, 'the shelf is in the file')
  const chars = [...others[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
  const listed = [
    '🍆',
    '🍑',
    '💦',
    '👅',
    '🫦',
    '💋',
    '😏',
    '🥵',
    '😈',
    '🔥',
    '🌶️',
    '🍒',
    '🍌',
    '🥒',
    '🍯',
    '🫣',
    '🤤',
    '😮‍💨',
    '🛏️',
    '🚿',
    '🛁',
    '👙',
    '🩲',
    '👠',
    '🍾',
    '❤️‍🔥',
    '💏',
    '🔞'
  ]
  for (const char of listed) t.ok(chars.includes(char), 'in the others: ' + char)
  const all = categories()
  for (const char of chars) {
    t.ok(
      Object.values(all).some((list) => list.some((item) => item.char === char)),
      'and in the full list too: ' + char
    )
  }
  t.ok(
    source.includes('{ name: LABELS.Others, emoji: OTHERS.map'),
    'CATEGORIES puts the others after the Unicode groups'
  )
})

test('should find emoji by their Portuguese words too', (t) => {
  const all = categories()
  const wordsOf = (char) => {
    for (const list of Object.values(all)) {
      const found = list.find((item) => item.char === char)
      if (found) return found
    }
    return null
  }
  const kiss = wordsOf('💋')
  t.ok(/\bbeijo\b/.test(kiss.wordsPt), '💋 is a beijo in Portuguese')
  const fire = wordsOf('🔥')
  t.ok(/\bfogo\b/.test(fire.wordsPt), '🔥 is fogo')
  const eggplant = wordsOf('🍆')
  t.ok(/\bsafado\b/.test(eggplant.wordsPt), "🍆 is in the others' words")
  const kissEnglish = wordsOf('💋')
  t.ok(/\bkiss\b/.test(kissEnglish.words), 'and kiss still finds it in English')
})

test('should keep the five skin tones of the emoji that have them', (t) => {
  const tones = /const TONES = (\{[\s\S]*?\n\})/.exec(source)
  t.ok(tones, 'the tone map is in the file')
  const map = new Function('return (' + tones[1] + ')')()
  t.alike(map['👍'], ['👍🏻', '👍🏼', '👍🏽', '👍🏾', '👍🏿'])
  for (const [base, variants] of Object.entries(map)) {
    t.is(variants.length, 5, 'five tones of ' + base)
    for (const variant of variants) t.ok(isEmoji(variant), 'still one emoji: ' + variant)
  }
  t.absent(map['💋'], 'and only the emoji that take a tone')
})
