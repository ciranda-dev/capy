const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'export.js')
const BODY = fs
  .readFileSync(FILE, 'utf8')
  .replace(/^import [^]*? from .*$/gm, '')
  .replace(/^export /gm, '')
const NAMES = [
  'isoDay',
  'longDay',
  'shortDay',
  'fileName',
  'fileNameOf',
  'mdLine',
  'mdCell',
  'csvField',
  'csv',
  'esc',
  'aiNote',
  'notesMarkdown',
  'notesHtml',
  'notesFooter',
  'tasksMarkdown',
  'tasksCsv',
  'decisionsMarkdown',
  'saveText'
]

function translator(words = {}) {
  return (text, vars) => {
    const out = words[text] ?? text.split('|')[0]
    if (!vars) return out
    return out.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? vars[name] : all))
  }
}

const ICONS = {
  sparkle:
    '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 3v4M12 17v4" /></svg>'
}

function load({ words, window = {} } = {}) {
  // eslint-disable-next-line no-new-func
  return new Function(
    't',
    'lang',
    'ICONS',
    'window',
    BODY + '\nreturn { ' + NAMES.join(', ') + ' }'
  )(translator(words), 'en', ICONS, window)
}

function dictionary(code) {
  const file = path.join(__dirname, '..', 'renderer', 'js', 'i18n', code + '.js')
  const source = fs.readFileSync(file, 'utf8').replace('export default', 'return')
  return new Function(source)() // eslint-disable-line no-new-func
}

const ex = load()
const day = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime()
const short = (ms) => new Date(ms).toLocaleDateString('en', { day: 'numeric', month: 'short' })
const long = (ms) =>
  new Date(ms).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })

function notesDoc(fields = {}) {
  return {
    eyebrow: 'MEETING NOTES · Weekly planning · Design room',
    title: 'Release <date>',
    when: 'Tue, 3 Nov 2026, 14:00 · 48 min · 4 people',
    date: '3 Nov 2026',
    people: ['Ana', 'Bo'],
    minutes: {
      by: 'Ana',
      summary: 'The team agreed on the date.',
      agenda: [
        { title: 'Release date', covered: true, summary: 'moved to the 20th' },
        { title: 'Hiring', covered: false, summary: '' }
      ],
      decisions: ['Ship on the 20th'],
      actionItems: [{ task: 'Write the release notes', owner: 'Bo', due: 'Fri' }],
      topics: [],
      openQuestions: ['Who interviews?'],
      nextSteps: []
    },
    decisions: [{ text: 'Ship on the 20th', by: 'Ana', at: '12:04' }],
    tasks: [
      { title: 'Write | the notes', owner: 'Bo', due: '6 Nov', done: false },
      { title: 'Update the site', owner: '', due: '', done: true }
    ],
    shared: [
      { kind: 'heading', text: 'Blockers', done: false, owner: '' },
      { kind: 'bullet', text: 'The cert expires', done: false, owner: '' },
      { kind: 'check', text: 'Ask the store', done: true, owner: 'Carla' },
      { kind: 'text', text: 'A line of its own', done: false, owner: '' }
    ],
    polls: [
      {
        question: 'Ship on the 20th?',
        kind: 'quick poll',
        rows: [
          { label: 'Yes', count: 3, who: ['Ana', 'Bo', 'Carla'] },
          { label: 'No', count: 1, who: ['Dan'] }
        ],
        spread: '',
        read: ''
      }
    ],
    transcript: {
      items: [
        { chapter: 'Release date' },
        { at: '0:12', name: 'Ana', words: "Let's start <img src=x onerror=alert(1)>", next: false },
        { at: '0:40', name: 'Bo', words: 'Thursday then.', next: true }
      ]
    },
    ...fields
  }
}

