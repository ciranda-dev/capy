import { t } from '../i18n.js'

export const wordsFileWarning = () =>
  t(
    'Anyone with these 24 words can take over your Capy account. Keep the file somewhere safe and never share it.'
  )

export function wordsFileText(words, platform = window.bridge?.platform) {
  const end = platform === 'win32' ? '\r\n' : '\n'
  const lines = [
    t('Capy recovery words'),
    wordsFileWarning(),
    '',
    ...words.map((word, i) => String(i + 1).padStart(2, '0') + '. ' + word)
  ]
  return lines.join(end) + end
}

export async function saveWordsFile(words) {
  const save = window.bridge?.saveTextFile
  if (!save || !Array.isArray(words) || words.length !== 24) return 'failed'
  try {
    const saved = await save({
      name: t('Capy recovery words') + '.txt',
      text: wordsFileText(words),
      title: t('Save as a text file'),
      message: wordsFileWarning()
    })
    return saved ? 'saved' : 'cancelled'
  } catch {
    return 'failed'
  }
}
