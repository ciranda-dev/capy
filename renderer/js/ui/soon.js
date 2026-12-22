import { t, liveWords } from '../i18n.js'

export const SOON = liveWords(() => ({
  video: t('Coming after voice calls'),
  media: t('Coming with photos and files'),
  later: t('Coming soon')
}))

let open = null

export function showTip(anchor, text) {
  hideTip()
  const doc = anchor.ownerDocument
  const tip = doc.createElement('div')
  tip.className = 'tip'
  tip.setAttribute('role', 'tooltip')
  tip.textContent = text
  doc.body.append(tip)

  const box = anchor.getBoundingClientRect()
  const width = tip.offsetWidth
  const left = Math.min(
    Math.max(8, box.left + box.width / 2 - width / 2),
    doc.documentElement.clientWidth - width - 8
  )
  const above = box.top - tip.offsetHeight - 8
  tip.style.left = left + 'px'
  tip.style.top = (above > 8 ? above : box.bottom + 8) + 'px'

  const timer = setTimeout(hideTip, 2200)
  open = { tip, timer, anchor }
  anchor.addEventListener('mouseleave', hideTip, { once: true })
  anchor.addEventListener('blur', hideTip, { once: true })
}

export function hideTip() {
  if (!open) return
  clearTimeout(open.timer)
  open.tip.remove()
  open = null
}

export function markSoon(element, text = SOON.later) {
  element.dataset.soon = ''
  element.setAttribute('aria-description', text)
  element.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    showTip(element, text)
  })
  return element
}
