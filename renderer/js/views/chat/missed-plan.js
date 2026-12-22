const HEX = /^[0-9a-f]{64}$/

const listOf = (value) => (Array.isArray(value) ? value : [])

export function missedOf(calls, me) {
  const call = listOf(calls).find((one) => one && one.recap)
  if (!call || !me || !call.endedAt) return null
  return listOf(call.recap.people).includes(me) ? null : call
}

export function mayFollowUp(call, me) {
  const recap = call?.recap
  if (!me || !recap || !call.endedAt || recap.host !== me) return false
  return (
    hasText(call.minutes) || listOf(recap.decisions).length > 0 || listOf(recap.tasks).length > 0
  )
}

export function keyOf(call) {
  const recap = call.recap
  return JSON.stringify([
    call.minutes?.title ?? null,
    listOf(recap.decisions).map((item) => [item.id, item.text]),
    listOf(recap.tasks).map((task) => [task.id, task.title, task.owner, task.due])
  ])
}

export function factsOf({ recap, minutes, me, nameOf }) {
  const named = (owner) => (HEX.test(owner) ? nameOf(owner) : owner || '')
  return {
    title: recap.title || minutes?.title || '',
    you: me ? nameOf(me) : '',
    came: listOf(recap.people).map(nameOf),
    minutes: minutes
      ? {
          title: minutes.title,
          summary: minutes.summary,
          decisions: minutes.decisions,
          actionItems: minutes.actionItems,
          openQuestions: minutes.openQuestions,
          nextSteps: minutes.nextSteps
        }
      : null,
    decisions: listOf(recap.decisions).map((item) => item.text),
    tasks: listOf(recap.tasks).map((task) => ({
      title: task.title,
      owner: named(task.owner),
      due: task.due || ''
    }))
  }
}

function hasText(value) {
  if (typeof value === 'string') return value.trim() !== ''
  return !!value && typeof value === 'object' && Object.values(value).some(hasText)
}

export function hasFacts(facts) {
  return hasText(facts.minutes) || facts.decisions.length > 0 || facts.tasks.length > 0
}

export function questionsOf(minutes, moments) {
  const heard = listOf(moments?.openQuestions)
  return listOf(minutes?.openQuestions)
    .map((text, i) => ({
      text: typeof text === 'string' ? text.trim() : '',
      momentMs: Number.isFinite(heard[i]?.startMs) ? heard[i].startMs : null
    }))
    .filter((question) => question.text)
}
