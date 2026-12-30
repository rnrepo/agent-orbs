import type { AgentRun, Flow } from '../types'
import type { Mood, Row } from './draw'

// What the band says about the agents: who is shown, how far they are, and in which mood.

const MINUTE = 60_000

export const timeOf = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** `claude-haiku-4-5-20251001` as `haiku 4.5`. */
const modelName = (id: string): string => {
  const m = /(fable|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/i.exec(id)
  return m ? `${m[1]?.toLowerCase()} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id
}

/** `mcp__server__do_it` as `do it`. */
const toolName = (tool: string): string => tool.replace(/^mcp__.*__/, '').replace(/_/g, ' ')

/** The last agents that ran together: a new batch begins when one starts after all others ended. */
const lastBatch = (list: AgentRun[]): AgentRun[] => {
  let batch: AgentRun[] = []
  let end = -Infinity
  for (const a of [...list].sort((x, y) => x.startedAt - y.startedAt)) {
    if (a.startedAt > end) batch = []
    batch.push(a)
    end = Math.max(batch.length === 1 ? -Infinity : end, a.endedAt ?? Infinity)
  }
  return batch
}

/** How long agents usually take in this chat: the middle of the finished ones' times, or a minute. */
const usualTime = (list: AgentRun[]): number => {
  const took = list.flatMap(a => (a.status === 'done' && a.endedAt ? [a.endedAt - a.startedAt] : [])).sort((x, y) => x - y)
  return Math.max(1000, took[Math.floor(took.length / 2)] ?? MINUTE)
}

/**
 * How far an agent is, 0 to 1. One that reports no steps gets a guess from the
 * time: half at the usual time, then slower, never over 95% before it ends.
 */
const shareOf = (a: AgentRun, at: number, usual: number): { share: number; isGuess: boolean } => {
  if (a.status !== 'running') return { share: 1, isGuess: false }
  if (a.stepTotal) return { share: Math.min(1, (a.stepDone ?? 0) / a.stepTotal), isGuess: false }
  const t = Math.max(0, at - a.startedAt) / usual
  return { share: Math.min(0.95, t / (t + 1)), isGuess: true }
}

const moodOf = (a: AgentRun): Mood =>
  a.status === 'done' ? 'done' : a.status === 'failed' ? 'failed' : a.askingFor ? 'asking' : 'working'

const activityOf = (a: AgentRun): string => {
  if (a.status === 'done') return ''
  if (a.status === 'failed') return a.isStopped ? 'Stopped' : 'Failed'
  if (a.askingFor) return 'Needs approval'
  return a.stepNote || (a.tool ? toolName(a.tool) : 'Starting')
}

export const labelOf = (f: Flow): string => {
  if (f.phase === 'plan') return 'Plan'
  if (f.phase === 'design') return 'Design'
  return `${f.phase === 'review' ? 'Review ' : ''}${f.done}/${f.total}`
}

export type View = { title: string; mood: Mood; share: number; percent: string; label: string; rows: Row[]; more: { count: number; words: string } | null }

/** A made-up agent in every mood, to look at. */
export const demoView = (): View | null => {
  const at = 100_000
  const agent = (name: string, more: Partial<AgentRun>): AgentRun => ({ id: name, name, model: 'claude-haiku-5-5', status: 'running', startedAt: at - 42_000, ...more })
  const list = [
    agent('Working', { tool: 'Read' }),
    agent('Needs you', { askingFor: 'Bash' }),
    agent('Failed or stopped', { status: 'failed', endedAt: at }),
    agent('Done', { status: 'done', endedAt: at }),
  ]
  const view = viewOf(null, list, undefined, at, 0)
  return view && { ...view, title: 'Preview' }
}

/** The agents of the reported job, or else the last ones that ran together. */
export const crewOf = (flow: Flow | null, list: AgentRun[]): AgentRun[] =>
  flow ? list.filter(a => (a.endedAt ?? Infinity) >= flow.startedAt) : lastBatch(list)

/**
 * A chat's agents as a bar with rows, or null when there is nothing to show.
 * What was over by `clearedAt` is not shown, and agents past `maxRows` are only
 * counted: the band must leave room for the chat.
 */
export const viewOf = (flow: Flow | null, list: AgentRun[], askingFor: string | undefined, now: number, clearedAt: number, maxRows = 6): View | null => {
  const crew = crewOf(flow, list)
  if (!flow && crew.length === 0) return null
  const at = Math.max(now, ...crew.map(a => a.endedAt ?? a.startedAt))
  const usual = usualTime(list)
  const running = crew.filter(a => a.status === 'running')
  const ended = crew.length - running.length
  const isOver = flow ? flow.isFinished : running.length === 0
  const endedAt = Math.max(flow?.endedAt ?? 0, ...crew.map(a => a.endedAt ?? 0))
  if (isOver && endedAt <= clearedAt) return null
  const total = flow ? flow.total : crew.length
  // Agents that ended count at once, without waiting for the main session to say so.
  const done = Math.min(total, Math.max(flow?.done ?? 0, ended))
  const sum = crew.reduce((n, a) => n + shareOf(a, at, usual).share, 0)
  const share = isOver ? 1 : total ? Math.min(0.99, Math.max(done, sum) / total) : 0

  const mood: Mood =
    askingFor || running.some(a => a.askingFor) ? 'asking' : !isOver ? 'working' : crew.some(a => a.status === 'failed') ? 'failed' : 'done'
  const began = flow?.startedAt ?? Math.min(...crew.map(a => a.startedAt))
  const label = isOver ? timeOf(at - began) : flow ? labelOf({ ...flow, done }) : `${done}/${total}`

  // Who needs the person comes first, then who works, then who ended last; shown in the order they started.
  const rank = (a: AgentRun): number => (a.status !== 'running' ? 2 : a.askingFor ? 0 : 1)
  const byNeed = [...crew].sort((a, b) => rank(a) - rank(b) || (b.endedAt ?? 0) - (a.endedAt ?? 0))
  const shown = new Set(crew.length > maxRows ? byNeed.slice(0, maxRows - 1) : crew)
  const hidden = crew.filter(a => !shown.has(a))
  return {
    title: flow?.title ?? 'Agents',
    mood,
    share,
    percent: `${Math.round(share * 100)}%`,
    label,
    rows: crew.flatMap((a, i) => {
      if (!shown.has(a)) return []
      const { share, isGuess } = shareOf(a, at, usual)
      return [
        {
          number: i + 1,
          name: a.name,
          model: a.effort ? `${modelName(a.model)} · ${a.effort}` : modelName(a.model),
          activity: activityOf(a),
          mood: moodOf(a),
          share,
          percent: a.status === 'failed' ? '' : `${isGuess ? '~' : ''}${Math.round(share * 100)}%`,
          time: timeOf((a.endedAt ?? at) - a.startedAt),
        },
      ]
    }),
    more: hidden.length ? { count: hidden.length, words: `${hidden.length} more ${hidden.length === 1 ? 'agent' : 'agents'} · ${hidden.filter(a => a.status !== 'running').length} done` } : null,
  }
}
