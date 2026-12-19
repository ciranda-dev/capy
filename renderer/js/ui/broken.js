// What stands in for one item of a list that couldn't be drawn (a peer's record of a shape this
// app doesn't expect): a muted line saying so, in that item's place, while the rest of the list
// draws as usual. It uses no peer data, so it can't fail the same way.
import { t } from '../i18n.js'
import { icon } from './icons.js'

export function brokenItem(tag = 'li', className = '') {
  const element = document.createElement(tag)
  element.className = ('broken-item ' + className).trim()
  element.setAttribute('role', 'note')
  try {
    element.append(icon('alert'))
  } catch {}
  element.append(document.createTextNode(t("This part couldn't be shown.")))
  return element
}
