import { t } from '../../i18n.js'
import { erasePanel } from './logout.js'
import { aiToolsPanel } from './ai-tools.js'
import { lockRows } from './lock.js'
import { guardPane } from './dialog.js'
import { safely } from '../../safe.js'
import { BYTES } from '../../limits.js'
import { sizeOf } from '../chat/incoming.js'
import * as status from '../../status.js'
import { hero, pill, panel, rows, row, switchRow, soonPill, capyTip, el } from './ui.js'

export const id = 'privacy'
export const label = () => t('Privacy & security')
export const blurb = () => t('Receipts, typing, lock')
export const navIcon = 'shield'
export const tone = 1

export const render = guardPane(build)

function build(root) {
  const top = hero({
    eyebrow: t('Privacy & security'),
    title: t('Privacy & security'),
    lede: t(
      'What the people in your rooms can see about you, and how Capy stays locked on this device.'
    ),
    meta: [pill(t('Peer to peer')), pill(t('No accounts')), pill(t('Encrypted rooms'), 'accent')]
  })

  const seen = panel(
    {
      title: t('What others see'),
      description: t('Only the people in your rooms see these; Capy’s blind peer and relay can’t.')
    },
    rows(
      switchRow({
        key: 'readReceipts',
        icon: 'checks',
        tone: 1,
        title: t('Read receipts'),
        description: t(
          'Others see when you read their messages. Turn off and you stop seeing theirs too.'
        )
      }),
      switchRow({
        key: 'typing',
        icon: 'message',
        tone: 0,
        title: t('Typing indicator'),
        description: t('Show when you are typing')
      }),
      onlineRow()
    )
  )

  const screen = panel(
    {
      title: t('Privacy screen'),
      description: t(
        'Blurs what is said, for the people passing behind you. Only this window changes: nothing is sent and nobody else sees a difference.'
      )
    },
    rows(
      switchRow({
        key: 'privacyScreen',
        icon: 'eyeOff',
        tone: 1,
        title: t('Privacy screen'),
        description: t(
          'Messages, photos, videos, names and captions are blurred. Point at one to peek. The eye by the logo and the View menu turn it on and off too.'
        )
      }),
      switchRow({
        key: 'privacyAway',
        icon: 'user',
        tone: 3,
        title: t('Turn on when you’re away'),
        description: t('Your status says you’re away, so the screen goes on by itself.')
      }),
      switchRow({
        key: 'privacyBackground',
        icon: 'laptop',
        tone: 4,
        title: t('Turn on when Capy is in the background'),
        description: t('The window is hidden or in another app.')
      }),
      switchRow({
        key: 'privacyShare',
        icon: 'screenShare',
        tone: 2,
        title: t('Turn on while you share your screen'),
        description: t('In a call, while you share your screen.')
      })
    )
  )

  const lock = lockRows()
  const tools = aiToolsPanel()
  const device = panel(
    { title: t('This device') },
    rows(lock.row),
    lock.note,
    rows(
      switchRow({
        key: 'linkPreviewsOn',
        icon: 'globe',
        tone: 4,
        title: t('Link previews'),
        description: t(
          'When you type a link, this device fetches its page and its picture once to show a card with it. Those sites see your address, the people in the room fetch nothing. Off, links stay plain text.'
        )
      }),
      switchRow({
        key: 'askBeforeLinks',
        icon: 'link',
        tone: 1,
        title: t('Ask before opening links'),
        description: t(
          'A link from a message opens in your browser only after you say so, with its whole address shown first. A link whose address imitates another site always asks.'
        )
      }),
      switchRow({
        key: 'downloads',
        icon: 'download',
        tone: 2,
        title: t('Download automatically'),
        description: t(
          'Photos, videos, voice messages and files come to this device as you see them. Off, only messages, stickers and GIFs of up to 8 MB come by themselves; everything else waits for you to press Download. Files over {size} always wait.',
          { size: sizeOf(BYTES.file) }
        )
      })
    )
  )

  root.append(
    top.head,
    seen,
    capyTip(t("Turning off read receipts hides everyone else's from you too. Fair's fair.")),
    screen,
    device,
    tools,
    erasePanel()
  )
  return {
    show(intent) {
      lock.refresh().catch(() => {})
      // from a room's AI tools, this card in view
      if (intent === 'ai-tools') {
        requestAnimationFrame(() => tools.scrollIntoView?.({ block: 'start' }))
      }
      if (intent === 'lock') {
        requestAnimationFrame(() => {
          lock.row.scrollIntoView?.({ block: 'center' })
          lock.row.querySelector('button, [role="radio"]')?.focus({ preventScroll: true })
        })
      }
    }
  }
}

function onlineRow() {
  const title = t('Online status')
  const button = el('button', 'switch')
  button.type = 'button'
  button.setAttribute('role', 'switch')
  button.setAttribute('aria-label', title)
  const item = row({ icon: 'user', tone: 3, title, description: ' ', actions: [button] })
  const sub = item.querySelector('.set-item__sub')
  const sync = () => {
    const hidden = status.invisible()
    button.setAttribute('aria-checked', String(!hidden))
    sub.textContent = hidden
      ? t(
          'Off: your status is Invisible on every device of yours, so others see you as not connected.'
        )
      : t(
          'Show when you are online. Off makes your status Invisible on every device of yours until you change it.'
        )
  }
  sync()
  status.onChange(sync)
  button.addEventListener(
    'click',
    safely(() => status.pick(status.invisible() ? 'active' : 'invisible', 0))
  )
  return item
}
