// Selectors as the views write them: tag, #id, .class, [attr], [attr="value"] (also ^= and *=),
// :not(...) of one simple part, chained by spaces or '>' (treated as a descendant)
function parseChain(text) {
  return text
    .replace(/\s*>\s*/g, ' ')
    .split(/\s+(?![^[]*\])/)
    .filter(Boolean)
    .map(parseCompound)
}

function parseCompound(text) {
  const parts = { tag: null, id: null, classes: [], attrs: [], not: [] }
  const re =
    /(:not\(([^)]*)\))|(:[\w-]+(?:\([^)]*\))?)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([\^*$]?=)"?([^"\]]*)"?)?\]|([\w-]+|\*)/g
  for (const match of text.matchAll(re)) {
    if (match[1]) parts.not.push(parseCompound(match[2]))
    else if (match[3]) {
      continue
    } // :hover, :focus-visible…: not checked
    else if (match[4]) parts.id = match[4]
    else if (match[5]) parts.classes.push(match[5])
    else if (match[6]) parts.attrs.push({ name: match[6], op: match[7], value: match[8] })
    else if (match[9] && match[9] !== '*') parts.tag = match[9].toLowerCase()
  }
  return parts
}

function datasetKey(name) {
  return name.slice(5).replace(/-([a-z])/g, (all, c) => c.toUpperCase())
}

function attrOf(element, name) {
  if (name.startsWith('data-')) {
    const key = datasetKey(name)
    if (key in element.dataset) return String(element.dataset[key])
  }
  if (name === 'hidden') return element.hidden ? '' : null
  if (name === 'disabled') return element.disabled ? '' : element.getAttribute(name)
  return element.getAttribute(name)
}

function matchesCompound(element, parts) {
  if (parts.tag && element.localName !== parts.tag) return false
  if (parts.id && element.id !== parts.id) return false
  if (parts.classes.length) {
    const set = element.classList._set()
    if (!parts.classes.every((name) => set.has(name))) return false
  }
  for (const { name, op, value } of parts.attrs) {
    const actual = attrOf(element, name)
    if (actual === null || actual === undefined) return false
    if (!op) continue
    if (op === '=' && actual !== value) return false
    if (op === '^=' && !actual.startsWith(value)) return false
    if (op === '*=' && !actual.includes(value)) return false
    if (op === '$=' && !actual.endsWith(value)) return false
  }
  for (const not of parts.not) if (matchesCompound(element, not)) return false
  return true
}

function matchesChain(element, chain, scope = null) {
  if (chain.length === 0) return false
  if (!matchesCompound(element, chain[chain.length - 1])) return false
  let node = element.parentNode
  for (let i = chain.length - 2; i >= 0; i--) {
    while (node && node !== scope && !(node.nodeType === 1 && matchesCompound(node, chain[i]))) {
      node = node.parentNode
    }
    if (!node || node === scope) return false
    node = node.parentNode
  }
  return true
}

module.exports = { parseChain, matchesChain, datasetKey }
