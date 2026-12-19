import { t } from '../i18n.js'
import { icon } from './icons.js'

export function aiNoticeText() {
  return t('An AI wrote this and can make mistakes.')
}

export function aiNotice(className = '') {
  const note = document.createElement('p')
  note.className = className ? 'ai-notice ' + className : 'ai-notice'
  note.append(icon('sparkle'), document.createTextNode(aiNoticeText()))
  return note
}
