const SKIP = '.code-block__head, .code-block__more, button, svg, .visually-hidden'

export function selectedText(selection) {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  const top = range.commonAncestorContainer
  const root = top.nodeType === 1 ? top : top.parentElement
  if (!root) return null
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

export function withoutBlankEnds(text) {
  if (typeof text !== 'string') return ''
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let start = 0
  let end = lines.length
  while (start < end && lines[start].trim() === '') start++
  while (end > start && lines[end - 1].trim() === '') end--
  return lines.slice(start, end).join('\n')
}
