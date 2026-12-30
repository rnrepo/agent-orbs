import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { AgentRun, Chat, Turn } from '../types'
import { followSteps, groupsOf } from './chats'

const NOW = 1_000_000
const PLAN = 'mcp__ccd_turn__update_plan'

const agent = (name: string, more: Partial<AgentRun> = {}): AgentRun => ({ id: name, name, model: 'claude-haiku-5-5', status: 'running', startedAt: NOW - 20_000, ...more })
const turn = (more: Partial<Turn> = {}): Turn => ({ state: 'working', since: NOW - 60_000, steps: [], ...more })
const chat = (title: string, more: Partial<Chat> = {}): Chat => ({ title, flow: null, agents: [], turn: turn(), seenAt: NOW, ...more })

/** The app around one chat, with the store every chat shares. */
function host(on: On, store: Map<string, unknown>, id = () => 'me') {
  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.set', (_, e) => {
    store.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: undefined } as never
  })
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined } as never
  })
  on('store.keys', () => ({ value: [...store.keys()] }) as never)
  on('session.id', () => ({ value: id() }) as never)
  on('session.root', () => ({ value: 'C:\\work\\folder' }) as never)
  on('classic.UserPromptSubmit', () => ({}) as never)
  on('tool.call', { tool: PLAN }, () => ({ result: 'ok' }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  on('tool.register', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.start', () => ({ cwd: '/repo' }) as never)
  on('session.end', () => ({ sessionId: 'me' }) as never)
  on('prompt.submit', (_, e) => ({ text: e.text }) as never)
  return mock.clock(on, { now: NOW })
}
const open = ($: Engine) => $.session.start({ source: 'startup', cwd: '/repo', surface: 'desktop', isInteractive: true } as never)
const write = async ($: Engine, title: string) => {
  await $.classic.UserPromptSubmit({ hook_event_name: 'UserPromptSubmit', prompt: 'hi', session_title: title } as never)
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } } as never)
}
const alts = async ($: Engine) => {
  const props = { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 20, bodyColumns: 110, scroll: { offset: 0, bodyRows: 20 }, view: {} }
  const ui = await $.ui.mount({ plugin: 'agent-orbs', surface: 'desktop', component: 'AbovePrompt', props } as never)
  return (await ui.findAll({ type: 'Svg' })).map(x => String(x.props.alt)).filter(x => !/^\w+$/.test(x))
}

test('a chat tells its name, its task list and its end, and leaves when it is closed', async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = host(on, store)
  await open($)
  await clock.advance(1000)
  expect(store.size).toBe(0)
  await write($, 'photo-app')
  await $.turn.start({ text: 'hi', turnId: 't1' } as never)
  await $.tool.call({ tool: PLAN, items: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }] } as never)
  await clock.advance(1000)
  expect(store.get('chat:me')).toMatchObject({ title: 'photo-app', turn: { state: 'working', steps: ['now', 'next'] } })
  // An agent that reports back starts a turn, and the list goes on.
  await $.turn.start({ text: '', turnId: 't2' } as never)
  await clock.advance(1000)
  expect(store.get('chat:me')).toMatchObject({ turn: { steps: ['now', 'next'] } })
  await $.turn.complete({ reason: 'answer', answer: '' } as never)
  await clock.advance(1000)
  expect(store.get('chat:me')).toMatchObject({ turn: { state: 'done' } })
  // An ordinary chat shows nothing of its own turn.
  expect(await alts($)).toEqual([])
  await $.session.end({ reason: 'exit' } as never)
  expect(store.has('chat:me')).toBe(false)
})

test('a chat that shows all lists every chat with its agents, and drops the finished ones', async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = host(on, store)
  await open($)
  await write($, 'overview')
  await $.command.run({ command: 'orbs', args: 'all' } as never)
  store.set('chat:one', chat('photo-app', { agents: [agent('Test the page'), agent('Read the code', { status: 'done', endedAt: NOW - 5000 })] }))
  store.set('chat:two', chat('budget-app', { turn: turn({ steps: ['done', 'now', 'next', 'next'] }) }))
  await clock.advance(1000)
  expect(await alts($)).toEqual([
    'photo-app: working, 1/2, 79%',
    '1. Test the page, haiku 5.5, Starting, ~58%, 0:21',
    '2. Read the code, haiku 5.5, done, 100%, 0:15',
    'next chat',
    'budget-app: working, 1/4, 38%',
  ])
  store.set('chat:one', chat('photo-app', { turn: turn({ state: 'done', endedAt: NOW + 2000 }) }))
  store.set('chat:two', chat('budget-app', { askingFor: 'Bash' }))
  await clock.advance(3000)
  expect(await alts($)).toEqual(['budget-app: asking, 1:04', 'next chat', 'photo-app: done, 1:02, 100%'])
  // A finished chat goes away by itself, also when nothing else moves.
  store.delete('chat:two')
  await clock.advance(6 * 60_000)
  expect(await alts($)).toEqual([])
})

