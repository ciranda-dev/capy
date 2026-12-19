// The licenses Capy's notices allow, and how an SPDX expression is read against them

// Licenses an npm package may have (any branch of an OR, every part of an AND)
const ALLOWED = new Set([
  'Apache-2.0',
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'Unlicense',
  'CC0-1.0',
  'BlueOak-1.0.0',
  'Zlib',
  'Python-2.0'
])

// forbidden() lets a runtime library's GPL through under one of RUNTIME_EXCEPTIONS
// Why: Ciranda must be able to license Capy under other terms (Capy Enterprise), which only works
// while all AGPL code in it is Ciranda's own; the LGPL stays only in the libraries native.json
// names, each in its own replaceable addon library with its source in every release, never
// linked into Capy's own code (no font Capy ships is LGPL; its fonts are OFL-1.1, fixed.json)
const FORBIDDEN = /^(GPL|AGPL|SSPL|BUSL|UNLICENSED|SEE LICENSE)/i

const RUNTIME_EXCEPTIONS = new Set(['GCC-exception-3.1'])

// 'MIT OR (Apache-2.0 AND Zlib)', and Cargo's 'MIT/Apache-2.0', as a tree
function parse(expression) {
  const tokens = String(expression)
    .replace(/\//g, ' OR ')
    .replace(/([()])/g, ' $1 ')
    .split(/\s+/)
    .filter(Boolean)
  let at = 0
  function or() {
    const left = and()
    if (tokens[at] && tokens[at].toUpperCase() === 'OR') {
      at++
      return { or: [left, or()] }
    }
    return left
  }
  function and() {
    const left = one()
    if (tokens[at] && tokens[at].toUpperCase() === 'AND') {
      at++
      return { and: [left, and()] }
    }
    return left
  }
  function one() {
    if (tokens[at] === '(') {
      at++
      const inner = or()
      at++
      return inner
    }
    let id = tokens[at++] || ''
    if (tokens[at] && tokens[at].toUpperCase() === 'WITH') {
      id += ' WITH ' + tokens[at + 1]
      at += 2
    }
    return { id }
  }
  return or()
}

function idsOf(node) {
  if (node.id !== undefined) return node.id.split(' WITH ')
  return (node.or || node.and).flatMap(idsOf)
}

// a typo in platforms or arches would leave the library out of every build
function partProblem(part) {
  const known = { platforms: ['darwin', 'linux', 'win32'], arches: ['x64', 'arm64', 'ia32', 'arm'] }
  for (const [field, names] of Object.entries(known)) {
    const list = part[field]
    if (list === undefined) continue
    if (!Array.isArray(list) || !list.every((name) => names.includes(name))) {
      return `names ${part.lib} for ${field} ${JSON.stringify(list)}, not a list of ${names.join(', ')}`
    }
  }
  return null
}

function forbidden(node) {
  if (node.id === undefined) return (node.or || node.and).some(forbidden)
  const [id, exception] = node.id.split(' WITH ')
  if (/^GPL-/.test(id) && RUNTIME_EXCEPTIONS.has(exception)) return false
  return FORBIDDEN.test(id)
}

function allowed(node) {
  if (node.id !== undefined) return ALLOWED.has(node.id)
  if (node.or) return node.or.some(allowed)
  return node.and.every(allowed)
}

function elect(node) {
  if (node.id !== undefined) return node.id
  if (node.or) return elect(node.or.find(allowed) || node.or[0])
  return node.and.map(elect).join(' AND ')
}

function licenseOf(pkg) {
  const one = (entry) => (typeof entry === 'string' ? entry : entry?.type)
  if (pkg.license) return one(pkg.license) || ''
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map(one).filter(Boolean).join(' OR ')
  return ''
}

module.exports = { parse, idsOf, partProblem, forbidden, allowed, elect, licenseOf }
