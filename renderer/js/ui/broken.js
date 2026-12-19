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
