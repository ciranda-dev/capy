import { capy, SMILE, sparkle, heart } from '../capy-art.js'
import { BLUSH, ONSEN, PUCKER, SMIRK } from './parts.js'

export const STICKERS = [
  { label: 'wink', svg: capy('wink', SMILE + sparkle(27, 4.8, 2.5) + sparkle(4.8, 5.6, 1.5)) },
  {
    label: 'kiss blown',
    svg: capy(
      'shut',
      PUCKER +
        heart(27, 6.2, 2.6) +
        `<path d="M28.8 12.2q1.4.7 1.9 2.1M28.2 15.4q1.4.7 1.9 2.1" stroke="#ff6b9d" stroke-width="1.1" fill="none" stroke-linecap="round" />`
    )
  },
  { label: 'hot spring', svg: capy('happy', SMILE + ONSEN) },
  {
    label: 'flirty',
    svg: capy(
      'half',
      SMIRK +
        heart(26.4, 5.6, 2) +
        `<circle cx="8.4" cy="19.6" r="2.2" fill="${BLUSH}" opacity=".7" /><circle cx="23.6" cy="19.6" r="2.2" fill="${BLUSH}" opacity=".7" />`
    )
  },
  { label: 'heart eyes', svg: capy('heart', SMILE + sparkle(27, 4.6, 2.2)) }
]
