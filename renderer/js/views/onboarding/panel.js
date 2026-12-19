import { h, svg, pill, fit } from './dom.js'
import { capyArt, CHECK } from './art.js'
import { t, liveWords } from '../../i18n.js'

const PILLS = liveWords(() => ({
  done: [t('Done|quest'), 'ok'],
  now: [t('Now'), 'now'],
  skipped: [t('Skipped'), 'warn']
}))

export function createPanel() {
  const count = h('span', { class: 'chip chip--accent ob__pill' })
  const say = h('p', { class: 'ob__say', 'aria-live': 'polite' })
  const capy = h('div', { class: 'ob-capy' }, svg(capyArt()))
  const list = h('ol', { class: 'ob-quests' })
  const heading = h('h2', { class: 'ob__log-title' })

  const element = h(
    'aside',
    { class: 'ob__panel' },
    h(
      'div',
      { class: 'ob__brand' },
      h('span', { class: 'ob__name' }, 'Capy', h('span', { class: 'beta' }, t('Beta'))),
      count
    ),
    h('div', { class: 'ob__companion' }, capy, say),
    h('div', { class: 'ob__log' }, heading, list)
  )

  let lastSaid = ''

  function update({ quests, states, text, now = false }) {
    const done = states.filter((state) => state === 'done').length
    heading.textContent = now ? t('Now') : t('Quests')
    count.hidden = now
    if (!now) {
      count.replaceChildren(
        fit('{done} of {total} done', { done, total: quests.length }, { line: true })
      )
    }
    list.replaceChildren(
      ...quests.map((quest, i) => {
        const state = states[i]
        const mark = state === 'done' ? svg(CHECK) : h('span', {}, String(i + 1))
        const [label, tone] = PILLS[state] || []
        return h(
          'li',
          { class: 'ob-quest ob-quest--' + state, 'aria-current': state === 'now' ? 'step' : null },
          h('span', { class: 'ob-quest__mark', 'aria-hidden': 'true' }, mark),
          h(
            'div',
            { class: 'ob-quest__copy' },
            h('strong', {}, fit(quest.title)),
            h('span', {}, fit(quest.detail))
          ),
          label ? pill(label, tone) : null
        )
      })
    )
    const said = typeof text === 'string' ? text : text?.textContent || ''
    if (said && said !== lastSaid) {
      lastSaid = said
      if (typeof text === 'string') say.textContent = text
      else say.replaceChildren(text)
      say.classList.remove('ob__say--new')
      void say.offsetWidth
      say.classList.add('ob__say--new')
    }
  }

  function react(mood) {
    capy.classList.remove('ob-capy--happy', 'ob-capy--oops')
    void capy.offsetWidth
    capy.classList.add(mood === 'happy' ? 'ob-capy--happy' : 'ob-capy--oops')
  }

  return { element, update, react }
}
