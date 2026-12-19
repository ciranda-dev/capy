// Words for files: what a message says in the room list, and each file's kind and badge.
import { t } from '../../i18n.js'
import { capyAsText } from '../../data/capy.js'
import { plainText } from '../../code.js'
import { h } from './dom.js'

export const PHOTO = /^image\/(png|jpeg|gif|webp|avif|bmp)$/
export const VIDEO = /^video\//
export const AUDIO = /^audio\//
export const GIF = 'image/gif'

// What a message says in the room list and notifications: its caption, or for files
// "📷 Photo", "🎬 Video", "📎 report.pdf", "📷 3 photos", "📎 4 files", "🎞️ GIF"
export function textOf(message) {
  if (message.deleted) return t('Message deleted')
  if (message.left) return t('left the room') // after the name of who left
  if (message.renamed !== undefined) {
    return t('renamed the room to {room}', { room: message.renamed })
  }
  if (message.pictured === 'removed') return t('removed the room’s picture')
  if (message.pictured !== undefined) return t('changed the room’s picture')
  if (message.asking === 'on') return t('turned on Ask to join for calls')
  if (message.asking !== undefined) return t('turned off Ask to join for calls')
  if (message.recordingRule !== undefined) return t('changed who can record calls')
  if (message.locked) return t('New message') // its key hasn't come yet
  if (message.sticker) return 'Sticker · ' + message.text
  if (typeof message.poll?.question === 'string') {
    return t('Poll · {question}', { question: message.poll.question })
  }
  const text = plainText(message.text || '', capyAsText) // code as what it says
  const files = message.files
  if (!files?.length) return text
  const gifs = files.filter((file) => file.type === GIF).length
  if (gifs === files.length) {
    const what = gifs === 1 ? '🎞️ GIF' : `🎞️ ${gifs} GIFs`
    return text ? what + ' · ' + text : what
  }
  const photos = files.filter((file) => PHOTO.test(file.type)).length
  const videos = files.filter((file) => VIDEO.test(file.type)).length
  const what =
    photos === files.length
      ? photos === 1
        ? t('📷 Photo')
        : t('📷 {count} photos', { count: photos })
      : videos === files.length
        ? videos === 1
          ? t('🎬 Video')
          : t('🎬 {count} videos', { count: videos })
        : files.length === 1
          ? (AUDIO.test(files[0].type) ? '🎵 ' : '📎 ') + files[0].name
          : t('📎 {count} files', { count: files.length })
  return text ? what + ' · ' + text : what
}

export function gridCount(count) {
  return String(Math.min(count, 4))
}

export function moreBadge(count) {
  return h('span', { class: 'files-cell__more' }, '+' + count)
}

export function kindOf(file) {
  const ext = file.name.includes('.') ? file.name.split('.').pop().toUpperCase() : ''
  if (ext && ext.length <= 5) return ext
  return (file.type.split('/')[1] || t('file')).toUpperCase().slice(0, 8)
}

const KINDS = [
  [/^(zip|rar|7z|tar|gz|tgz|bz2|xz)$/, 'zip'],
  [/^pdf$/, 'pdf'],
  [/^(docx?|pages|odt|rtf|txt|md)$/, 'doc'],
  [/^(xlsx?|numbers|ods|csv)$/, 'sheet'],
  [/^(pptx?|key|odp)$/, 'slides']
]

// A file's badge: what kind it is, in a few letters
export function fileIcon(name, type) {
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
  const kind = AUDIO.test(type)
    ? 'audio'
    : VIDEO.test(type)
      ? 'video'
      : KINDS.find(([pattern]) => pattern.test(ext))?.[1] || 'file'
  const label = kind === 'audio' ? '♪' : ext && ext.length <= 4 ? ext.toUpperCase() : t('FILE')
  return h('span', { class: 'file-icon', dataset: { kind } }, label)
}
