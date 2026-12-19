const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { CAPY: WORKER_CAPY, isCapyEmoji, isReactionEmoji } = require('capy-worker/lib/actions')

// Capy's own emoji: the renderer's data and art are ES modules, so they are read and evaluated here
// (as test/emoji.js does), once in each language. Every id must have art and a name, search must
// find it in English and Portuguese, and the worker's set must be the same thirty names the picker
// offers, or a reaction would be refused on the way in.
const DATA = path.join(__dirname, '..', 'renderer', 'js', 'data', 'capy.js')
const ART = path.join(__dirname, '..', 'renderer', 'js', 'data', 'capy-art.js')

// The art module takes the pieces it draws with from the stickers' parts, so they are read
// and evaluated here too
const PIECES = [
  'BOOK',
  'BULB',
  'CAMERA',
  'CLOCK',
  'COIN',
  'DROP',
  'FEVER',
  'LAPTOP',
  'LENS',
  'MEDAL',
  'NOTE',
  'OK_HAND',
  'PHONE',
  'PIZZA',
  'QUESTION',
  'ROCKET',
  'SIGH',
  'SNOW',
  'hand',
  'mitten',
  'star',
  'thumb'
]

function pieces() {
  const file = path.join(__dirname, '..', 'renderer', 'js', 'data', 'stickers', 'parts.js')
  const source = fs.readFileSync(file, 'utf8')
  const names = [...source.matchAll(/^export const (\w+)/gm)].map((match) => match[1])
  const body = source.replace(/^export /gm, '')
  return new Function(body + `\nreturn { ${names.join(', ')} }`)()
}

function art() {
  const drawn = pieces()
  const source = fs
    .readFileSync(ART, 'utf8')
    .replace(/^import\s*\{[\s\S]*?\}\s*from\s*'[^']*'\n/m, '')
    .replace(/^export /gm, '')
  return new Function(...PIECES, source + '\nreturn { CAPY_ART, CAPY_ART_IDS }')(
    ...PIECES.map((name) => drawn[name])
  )
}

function data(lang) {
  const source = fs
    .readFileSync(DATA, 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '')
  const body =
    source +
    '\nreturn { PACK, CAPY, CAPY_IDS, capyOf, nameOf, capyToken, capyTokens, capyAsText, onlyCapy, searchCapy }'
  return new Function('CAPY_ART', 'lang', body)(art().CAPY_ART, lang)
}

test('should have fifty Capy emoji, each with art and a name in both languages', (t) => {
  const { CAPY, CAPY_IDS } = data('pt-BR')
  const { CAPY_ART_IDS } = art()
  t.is(CAPY.length, 50, 'fifty of them')
  t.is(new Set(CAPY_IDS).size, 50, 'each id once')
  t.alike(CAPY_IDS, CAPY_ART_IDS, 'every id has art, in the same order')
  for (const item of CAPY) {
    t.ok(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.id), 'an id the worker takes: ' + item.id)
    t.ok(item.name.length > 0, 'an English name: ' + item.id)
    t.ok(item.namePt.length > 0, 'a Portuguese name: ' + item.id)
    t.ok(item.words.length > 0, 'search words: ' + item.id)
    t.ok(
      /^[\p{Script=Latin}\s-]+$/u.test(item.words),
      'search words in Latin letters only: ' + item.id
    )
    t.ok(item.art.startsWith('<svg') && item.art.endsWith('</svg>'), 'SVG art: ' + item.id)
    t.ok(item.art.includes('class="sticker__art"'), 'drawn like a sticker: ' + item.id)
  }
  t.ok(CAPY_IDS.includes('laugh') && CAPY_IDS.includes('hot-spring'), 'the roadmap names are here')
})

test('should offer the worker exactly the Capy emoji the picker has', (t) => {
  const { CAPY_IDS } = data('pt-BR')
  t.alike([...WORKER_CAPY].sort(), [...CAPY_IDS].sort(), 'the same names')
  for (const id of CAPY_IDS) {
    t.ok(isCapyEmoji('capy:' + id), 'the worker takes capy:' + id)
    t.ok(isReactionEmoji('capy:' + id), 'as a reaction too')
  }
  t.absent(isCapyEmoji('capy:laughing'), 'and no name it does not have')
})

