// The one notice under every text an AI wrote, the same words on every screen (a model's minutes,
// chapters, answers, summaries, drafts, suggestions and translations), so none of it reads as
// what someone said or checked
import { t } from '../i18n.js'
import { icon } from './icons.js'

export function aiNoticeText() {
  return t('An AI wrote this and can make mistakes.')
}

// className: the place's own class beside .ai-notice, for its spacing
export function aiNotice(className = '') {
  const note = document.createElement('p')
  note.className = className ? 'ai-notice ' + className : 'ai-notice'
  note.append(icon('sparkle'), document.createTextNode(aiNoticeText()))
  return note
}
