const { ROOM, MEETING, TASK, TASKS } = require('./consts')
const { boxes } = require('./page')
const { backInRoom } = require('./steps')

// A meeting (its card, the header's chip and the reminder strip) and a task, with the screen off;
// then the screen on again, and none of their words is left in the page
async function meetingAndTask(h) {
  await h.header('Schedule a meeting')
  await h.clickSelector('.sched-dialog .sched-template[data-template="standup"]')
  const start = new Date(Math.ceil(Date.now() / 60000) * 60000 + 2 * 60000)
  const pad = (n) => String(n).padStart(2, '0')
  await h.type('.sched-dialog #sched-title', MEETING)
  await h.type(
    '.sched-dialog input[type=date]',
    `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
  )
  await h.type(
    '.sched-dialog input[type=time]',
    `${pad(start.getHours())}:${pad(start.getMinutes())}`
  )
  await h.clickSelector('.sched-dialog button[type=submit]')
  await h.until(() => !document.querySelector('.sched-dialog'), 'the dialog to close')
  await h.expect(
    () =>
      !!document.querySelector('#pane-chat .meeting-card__title') &&
      !!document.querySelector('#pane-chat .meeting-chip:not([hidden]) .meeting-chip__title') &&
      !!document.querySelector('#pane .reminder:not([hidden]) .reminder__title'),
    'the meeting has its card, its chip and its reminder',
    60000
  )
  await h.header('Tasks')
  await h.type(TASKS + ' .tasks__input', TASK)
  await h.js((sel) => document.querySelector(sel).requestSubmit(), TASKS + ' .tasks__add')
  await h.expect(
    () => !!document.querySelector('#pane-chat aside.tasks .task__title'),
    'the task is in the list'
  )
  await h.shot('privacy-tasks-off')
  await h.header('Tasks')
  await h.until(
    () => !document.querySelector('#pane-chat aside.tasks:not([hidden])'),
    'the panel to close'
  )

  await h.clickSelector('#sidebar [data-privacy="toggle"]')
  await h.expect(
    () => document.documentElement.classList.contains('privacy-on'),
    'the privacy screen is on again'
  )
  await h.sleep(400)
  const last = await h.js(boxes, [MEETING, TASK, ROOM(h)])
  h.check(
    last.leaks.length === 0,
    `no word of the meeting or the task is left in the page (found: ${last.leakAt.join('; ') || 'none'})`
  )
  // The meeting, the reminder and the task are hidden too; their words say nothing
  const more = await h.js(() => {
    const blur = (sel) => {
      const el = document.querySelector(sel)
      return el ? /blur\((?!0px)/.test(window.getComputedStyle(el).filter) : false
    }
    return {
      card: blur('#pane-chat .meeting-card__title'),
      chip: blur('#pane-chat .meeting-chip__title'),
      banner: blur('#pane .reminder__title') && blur('#pane .reminder__where')
    }
  })
  h.check(more.card, 'the meeting card is blurred')
  h.check(more.chip, "the header's chip is blurred")
  h.check(more.banner, 'the reminder strip is blurred')
  await h.header('Tasks')
  await h.sleep(500)
  h.check(
    await h.js(() => {
      const el = document.querySelector('#pane-chat aside.tasks .task__title')
      return (
        !!el &&
        /blur\((?!0px)/.test(window.getComputedStyle(el).filter) &&
        el.hasAttribute('data-privacy-words') &&
        el.textContent !== 'buy the secret apples'
      )
    }),
    'the task is a blurred decoy'
  )
  await h.shot('privacy-tasks')
  await h.header('Tasks')
  await h.clickSelector('#sidebar .side__upcoming')
  await h.expect(
    () => document.getElementById('pane')?.dataset.pane === 'upcoming',
    'Upcoming is open'
  )
  await h.sleep(500)
  h.check(
    await h.js(() => {
      const hero = document.querySelector('#pane-upcoming .upcoming-hero__title')
      const row = document.querySelector('#pane-upcoming .upcoming-row__name')
      const blur = (el) => !!el && /blur\((?!0px)/.test(window.getComputedStyle(el).filter)
      return blur(hero) || blur(row)
    }),
    'Upcoming blurs the meeting'
  )
  await h.shot('privacy-upcoming')
  await backInRoom(h)
}

module.exports = { meetingAndTask }
