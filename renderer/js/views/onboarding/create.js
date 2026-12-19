// New identity: the first screen. Into Capy first, in two short steps (this one, then a name and a look), and the 24
// words after it: Capy makes them when the name is in, keeps them sealed on this computer, and the sidebar asks to save
// them once there is a room to keep (views/chat/nudges.js). Settings → Recovery words shows them, behind its Touch ID,
// PIN or hold, and checks three.
import { h, card, stepper, actions, primaryButton, secondaryButton, bullets, fit } from './dom.js'
import { languagePicker } from './language.js'
import { t, say as sayIn } from '../../i18n.js'
import { hasLegal, openLegal } from '../../legal.js'

// The first screen. Its language draws it again in another, in place, so every text on it takes the room of its
// longest translation (fit()): the card, its buttons and Capy's bubble keep their size and place in every language
export function welcome(ctx) {
  return {
    say: ctx.state.removed
      ? fit(
          'Another of your devices removed this one, so I forgot your words here. Type them again to come back.'
        )
      : fit('Hi! I’m Capy. Two short steps and you’re in.'),
    // The card, and under it the language: the one choice that restarts the app
    element: h(
      'div',
      { class: 'ob-first' },
      card({
        // one dot per step of the two (the log has only the name)
        head: stepper(fit('Welcome · 2 short steps', null, { line: true }), {
          dots: ['now', '']
        }),
        title: fit('Meet privately, peer to peer.'),
        subtitle: fit(
          'Your messages, rooms and meetings are encrypted end to end and go straight between people whenever they can. No sign-up and no account on a server: Capy makes your identity on this computer.'
        ),
        body: [
          h('p', { class: 'ob-card__label' }, fit('What happens next', null, { line: true })),
          bullets([fit('Pick the name people see'), fit('Open your first room')]),
          hasLegal ? agreement() : null
        ].filter(Boolean),
        actions: actions({
          extras: [
            // how you sign in comes next (Link to my account, or Recovery)
            secondaryButton(fit('I already use Capy', null, { line: true }), () =>
              ctx.startSignIn()
            )
          ],
          primary: primaryButton(fit('Get started', null, { line: true }), () => ctx.startCreate())
        })
      }),
      languagePicker()
    )
  }
}

// By continuing you agree to the Terms of Use and the Privacy Policy, both links to the website
// (legal.js). The sentence takes the room of its longest translation too (fit(),
// each link one box, as its button is)
const AGREEMENT = 'By continuing you agree to the {terms} and the {privacy}.'
const LEGAL = { terms: 'Terms of Use', privacy: 'Privacy Policy' }

function agreement() {
  const text = t('By continuing you agree to the {terms} and the {privacy}.')
  const links = {
    terms: [t('Terms of Use'), 'terms'],
    privacy: [t('Privacy Policy'), 'privacy']
  }
  const parts = text.split(/\{(terms|privacy)\}/).map((part, i) => {
    if (i % 2 === 0) return part
    const [label, doc] = links[part]
    return h(
      'button',
      { type: 'button', class: 'ob-legal__link', onclick: () => openLegal(doc) },
      label
    )
  })
  // Another language's sentence, cut the same way: its text, and its links' labels
  const cut = (code) =>
    sayIn(code, AGREEMENT)
      .split(/\{(terms|privacy)\}/)
      .map((part, i) => (i % 2 === 0 ? [part, null] : [sayIn(code, LEGAL[part]), 'link']))
      .filter(([part]) => part)
  return h('p', { class: 'ob-legal' }, fit(AGREEMENT, null, { shown: parts, parts: cut }))
}
