// What a person selected in the messages, copied as the messages' own words. The page's own copy writes what it lays out: the names, the times, "Sent", the reactions, a code block's head row and a line break between every box, which pasted as blank lines and indentation. Here only the words of each bubble (.bubble__text) inside the selection are taken, each message on its own line, with a line break only where the message has one; a code block keeps every space and tab and loses its head row; a capy drawn in a line copies as its `:capy-…:` name. A selection with no message words in it copies as the page would. A secure room copies nothing: secure.js stops the copy before this sees it.

// What is never a message's words: a code block's head (its language, Copy) and foot, buttons,
// drawings, what only screen readers hear
const SKIP = '.code-block__head, .code-block__more, button, svg, .visually-hidden'

// The words of the messages a selection covers, or null when it covers none
export function selectedText(selection) {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  const top = range.commonAncestorContainer
  const root = top.nodeType === 1 ? top : top.parentElement
  if (!root) return null
  // a poll's card copies as its question, its options with their counts and where it stands
  const own = root.closest('.bubble__text, .poll-msg')
  const words = own
    ? [own]
    : [...root.querySelectorAll('.bubble__text, .poll-msg')].filter((element) =>
        range.intersectsNode(element)
      )
  if (words.length === 0) return null
  const texts = words.map((element) => textIn(element, range)).filter((text) => text !== '')
  return texts.length > 0 ? texts.join('\n') : null
}

// The selected part of one bubble's words, as its message has them (a poll's card, all of it)
function textIn(element, range) {
  if (element.classList.contains('poll-msg')) return element.dataset.copy || ''
  const state = { out: '', block: false }
  walk(element, range, state)
  return state.out
}

function walk(node, range, state) {
  for (const child of node.childNodes) {
    if (child.nodeType === 3) {
      if (!range.intersectsNode(child)) continue
      const from = child === range.startContainer ? range.startOffset : 0
      const to = child === range.endContainer ? range.endOffset : child.data.length
      add(state, child.data.slice(from, to))
      continue
    }
    if (child.nodeType !== 1 || child.matches(SKIP)) continue
    if (child.classList.contains('capy-inline')) {
      if (range.intersectsNode(child)) add(state, child.dataset.text || '')
      continue
    }
    if (child.classList.contains('code-block')) {
      // a block is its own lines: the line break next to it is drawn by the block, not the text
      const inner = { out: '', block: false }
      walk(child, range, inner)
      if (inner.out === '') continue
      if (state.out !== '' && !state.out.endsWith('\n')) state.out += '\n'
      state.out += inner.out
      state.block = true
      continue
    }
    walk(child, range, state)
  }
}

function add(state, text) {
  if (text === '') return
  if (state.block && !text.startsWith('\n')) state.out += '\n'
  state.block = false
  state.out += text
}

// A plain-text paste with blank lines at its ends (what a page's own copy writes around a
// message) keeps everything in between as it is: spaces, tabs and line breaks inside the text
// stay; only whole blank lines at the start and the end go. The text as it came when there are
// none
export function withoutBlankEnds(text) {
  if (typeof text !== 'string') return ''
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let start = 0
  let end = lines.length
  while (start < end && lines[start].trim() === '') start++
  while (end > start && lines[end - 1].trim() === '') end--
  return lines.slice(start, end).join('\n')
}
