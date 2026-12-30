import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import type { AgentRun, Band, Chat, Flow, Phase, Turn } from '../types'
import { beganAt, CHAT_KEY, chatOf, followSteps, FORGET, groupsOf, HEARTBEAT, isBusy } from './chats'
import { demoView, labelOf, viewOf } from './crew'
import type { View } from './crew'
import { agentRow, barStart, divider, moreRow, signOf, titleRow } from './draw'

const flow = atom({ plugin: 'agent-orbs', key: 'flow' } as const, null)
const agents = atom({ plugin: 'agent-orbs', key: 'agents' } as const, [])
const band = atom({ plugin: 'agent-orbs', key: 'band' } as const, { isHidden: false })
const now = atom({ plugin: 'agent-orbs', key: 'now' } as const, 0)
const turn = atom({ plugin: 'agent-orbs', key: 'turn' } as const, { state: 'done', since: 0, endedAt: 0, steps: [] })
const title = atom({ plugin: 'agent-orbs', key: 'title' } as const, '')
/** The other chats, in the chat that shows them all; null in every other chat. */
const chats = atom({ plugin: 'agent-orbs', key: 'chats' } as const, null)

const TOOL = 'mcp__agent-orbs__progress'
const STEP_TOOL = 'mcp__agent-orbs__step'
const COMMAND = 'orbs'
/** This mod's command is not a next message. */
const OWN_COMMANDS = /^\/orbs\b/
const PLAN_TOOL = 'mcp__ccd_turn__update_plan'
const WRAP_TOOL = 'mcp__ccd_turn__wrap_up'
/** In the store, with the chat's id: whether it shows every chat. */
const SHOWS_ALL_KEY = 'all:'
/** In the store, with the chat's id: its name, since the app does not tell it again after a restart. */
const TITLE_KEY = 'title:'
const PHASES: readonly Phase[] = ['plan', 'design', 'delegate', 'review', 'close']
// The tools' schemas are advice to the model, not a check, so what a call may ask for is bounded here.
const MAX_TOTAL = 200
const MAX_TEXT = 120
const MAX_KEPT = 200
/** Where a message comes from when the person wrote it, rather than an agent, a schedule or another chat. */
const PERSON: ReadonlySet<string> = new Set(['composer', 'bridge', 'sdk'])

const count = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(MAX_TOTAL, Math.max(0, Math.round(v))) : fallback
const words = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '')

async function setBand($: EngineInterface, change: Partial<Band>): Promise<void> {
  await update($, band, prev => ({ ...prev, ...change }))
}

/**
 * Changes one agent, and leaves the list as it is when nothing differs, so the band is not redrawn.
 * The old values come from the update itself: a hook that has been waiting may read older ones.
 */
async function editAgent($: EngineInterface, id: string, change: (a: AgentRun) => Partial<AgentRun>): Promise<boolean> {
  let isKnown = false
  await update($, agents, list => {
    const old = list.find(a => a.id === id)
    if (!old) return list
    isKnown = true
    const changed = change(old)
    if (Object.entries(changed).every(([k, v]) => old[k as keyof AgentRun] === v)) return list
    return list.map(a => (a === old ? { ...a, ...changed } : a))
  })
  return isKnown
}

/** Everything on show, chat by chat: this one first, then the others if this chat shows them all. */
async function viewsNow($: EngineInterface): Promise<{ views: View[]; more: string }> {
  const { clearedAt = 0, askingFor, isDemo } = await read($, band)
  const demo = isDemo ? demoView() : null
  // Above the real ones, so that it never hides an agent that needs the person.
  const first = demo ? [demo] : []
  const others = await read($, chats)
  const at = await read($, now)
  const own = viewOf(await read($, flow), await read($, agents), askingFor, at, clearedAt)
  if (others === null) return { views: own ? [...first, own] : first, more: '' }
  const { groups, more } = groupsOf(others, at, clearedAt)
  return { views: [...first, ...(own ? [{ ...own, title: own.title === 'Agents' ? 'This chat' : own.title }] : []), ...groups], more }
}

const without = (c: Chat): string => JSON.stringify({ ...c, seenAt: 0 })

let shared: { id: string; chat: Chat } | undefined
/** The id a cleared chat had while it showed every chat, until it has a new one. */
let clearedId: string | undefined
let isTicking = false

