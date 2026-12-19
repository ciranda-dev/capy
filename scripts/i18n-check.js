// Checks the translations: every literal t('…') in renderer/ and electron/ has an entry in
// renderer/js/i18n/pt-BR.js, and every entry keeps its {placeholders}; the other languages
// (es.js, ar.js, 11.26) must have every key pt-BR.js has, with the same placeholders (an entry
// with a {count} may be six plural forms, Arabic's, in the order of Intl.PluralRules).
// Run it after wrapping new strings: node scripts/i18n-check.js (exits 1 on a missing key or a
// placeholder slip). Keys passed through a variable (worker errors, colour ids) can't be seen
// in the code, so they are checked between the languages only.
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const FOLDER = path.join(ROOT, 'renderer', 'js', 'i18n')
const DICTIONARY = path.join(FOLDER, 'pt-BR.js')
const OTHERS = ['es', 'ar']

const load = (file) => {
  const source = fs.readFileSync(file, 'utf8').replace('export default', 'return')
  return new Function(source)() // eslint-disable-line no-new-func
}
const words = load(DICTIONARY)

const files = []
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name)
    if (fs.statSync(file).isDirectory()) walk(file)
    else if (name.endsWith('.js') && path.dirname(file) !== FOLDER) files.push(file)
  }
}
walk(path.join(ROOT, 'renderer'))
walk(path.join(ROOT, 'electron'))

// t('…'), t("…") and t(`…`) without ${}, the way the code writes them
const CALL = /\bt\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g
// t(cond ? '…' : '…'): both texts a ternary picks between
const PICK = /\bt\(\s*(?!['"`])[^()?]*?\?\s*'((?:[^'\\\n]|\\.)*)'\s*:\s*'((?:[^'\\\n]|\\.)*)'/g
const unescape = (text) => text.replace(/\\(.)/g, (all, char) => (char === 'n' ? '\n' : char))
const holes = (text) =>
  [...text.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(',')

let problems = 0
const used = new Set()
for (const file of files) {
  const code = fs.readFileSync(file, 'utf8')
  const found = []
  for (const match of code.matchAll(CALL)) {
    found.push([match.index, match[1] ?? match[2] ?? match[3]])
  }
  for (const match of code.matchAll(PICK)) {
    found.push([match.index, match[1]], [match.index, match[2]])
  }
  for (const [at, text] of found) {
    const line = code.slice(code.lastIndexOf('\n', at) + 1, at)
    if (line.includes('//')) continue // an example in a comment
    const key = unescape(text)
    used.add(key)
    if (!(key in words)) {
      problems++
      console.log('missing  ', path.relative(ROOT, file), JSON.stringify(key))
    }
  }
}
for (const [key, value] of Object.entries(words)) {
  if (holes(key.split('|')[0]) !== holes(value)) {
    problems++
    console.log('placeholders differ', JSON.stringify(key), JSON.stringify(value))
  }
}
const entries = Object.keys(words).length
console.log(`${used.size} keys used in the code, ${entries} in pt-BR.js, ${problems} problems`)

// The emoji names (name|emoji) are the picker's old keys: the picker reads its own data now
const live = Object.keys(words).filter((key) => !key.endsWith('|emoji'))
const FORMS = 6
for (const code of OTHERS) {
  const file = path.join(FOLDER, code + '.js')
  let other = null
  try {
    other = load(file)
  } catch (err) {
    problems++
    console.log(code + '.js', 'can not be read:', err.message)
    continue
  }
  let bad = 0
  for (const key of live) {
    if (!(key in other)) {
      bad++
      console.log('missing in ' + code + '.js', JSON.stringify(key))
      continue
    }
    const value = other[key]
    const forms = Array.isArray(value) ? value : [value]
    if (Array.isArray(value) && (value.length !== FORMS || !key.includes('{count}'))) {
      bad++
      console.log(
        code + '.js: plural forms need six entries and a {count} key',
        JSON.stringify(key)
      )
    }
    forms.forEach((form, at) => {
      const optional = Array.isArray(value) && at < 3 // zero, one and two may drop {count}
      if (typeof form !== 'string' || !form.trim()) {
        bad++
        console.log(code + '.js: empty entry', JSON.stringify(key))
      } else if (holes(key.split('|')[0]) !== holes(form) && !(optional && holes(form) === '')) {
        bad++
        console.log(code + '.js: placeholders differ', JSON.stringify(key), JSON.stringify(form))
      }
    })
  }
  for (const key of Object.keys(other)) {
    if (!(key in words)) {
      bad++
      console.log(code + '.js: not in pt-BR.js', JSON.stringify(key))
    }
  }
  problems += bad
  console.log(`${Object.keys(other).length} entries in ${code}.js, ${bad} problems`)
}
console.log(`${problems} problems in all`)
process.exitCode = problems ? 1 : 0
