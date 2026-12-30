import type { AgentRun, Chat, Flow, Step, Turn } from '../types'
import { crewOf, timeOf, viewOf } from './crew'
import type { View } from './crew'

// What each chat tells the others about itself, and what a chat that shows them all (`/orbs all`) makes of it.

export const CHAT_KEY = 'chat:'
const MINUTE = 60_000
/** How often a working chat says it is still there. */
export const HEARTBEAT = 30_000
/** A working chat unheard of for this long was closed. */
const SILENT = 100_000
/** How long a finished chat stays, if the person writes nothing in the chat that shows it. */
const FRESH = 5 * MINUTE
/** How long a chat that ended with a question waits for the person on the band. */
const PATIENCE = 60 * MINUTE
/** How long a chat's last word is kept. */
export const FORGET = 24 * 60 * MINUTE
/** More chats than this are counted, not drawn. */
const MAX_CHATS = 5

/** Claude's own task list after a call that changes it: the whole list, or a move along it. */
export function followSteps(steps: Step[], input: Record<string, unknown>): Step[] {
  if (Array.isArray(input.items)) {
    return input.items.map((i: { status?: unknown } | null) => (i?.status === 'completed' ? 'done' : i?.status === 'in_progress' ? 'now' : 'next'))
  }
  const start = (list: Step[], at: number): Step[] => list.map((s, i) => (i === at && s !== 'done' ? 'now' : s))
  if (input.advance === true) {
    const moved = steps.map((s): Step => (s === 'now' ? 'done' : s))
    return start(moved, moved.indexOf('next'))
  }
  const ended = Array.isArray(input.done) ? input.done : []
  const moved = steps.map((s, i): Step => (ended.includes(i + 1) ? 'done' : s))
  return typeof input.start === 'number' ? start(moved, input.start - 1) : moved
}

/** What a chat shares: only what another chat could show. */
export const chatOf = (title: string, flow: Flow | null, agents: AgentRun[], askingFor: string | undefined, turn: Turn, now: number): Chat => ({
  title,
  flow,
  agents: crewOf(flow, agents),
  askingFor,
  turn,
  seenAt: now,
})

export const isBusy = (c: Chat): boolean => c.turn.state === 'working' || c.agents.some(a => a.status === 'running')

/** When the chat last began something, a turn or an agent. */
export const beganAt = (c: Chat): number => Math.max(c.turn.since, ...c.agents.map(a => a.startedAt))

/** One chat as a group: its agents if it has any at work or in this turn, else its own task list. */
function groupOf(chat: Chat, now: number, clearedAt: number, maxRows: number): View | null {
  const { title, turn } = chat
  const isWaiting = turn.state === 'asking'
  const askingFor = chat.askingFor ?? (isWaiting ? 'answer' : undefined)
  const isWorking = turn.state === 'working'
  const endedAt = Math.max(turn.endedAt ?? 0, ...chat.agents.map(a => a.endedAt ?? 0))
  if (isBusy(chat) ? now - chat.seenAt > SILENT : isWaiting ? now - endedAt > PATIENCE : endedAt <= clearedAt || now - endedAt > FRESH) return null

  const isCrewNew = chat.agents.some(a => a.status === 'running' || (a.endedAt ?? 0) >= turn.since)
  const crew = isCrewNew ? viewOf(chat.flow, chat.agents, askingFor, now, 0, maxRows) : null
  if (crew !== null) {
    // A job nobody reported as finished ends with the chat's work.
    if (!isBusy(chat)) return { ...crew, title, mood: isWaiting ? 'asking' : turn.state === 'failed' || chat.agents.some(a => a.status === 'failed') ? 'failed' : 'done', share: 1, percent: '100%' }
    // Agents done while Claude carries on: the chat is not finished yet.
    const isOpen = isWorking && (crew.mood === 'done' || crew.mood === 'failed')
    return { ...crew, title, ...(isOpen ? { mood: askingFor ? ('asking' as const) : ('working' as const), share: Math.min(0.99, crew.share), percent: `${Math.round(Math.min(0.99, crew.share) * 100)}%`, label: timeOf(now - turn.since) } : {}) }
  }

  const done = turn.steps.filter(s => s === 'done').length
  const count = turn.steps.length
  if (!isWorking) return { title, mood: turn.state, share: 1, percent: '100%', label: timeOf(endedAt - turn.since), rows: [], more: null }
  const share = count ? Math.min(0.99, (done + (turn.steps.includes('now') ? 0.5 : 0)) / count) : 0
  return {
    title,
    mood: askingFor ? 'asking' : 'working',
    share,
    // Without a task list nobody knows how far it is.
    percent: count ? `${Math.round(share * 100)}%` : '',
    label: count ? `${done}/${count}` : timeOf(now - turn.since),
    rows: [],
    more: null,
  }
}

/** Every chat worth showing: those that need the person first, then those at work, then the finished ones. */
export function groupsOf(chats: Chat[], now: number, clearedAt: number): { groups: View[]; more: string } {
  const visible = chats.filter(c => groupOf(c, now, clearedAt, 1) !== null)
  const maxRows = visible.length <= 1 ? 6 : visible.length === 2 ? 4 : 3
  const rank = { asking: 0, working: 1, failed: 2, done: 3 }
  const all = visible
    .sort((a, b) => a.turn.since - b.turn.since)
    .flatMap(c => groupOf(c, now, clearedAt, maxRows) ?? [])
    .sort((a, b) => rank[a.mood] - rank[b.mood])
  const hidden = all.length - MAX_CHATS
  return { groups: all.slice(0, MAX_CHATS), more: hidden > 0 ? `${hidden} more ${hidden === 1 ? 'chat' : 'chats'}` : '' }
}
