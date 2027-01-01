import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { filmOf, FILMS, SIGN } from './signs'

const PROGRESS = 'mcp__agent-orbs__progress'
const STEP = 'mcp__agent-orbs__step'

let made = 0
async function start($: Engine, name: string) {
  const id = `a${++made}`
  await $.agent.spawn({ prompt: 'x', description: name, subagentType: 'general-purpose', tool_use_id: `t-${id}`, wanted: id } as never)
  return id
}
const end = ($: Engine, agentId: string, reason = 'answer') => $.turn.complete({ agentId, reason, answer: '' } as never)
const say = ($: Engine, kind: string) => $.prompt.submit({ text: 'hi', wait: false, origin: { kind } } as never)

function host(on: On) {
  on('agent.spawn', (_, e) => ({ agentId: (e as unknown as { wanted: string }).wanted, model: 'claude-haiku-5-5' }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  on('tool.register', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.start', () => ({ cwd: '/repo' }) as never)
  on('prompt.submit', (_, e) => ({ text: e.text }) as never)
  return mock.clock(on, { now: 1_000_000 })
}

async function mount($: Engine, surface = 'desktop') {
  const props = { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 20, bodyColumns: 110, scroll: { offset: 0, bodyRows: 20 }, view: {} }
  return $.ui.mount({ plugin: 'agent-orbs', surface, component: 'AbovePrompt', props } as never)
}
/** What each line says, without the signs the agents' rows start with. */
const alts = async ($: Engine) =>
  (await (await mount($)).findAll({ type: 'Svg' })).map(x => String(x.props.alt)).filter(x => !/^\w+$/.test(x))

test('the bar shows by itself while agents work, with a row for each', async ($, on) => {
  const clock = host(on)
  await $.session.start({ source: 'startup', cwd: '/repo', surface: 'desktop', isInteractive: true } as never)
  expect(await alts($)).toEqual([])
  const first = await start($, 'Read the code')
  await start($, 'Count files')
  await $.tool.call({ tool: STEP, agentId: first, total: 4, done: 1, note: 'Looking' } as never)
  expect(await alts($)).toEqual([
    'Agents: working, 0/2, 13%',
    '1. Read the code, haiku 5.5, Looking, 25%, 0:00',
    '2. Count files, haiku 5.5, Starting, ~0%, 0:00',
  ])
  await clock.advance(60_000)
  expect((await alts($))[2]).toBe('2. Count files, haiku 5.5, Starting, ~50%, 1:00')
})

test('an agent that waits for approval turns amber until its call is over', async ($, on) => {
  host(on)
  let id = ''
  let during: string[] = []
  on('classic.PermissionRequest', () => ({}) as never)
  on('tool.call', { tool: 'Bash' }, async () => {
    await $.classic.PermissionRequest({ hook_event_name: 'PermissionRequest', agent_id: id, tool_name: 'Bash', tool_input: {} } as never)
    during = await alts($)
    return { result: 'ok' } as never
  })
  id = await start($, 'Build')
  await $.tool.call({ tool: 'Bash', agentId: id, command: 'x' } as never)
  expect(during[0]).toContain('asking')
  expect(during[1]).toContain('Needs approval')
  expect((await alts($))[0]).toContain('working')
  expect((await alts($))[1]).toContain('Bash')
})

test('a question to the person turns the bar amber until it is answered', async ($, on) => {
  host(on)
  let during = ''
  on('tool.call', { tool: 'AskUserQuestion' }, async () => {
    during = (await alts($))[0] ?? ''
    return { result: 'ok' } as never
  })
  await start($, 'Build')
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as never)
  expect(during).toContain('asking')
  expect((await alts($))[0]).toContain('working')
})

test('the finished bar stays until the next message from the person', async ($, on) => {
  const clock = host(on)
  const id = await start($, 'One')
  await clock.advance(9000)
  await say($, 'composer')
  expect((await alts($)).length).toBe(2)
  await clock.advance(1)
  await end($, id)
  await say($, 'task-notification')
  expect(await alts($)).toEqual(['Agents: done, 0:09, 100%', '1. One, haiku 5.5, done, 100%, 0:09'])
  await say($, 'composer')
  expect(await alts($)).toEqual([])
  await clock.advance(1000)
  await start($, 'Two')
  expect((await alts($)).length).toBe(2)
})

test('a failed or stopped agent says so', async ($, on) => {
  host(on)
  const [one, two] = [await start($, 'One'), await start($, 'Two')]
  await end($, one, 'error')
  expect((await alts($))[0]).toContain('working')
  await end($, two, 'aborted')
  const drawn = await alts($)
  expect(drawn[0]).toContain('failed')
  expect(drawn[1]).toContain('Failed')
  expect(drawn[2]).toContain('Stopped')
})

test('a reported job counts its own parts and those the agents finished', async ($, on) => {
  host(on)
  expect(await $.tool.call({ tool: PROGRESS, title: 'Job', total: 4, done: 0 } as never)).toMatchObject({ result: 'ok: 0/4' })
  const id = await start($, 'One')
  await $.tool.call({ tool: STEP, agentId: id, total: 2, done: 1 } as never)
  expect((await alts($))[0]).toBe('Job: working, 0/4, 13%')
  await end($, id)
  expect((await alts($))[0]).toBe('Job: working, 1/4, 25%')
  await $.tool.call({ tool: PROGRESS, done: 3 } as never)
  expect((await alts($))[0]).toBe('Job: working, 3/4, 75%')
  expect(await $.tool.call({ tool: PROGRESS, agentId: id, title: 'Hijacked', finished: true } as never)).toMatchObject({ result: 'ignored: only the main session reports the job' })
  expect(await $.tool.call({ tool: PROGRESS, finished: true } as never)).toMatchObject({ result: 'ok: Done' })
  expect((await alts($))[0]).toBe('Job: done, 0:00, 100%')
})

test('values outside the tool’s limits cannot break the drawing', async ($, on) => {
  host(on)
  await $.tool.call({ tool: PROGRESS, title: '<b>'.repeat(99), total: 1e9, done: -4, phase: '__proto__' } as never)
  const drawn = await (await mount($)).find({ type: 'Svg' })
  expect(String(drawn?.props.alt)).toContain('0/200')
  expect(String(drawn?.props.source)).not.toContain('<b>')
})

test('the dismiss hides the bar, and /orbs or the next agents show it again', async ($, on) => {
  const clock = host(on)
  const id = await start($, 'One')
  await (await mount($)).press({ key: 'progress-dismiss' })
  expect(await alts($)).toEqual([])
  await $.command.run({ command: 'orbs', args: '' } as never)
  expect((await alts($)).length).toBe(2)
  await $.command.run({ command: 'orbs', args: '' } as never)
  expect(await alts($)).toEqual([])
  await end($, id)
  await clock.advance(1000)
  await start($, 'Two')
  expect((await alts($))[1]).toContain('1. Two')
})

test('many agents are counted rather than drawn, and the ones at work come first', async ($, on) => {
  host(on)
  const ids = []
  for (let i = 1; i <= 9; i++) ids.push(await start($, `Agent ${i}`))
  for (const id of ids.slice(0, 4)) await end($, id)
  const drawn = await alts($)
  expect(drawn.length).toBe(7)
  expect(drawn[1]).toContain('5. Agent 5')
  expect(drawn[6]).toBe('4 more agents · 4 done')
})

test('the terminal gets the same in text', async ($, on) => {
  host(on)
  await start($, 'One')
  const ui = await mount($, 'terminal')
  expect((await ui.findAll({ type: 'Svg' })).length).toBe(0)
  expect(await ui.find({ type: 'Text', text: /1\. One/ })).toBeDefined()
})

test('an agent’s sign stays the same picture until its mood changes, so its loop is never cut short', async ($, on) => {
  const clock = host(on)
  await $.session.start({ source: 'startup', cwd: '/repo', surface: 'desktop', isInteractive: true } as never)
  const id = await start($, 'Read the code')
  await start($, 'Count files')
  const signs = async () =>
    (await (await mount($)).findAll({ type: 'Svg' })).filter(x => /^\w+$/.test(String(x.props.alt))).map(x => ({ mood: x.props.alt, source: String(x.props.source) }))
  const [first] = await signs()
  await clock.advance(1000)
  expect(await signs()).toEqual([first, first])
  expect(first?.mood).toBe('working')
  // Every row carries it, and the app takes no drawing of more than 131072 characters.
  expect(first!.source.length).toBeLessThan(60_000)
  await end($, id)
  const [done, other] = await signs()
  expect(done?.source).toContain(FILMS.done.webp)
  expect(other).toEqual(first)
  await clock.advance(4000)
  expect((await signs())[0]).toEqual(done)
})

test('every sign is one film, moved on by whole frames', async () => {
  for (const [mood, { frames, webp }] of Object.entries(FILMS)) {
    // The size the picture itself states, in the head of a lossless WebP.
    const bytes = Uint8Array.from(atob(webp), c => c.charCodeAt(0))
    const head = String.fromCharCode(...bytes).indexOf('VP8L') + 9
    const bits = bytes[head]! | (bytes[head + 1]! << 8) | (bytes[head + 2]! << 16) | (bytes[head + 3]! << 24)
    expect([(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]).toEqual([SIGN, SIGN * frames])
    expect(filmOf(mood as keyof typeof FILMS)).toContain(`steps(${frames})`)
    // The app freezes an endless animation while the system is set to reduce motion.
    expect(filmOf(mood as keyof typeof FILMS)).not.toContain('infinite')
  }
})

test('/orbs demo shows every mood until the next message', async ($, on) => {
  host(on)
  await $.command.run({ command: 'orbs', args: 'demo' } as never)
  const moods = (await (await mount($)).findAll({ type: 'Svg' })).map(x => String(x.props.alt)).filter(x => /^\w+$/.test(x))
  expect(moods).toEqual(['working', 'asking', 'failed', 'done'])
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } } as never)
  expect(await alts($)).toEqual([])
  // Claude can show it too, without starting a job.
  await $.tool.call({ tool: PROGRESS, demo: true } as never)
  expect((await alts($)).length).toBe(5)
  await $.tool.call({ tool: PROGRESS, demo: false } as never)
  expect(await alts($)).toEqual([])
})

test('the preview hides no real agent, and swallows no job', async ($, on) => {
  host(on)
  await $.tool.call({ tool: PROGRESS, demo: true } as never)
  await start($, 'Real one')
  const both = await alts($)
  expect(both[0]).toContain('Preview')
  expect(both.at(-1)).toContain('Real one')
  await $.tool.call({ tool: PROGRESS, title: 'Ship it', total: 4, done: 1, demo: false } as never)
  expect((await alts($))[0]).toBe('Ship it: working, 1/4, 25%')
})