/** Shares what is new here, and, in a chat that shows them all, collects what the others said. */
async function tick($: EngineInterface): Promise<void> {
  if (isTicking) return
  isTicking = true
  try {
    const at = await $.clock.now()
    // First, so that the clocks run even when nothing can be shared.
    if ((await read($, agents)).some(a => a.status === 'running')) await update($, now, () => at)
    const id = await $.session.id()
    const { askingFor, isHidden, hiddenAt = 0 } = await read($, band)
    const kept = String((await $.store.get(TITLE_KEY + id)) ?? '')
    const name = (await read($, title)) || kept
    if (name !== kept) await $.store.set(TITLE_KEY + id, name)
    const self = chatOf(name || ((await $.session.root()).split(/[\\/]/).at(-1) ?? 'Chat'), await read($, flow), await read($, agents), askingFor, await read($, turn), at)
    // A chat nothing was asked of yet has nothing to tell.
    const last = shared?.id === id ? shared.chat : undefined
    const isNews = beganAt(self) > 0 && (last === undefined || without(last) !== without(self))
    if (isNews || (isBusy(self) && at - (last?.seenAt ?? 0) >= HEARTBEAT)) {
      await $.store.set(CHAT_KEY + id, self)
      shared = { id, chat: self }
    }

    if (clearedId !== undefined && clearedId !== id) {
      await $.store.set(SHOWS_ALL_KEY + id, true)
      await $.store.delete(SHOWS_ALL_KEY + clearedId)
      clearedId = undefined
    }
    const showsAll = (await $.store.get(SHOWS_ALL_KEY + id)) === true
    const before = await read($, chats)
    if (showsAll) {
      const found: Chat[] = []
      for (const key of await $.store.keys()) {
        if (!key.startsWith(CHAT_KEY) || key === CHAT_KEY + id) continue
        const chat = (await $.store.get(key)) as Chat | undefined
        if (chat && at - chat.seenAt > FORGET) await $.store.delete(key)
        else if (chat) found.push(chat)
      }
      // The time moves on until the last finished chat has left the band. Before the chats, so none is drawn at an old time.
      if (found.some(isBusy) || groupsOf(found, await read($, now), 0).groups.length > 0) await update($, now, () => at)
      if (JSON.stringify(found) !== JSON.stringify(before)) await update($, chats, () => found)
      if (isHidden && found.some(c => beganAt(c) > hiddenAt)) await setBand($, { isHidden: false })
    } else if (before !== null) await update($, chats, () => null)
  } finally {
    isTicking = false
  }
}

async function hide($: EngineInterface): Promise<void> {
  await setBand($, { isHidden: true, isDemo: false, hiddenAt: await $.clock.now() })
}

async function setTitle($: EngineInterface, name: string | undefined): Promise<void> {
  if (!name || name === (await read($, title))) return
  await update($, title, () => name)
}

// register.tsx calls these three from the events it listens to itself.

/** Removes what chats that never closed properly left behind. */
async function sweep($: EngineInterface): Promise<void> {
  const at = await $.clock.now()
  for (const key of await $.store.keys()) {
    if (!key.startsWith(CHAT_KEY)) continue
    const chat = (await $.store.get(key)) as Chat | undefined
    if (chat && at - chat.seenAt > FORGET) await $.store.delete(key)
  }
}

export async function startBar($: EngineInterface): Promise<void> {
  await sweep($).catch(() => undefined)
  await $.tool.register({
    name: 'progress',
    description:
      'Report a job with several steps or agents to the progress bar above the prompt: title and total at the start, ' +
      'done each time a part is accepted, phase when it changes, finished: true at the end. Fields left out keep their value. ' +
      'For the main session only: agents report with `step`.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short name of the job, a few words. A new title starts a new bar.' },
        total: { type: 'integer', minimum: 0, description: 'Number of planned parts.' },
        done: { type: 'integer', minimum: 0, description: 'Number of parts finished.' },
        phase: { type: 'string', enum: [...PHASES] },
        finished: { type: 'boolean', description: 'True once the job is over.' },
        demo: { type: 'boolean', description: 'Alone: true shows a made-up agent in every state, for the person to look at the signs; false ends it.' },
      },
    },
  })
  await $.tool.register({
    name: 'step',
    description:
      'For agents: report progress on your own task to the bar above the prompt. Right after reading the brief, call it with ' +
      '`total` (your plan in 3-8 steps) and `done: 0`; call it again as each step finishes. Cheap and silent: it only draws a bar.',
    inputSchema: {
      type: 'object',
      properties: {
        done: { type: 'integer', minimum: 0, description: 'Steps finished so far.' },
        total: { type: 'integer', minimum: 1, description: 'Steps planned; may change if the plan changes.' },
        note: { type: 'string', description: 'The step in progress, a few words.' },
      },
      required: ['done'],
    },
    // In every agent's tool list, not behind ToolSearch: agents do not go looking for it.
    isDeferred: false,
  })
  await $.command.register({
    name: COMMAND,
    description: 'Show or hide the agents’ progress above the message box. Or: demo, to see every state; all, to show every chat here; mine, for this chat only',
  })

  // A tick that fails, say because another chat is writing, is made up for by the next one.
  $.clock.every(1000, () => void tick($).catch(() => undefined))
}

