// What is vendored into the window or included with it, checked against fixed.json's `included`
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { parse, allowed } = require('./notices-licenses')
const {
  isBinary,
  licenseFiles,
  copyrightLines,
  repositoryOf,
  unique,
  readJSON,
  readText,
  readdirEntries
} = require('./notices-files')

const MODEL_FILE = /\.(wasm|tflite|onnx|gguf|pt|pth|safetensors|mlmodel|mlpackage)$/i

function included(root, list, { app, hosts, sections, problems, addText, standard }) {
  const vendored = new Set()
  const files = new Set()
  for (const entry of list) {
    if (entry.vendored) vendored.add(entry.vendored)
    if (entry.file) files.add(entry.file)
    const at = path.join(root, entry.vendored || entry.file)
    if (!fs.existsSync(at)) continue
    if (entry.npm) {
      copyOf(root, entry, { app, hosts, sections, problems, addText })
      continue
    }
    if (entry.file) {
      const sum = crypto.createHash('sha256').update(fs.readFileSync(at)).digest('hex')
      if (sum !== entry.sha256) problems.push(`${entry.file} is not the file fixed.json records`)
    }
    const ids = []
    for (const local of [entry.local, entry.notice].filter(Boolean)) {
      const text = readText(path.join(root, local))
      if (text) {
        ids.push(addText(text, entry.name + (local === entry.notice ? ' NOTICE' : ' license')))
      } else problems.push(`no ${local}`)
    }
    if (!entry.local) {
      const text = standard(entry.license, entry.copyright)
      if (text) ids.push(text)
    }
    if (!allowed(parse(entry.license))) problems.push(`${entry.name}: license ${entry.license}`)
    sections.included.push(fixedItem(entry, ids))
  }
  const renderer = path.join(root, 'renderer')
  for (const entry of readdirEntries(path.join(renderer, 'vendor'))) {
    const rel = 'renderer/vendor/' + entry.name
    if (entry.isDirectory() && !vendored.has(rel)) {
      problems.push(`${rel} is vendored but fixed.json's included doesn't name it`)
    }
  }
  const stack = [renderer]
  while (stack.length) {
    const at = stack.pop()
    for (const entry of readdirEntries(at)) {
      const file = path.join(at, entry.name)
      if (entry.isDirectory()) stack.push(file)
      else if (entry.isFile() && (MODEL_FILE.test(entry.name) || isBinary(file))) {
        const rel = path.relative(root, file).split(path.sep).join('/')
        if (!files.has(rel)) {
          problems.push(`${rel}: a model or compiled file fixed.json's included doesn't name`)
        }
      }
    }
  }
}

// its manifest.json's version must be package.json's, and its files exactly the ones the manifest records
function copyOf(root, entry, { app, hosts, sections, problems, addText }) {
  const dir = path.join(root, entry.vendored)
  const manifest = readJSON(path.join(dir, 'manifest.json'))
  if (manifest?.name !== entry.npm || !manifest.files) {
    problems.push(`${entry.vendored} has no manifest.json of ${entry.npm}`)
    return
  }
  const version = app.dependencies?.[entry.npm]
  if (manifest.version !== version) {
    problems.push(
      `${entry.vendored} is ${entry.npm} ${manifest.version} and package.json depends on ${version || 'none'}: vendor it again (scripts/vendor-backdrop.js)`
    )
  }
  const listed = Object.keys(manifest.files)
  for (const name of listed) {
    const file = path.join(dir, name)
    const sum = fs.existsSync(file)
      ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
      : null
    if (sum !== manifest.files[name]) {
      problems.push(`${entry.vendored}/${name} is not the file its manifest.json records`)
    }
  }
  const stack = [dir]
  while (stack.length) {
    const at = stack.pop()
    for (const one of readdirEntries(at)) {
      const file = path.join(at, one.name)
      const rel = path.relative(dir, file).split(path.sep).join('/')
      if (one.isDirectory()) stack.push(file)
      else if (rel !== 'manifest.json' && !listed.includes(rel)) {
        problems.push(`${entry.vendored}/${rel} is not in its manifest.json`)
      }
    }
  }
  if (!manifest.license || !allowed(parse(manifest.license))) {
    problems.push(`${entry.npm}@${manifest.version} is under ${manifest.license || 'no license'}`)
  }
  const texts = licenseFiles(dir)
  if (!texts.some((file) => !/^notice/i.test(file.name))) {
    problems.push(`no ${entry.vendored}/LICENSE`)
  }
  const lines = texts.flatMap((file) => copyrightLines(file.text))
  sections.npm.push({
    id: 'npm:' + entry.npm + '@' + manifest.version,
    name: entry.npm,
    version: manifest.version,
    license: manifest.license || 'UNKNOWN',
    copyright: unique(lines.length ? lines : [entry.copyright].filter(Boolean)).slice(0, 6),
    url: repositoryOf(manifest, hosts) || entry.url || '',
    note: entry.note || '',
    texts: unique(texts.map(({ name, text }) => addText(text, entry.npm + ' ' + name)))
  })
}

function withHolder(text, holder) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const head = lines.slice(0, 8).filter((line) => !/^\s*copyright\b/i.test(line))
  const line = /^copyright\b/i.test(holder) ? holder : 'Copyright (c) ' + holder
  const titled = head[0] && head[0].trim() && head[0].length < 60
  const top = titled ? [head[0], '', line, ...head.slice(1)] : [line, '', ...head]
  return [...top, ...lines.slice(8)].join('\n').replace(/\n{3,}/g, '\n\n')
}

function fixedItem(entry, ids, version = '') {
  return {
    id: 'fixed:' + entry.id,
    name: entry.name,
    version: version || entry.version || '',
    license: entry.license === 'NONE' ? 'No license declared' : entry.license,
    copyright: entry.copyright ? [entry.copyright] : [],
    url: entry.url || '',
    note: entry.note || '',
    texts: unique(ids)
  }
}

module.exports = { included, withHolder, fixedItem }