test('the notes as Markdown: every part in order, the AI’s words marked as such', (t) => {
  const md = ex.notesMarkdown(notesDoc())
  const at = (text) => md.indexOf(text)
  t.ok(md.startsWith('# Release \\<date>\n\n'), 'a < that would open a tag is escaped')
  t.ok(md.includes('\n\nMEETING NOTES · Weekly planning · Design room\n\n'))
  t.ok(md.includes('**People:** Ana, Bo'))
  t.ok(
    md.includes(
      '> ✦ Written by the AI on Ana’s computer, from the call’s transcript. Nobody checked these words: read them against the transcript below.'
    ),
    'whose minutes they are'
  )
  t.ok(md.includes('### Agenda\n\n- [x] Release date: moved to the 20th\n- [ ] Hiring'))
  t.ok(md.includes('### Action items\n\n- [ ] Write the release notes — Bo (Fri)'))
  t.ok(md.includes('### Open questions\n\n- Who interviews?'))
  t.absent(md.includes('### Topics'), 'an empty section of the minutes is left out')
  t.ok(md.includes('## Decisions\n\n- **Ship on the 20th** — marked by Ana at 12:04'))
  t.ok(md.includes('| Task | Owner | Due | Done |\n| --- | --- | --- | --- |'))
  t.ok(md.includes('| Write \\| the notes | Bo | 6 Nov |  |'), 'a | in a cell is escaped')
  t.ok(md.includes('| Update the site | — |  | ✓ |'))
  t.ok(
    md.includes(
      '### Blockers\n\n- The cert expires\n- [x] Ask the store (Carla)\n\nA line of its own'
    )
  )
  t.ok(md.includes('**Ship on the 20th?** · quick poll\n\nYes 3 (Ana, Bo, Carla) · No 1 (Dan)'))
  t.ok(md.includes('*✦ Chapter titles by the AI on this computer*\n\n### ✦ Release date'))
  t.ok(md.includes("[0:12] Ana: Let's start \\<img src=x onerror=alert(1)>"))
  t.ok(md.includes('[0:40] Bo: Thursday then.'))
  const order = [
    '## Minutes',
    '## Decisions',
    '## Tasks',
    '## Shared notes',
    '## Polls',
    '## Transcript'
  ]
  t.alike(
    order.map(at).every((value, i, list) => value > 0 && (i === 0 || value > list[i - 1])),
    true,
    'in the order a reader wants them'
  )
  t.absent(md.includes('Insights'), 'never the insights')
  t.ok(md.endsWith('\n'))
})

test('the notes as Markdown: your own minutes say so, and an empty part is left out whole', (t) => {
  const mine = ex.notesMarkdown(notesDoc({ minutes: { ...notesDoc().minutes, by: null } }))
  t.ok(mine.includes('> ✦ Written by the AI on your computer'))
  const bare = ex.notesMarkdown(
    notesDoc({
      minutes: null,
      decisions: [],
      tasks: [],
      shared: [],
      polls: [],
      transcript: { items: [] }
    })
  )
  for (const heading of ['Minutes', 'Decisions', 'Tasks', 'Shared notes', 'Polls', 'Transcript']) {
    t.absent(bare.includes('## ' + heading), heading + ' left out')
  }
  t.absent(bare.includes('None'), 'no "none" line')
  const noChapters = ex.notesMarkdown(
    notesDoc({ transcript: { items: [{ at: '0:01', name: 'Ana', words: 'Hi', next: false }] } })
  )
  t.absent(noChapters.includes('Chapter titles'), 'no AI line without chapters')
  const emptyMinutes = ex.notesMarkdown(
    notesDoc({ minutes: { by: 'Ana', summary: ' ', agenda: [], decisions: [] } })
  )
  t.absent(emptyMinutes.includes('## Minutes'), 'minutes with nothing in them are no part')
})

