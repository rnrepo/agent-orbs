export type Phase = 'plan' | 'design' | 'delegate' | 'review' | 'close'

/** A job the main session reports with the `progress` tool. */
export type Flow = {
  title: string
  total: number
  done: number
  phase: Phase
  isFinished: boolean
  startedAt: number
  endedAt?: number
}

export type AgentRun = {
  id: string
  name: string
  model: string
  effort?: string
  status: 'running' | 'done' | 'failed'
  /** Stopped by the person, rather than failed by itself. */
  isStopped?: boolean
  startedAt: number
  endedAt?: number
  /** The tool it is using, or used last. */
  tool?: string
  /** The tool whose permission question is in front of the person. */
  askingFor?: string
  /** Reported by the agent itself with the `step` tool. */
  stepDone?: number
  stepTotal?: number
  stepNote?: string
}

export type Band = {
  isHidden: boolean
  hiddenAt?: number
  /** What ended before this is no longer shown: the person has moved on. */
  clearedAt?: number
  /** The tool of Claude's own whose question is in front of the person. */
  askingFor?: string
  /** A made-up row in every mood is shown, to look at the signs. */
  isDemo?: boolean
}

/** A step of Claude's own task list. */
export type Step = 'done' | 'now' | 'next'

/** What Claude itself is doing in a chat. `asking`: its turn ended with a question to the person. */
export type Turn = { state: 'working' | 'asking' | 'done' | 'failed'; since: number; endedAt?: number; steps: Step[] }

/** What a chat tells the others about itself. */
export type Chat = { title: string; flow: Flow | null; agents: AgentRun[]; askingFor?: string; turn: Turn; seenAt: number }

declare module 'claude-code' {
  interface PluginState {
    'agent-orbs': {
      asked: boolean
      flow: Flow | null
      agents: AgentRun[]
      band: Band
      now: number
      turn: Turn
      title: string
      /** Every other chat, in the chat that shows them all; null in the others. */
      chats: Chat[] | null
    }
  }
}
