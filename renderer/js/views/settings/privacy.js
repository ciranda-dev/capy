// Privacy & security. Read receipts and the typing indicator go to the worker (app.js sends
// { type: 'privacy' } on change); Online status is the Invisible status's lasting form, so
// it picks a status (status.js) and follows the one picked anywhere; Lock Capy
// (settings/lock.js: Off, Touch ID or a PIN) is asked for when Capy opens and before the recovery
// words show. There are no safety codes and no blocking here (no Trust panel): the
// worker keeps any verification and block it already holds. Link previews are the one
// thing Capy fetches from the web: a link you type, once, by this device's worker, never by the
// people in the room; the switch here turns them off and then nothing is fetched. There is no
// GIF search. Download automatically is the worker's too: off, it fetches nothing of an
// attachment by itself but GIFs of up to 8 MB. The privacy screen is this device's own: the first
// switch here, the eye in the sidebar and the View menu turn it on and off, and the three below
// turn it on by themselves. Last, out of the way, "Log out and erase" (settings/logout.js): a quiet
// section whose button opens the confirm that says what really goes from this computer.
import { t } from '../../i18n.js'
import { erasePanel } from './logout.js'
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
  const device = panel(
    { title: t('This device') },
    rows(lock.row),
    lock.note,
    rows(
      // the one web request, a typed link's page for its card; off, nothing is fetched,
      // and it starts off: it happens only once its person turns it on
      switchRow({
        key: 'linkPreviewsOn',
        icon: 'globe',
        tone: 4,
        title: t('Link previews'),
        description: t(
          'When you type a link, this device fetches its page and its picture once to show a card with it. Those sites see your address, the people in the room fetch nothing. Off, links stay plain text.'
        )
      }),
      // "Open this link?" before a message's link opens in the browser
      switchRow({
        key: 'askBeforeLinks',
        icon: 'link',
        tone: 1,
        title: t('Ask before opening links'),
        description: t(
          'A link from a message opens in your browser only after you say so, with its whole address shown first. A link whose address imitates another site always asks.'
        )
      }),
      // what comes to this disk by itself. The worker enforces it, not the view. A
      // file over BYTES.file is a big one, which never comes by itself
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
    erasePanel()
  )
  // what this computer has may have changed since (a PIN set from the recovery words' page)
  return {
    show(intent) {
      lock.refresh().catch(() => {})
      // from the sidebar's Lock Capy card, the lock's row, in view
      if (intent === 'lock') {
        requestAnimationFrame(() => {
          lock.row.scrollIntoView?.({ block: 'center' })
          lock.row.querySelector('button, [role="radio"]')?.focus({ preventScroll: true })
        })
      }
    }
  }
}

// Online status: the lasting form of the Invisible status, so the two never disagree.
// On is any other status; off is Invisible until you change it, and an Invisible picked for a
// while shows here as off too. The status is the account's, so this follows every device of
// yours, and what it says is what the worker says it is now (status.js)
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
  status.onChange(sync) // (the pane is built once: settings.js)
  button.addEventListener(
    'click',
    safely(() => status.pick(status.invisible() ? 'active' : 'invisible', 0))
  )
  return item
}
