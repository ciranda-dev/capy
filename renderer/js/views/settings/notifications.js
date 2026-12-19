// Notifications. The chat view and the main process read these from the settings store
// before they notify, play a sound or badge the Dock.
import * as settings from '../../settings.js'
import { select as uiSelect } from '../../ui/select.js'
import { hero, panel, rows, row, switchRow, button } from './ui.js'
import { t } from '../../i18n.js'
import { LEADS } from '../schedule/reminders.js'
import { chirp } from '../../media/tones.js'

// The closed box is the standard's select, at the row's end, a settings row's md size
function reminderSelect() {
  const select = uiSelect({
    label: t('Remind me'),
    className: 'input input--select set-select',
    options: LEADS.map(([value, label]) => ({ value, label })),
    value: String(settings.get('meetingReminder') ?? '10')
  })
  select.addEventListener('change', () => settings.set('meetingReminder', select.value))
  return select
}

export const id = 'notifications'
export const label = () => t('Notifications')
export const blurb = () => t('Alerts, sound, badge')
export const navIcon = 'bell'
export const tone = 4

export function render(root) {
  const badge = badgeRow()
  const top = hero({
    eyebrow: t('Notifications'),
    title: t('Notifications'),
    lede: t("How Capy gets your attention when a message lands in a room you're not looking at.")
  })

  root.append(
    top.head,
    panel(
      { title: t('Messages') },
      rows(
        switchRow({
          key: 'notifications',
          icon: 'bell',
          tone: 4,
          title: t('All messages'),
          description: t('Notify for every new message')
        }),
        switchRow({
          key: 'previews',
          icon: 'eye',
          tone: 3,
          title: t('Message previews'),
          description: t('Show the text of the message in the notification')
        }),
        switchRow({
          key: 'mentions',
          icon: 'message',
          tone: 0,
          title: t('Mentions'),
          // a muted room still notifies a mention (at most one every few seconds); Do not
          // disturb and a secure room notify nothing
          description: t('Notify for @mentions even in a muted room, but not in Do not disturb'),
          fallback: true
        })
      )
    ),
    // The unread badge is app.setBadgeCount: the Dock on a Mac, the launcher on a Linux desktop
    // that has one; Windows has none, so it isn't offered there
    panel(
      { title: badge ? t('Sound and badge') : t('Sound') },
      rows(...[soundRow(), badge].filter(Boolean))
    ),
    // Scheduled meetings: how early a reminder comes, as a notification and a banner
    panel(
      { title: t('Meetings') },
      rows(
        row({
          icon: 'calendar',
          tone: 3,
          title: t('Remind me'),
          description: t("Before meetings you haven't said you can't go to"),
          actions: [reminderSelect()]
        })
      )
    ),
    panel(
      { title: t('Quiet time') },
      rows(
        switchRow({
          key: 'dnd',
          icon: 'bellOff',
          tone: 'muted',
          title: t('Do not disturb'),
          description: t('Pause all notifications until you turn this off')
        })
      )
    )
  )
  // The last panel, so nothing below it moves when the line under the switch is set
  if (window.bridge.platform !== 'darwin') root.append(windowPanel())
}

// Windows and Linux: closing the window leaves Capy in the tray. The Mac keeps the app
// when its window closes anyway, so it has no such switch. Where the desktop shows no tray the
// switch says so, and closing the window quits. `info` is what main says ({ keeps, tray }); it
// is exported with it so a test on a Mac can draw the panel the other systems draw
export function windowPanel(info = window.bridge.keepInfo?.()) {
  const element = switchRow({
    key: 'keepInTray',
    icon: 'laptop',
    tone: 2,
    title: t('Keep Capy in the tray when I close the window'),
    description: t(
      'Messages, calls and reminders keep arriving. Quit Capy from the tray icon’s menu.'
    ),
    fallback: true
  })
  const line = element.querySelector('.set-item__sub')
  Promise.resolve(info)
    .then((about) => {
      if (about?.keeps && !about.tray) {
        line.textContent = t('This desktop shows no system tray, so closing the window quits Capy.')
      }
    })
    .catch(() => {})
  return panel({ title: t('Window') }, rows(element))
}

function soundRow() {
  const element = switchRow({
    key: 'sound',
    icon: 'volume',
    tone: 1,
    title: t('Sound'),
    description: t('A capybara’s chirp with notifications')
  })
  const hear = button(t('Hear it'), 'btn btn--quiet')
  hear.addEventListener('click', () => chirp())
  element.querySelector('.set-item__actions').prepend(hear)
  return element
}

function badgeRow() {
  const os = window.bridge?.platform
  if (os === 'win32') return null
  return switchRow({
    key: 'dockBadge',
    icon: 'sparkle',
    tone: 2,
    title: os === 'darwin' ? t('Dock badge') : t('Icon badge'),
    description:
      os === 'darwin'
        ? t('Show unread count on the Dock icon')
        : t('Show the unread count on Capy’s icon, where your desktop shows one'),
    fallback: true
  })
}
