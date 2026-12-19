import * as bus from '../../bus.js'
import {
  h,
  card,
  actions,
  primaryButton,
  secondaryButton,
  quietButton,
  hintLine,
  hintTone
} from './dom.js'
import { LOOKS, initialOf } from '../../ui/avatar.js'
import { fitLabel } from '../../ui/fit.js'
import { t, phrase, liveWords } from '../../i18n.js'
import { TEXT, lengthOf, measure } from '../../limits.js'
import { limitField } from '../../ui/limit.js'

const MIN = TEXT.nickname.min
const MAX = TEXT.nickname.max

function localProblem(name) {
  const length = lengthOf(name.trim(), TEXT.nickname.count)
  if (length === 0) return 'empty'
  if (length < MIN) return 'short'
  if (measure(name.trim(), TEXT.nickname).over > 0) return 'long'
  return null
}

const PROBLEMS = liveWords(() => ({
  short: t('At least {count} characters.', { count: MIN }),
  long: t('{count} characters at most.', { count: MAX })
}))

export function nameStep(
  ctx,
  { head, tag, subtitle, submitLabel, busyLabel, onBack, onSubmit, onSkip }
) {
  const { state } = ctx
  const input = h('input', {
    id: 'ob-nick',
    class: 'input__control',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    value: state.name
  })
  const suffix = h(
    'span',
    {
      class: 'input__suffix ob-nick__tag' + (tag ? '' : ' is-pending'),
      title: tag ? t('From your key') : t('Comes from your key, made when you finish')
    },
    '#' + (tag || '····')
  )
  const field = h('div', { class: 'input input--lg' }, input, suffix)
  const hint = hintLine({ id: 'ob-nick-hint', 'aria-live': 'polite' })
  const error = hintLine({ class: 'is-invalid', role: 'alert' })
  input.setAttribute('aria-describedby', 'ob-nick-hint')
  const line = h('span')
  const held = limitField(input, TEXT.nickname, line)

  const looks = LOOKS.map((look, i) =>
    h('button', {
      class: 'ob-look',
      type: 'button',
      'aria-label': t(look),
      style: `--look: var(--look-${i})`,
      onclick: () => {
        state.look = i
        paint()
      }
    })
  )
  const submitText = fitLabel([submitLabel(), busyLabel()])
  const submit = primaryButton(submitText.element, () => send())

  let verdict = null
  let busy = false
  let timer = null

  function problem() {
    const local = localProblem(state.name)
    if (local) return local
    if (verdict && verdict.name === state.name.trim() && PROBLEMS[verdict.reason]) {
      return verdict.reason
    }
    return null
  }

  function paint() {
    const initial = state.name.trim() ? initialOf(state.name) : ''
    looks.forEach((look, i) => {
      look.textContent = initial
      look.classList.toggle('is-on', state.look === i)
      look.setAttribute('aria-pressed', String(state.look === i))
    })
    const issue = problem()
    const shown = issue && issue !== 'empty' && issue !== 'long' ? PROBLEMS[issue] : null
    const shownName = state.name.trim() || 'capy'
    field.classList.toggle('is-invalid', Boolean(shown) || !held.ok())
    hintTone(hint, shown ? 'error' : '')
    hint.textContent =
      shown ||
      phrase(
        () =>
          (tag ? t('Others see {name}#{tag}.', { name: shownName, tag }) + ' ' : '') +
          t('The 4 characters after # come from your key, so two people can both be {name}.', {
            name: shownName
          })
      )
    submit.disabled = busy || Boolean(issue) || !held.ok()
    submitText.show(busy ? busyLabel() : submitLabel())
  }

  input.addEventListener('input', () => {
    state.name = input.value
    error.textContent = ''
    paint()
    clearTimeout(timer)
    if (!localProblem(state.name)) {
      timer = setTimeout(() => bus.send('check-name', { name: state.name.trim() }), 250)
    }
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !submit.disabled) send()
  })
  const offCheck = bus.on('name-check', (message) => {
    verdict = message
    paint()
  })

  async function send(skipped = false) {
    if (busy || (!skipped && (problem() || !held.ok()))) return
    busy = true
    error.textContent = ''
    paint()
    const name = skipped ? 'capy' : state.name.trim()
    const result = await (skipped ? onSkip : onSubmit)({ name, look: state.look })
    busy = false
    if (result && result.error) {
      error.textContent = result.error
      paint()
    }
  }

  paint()
  if (!localProblem(state.name)) bus.send('check-name', { name: state.name.trim() })
  return {
    focus: input,
    cleanup: () => {
      offCheck()
      clearTimeout(timer)
    },
    element: card({
      head,
      title: t('Pick a name and a look'),
      subtitle,
      body: [
        h('p', { class: 'ob-card__label' }, t('Look')),
        h('div', { class: 'ob-looks', role: 'group', 'aria-label': t('Look') }, looks),
        h(
          'div',
          { class: 'ob-field' },
          h('label', { class: 'ob-card__label', for: 'ob-nick' }, t('Nickname')),
          field,
          line,
          hint
        ),
        error
      ],
      actions: actions({
        aside: onSkip ? [quietButton(t('Skip'), () => send(true))] : [],
        back: onBack ? secondaryButton(t('Back'), onBack) : null,
        primary: submit
      })
    })
  }
}
