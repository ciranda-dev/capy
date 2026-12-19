import { h } from './dom.js'

export function wordInput({ label, value = '' }) {
  const input = h('input', {
    class: 'input__control',
    type: 'text',
    'aria-label': label,
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    value
  })
  const root = h('span', { class: 'input input--mono' }, input)
  return { root, input }
}
