// A link in a message: a click (or Enter on it) opens it in the computer's default
// browser through the main process (bridge.openLink, electron/links.js checks it again), and the
// window itself never goes there (electron/guard.js still stops any navigation). The full address
// is its tooltip, so people see where it goes before they click. It is a span with the link role,
// not an <a href>: Chromium starts no text selection on an <a href> (nor on anything focusable,
// so the span isn't while it is pressed), and a link's text must select and copy as the rest of
// the message does; a drag that selects text over it opens nothing. Right-click offers Copy link
// (js/contextmenu.js reads data-link). A secure room never gets one: its links stay text
// (mentions.js and messages.js ask for none there). A click asks first (ui/link-ask.js).
import { linkOf } from '../links.js'
import { toast } from './toast.js'
import { askToOpen } from './link-ask.js'
import { t } from '../i18n.js'

const MOVED = 4 // px the pointer may move between press and release for a click to be one

// A link for `href` (from links.linksIn) showing `text`, or `children` in its place; `className`
// for its look. Left to right whatever the text around it, unless `dir` says otherwise (null: the
// page's, for a card around texts of their own)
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
    // Chromium starts no text selection on a focusable element: for the press, the link isn't
    // one (Tab still reaches it), and it is again once the button is up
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
      if (moved > MOVED) return // a drag
    }
    const selection = window.getSelection?.()
    if (selection && !selection.isCollapsed && selection.containsNode(link, true)) return // selecting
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

// Opens a link in the default browser once the person says so (ui/link-ask.js);
// says so when it couldn't, or when it isn't a web address (only http and https ever open)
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
