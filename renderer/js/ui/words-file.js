// "Save as a text file": the 24 recovery words as a file people keep, from Settings → Recovery
// words (the first run only shows them). A title, the warning, then the words numbered 01–24, one
// per line. It goes where the person picks in the system's save dialog (bridge.saveTextFile,
// electron/shell.js): nothing is written before that, and nothing leaves the device.
import { t } from '../i18n.js'

// (a function: the language of the moment it is said in)
export const wordsFileWarning = () =>
  t(
    'Anyone with these 24 words can take over your Capy account. Keep the file somewhere safe and never share it.'
  )

// The file's text: Windows gets its own line ends, so Notepad shows the lines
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

// Resolves 'saved', 'cancelled' (the dialog was closed) or 'failed'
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
