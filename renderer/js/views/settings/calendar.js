// Calendar: .ics files imported on this device, so a find-a-time card can answer each proposed time
// from them (Answer from my calendar). capy-worker keeps only their busy times, sealed on this
// device; the room gets the Yes, If needed or No and nothing else
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { request } from '../../request.js'
import { toast } from '../../ui/toast.js'
import { safely } from '../../safe.js'
import { myZone } from '../schedule/state.js'
import { askCalendars, calendarsNow, onCalendars } from '../../calendars.js'
import { confirmDialog, guardPane } from './dialog.js'
import { el, hero, pill, panel, rows, row, button, capyTip, ago } from './ui.js'

export const id = 'calendar'
export const label = () => t('Calendar')
export const blurb = () => t('Your busy times')
export const navIcon = 'calendar'
export const tone = 3

let nextRef = 0

export const render = guardPane(build)

function build(root) {
  const top = hero({
    eyebrow: t('Calendar'),
    title: t('Calendar'),
    badge: pill(t('On this device'), 'ok'),
    lede: t(
      'Answer a “find a time” proposal from your own calendar. Capy reads your busy times on this device and sends the room only your Yes, If needed or No.'
    )
  })
  const count = pill('')
  top.metaRow.append(count)

  const picker = el('input')
  picker.type = 'file'
  picker.accept = '.ics,text/calendar'
  picker.hidden = true
  const add = button('', 'btn btn--primary')
  const addLabel = el('span', '', t('Import .ics file'))
  add.append(icon('upload'), addLabel)
  const addRow = row({
    icon: 'calendarPlus',
    tone: 3,
    title: t('From an .ics file'),
    description: t('An export from Google Calendar, Apple Calendar or Outlook.'),
    actions: [add]
  })
  const addLine = addRow.querySelector('.set-item__sub')
  const said = (text, error = false) => {
    addLine.textContent = text
    addLine.classList.toggle('set-item__sub--error', error)
    if (error) addLine.setAttribute('role', 'alert')
    else addLine.removeAttribute('role')
  }
  add.addEventListener(
    'click',
    safely(() => picker.click())
  )
  picker.addEventListener(
    'change',
    safely(async () => {
      const chosen = picker.files?.[0]
      picker.value = ''
      if (!chosen) return
      const file = window.bridge.pathForFile?.(chosen)
      if (!file) {
        said(t('Capy couldn’t read this file. Choose an .ics file on this device.'), true)
        return
      }
      const ref = 'calendar:' + ++nextRef
      add.disabled = true
      addLabel.textContent = t('Importing…')
      try {
        const { calendar } = await request(
          'import-calendar',
          { file, tz: myZone(), ref },
          'calendar-imported',
          (message) => message.ref === ref,
          180000
        )
        said(
          calendar.replaced
            ? t('{name} imported again: this copy replaces the older one.', { name: calendar.name })
            : t('An export from Google Calendar, Apple Calendar or Outlook.')
        )
      } catch (err) {
        said(err.message, true)
      } finally {
        add.disabled = false
        addLabel.textContent = t('Import .ics file')
      }
    })
  )

  const list = panel({ title: t('Your calendars'), description: ' ' })
  const listLine = list.querySelector('.set-card__desc')
  const listBody = list.querySelector('.set-card__body')

  const tipHost = el('div')
  tipHost.append(
    capyTip(
      t(
        'Busy means No. Tentative, or an event marked free, means If needed. Nothing at that time means Yes.'
      )
    )
  )

  root.append(
    top.head,
    picker,
    panel({ title: t('Add a calendar') }, rows(addRow)),
    list,
    panel(
      { title: t('What stays here, what goes to the room') },
      rows(
        row({
          icon: 'lock',
          tone: 1,
          title: t('Kept on this device'),
          description: t('Only the times you’re busy, encrypted. No titles, no people, no places.')
        }),
        row({
          icon: 'users',
          tone: 2,
          title: t('Sent to the room'),
          description: t('Your Yes, If needed or No for each proposed time. Nothing else.')
        })
      )
    ),
    tipHost
  )

  const draw = ({ locked, calendars }) => {
    count.textContent =
      calendars.length === 0
        ? t('No calendars yet')
        : calendars.length === 1
          ? t('1 calendar')
          : t('{count} calendars', { count: calendars.length })
    if (calendars.length === 0) {
      listLine.textContent = locked
        ? t('Your calendars couldn’t be opened on this device. Import them again.')
        : t('Nothing imported yet, so you answer each proposed time yourself.')
      listBody.replaceChildren(
        el(
          'p',
          'set-hint',
          t(
            'To get the file: in Google Calendar, Settings → Import & export → Export. In Apple Calendar, File → Export. In Outlook, File → Save Calendar.'
          )
        )
      )
      return
    }
    const newest = Math.max(...calendars.map((calendar) => calendar.at))
    listLine.textContent = t(
      'Last imported {when}. A file is a copy: import it again when your calendar changes.',
      { when: ago(newest) }
    )
    listBody.replaceChildren(rows(...calendars.map(calendarRow)))
  }
  draw(calendarsNow())
  onCalendars(draw)
  return {
    show() {
      askCalendars()
    }
  }
}

function calendarRow(calendar) {
  const remove = button(t('Remove'), 'btn btn--quiet')
  remove.addEventListener(
    'click',
    safely(async () => {
      const sure = await confirmDialog({
        title: t('Remove {name}?', { name: calendar.name }),
        body: t(
          'Capy forgets its busy times on this device. Your calendar app keeps everything, and you can import the file again.'
        ),
        confirmLabel: t('Remove calendar'),
        danger: true
      })
      if (!sure) return
      remove.disabled = true
      try {
        await request('remove-calendar', { id: calendar.id }, 'calendars')
      } catch (err) {
        toast(t('Couldn’t remove the calendar: {reason}', { reason: err.message }))
        remove.disabled = false
      }
    })
  )
  const element = row({
    icon: 'calendar',
    tone: 0,
    title: calendar.name,
    description: lineOf(calendar),
    actions: [remove]
  })
  const name = element.querySelector('.set-item__name > span')
  name.classList.add('set-cal-name')
  name.dir = 'auto'
  name.title = calendar.name
  return element
}

// "212 events · Imported 3 days ago", and the repeating ones Capy could only read once
function lineOf({ events, partial, at }) {
  const when = ago(at)
  const parts = [
    events === 1
      ? t('1 event · Imported {when}', { when })
      : t('{count} events · Imported {when}', { count: events, when })
  ]
  if (partial === 1) parts.push(t('1 repeating event read at its first time only'))
  if (partial > 1) {
    parts.push(t('{count} repeating events read at their first time only', { count: partial }))
  }
  return parts.join(' · ')
}