test('a message in the chat that shows all clears the finished chats and keeps the busy ones', async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = host(on, store)
  await open($)
  await write($, 'overview')
  await $.command.run({ command: 'orbs', args: 'all' } as never)
  store.set('chat:one', chat('one', { turn: turn({ state: 'failed', endedAt: NOW + 1 }) }))
  store.set('chat:two', chat('two'))
  await clock.advance(1000)
  expect(await alts($)).toEqual(['two: working, 1:01', 'next chat', 'one: failed, 1:00, 100%'])
  await write($, 'overview')
  expect(await alts($)).toEqual(['two: working, 1:01'])
})

test('a chat that ends with a question waits in amber, also after a message in the chat that shows it', async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = host(on, store)
  await open($)
  await write($, 'photo-app')
  await $.turn.start({ text: 'hi', turnId: 't1' } as never)
  await clock.advance(1000)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Shall I push it?' } as never)
  await clock.advance(1000)
  expect(store.get('chat:me')).toMatchObject({ turn: { state: 'asking' } })
  const asking = store.get('chat:me') as Chat
  const moods = (at: number, clearedAt: number) => groupsOf([asking], at, clearedAt).groups.map(g => g.mood)
  expect(moods(NOW + 10 * 60_000, NOW + 60_000)).toEqual(['asking'])
  expect(moods(NOW + 90 * 60_000, 0)).toEqual([])
})

test('a cleared chat starts over, and keeps its name', async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = host(on, store)
  await open($)
  await write($, 'photo-app')
  await $.turn.start({ text: 'hi', turnId: 't1' } as never)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Done.' } as never)
  await clock.advance(1000)
  expect(store.has('chat:me')).toBe(true)
  await $.session.end({ reason: 'clear' } as never)
  store.clear()
  await clock.advance(2000)
  expect([...store]).toEqual([['title:me', 'photo-app']])
})

test('a message sent while Claude works keeps its task list', async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = host(on, store)
  await open($)
  await $.turn.start({ text: 'hi', turnId: 't1' } as never)
  await $.tool.call({ tool: PLAN, items: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }] } as never)
  await write($, 'photo-app')
  await $.tool.call({ tool: PLAN, advance: true } as never)
  await clock.advance(1000)
  expect(store.get('chat:me')).toMatchObject({ turn: { steps: ['done', 'now'] } })
})

test('any chat can be told to show all chats, or only its own', async ($, on) => {
  const store = new Map<string, unknown>([['chat:one', chat('one')]])
  const clock = host(on, store)
  await open($)
  await clock.advance(1000)
  expect(await alts($)).toEqual([])
  await $.command.run({ command: 'orbs', args: 'all' } as never)
  expect((await alts($))[0]).toContain('one: working')
  await $.command.run({ command: 'orbs', args: 'mine' } as never)
  expect(await alts($)).toEqual([])
})

test('a closed chat, an old one and an unfinished job do not linger', () => {
  const titles = (list: Chat[]) => groupsOf(list, NOW, 0).groups.map(g => `${g.title} ${g.mood}`)
  expect(titles([chat('crashed', { seenAt: NOW - 200_000 })])).toEqual([])
  expect(titles([chat('yesterday', { turn: turn({ state: 'done', endedAt: NOW - 400_000 }) })])).toEqual([])
  const flow = { title: 'Job', total: 3, done: 1, phase: 'delegate', isFinished: false, startedAt: NOW - 50_000 } as const
  const agents = [agent('a', { status: 'done', endedAt: NOW - 1000 })]
  expect(titles([chat('job', { flow, agents, turn: turn({ state: 'done', endedAt: NOW }) })])).toEqual(['job done'])
  // All its agents are back, and Claude is still at it.
  expect(titles([chat('busy', { agents })])).toEqual(['busy working'])
})

test('more chats than fit are counted', () => {
  const { groups, more } = groupsOf(Array.from({ length: 7 }, (_, i) => chat(`c${i}`)), NOW, 0)
  expect(groups.length).toBe(5)
  expect(more).toBe('2 more chats')
})

test('the task list follows every way Claude moves it', () => {
  expect(followSteps(['now', 'next', 'next'], { advance: true })).toEqual(['done', 'now', 'next'])
  expect(followSteps(['now', 'next', 'next'], { done: [1, 2], start: 3 })).toEqual(['done', 'done', 'now'])
})

test('a chat that shows all still does after /clear gave it a new id', async ($, on) => {
  const store = new Map<string, unknown>([['chat:one', chat('one')]])
  let id = 'me'
  const clock = host(on, store, () => id)
  await open($)
  await $.command.run({ command: 'orbs', args: 'all' } as never)
  await $.session.end({ reason: 'clear' } as never)
  id = 'new'
  await clock.advance(1000)
  expect((await alts($))[0]).toContain('one: working')
  expect([store.has('all:me'), store.get('all:new')]).toEqual([false, true])
})

test('what a crashed chat left behind is removed when a later chat starts', async ($, on) => {
  const store = new Map<string, unknown>([['chat:old', chat('old', { seenAt: NOW - 25 * 60 * 60_000 })], ['chat:new', chat('new')]])
  host(on, store)
  await open($)
  expect([...store.keys()]).toEqual(['chat:new'])
})
