// Code in a message, as js/code.js reads its text. Inline code is a <code class="code"> in the message's own line: JetBrains Mono at 0.92em on a chip a little darker than the bubble. A block is an island in its bubble: left to right and left-aligned in any window, every space and tab kept, no wrapping (a long line scrolls sideways inside it). Its head row is the fence line the person typed: the language as typed after it (or nothing) and, at its end, Copy, which copies exactly its code and is always there, except in a secure room, which copies nothing. A block of more than 16 lines shows its first 12 and a foot, "Show all · 48 lines", open on this device for the rest of the session once opened. Where nothing is drawn but one line (a quote, the pinned bar, the room list), code is a chip of its own and a block gives its first line. Text always goes in as text.
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { copyButton } from '../../copy.js'
import { lineParts } from '../../code.js'
import { h } from './dom.js'

const LONG = 16 // more lines than this, and a block shows SHOWN of them until it's opened
const opened = new Set() // the long blocks opened on this device, by message and place

// An inline <code> or a block for one part of codeParts. `copy` gives a block its Copy; `key`
// names it for its open state (a message's id and the block's place in it)
export function codeElement(part, { copy = false, key = '' } = {}) {
  if (part.type !== 'block') return h('code', { class: 'code' }, part.text)
  const said = h('span', { class: 'visually-hidden', 'aria-live': 'polite' })
  const head = h(
    'span',
    { class: 'code-block__head' },
    h('span', { class: 'code-block__lang' }, part.lang),
    copy
      ? copyButton(() => part.text, {
          label: t('Copy code'),
          className: 'code-block__copy',
          done: (state) => {
            said.textContent =
              state === 'copied' ? t('Copied') : state === 'failed' ? t("Couldn't copy") : ''
          }
        })
      : null,
    copy ? said : null
  )
  const block = h(
    'span',
    {
      class: 'code-block',
      dir: 'ltr',
      role: 'group',
      'aria-label': part.lang ? t('Code block, {lang}', { lang: part.lang }) : t('Code block')
    },
    head,
    h('pre', { class: 'code-block__pre' }, h('code', {}, part.text))
  )
  const lines = part.text.split('\n').length
  if (lines > LONG) block.append(footOf(block, lines, key))
  return block
}

// "Show all · 48 lines" under a long block, "Show less" once it's open
function footOf(block, lines, key) {
  const more = h('button', { type: 'button', class: 'btn btn--sm btn--quiet code-block__more' })
  const draw = () => {
    const open = opened.has(key)
    block.classList.toggle('is-open', open)
    more.setAttribute('aria-expanded', String(open))
    more.replaceChildren(
      ...(open
        ? [icon('chevronUp'), t('Show less')]
        : [
            icon('chevronDown'),
            t('Show all'),
            h('span', { class: 'code-block__lines' }, t('· {count} lines', { count: lines }))
          ])
    )
  }
  block.classList.add('code-block--long')
  more.addEventListener('click', (event) => {
    event.stopPropagation()
    if (opened.has(key)) opened.delete(key)
    else opened.add(key)
    draw()
  })
  draw()
  return h('span', { class: 'code-block__foot' }, more)
}

// A text on one line (a quote, the pinned bar, the Replying-to bar, the room list): its code as a
// chip without backticks, a block as its first line; the rest through `map` (Capy's names)
export function lineNodes(text, map = (same) => same) {
  return lineParts(text).map((part) =>
    part.type === 'text' ? map(part.text) : h('span', { class: 'code' }, part.text)
  )
}
