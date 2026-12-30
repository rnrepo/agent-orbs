import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { startBar, turnBegan, turnEnded, watchBar } from './bar'

/** Whether Claude's end-of-turn box put a question to the person in this turn. */
const asked = atom({ plugin: 'agent-orbs', key: 'asked' } as const, false)

/** Whether a reply ends by asking the person something. */
const endsWithQuestion = (answer: string): boolean => /\?["'”’)*_`]*$/.test(answer.trim())

export const register: Register = on => {
  watchBar(on)

  on('session.start', async ($, e, next) => {
    await startBar($)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, asked, () => false)
      await turnBegan($)
    }
    return next(e)
  })

  // The desktop app's end-of-turn box: `ask` is the question it puts to the person.
  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async ($, e, next) => {
    const question = (e as unknown as { ask?: unknown }).ask
    if (typeof question === 'string' && question.trim() !== '') await update($, asked, () => true)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const isAsking = e.agentId === undefined && e.reason === 'answer' && ((await read($, asked)) || endsWithQuestion(e.answer))
    await turnEnded($, e.agentId, e.reason, isAsking)
    return next(e)
  })
}