test('the notes as the PDF’s page: escaped, no links, nothing it doesn’t hold', (t) => {
  const html = ex.notesHtml(notesDoc())
  t.ok(html.startsWith('<!doctype html><html lang="en" dir="ltr"><head>'))
  t.ok(html.includes('<title>Release &lt;date&gt;</title>'))
  t.absent(html.includes('<img'), 'a peer’s tag is text')
  t.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  t.absent(/<script|<a\s|<link|<iframe|url\(/i.test(html), 'no script, link, frame or fetch')
  t.absent(/https?:/.test(html), 'no address at all')
  t.ok(html.includes('<section class="ai">'), 'the minutes inside the AI box')
  t.ok(html.includes('Written by the AI on Ana’s computer'))
  t.ok(html.includes('<path d="M12 3v4M12 17v4"/>'), 'the app’s sparkle')
  t.ok(html.includes('marked by <bdi>Ana</bdi> at <span class="clock" dir="ltr">12:04</span>'))
  t.ok(html.includes('<td><bdi>Write | the notes</bdi></td>'))
  t.ok(html.includes('<td class="c">—</td>'), 'nobody’s task')
  t.ok(html.includes('☑ <bdi>Ask the store (Carla)</bdi>'))
  t.ok(
    html.includes(
      '<span class="at clock" dir="ltr">[0:12]</span><span class="who"><bdi>Ana</bdi>:</span>'
    )
  )
  t.ok(html.includes('<div class="turn is-new">'), 'a speaker change gets room above')
  t.ok(
    html.includes('<p><bdi>The team agreed on the date.</bdi></p>'),
    'someone’s words isolated, so their punctuation stays theirs in a right-to-left page'
  )
  t.ok(html.includes('<ul class="plain">\n<li>☑ <bdi>Release date: moved to the 20th</bdi></li>'))
  t.ok(html.includes('border-inline-start'), 'logical properties, so right to left mirrors')
  t.absent(/(margin|padding|border)-(left|right)/.test(html), 'no physical sides')
  const rtl = ex.notesHtml(notesDoc(), { rtl: true, language: 'ar' })
  t.ok(rtl.startsWith('<!doctype html><html lang="ar" dir="rtl">'))
  const bare = ex.notesHtml(notesDoc({ minutes: null, polls: [], transcript: { items: [] } }))
  t.absent(bare.includes('class="ai"'))
  t.absent(bare.includes('Polls'))
})

test('the notes’ questions: the answered ones with their moment and votes, then the open ones', (t) => {
  const questions = [
    { text: 'Why Friday?', by: 'Bo', votes: 3, answered: true, at: '1:05' },
    { text: 'Who tests <it>?', by: 'Anonymous', votes: 1, answered: false, at: '' },
    { text: 'And the docs?', by: 'Ana', votes: 0, answered: false, at: '' }
  ]
  const md = ex.notesMarkdown(notesDoc({ questions }))
  t.ok(
    md.includes(
      '## Questions\n\n### Answered\n\n- **Why Friday?** · Bo · 3 votes · answered at 1:05\n\n### Open\n\n' +
        '- **Who tests \\<it>?** · Anonymous · 1 vote\n- **And the docs?** · Ana · 0 votes'
    )
  )
  t.ok(md.indexOf('## Polls') < md.indexOf('## Questions'), 'after the polls')
  t.ok(md.indexOf('## Questions') < md.indexOf('## Transcript'), 'before the transcript')
  const html = ex.notesHtml(notesDoc({ questions }))
  t.ok(
    html.includes(
      '<li><b><bdi>Why Friday?</bdi></b> <span class="by">· <bdi>Bo</bdi> · 3 votes · answered at <span class="clock" dir="ltr">1:05</span></span></li>'
    )
  )
  t.ok(html.includes('<bdi>Who tests &lt;it&gt;?</bdi>'), 'a peer’s words are text')
  const open = ex.notesMarkdown(notesDoc({ questions: questions.slice(1) }))
  t.absent(open.includes('### Answered'), 'no answered part with nothing answered')
  t.absent(ex.notesMarkdown(notesDoc()).includes('## Questions'), 'and no part with no question')
})

test('the PDF’s foot: the title and the day, and Chromium’s two numbers left for main', (t) => {
  t.alike(ex.notesFooter(notesDoc()), {
    left: 'Release <date> · 3 Nov 2026',
    page: 'Page {n} of {total}'
  })
  const pt = load({ words: dictionary('pt-BR') })
  t.is(pt.notesFooter(notesDoc()).page, 'Página {n} de {total}', 'translated, both numbers kept')
})

const NOV3 = day(2026, 11, 3, 14)
const NOV6 = new Date(2026, 10, 6, 23, 59, 59, 999).getTime()
const OCT29 = day(2026, 10, 29, 9)
function taskRows() {
  return [
    {
      title: '=HYPERLINK("http://x")',
      owner: 'Bo',
      dueAt: NOV6,
      due: 'Fri, Nov 6',
      done: false,
      overdue: true,
      from: { kind: 'meeting', title: 'Weekly planning', day: NOV3 }
    },
    {
      title: 'Hire, a designer',
      owner: '',
      dueAt: 0,
      due: '',
      done: false,
      overdue: false,
      from: { kind: 'room' }
    },
    {
      title: 'Unblock the build',
      owner: '',
      dueAt: 0,
      due: '',
      done: false,
      overdue: false,
      from: { kind: 'checkin', title: 'Standup', day: OCT29 }
    },
    {
      title: '@SUM(1)',
      owner: 'Carla',
      dueAt: 0,
      due: 'Friday',
      done: true,
      overdue: false,
      from: { kind: 'call', day: OCT29 }
    }
  ]
}

test('the tasks as Markdown: every one, open first, where each came from', (t) => {
  const md = ex.tasksMarkdown({ room: 'Design room', at: NOV3, rows: taskRows() })
  t.ok(md.startsWith('# Tasks · Design room\n\n' + long(NOV3) + ' · 3 open, 1 done\n\n## Open\n\n'))
  t.ok(
    md.includes(
      '- [ ] =HYPERLINK("http://x") — Bo · due ' +
        short(NOV6) +
        ' (overdue) · from Weekly planning (' +
        short(NOV3) +
        ')'
    )
  )
  t.ok(md.includes('- [ ] Hire, a designer — unassigned · from the room'))
  t.ok(md.includes('- [ ] Unblock the build — unassigned · from the check-in of ' + short(OCT29)))
  t.ok(
    md.includes('## Done\n\n- [x] @SUM(1) — Carla · due Friday · from the call on ' + short(OCT29))
  )
  t.absent(md.includes('done ' + short(OCT29)), 'no day it was done on: the record keeps none')
  const none = ex.tasksMarkdown({ room: 'Room', at: NOV3, rows: taskRows().slice(0, 1) })
  t.absent(none.includes('## Done'), 'no Done part without done tasks')
})

test('the tasks as CSV: a BOM, \\r\\n, quoted when it must be, and no formula runs', (t) => {
  const text = ex.tasksCsv(taskRows())
  t.ok(text.startsWith('\uFEFF'), 'a spreadsheet opens it as UTF-8')
  t.ok(text.endsWith('\r\n'))
  const lines = text.slice(1).split('\r\n')
  t.is(lines[0], 'Task,Owner,Due,Done,From,Call on', 'one column per field the records have')
  t.is(lines[1], '"\'=HYPERLINK(""http://x"")",Bo,2026-11-06,No,Weekly planning,2026-11-03')
  t.is(lines[2], '"Hire, a designer",,,No,,', 'a task typed in the room has no call')
  t.is(lines[3], 'Unblock the build,,,No,Standup,2026-10-29')
  t.is(lines[4], "'@SUM(1),Carla,Friday,Yes,Call,2026-10-29")
  t.is(lines.length, 6, 'four rows and the last line end')
  const pt = load({ words: dictionary('pt-BR') })
  t.is(
    pt.tasksCsv([]).slice(1).split('\r\n')[0],
    'Tarefa,Dono,Prazo,Concluído,Origem,Data da chamada',
    'the head row in the app’s language'
  )
})

test('a CSV cell: a formula’s first character, quotes and line breaks', (t) => {
  t.is(ex.csvField('=1+1'), "'=1+1")
  t.is(ex.csvField('+1'), "'+1")
  t.is(ex.csvField('-1'), "'-1")
  t.is(ex.csvField('@cmd'), "'@cmd")
  t.is(ex.csvField('\tx'), "'\tx")
  t.is(ex.csvField('a "b"'), '"a ""b"""')
  t.is(ex.csvField('a\nb'), '"a\nb"')
  t.is(ex.csvField('a,b'), '"a,b"')
  t.is(ex.csvField('2026-11-06'), '2026-11-06', 'a day stays a day')
  t.is(ex.csvField(null), '')
  t.is(ex.csv([['a', 'b']]), '\uFEFFa,b\r\n')
})

test('the decisions as Markdown: meeting by meeting, the newest first, as the worker groups them', (t) => {
  const groups = [
    {
      title: 'Weekly planning',
      startedAt: NOV3,
      decisions: [
        { text: 'Ship 1.0.20 on the 20th', by: 'Ana', at: '12:04' },
        { text: 'Drop the old <b>link</b> codes', by: 'Bo', at: '31:50' }
      ]
    },
    {
      title: '',
      startedAt: OCT29,
      decisions: [{ text: 'Keep Flathub on hold', by: 'Dan', at: '5:12' }]
    }
  ]
  const md = ex.decisionsMarkdown({ room: 'Design room', at: NOV3, groups })
  t.ok(
    md.startsWith('# Decisions · Design room\n\n' + long(NOV3) + ' · 3 decisions in 2 meetings\n\n')
  )
  t.ok(
    md.includes(
      '## Weekly planning · ' +
        long(NOV3) +
        '\n\n- **Ship 1.0.20 on the 20th** — Ana at 12:04\n- **Drop the old \\<b>link\\</b> codes** — Bo at 31:50'
    )
  )
  t.ok(md.includes('## Call on ' + long(OCT29) + '\n\n- **Keep Flathub on hold** — Dan at 5:12'))
  const one = ex.decisionsMarkdown({ room: 'R', at: NOV3, groups: groups.slice(1) })
  t.ok(one.includes(' · 1 decision in 1 meeting'), 'one of each, said as one')
})

test('a file’s name: no folders, nothing a file system refuses, no direction marks', (t) => {
  t.is(ex.fileName('a/b\\c:d*e?f"g<h>i|j'), 'abcdefghij')
  t.is(
    ex.fileName('\u2068Weekly planning\u2069'),
    'Weekly planning',
    'a right-to-left isolate goes'
  )
  t.is(ex.fileName('  '), 'Call', 'nothing left: the fallback')
  t.is(ex.fileName('x'.repeat(100)).length, 60)
  t.is(ex.fileNameOf('Weekly planning notes', 'md'), 'Weekly planning notes.md')
  t.is(ex.fileNameOf('../../etc/passwd', 'pdf'), '....etcpasswd.pdf', 'never a path')
})

test('a day as a spreadsheet reads it, on this computer’s clock', (t) => {
  t.is(ex.isoDay(NOV6), '2026-11-06')
  t.is(ex.isoDay(0), '')
  t.is(ex.isoDay(NaN), '')
  t.is(ex.longDay(NOV3), long(NOV3))
  t.is(ex.shortDay(0), '')
})

test('a text file goes through the bridge: saved, cancelled, or a throw', async (t) => {
  const asked = []
  const answers = [true, false]
  const saving = load({
    window: {
      bridge: {
        saveTextFile: (file) => {
          asked.push(file)
          return Promise.resolve(answers.shift())
        }
      }
    }
  })
  t.is(await saving.saveText('a.md', '# A\n'), 'saved')
  t.is(await saving.saveText('a.md', '# A\n'), 'cancelled')
  t.alike(asked[0], { name: 'a.md', text: '# A\n' })
  await t.exception(() => load().saveText('a.md', ''), /needs the app/)
})
