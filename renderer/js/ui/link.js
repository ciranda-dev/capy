// a span, not <a href>: Chromium starts no text selection on a link, and its text must select and copy
import { linkOf } from '../links.js'
import { toast } from './toast.js'
import { askToOpen } from './link-ask.js'
import { t } from '../i18n.js'

const MOVED = 4

export function linkElement(
  href,
  text,
  { className = 'msg-link', children = null, dir = 'ltr' } = {}
) {
  const link = document.createElement('span')
  link.className = className
  link.setAttribute('role', 'link')
  link.tabIndex = 0
  link.title = href
  link.dataset.link = href
  if (dir) link.dir = dir
  if (children) link.append(...children)
  else link.textContent = text
  let press = null
  link.addEventListener('pointerdown', (event) => {
    press = { x: event.clientX, y: event.clientY }
    link.removeAttribute('tabindex')
    const back = () => {
      link.tabIndex = 0
      window.removeEventListener('pointerup', back, true)
      window.removeEventListener('pointercancel', back, true)
    }
    window.addEventListener('pointerup', back, true)
    window.addEventListener('pointercancel', back, true)
  })
  link.addEventListener('click', (event) => {
    const pressed = press
    press = null
    if (event.button !== 0) return
    if (pressed && event.detail > 0) {
      const moved = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y)
      if (moved > MOVED) return
    }
    const selection = window.getSelection?.()
    if (selection && !selection.isCollapsed && selection.containsNode(link, true)) return
    event.stopPropagation()
    openLink(href)
  })
  link.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    openLink(href)
  })
  return link
}

export async function openLink(href) {
  const link = linkOf(href)
  if (!link) {
    toast(t('Capy opens only web links, http and https.'))
    return false
  }
  if (!window.bridge?.openLink) return false
  if (!(await askToOpen(link))) return false
  let opened = false
  try {
    opened = (await window.bridge.openLink(link)) === true
  } catch {}
  if (!opened) toast(t("Couldn't open the link in your browser."))
  return opened
}
