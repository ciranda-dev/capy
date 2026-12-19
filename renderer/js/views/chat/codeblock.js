import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { copyButton } from '../../copy.js'
import { lineParts } from '../../code.js'
import { h } from './dom.js'

const LONG = 16
const opened = new Set()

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

export function lineNodes(text, map = (same) => same) {
  return lineParts(text).map((part) =>
    part.type === 'text' ? map(part.text) : h('span', { class: 'code' }, part.text)
  )
}
