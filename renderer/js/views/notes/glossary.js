import { t } from '../../i18n.js'
import { report } from '../../safe.js'
import { icon } from '../../ui/icons.js'
import { disclosure } from '../../ui/disclosure.js'
import { limitNote } from '../../ui/limit.js'
import { TEXT, COUNT } from '../../limits.js'
import { toast } from '../../ui/toast.js'
import { glossaryOf, setTerm } from '../../glossary.js'
import { el } from './state.js'

const opened = new Set()
const drafts = new Map()

export function glossaryCard(roomId, render) {
  const terms = glossaryOf(roomId)
  const summary = el('span', 'notes-glossary__title', t('Names and terms'))
  if (terms.length > 0) summary.append(el('span', 'notes-glossary__count', String(terms.length)))
  const body = [
    el(
      'p',
      'notes-glossary__help',
      t(
        'Captions and transcripts in this room spell them as written here. Everyone in the room shares this list.'
      )
    )
  ]
  if (terms.length > 0) {
    const list = el('ul', 'notes-glossary__list')
    for (const term of [...terms].sort((a, b) => a.localeCompare(b))) {
      const item = el('li', 'chip notes-glossary__term')
      const word = el('span', '', term)
      word.dir = 'auto'
      word.translate = false
      const remove = el('button', 'btn btn--icon btn--quiet notes-glossary__remove')
      remove.type = 'button'
      remove.setAttribute('aria-label', t('Remove {term}', { term }))
      remove.title = t('Remove')
      remove.append(icon('x'))
      remove.addEventListener('click', () => save(roomId, term, true, render))
      item.append(word, remove)
      list.append(item)
    }
    body.push(list)
  }
  const form = el('form', 'notes-glossary__add')
  const input = el('input', 'input notes-glossary__input')
  input.type = 'text'
  input.dir = 'auto'
  input.autocomplete = 'off'
  input.value = drafts.get(roomId) || ''
  input.placeholder = t('A name, a product, a word')
  input.setAttribute('aria-label', t('Add a name or a term'))
  const held = limitNote(el('span'))
  held.watch(input, TEXT.glossaryTerm, { hard: true })
  input.addEventListener('input', () => drafts.set(roomId, input.value))
  const add = el('button', 'btn', t('Add'))
  add.type = 'submit'
  const full = terms.length >= COUNT.glossaryTerms
  input.disabled = full
  add.disabled = full
  if (full) input.placeholder = t('The list of names and terms is full')
  form.append(input, add, held.note)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const term = input.value.trim()
    if (!term || add.disabled) return
    add.disabled = true
    await save(roomId, term, false, render)
    add.disabled = false
  })
  body.push(form)
  return disclosure({
    summary,
    body,
    open: opened.has(roomId),
    className: 'notes-glossary',
    onToggle: (open) => (open ? opened.add(roomId) : opened.delete(roomId))
  }).element
}

async function save(roomId, term, deleted, render) {
  try {
    await setTerm(roomId, term, deleted)
    if (!deleted) drafts.delete(roomId)
    render()
  } catch (err) {
    report(err)
    toast(t("Couldn't change the list: {error}", { error: err.message }))
  }
}
