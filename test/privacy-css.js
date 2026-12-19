const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/css/privacy.css: the rules for an avatar that is a picture
const CSS = fs
  .readFileSync(path.join(__dirname, '..', 'renderer', 'css', 'privacy.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
const RULES = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
  selectors: selector.split(/,(?![^(]*\))/).map((one) => one.trim()),
  body
}))
const SHOWN = ':not(.is-revealed, .is-revealed *)'

test('privacy.css: a picture avatar is not drawn while the screen is on, until it is shown', (t) => {
  const photo = RULES.filter((rule) => rule.selectors.some((one) => one.includes('.avatar--photo')))
  t.ok(photo.length >= 3, 'rules for the avatars that are pictures')
  for (const rule of photo) {
    for (const one of rule.selectors) {
      t.ok(
        one.startsWith('.privacy-on ') && one.includes('.avatar--photo' + SHOWN),
        `only while the screen is on, and never once shown: ${one}`
      )
    }
    t.absent(/\bfilter\s*:/.test(rule.body), 'never a blur: a blurred picture can be sharpened')
    t.absent(
      /\bborder(-width)?\s*:/.test(rule.body),
      'no border: the dot and the box keep their place'
    )
  }
  const hidden = photo.find((rule) =>
    rule.selectors.includes('.privacy-on .avatar--photo' + SHOWN + ' > .avatar__photo')
  )
  t.ok(hidden && /visibility\s*:\s*hidden/.test(hidden.body), 'the picture is not in the paint')
  const glow = photo.find((rule) => rule.selectors.includes('.privacy-on .avatar--photo' + SHOWN))
  t.ok(glow, 'the avatar itself')
  t.ok(/var\(--privacy-glow-layers\)/.test(glow.body), 'the glow stands where the picture was')
  t.ok(/var\(--avatar-bg/.test(glow.body), 'inside the ring of the person’s look')
  t.ok(/color\s*:\s*transparent/.test(glow.body), 'with no letter showing under it')
  t.ok(/padding\s*:/.test(glow.body), 'the ring is padding, so nothing moves')
  const eye = photo.find((rule) => rule.selectors.some((one) => one.includes('.call__tile')))
  t.ok(eye && /url\("data:image\/svg\+xml/.test(eye.body), 'a call’s big face has the eye on it')
})

test('privacy.css: Settings → Profile’s fields blur until the pointer or the focus is on one', (t) => {
  const field = RULES.find((rule) =>
    rule.selectors.includes(
      '.privacy-on .profile-namecard .input:not(:hover):not(:focus-within) .input__control'
    )
  )
  t.ok(field, 'a rule for the Nickname and Status fields, lifted by :hover and :focus-within')
  t.ok(/color\s*:\s*transparent/.test(field.body), 'the words are not drawn')
  t.ok(/text-shadow\s*:/.test(field.body), 'their shape is')
  t.ok(/user-select\s*:\s*none/.test(field.body), 'and nothing of them is selected')
  // (the rule's list read whole: its :is() holds a comma of its own)
  const beside = RULES.find((rule) =>
    rule.selectors
      .join(', ')
      .replace(/\s+/g, ' ')
      .includes(
        '.profile-namecard .set-field:not(:hover):not(:focus-within) :is(.profile-name-tag, .input-hint:not(.is-invalid))'
      )
  )
  t.ok(
    beside && /color\s*:\s*transparent/.test(beside.body),
    'the #tag after it and the line naming you blur with the field'
  )
  const looks = RULES.filter((rule) =>
    rule.selectors.some((one) =>
      one
        .replace(/\s+/g, ' ')
        .startsWith('.privacy-on .profile-looks:not(:hover):not(:focus-within)')
    )
  )
  t.ok(
    looks.some((rule) => /visibility\s*:\s*hidden/.test(rule.body)),
    'your photo in the five looks is not drawn'
  )
  t.ok(
    looks.some((rule) => /var\(--privacy-glow-layers\)/.test(rule.body)),
    'a glow stands in it'
  )
})

// renderer/css/call-stage.css: the tile's name is its words and its icon side by side
const CALL_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'renderer', 'css', 'call-stage.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
const ruleOf = (css, selector) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, list]) =>
    list.split(',').some((one) => one.trim() === selector)
  )?.[2] || ''

test('call-stage.css: a tile’s words take the ellipsis, its icon keeps its size', (t) => {
  const name = ruleOf(CALL_CSS, '.call__name')
  t.ok(/display\s*:\s*inline-flex/.test(name), 'the words and the icon in a row')
  t.absent(/text-overflow/.test(name), 'the name doesn’t cut its icon off')
  const words = ruleOf(CALL_CSS, '.call__name-text')
  t.ok(/text-overflow\s*:\s*ellipsis/.test(words), 'the words do, with an ellipsis')
  t.ok(/min-width\s*:\s*0/.test(words), 'and shrink first')
  t.ok(/flex\s*:\s*none/.test(ruleOf(CALL_CSS, '.call__name .call__muted')), 'the icon never')
})