test('should name a Capy in the app’s language', (t) => {
  const pt = data('pt-BR')
  const en = data('en')
  t.is(pt.nameOf('laugh'), 'Rindo')
  t.is(en.nameOf('laugh'), 'Laughing')
  t.is(pt.nameOf('hot-spring'), 'Águas termais')
  t.is(pt.nameOf('made-up'), 'made-up', 'an unknown id is its own name')
})

test('should name a Capy in Spanish and Arabic, and find it by those names (11.26)', (t) => {
  const es = data('es')
  const ar = data('ar')
  t.is(es.nameOf('laugh'), 'Riendo')
  t.is(ar.nameOf('laugh'), 'يضحك')
  t.is(es.nameOf('hot-spring'), 'Aguas termales')
  t.is(es.nameOf('made-up'), 'made-up')
  t.is(es.capyAsText(':capy-kiss:'), '[Beso]')
  for (const item of es.CAPY) {
    t.ok(item.nameEs.length > 0, 'a Spanish name: ' + item.id)
    t.ok(/\p{Script=Arabic}/u.test(item.nameAr), 'an Arabic name: ' + item.id)
  }
  t.ok(
    es.searchCapy('riendo').some((item) => item.id === 'laugh'),
    'riendo finds laugh'
  )
  t.ok(
    es.searchCapy('يضحك').some((item) => item.id === 'laugh'),
    'and so does the Arabic'
  )
})

test('should find a Capy by its English or Portuguese words', (t) => {
  const { searchCapy } = data('pt-BR')
  const ids = (query) => searchCapy(query).map((item) => item.id)
  t.ok(ids('laugh').includes('laugh'), 'laugh')
  t.ok(ids('risada').includes('laugh'), 'risada')
  t.ok(ids('beijo').includes('kiss'), 'beijo')
  t.ok(ids('safado').includes('smirk') && ids('safado').includes('hot'), 'safado')
  t.ok(ids('cafe').includes('coffee'), 'cafe finds café without the accent')
  t.ok(ids('hot spring').includes('hot-spring'), 'hot spring')
  t.ok(ids('mudo').includes('mute'), 'mudo')
  t.ok(ids('comida').includes('eat'), 'comida: the Portuguese words after the English ones count')
  t.ok(ids('foguete').includes('rocket'), 'foguete')
  t.ok(ids('lâmpada').includes('idea') && ids('lampada').includes('idea'), 'lâmpada, accent or not')
  t.alike(ids('~'), [], 'no stray separator in the words')
  t.alike(ids('no-such-capy'), [], 'nothing for a word none has')
})

test('should say a Capy name as words where it cannot be drawn', (t) => {
  const pt = data('pt-BR')
  const en = data('en')
  t.is(en.capyAsText('oi :capy-laugh: e :capy-hot-spring:'), 'oi [Laughing] e [Hot spring]')
  t.is(pt.capyAsText(':capy-kiss:'), '[Beijo]', 'in the app’s language')
  t.is(en.capyAsText('a :capy-made-up: one'), 'a :capy-made-up: one', 'an unknown one as typed')
  t.is(en.capyAsText('no tokens'), 'no tokens')
})

test('should read a message’s Capy names and tell when it is only them', (t) => {
  const { capyToken, capyTokens, onlyCapy } = data('pt-BR')
  t.is(capyToken('laugh'), ':capy-laugh:')
  t.alike(
    capyTokens('oi :capy-laugh: e :capy-hot-spring:'),
    [
      { id: 'laugh', token: ':capy-laugh:', at: 3 },
      { id: 'hot-spring', token: ':capy-hot-spring:', at: 18 }
    ],
    'in order, with where each one is'
  )
  t.alike(capyTokens('no tokens'), [], 'none in plain text')
  t.ok(onlyCapy(':capy-laugh:'), 'one alone')
  t.ok(onlyCapy('  :capy-laugh: :capy-love:  '), 'two and spaces')
  t.absent(onlyCapy(':capy-laugh: oi'), 'with a word')
  t.absent(onlyCapy(':capy-made-up:'), 'an unknown name')
  t.absent(onlyCapy('oi'), 'plain text')
  t.absent(onlyCapy(''), 'empty')
})
