// Everyday stickers. Each one's word is what a message says, so an app that doesn't know the
// sticker still reads something.
import { capy, SMILE, sparkle, heart } from '../capy-art.js'
import {
  BOOK,
  FLAT,
  LAPTOP,
  OK_HAND,
  PHONE,
  PLATE,
  SPEED,
  SUN,
  MOON,
  ZZZ,
  star,
  tear
} from './parts.js'

export const NAME = 'Everyday'

export const STICKERS = [
  { label: 'hi', svg: capy('happy') },
  {
    label: 'ok',
    svg: capy(
      'happy',
      SMILE +
        '<circle cx="26.6" cy="5.4" r="4.6" fill="#3ccf91" /><path d="M24.6 5.5l1.5 1.5 2.6-2.9" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round" />'
    )
  },
  { label: 'sleepy', svg: capy('shut', ZZZ) },
  {
    label: "let's go",
    svg: capy(
      'open',
      '<ellipse cx="16" cy="24" rx="2" ry="1.7" fill="#2a1850" /><path d="M28.6 0.6l-4 6h3.1l-2.1 5.4 5.2-7h-3.1l2.2-4.4z" fill="#ffc861" /><path d="M1 13h2.4M0.6 16.5h2.8M1 20h2.4" stroke="#9b7cf0" stroke-width="1.2" stroke-linecap="round" />'
    )
  },
  {
    label: 'haha',
    svg: capy(
      'laugh',
      '<path d="M12.8 22.8h6.4a3.2 3.2 0 0 1-6.4 0z" fill="#2a1850" /><path d="M7.2 15.6q-1.7 2.6 0 3.4q1.7-.8 0-3.4z" fill="#6cc4ff" /><path d="M24.8 15.6q-1.7 2.6 0 3.4q1.7-.8 0-3.4z" fill="#6cc4ff" />'
    )
  },
  {
    label: 'thanks',
    svg: capy(
      'happy',
      SMILE +
        '<circle cx="8.6" cy="19.4" r="1.7" fill="#ff8fb8" opacity="0.75" /><circle cx="23.4" cy="19.4" r="1.7" fill="#ff8fb8" opacity="0.75" /><path d="M27 10.2l-3.6-3.5a2.2 2.2 0 0 1 3.1-3.1l.5.5.5-.5a2.2 2.2 0 0 1 3.1 3.1z" fill="#ff6b9d" />'
    )
  },
  {
    label: 'coffee',
    svg: capy(
      'happy',
      '<path d="M24.6 19.6q-.9-1.1 0-2.2M27.4 19.6q-.9-1.1 0-2.2" stroke="#9b7cf0" stroke-width="1.1" fill="none" stroke-linecap="round" /><path d="M29.4 23.6h.7a1.6 1.6 0 0 1 0 3.2h-.7" stroke="#f4f1fa" stroke-width="1.3" fill="none" /><rect x="23" y="21.4" width="6.6" height="7.4" rx="1.6" fill="#f4f1fa" /><rect x="23" y="23" width="6.6" height="1.7" fill="#c48a5a" />'
    )
  },
  { label: 'yes', svg: capy('open', SMILE + sparkle(27.4, 4.2, 3.2) + sparkle(3.6, 3.6, 2.2)) },
  {
    label: 'bye',
    svg: capy(
      'happy',
      SMILE +
        '<ellipse cx="28.3" cy="15.4" rx="2.4" ry="3.3" fill="#a77ef0" transform="rotate(18 28.3 15.4)" /><path d="M29.4 9.2q1.6.7 2 2.2M27.4 8.6q2.6.2 3.9 2.3" stroke="#9b7cf0" stroke-width="1" fill="none" stroke-linecap="round" />'
    )
  },
  { label: 'good morning', svg: capy('happy', SMILE + SUN) },
  { label: 'good night', svg: capy('shut', MOON + ZZZ) },
  { label: 'on my way', svg: capy('happy', SMILE + SPEED) },
  { label: 'lunch?', svg: capy('happy', SMILE + PLATE) },
  {
    label: 'you got this',
    svg: capy('happy', SMILE + star(26.6, 4.6, 3) + sparkle(4.6, 5.4, 1.8))
  },
  { label: 'love it', svg: capy('happy', SMILE + heart(5.4, 10.4, 2.1) + heart(26.8, 8.6, 2.5)) },
  { label: 'working on it', svg: capy('half', FLAT + LAPTOP) },
  { label: 'sounds good', svg: capy('happy', SMILE + OK_HAND) },
  { label: 'call me', svg: capy('happy', SMILE + PHONE) },
  { label: 'reading', svg: capy('half', FLAT + BOOK) },
  { label: 'congrats', svg: capy('laugh', SMILE + star(26.4, 5.4, 3) + sparkle(5.4, 4.4, 2)) },
  { label: 'sorry', svg: capy('sad', FLAT + tear(9.6, 18.4, 1.1)) }
]