export async function turnBegan($: EngineInterface): Promise<void> {
  const at = await $.clock.now()
  // The list stays: an agent that reports back starts a turn of the same task.
  await update($, turn, (t): Turn => ({ state: 'working', since: at, steps: t.steps }))
}

/** A turn of Claude's own ended, or with `agentId` an agent's. `isAsking`: with a question to the person. */
export async function turnEnded($: EngineInterface, agentId: string | undefined, reason: string, isAsking: boolean): Promise<void> {
  const at = await $.clock.now()
  const isAnswered = reason === 'answer'
  if (agentId) {
    await editAgent($, agentId, () => ({
      status: isAnswered ? 'done' : 'failed',
      isStopped: reason === 'aborted' || undefined,
      endedAt: at,
      askingFor: undefined,
    }))
    return
  }
  await update($, turn, (t): Turn => ({ ...t, state: isAsking ? 'asking' : isAnswered ? 'done' : 'failed', endedAt: at }))
  await setBand($, { askingFor: undefined })
}

/** The agents' progress above the message box. */
export function watchBar(on: On): void {
  on('command.run', { command: COMMAND }, async ($, e) => {
    const word = (e.args ?? '').trim().toLowerCase()
    if (word === 'all' || word === 'mine') {
      await $.store.set(SHOWS_ALL_KEY + (await $.session.id()), word === 'all')
      await setBand($, { isHidden: false })
      await tick($)
      return { text: word === 'all' ? 'This chat now shows every chat with its agents.' : 'This chat now shows only its own agents.' }
    }
    if (word === 'demo') {
      const isDemo = !(await read($, band)).isDemo
      await setBand($, isDemo ? { isDemo, isHidden: false } : { isDemo })
      return { text: isDemo ? 'Showing a made-up agent in every state. Your next message, or /orbs demo, ends it.' : 'Preview ended.' }
    }
    const isShown = !(await read($, band)).isHidden && (await viewsNow($)).views.length > 0
    if (isShown) {
      await hide($)
      return { text: 'Agents bar hidden.' }
    }
    // Brings back what a message cleared, too.
    await setBand($, { isHidden: false, clearedAt: 0 })
    const { views } = await viewsNow($)
    return { text: views.length > 0 ? 'Agents bar shown.' : 'Nothing to show yet. The bar appears by itself when agents start.' }
  })

  on('tool.call', { tool: TOOL }, async ($, e) => {
    // The job is the main session's: an agent could otherwise rename, finish or reset it.
    if (e.agentId) return { result: 'ignored: only the main session reports the job' }
    const input = e as unknown as { title?: unknown; total?: unknown; done?: unknown; phase?: Phase; finished?: unknown; demo?: unknown }
    if (input.demo === true) {
      await setBand($, { isDemo: true, isHidden: false })
      return { result: 'ok: preview shown until the next message' }
    }
    if (input.demo === false) {
      await setBand($, { isDemo: false })
      // Sent along with a job, it must not swallow the job.
      if ([input.title, input.total, input.done, input.phase, input.finished].every(v => v === undefined)) return { result: 'ok: preview ended' }
    }
    const prev = await read($, flow)
    const name = words(input.title)
    const isNew = !prev || prev.isFinished || (name !== '' && name !== prev.title)
    const base: Flow = isNew
      ? { title: 'Progress', total: 0, done: 0, phase: 'delegate', isFinished: false, startedAt: await $.clock.now() }
      : prev
    const total = count(input.total, base.total)
    const job: Flow = {
      ...base,
      title: name || base.title,
      total,
      done: Math.min(total, count(input.done, base.done)),
      phase: input.phase && PHASES.includes(input.phase) ? input.phase : base.phase,
      isFinished: input.finished === true,
    }
    if (job.isFinished) {
      const at = await $.clock.now()
      job.endedAt = at
      await update($, now, () => at)
    }
    await update($, flow, () => job)
    if (isNew) await setBand($, { isHidden: false })
    return { result: `ok: ${job.isFinished ? 'Done' : labelOf(job)}` }
  })

  on('tool.call', { tool: STEP_TOOL }, async ($, e) => {
    if (!e.agentId) return { result: 'ignored: only agents report steps' }
    const input = e as unknown as { done?: unknown; total?: unknown; note?: unknown }
    const isKnown = await editAgent($, e.agentId, a => {
      const total = count(input.total, a.stepTotal ?? 0)
      const done = count(input.done, a.stepDone ?? 0)
      return { stepTotal: total, stepDone: total ? Math.min(total, done) : done, stepNote: words(input.note) || undefined }
    })
    return { result: isKnown ? 'ok' : 'ignored: unknown agent' }
  })

  // What each agent is using right now, Claude's own task list, and the end of a question to the person.
  on('tool.call', async ($, e, next) => {
    const id = e.agentId
    if (e.tool === STEP_TOOL || e.tool === TOOL) return next(e)
    if (id) await editAgent($, id, () => ({ tool: e.tool }))
    else if (e.tool === 'AskUserQuestion') await setBand($, { askingFor: e.tool })
    else if (e.tool === PLAN_TOOL) await update($, turn, t => ({ ...t, steps: followSteps(t.steps, e as unknown as Record<string, unknown>) }))
    else if (e.tool === WRAP_TOOL) await update($, turn, t => ({ ...t, steps: t.steps.map(() => 'done' as const) }))
    try {
      return await next(e)
    } finally {
      if (id) await editAgent($, id, a => (a.askingFor === e.tool ? { askingFor: undefined } : {}))
      else await update($, band, b => (b.askingFor === e.tool ? { ...b, askingFor: undefined } : b))
    }
  })

  // Raised when a permission question is really put to the person.
  on('classic.PermissionRequest', async ($, e, next) => {
    const answer = await next(e)
    if (answer.decision) return answer
    if (e.agent_id) await editAgent($, e.agent_id, () => ({ askingFor: e.tool_name }))
    else await setBand($, { askingFor: e.tool_name })
    return answer
  })

  // The only places the app tells the chat's name.
  on('classic.SessionStart', async ($, e, next) => {
    await setTitle($, e.session_title)
    return next(e)
  })
  on('classic.UserPromptSubmit', async ($, e, next) => {
    await setTitle($, e.session_title)
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    if (started.deny !== undefined) return started
    const at = await $.clock.now()
    if (!(await read($, agents)).some(a => a.status === 'running')) await setBand($, { isHidden: false })
    // A finished job makes way for the new agents.
    if ((await read($, flow))?.isFinished) await update($, flow, () => null)
    const run: AgentRun = {
      id: started.agentId ?? e.tool_use_id,
      name: words(e.description) || e.subagentType,
      model: started.model,
      status: 'running',
      startedAt: at,
    }
    await update($, agents, list => [...list.filter(a => a.id !== run.id), run].slice(-MAX_KEPT))
    await update($, now, () => at)
    return started
  })

  // Each request of an agent says what it runs on, and that it is at work: one that was messaged again wakes up here.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId) {
      await editAgent($, e.agentId, () => ({
        model: e.model,
        effort: typeof e.effort === 'string' ? e.effort : undefined,
        status: 'running',
        isStopped: undefined,
        endedAt: undefined,
      }))
    }
    return yield* next(e)
  })

  // What has finished stays until the person's next message.
  on('prompt.submit', async ($, e, next) => {
    if (PERSON.has(e.origin.kind) && !OWN_COMMANDS.test(e.text)) {
      await setBand($, { clearedAt: await $.clock.now(), isDemo: false })
      // Sent while Claude works, it joins the task whose list this is.
      await update($, turn, t => (t.state === 'working' ? t : { ...t, steps: [] }))
    }
    return next(e)
  })

  // A closed chat leaves the others' bars at once.
  on('session.end', async ($, e, next) => {
    const id = await $.session.id()
    await $.store.delete(CHAT_KEY + id).catch(() => undefined)
    if (e.reason === 'clear') {
      // `/orbs all` was chosen for this chat, not for the id it is about to lose.
      if ((await $.store.get(SHOWS_ALL_KEY + id).catch(() => undefined)) === true) clearedId = id
      // The cleared chat starts over: what it had finished is not told again under its new id.
      await update($, turn, (): Turn => ({ state: 'done', since: 0, endedAt: 0, steps: [] }))
      await update($, agents, list => list.filter(a => a.status === 'running'))
      await update($, flow, () => null)
      await setBand($, { isDemo: false })
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const { views, more } = await viewsNow($)
    if (views.length === 0 || (await read($, band)).isHidden || e.props.hasSurvey) return next(e)
    // The other mods' bands go beneath this one. The app's own placeholder ({ type: 'engine' }) is never
    // nested: the desktop drops a band that nests it.
    const others = await Promise.resolve(next(e)).catch(() => null)
    const below = others && typeof others === 'object' && (others as { type?: string }).type !== 'engine' ? others : null

    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const dismiss = <Button key="progress-dismiss" label="✕" plain role="dismiss" onPress={() => hide($)} />
    const altOf = (r: View['rows'][number]) => [`${r.number}. ${r.name}`, r.model, r.activity || r.mood, r.percent, r.time].filter(Boolean).join(', ')

    // The terminal's element table holds an `Svg` that draws nothing, so the surface is asked too.
    if (e.surface === 'terminal' || !('Svg' in ui)) {
      return (
        <Box flexDirection="column">
          {views.map((v, i) => (
            <Box key={`chat-${i}`} flexDirection="column">
              <Box flexDirection="row" gap={2}>
                <Text bold>{v.title}</Text>
                <Text>{'▰'.repeat(Math.round(v.share * 20)).padEnd(20, '▱')}</Text>
                <Text dimColor>
                  {v.label} {v.percent}
                </Text>
                {i === 0 ? dismiss : null}
              </Box>
              {v.rows.map(r => (
                <Text key={`row-${r.number}`} dimColor wrap="truncate-end">
                  {altOf(r)}
                </Text>
              ))}
              {v.more ? <Text dimColor>{v.more.words}</Text> : null}
            </Box>
          ))}
          {more ? <Text dimColor>{more}</Text> : null}
          {below}
        </Box>
      )
    }

    const { Svg } = ui
    // About 8 CSS pixels per reported column, less the dismiss and the gaps.
    const width = Math.max(240, Math.min(900, (e.props.bodyColumns || 100) * 8 - 72))
    const barX = barStart(width, views.map(v => v.title))
    const line = (key: string, source: string, alt: string) => (
      <Box key={key} minWidth={0} overflow="hidden">
        <Svg source={source} alt={alt} />
      </Box>
    )
    return (
      <Box flexDirection="column">
        {views.map((v, i) => (
          <Box key={`chat-${i}`} flexDirection="column">
            {i > 0 ? line('line', divider(width), 'next chat') : null}
            <Box flexDirection="row" alignItems="center" gap={1}>
              <Box flexShrink={1} minWidth={0} overflow="hidden">
                <Svg source={titleRow(width, barX, v.title, v.mood, v.share, v.percent, v.label)} alt={[`${v.title}: ${v.mood}`, v.label, v.percent].filter(Boolean).join(', ')} />
              </Box>
              {i === 0 ? (
                <Box flexShrink={0} paddingRight={1}>
                  {dismiss}
                </Box>
              ) : null}
            </Box>
            {v.rows.map(r => (
              <Box key={`row-${r.number}`} flexDirection="row" minWidth={0} overflow="hidden">
                <Box flexShrink={0}>
                  <Svg source={signOf(width, barX, r.mood)} alt={r.mood} />
                </Box>
                <Box flexShrink={1} minWidth={0} overflow="hidden">
                  <Svg source={agentRow(width, barX, r)} alt={altOf(r)} />
                </Box>
              </Box>
            ))}
            {v.more ? line('more', moreRow(width, barX, v.more.count, v.more.words), v.more.words) : null}
          </Box>
        ))}
        {more ? <Text dimColor>{more}</Text> : null}
        {below}
      </Box>
    )
  })
}
