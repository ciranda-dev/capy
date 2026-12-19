export function maskOf(text) {
  return String(text ?? '').replace(/[^\s.]/g, '•')
}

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
