// With the model on this computer: the board's sticky notes grouped by theme, and a mind map of
// the call's transcript, each next to what is on the board as one step of undo. What the model
// answers is read as data
import { newId } from './model.js'
import { instantiate, mindmapParts, themeLayout } from './templates.js'
import { listOf, textOf } from '../../../safe.js'
import { t } from '../../../i18n.js'
import { aiNoticeText } from '../../../ui/ai-notice.js'
import { besideAll } from './view.js'

// ai: { has(), themes(notes), mindmap() }; showAll() fits everything in view
export function createModelHelp({
  ai,
  root,
  elements,
  selection,
  live,
  ordered,
  batch,
  flash,
  showAll
}) {
  let thinking = false

  // A row of More tools that asks the model: with none on this computer, it says where to get one
  function withModel(run) {
    if (!ai.has()) {
      flash(t('Download a model in Settings → Notes & AI'))
      return
    }
    run()
  }

  // The board's stickies (the selected ones when two or more are), grouped by the model, in a
  // frame per theme next to what is on the board; one step of undo
  async function groupByTheme() {
    if (thinking) return
    const all = ordered().filter(
      ({ id, data }) => data.type === 'sticky' && !data.goal && data.text && !elements.get(id).local
    )
    const picked = all.filter(({ id }) => selection.has(id))
    const notes = (picked.length >= 2 ? picked : all).map(({ id, data }) => ({
      id,
      text: data.text
    }))
    if (notes.length < 2) return flash(t('Write at least two notes to group'))
    thinking = true
    root.classList.add('is-thinking')
    flash(t('Grouping the notes by theme…'))
    try {
      // what the model answers is read as data: themes as text, notes only the ones it was given
      const known = new Set(notes.map((item) => item.id))
      const groups = listOf((await ai.themes(notes))?.groups)
        .filter((group) => group && typeof group === 'object')
        .slice(0, 20)
        .map((group) => ({
          ...group,
          theme: textOf(group.theme, 200),
          ids: listOf(group.ids).filter((id) => known.has(id))
        }))
      const origin = besideAll(ordered())
      const { frames, places } = themeLayout(groups, origin)
      const prefix = newId()
      batch((set) => {
        for (const { key, data } of frames) set((prefix + '-' + key).slice(0, 40), data)
        for (const place of places) {
          const data = live(place.id)
          if (data && !data.locked) set(place.id, { ...data, x: place.x, y: place.y })
        }
      })
      showAll()
      flash(t('{n} themes', { n: groups.length }) + ' · ' + aiNoticeText())
    } catch (err) {
      flash(t(textOf(err?.message, 300) || 'Try again'))
    } finally {
      thinking = false
      root.classList.remove('is-thinking')
    }
  }

  // The call's transcript so far as a mind map, next to what is on the board
  async function mindmapOfCall() {
    if (thinking) return
    thinking = true
    root.classList.add('is-thinking')
    flash(t('Making a mind map of the call…'))
    try {
      const answer = (await ai.mindmap())?.map
      const map = {
        center: textOf(answer?.center, 300),
        branches: listOf(answer?.branches)
          .filter((branch) => branch && typeof branch === 'object')
          .slice(0, 12)
          .map((branch) => ({
            ...branch,
            title: textOf(branch.title, 300),
            points: listOf(branch.points)
              .slice(0, 12)
              .map((point) => textOf(point, 300))
          }))
      }
      const prefix = newId()
      const parts = instantiate(mindmapParts(map, besideAll(ordered())), (key) =>
        (prefix + '-' + key).slice(0, 40)
      )
      batch((set) => {
        for (const { id, data } of parts) set(id, data)
      })
      showAll()
      flash(aiNoticeText())
    } catch (err) {
      flash(t(textOf(err?.message, 300) || 'Try again'))
    } finally {
      thinking = false
      root.classList.remove('is-thinking')
    }
  }

  return { withModel, groupByTheme, mindmapOfCall }
}
