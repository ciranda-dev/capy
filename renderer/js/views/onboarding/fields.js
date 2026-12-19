// A box for one of the 24 words. It knows nothing of the word list and offers nothing: no
// suggestion of its own, and nothing for the system or the keyboard to complete, correct,
// capitalise, spell-check or learn (privacy first, 15.12). The words are checked by the worker,
// once, when Restore is pressed.
import { h } from './dom.js'

// root is the standard's box (16.7's .input, in mono), the input its only child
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
