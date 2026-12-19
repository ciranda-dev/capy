const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { FakeElement, FakeText } = require('./helpers/fake-dom')

// 16y: a copy of messages gives their words, not the page's layout (renderer/js/views/chat/
// copytext.js, an ES module with no imports, read and evaluated here as test/follow-plan.js
// does). A message's bubble is drawn as the room draws it: the name and time around it, the
// words in .bubble__text, a code block with its head row
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'chat', 'copytext.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const copy = new Function(SOURCE + '\nreturn { selectedText, withoutBlankEnds }')()

function el(tag, className, ...children) {
  const element = new FakeElement(tag)
  if (className) element.className = className
  for (const child of children) {
    element.append(typeof child === 'string' ? new FakeText(child) : child)
  }
  return element
}

// The text nodes under a node, in document order
function texts(node, out = []) {
  for (const child of node.childNodes) {
    if (child.nodeType === 3) out.push(child)
    else texts(child, out)
  }
  return out
}

function contains(node, other) {
  for (let at = other; at; at = at.parentNode) if (at === node) return true
  return false
}

function commonAncestor(a, b) {
  for (let at = a; at; at = at.parentNode) if (contains(at, b)) return at
  return null
}

// A selection from (startNode, startOffset) to (endNode, endOffset), both text nodes, under root
function selection(root, startNode, startOffset, endNode, endOffset) {
  const all = texts(root)
  const from = all.indexOf(startNode)
  const to = all.indexOf(endNode)
  const inside = (node) => {
    const index = all.indexOf(node)
    return index >= from && index <= to
  }
  const range = {
    startContainer: startNode,
    startOffset,
    endContainer: endNode,
    endOffset,
    commonAncestorContainer: commonAncestor(startNode, endNode),
    intersectsNode: (node) =>
      node.nodeType === 3 ? inside(node) : texts(node).some((text) => inside(text))
  }
  return { rangeCount: 1, isCollapsed: false, getRangeAt: () => range }
}

// Two messages as the room lays them out: a group with a name, bubbles, and a meta row
function room() {
  const first = el('span', 'bubble__text', 'what it the good ?')
  const code = el('code', '', 'if (x) {\n\treturn  1\n}')
  const block = el(
    'span',
    'code-block',
    el('span', 'code-block__head', el('span', 'code-block__lang', 'js'), el('button', '', 'Copy')),
    el('pre', 'code-block__pre', code)
  )
  const capy = el('span', 'capy-inline')
  capy.dataset.text = ':capy-wave:'
  capy.append(el('svg', '', '\n    \n'))
  const second = el('span', 'bubble__text', 'Look ', capy, ' this:', block, 'then call me')
  const list = el(
    'ol',
    'messages',
    el(
      'li',
      'group',
      el('span', 'group__name', 'Ana'),
      el('div', 'bubble', first, el('span', 'bubble__time', '10:42')),
      el('div', 'bubble', second),
      el('span', 'group__meta', '10:43 · Sent')
    )
  )
  return { list, first, second, code }
}

test('should copy one message as its words, without the layout around it', (t) => {
  const { list, first } = room()
  const name = texts(list)[0] // "Ana"
  const time = texts(list).find((node) => node.data === '10:42')
  t.is(
    copy.selectedText(selection(list, name, 0, time, 5)),
    'what it the good ?',
    'no name, no time, no blank lines'
  )
  const words = first.childNodes[0]
  t.is(
    copy.selectedText(selection(list, words, 5, words, 11)),
    'it the',
    'a part of it, as selected'
  )
})

test('should copy several messages one per line, a code block as typed', (t) => {
  const { list, code } = room()
  const all = texts(list)
  const start = all.find((node) => node.data === 'what it the good ?')
  const end = all.find((node) => node.data === '10:43 · Sent')
  t.is(
    copy.selectedText(selection(list, start, 0, end, 5)),
    'what it the good ?\nLook :capy-wave: this:\nif (x) {\n\treturn  1\n}\nthen call me',
    'its spaces and tabs kept, its head row out, its own lines, a capy as its name'
  )
  const inside = code.childNodes[0]
  t.is(copy.selectedText(selection(list, inside, 0, inside, 8)), 'if (x) {', 'within a block')
})

test('should leave a copy with no message words in it to the page', (t) => {
  const { list } = room()
  const all = texts(list)
  const name = all[0]
  t.is(copy.selectedText(selection(list, name, 0, name, 3)), null, 'a name alone')
  t.is(copy.selectedText(null), null)
  t.is(copy.selectedText({ rangeCount: 0 }), null)
  t.is(copy.selectedText({ rangeCount: 1, isCollapsed: true }), null)
  const head = all.find((node) => node.data === 'js')
  t.is(copy.selectedText(selection(list, head, 0, head, 2)), null, 'a block’s head row alone')
})

test('should paste without blank lines at the ends, and nothing else changed', (t) => {
  t.is(copy.withoutBlankEnds('\n\n  \nwhat it the good ?\n\t\n'), 'what it the good ?')
  t.is(copy.withoutBlankEnds('  indented\n\n  kept\n'), '  indented\n\n  kept', 'inside: as it is')
  t.is(copy.withoutBlankEnds('a\r\nb'), 'a\nb')
  t.is(copy.withoutBlankEnds('plain'), 'plain')
  t.is(copy.withoutBlankEnds('\n \n'), '')
  t.is(copy.withoutBlankEnds(5), '')
})
