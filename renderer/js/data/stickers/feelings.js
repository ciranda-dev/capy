// Feelings stickers: a face for the moods a room needs to read at a glance. Each word is what
// the message carries, so an older app reads it.
import { capy, SMILE, sparkle, heart } from '../capy-art.js'
import { ANGER, FLAT, FROWN, MEDAL, OPEN, SIGH, WAVY, ZZZ, star, tear } from './parts.js'

export const NAME = 'Feelings'

export const STICKERS = [
  { label: 'happy', svg: capy('happy', SMILE + sparkle(27, 4.6, 2.4) + sparkle(4.6, 5.4, 1.7)) },
  { label: 'sad', svg: capy('sad', FROWN + tear(9.4, 18.4, 1.2) + tear(22.6, 19, 0.9)) },
  { label: 'tired', svg: capy('half', ZZZ + tear(26.2, 12.4, 1.1)) },
  { label: 'excited', svg: capy('laugh', OPEN + sparkle(27, 4.4, 2.6) + sparkle(4.6, 4.8, 1.8)) },
  {
    label: 'nervous',
    svg: capy(
      'open',
      WAVY +
        tear(9.2, 18.2, 1.1) +
        tear(23.4, 17.8, 1.1) +
        `<path d="M2 9.8l2.4 1M1.4 13.4l2.6.2M2.6 17l2.2-.8" stroke="#9b7cf0" stroke-width="1.1" stroke-linecap="round" />`
    )
  },
  { label: 'well done', svg: capy('happy', SMILE + MEDAL) },
  {
    label: 'loved',
    svg: capy('heart', SMILE + heart(5.4, 10.6, 2) + heart(26.6, 8.4, 2.4) + heart(27.4, 16.4, 1.4))
  },
  {
    label: 'annoyed',
    svg: capy(
      'half',
      FLAT +
        ANGER +
        `<path d="M27 4.4q2.6-.6 3.6 1.2" stroke="#9b7cf0" stroke-width="1.1" fill="none" stroke-linecap="round" />`
    )
  },
  { label: 'relieved', svg: capy('half', FLAT + SIGH) },
  { label: 'proud', svg: capy('shut', SMILE + MEDAL + sparkle(5.4, 5, 1.6)) },
  { label: 'starstruck', svg: capy('open', SMILE + star(26.4, 5.4, 3) + star(5.4, 4.4, 2)) }
]
