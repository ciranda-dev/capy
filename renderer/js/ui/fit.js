// 10.8: the layout doesn't move. A box keeps its size in every state, so nothing below or
// beside it is pushed. These are the shapes of it, shared by every view:
//
// - a hidden value takes the size of the value it hides (dots as long as the value, so a
//   key that wraps onto two lines takes the same two lines hidden)
// - a label keeps the width of its longest variant (a button that says Show, then Hide,
//   then Show again is as wide as the longest of them)
// - a note keeps its line empty until it is needed
//
// The last one is a CSS class (.fit-line) and the one before it too (.fit): see base.css.

// Dots as long as the value: the hidden state takes the revealed size. The dots stand for
// every character but the spaces and the dots of an address, so the mask wraps exactly
// where the value wraps and the box around it keeps its size.
export function maskOf(text) {
  return String(text ?? '').replace(/[^\s.]/g, '•')
}

// A label that keeps the width of its longest variant: every variant sits in the same
// grid cell (see .fit in base.css), so the box is as wide as the longest of them and
// nothing beside it moves when the label changes.
//
// Returns { element, show(text) }: the element goes in the button, and show() picks the
// variant to show (a text that isn't one of them takes the last one's place). The shown
// label is the only text in the page: the others are drawn by the CSS from their label,
// so they take the room without being read or copied.
export function fitLabel(texts) {
  const variants = []
  const element = document.createElement('span')
  element.className = 'fit'
  for (const text of texts) {
    const variant = document.createElement('span')
    variant.className = 'fit__v'
    variant.dataset.label = text
    element.append(variant)
    variants.push(variant)
  }
  const show = (text) => {
    let on = variants.find((variant) => variant.dataset.label === text)
    if (!on) {
      on = variants[variants.length - 1]
      on.dataset.label = text
    }
    for (const variant of variants) {
      const shown = variant === on
      variant.classList.toggle('is-off', !shown)
      variant.textContent = shown ? text : ''
    }
  }
  if (variants.length) show(texts[0])
  return { element, show }
}
