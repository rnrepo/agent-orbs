// The drawings of the band above the message box: SVG images, for an agent its sign and its row.

import { filmOf, SIGN } from './signs'

export type Mood = 'working' | 'asking' | 'failed' | 'done'

const COLORS: Record<Mood, { lit: string; head: string; text: string }> = {
  working: { lit: '#8d95a5', head: '#f2f5fa', text: '#b9c0cd' },
  asking: { lit: '#c47d28', head: '#ffc070', text: '#dd953f' },
  failed: { lit: '#c0443d', head: '#ff8078', text: '#e2655e' },
  done: { lit: '#3f9e5b', head: '#86f2a0', text: '#4fb56d' },
}
const GLYPH: Record<Mood, string> = { working: '●', asking: '?', failed: '!', done: '✓' }

const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif"

/**
 * In every row, so it is kept short. A running row is redrawn every second,
 * so its loop lasts one second.
 */
const STYLE = `<style>
.t{fill:#1f1f1f}.s{fill:#6b6b68}.m{fill:#9a9a96}
@media (prefers-color-scheme: dark){.t{fill:#ececec}.s{fill:#a8a8a4}.m{fill:#83837f}}
.head{animation:p 1s ease-in-out infinite}
@keyframes p{50%{opacity:.55}}
@media (prefers-reduced-motion: reduce){.head{animation:none}}
</style>`

const xml = (s: string): string =>
  s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

const WIDE = /[\u1100-\u115F\u2E80-\u9FFF\uAC00-\uD7A3\uF900-\uFAFF\uFF01-\uFF60\u{1F300}-\u{1FAFF}]/u

/** Roughly how wide text is, in pixels: an image cannot measure its own. */
const widthOf = (s: string, size: number): number =>
  [...s].reduce((w, ch) => w + (WIDE.test(ch) ? 1 : /[\s.,:;'|!il1()[\]]/.test(ch) ? 0.3 : /[A-Zmw@%]/.test(ch) ? 0.72 : 0.56) * size, 0)

const fit = (s: string, size: number, max: number): string => {
  if (widthOf(s, size) <= max) return s
  let out = ''
  for (const ch of s) {
    if (widthOf(`${out}${ch}…`, size) > max) break
    out += ch
  }
  return `${out}…`
}

const text = (s: string, x: number, y: number, size: number, look: string): string =>
  `<text x="${x.toFixed(1)}" y="${y}" font-family="${FONT}" font-size="${size}" font-variant-numeric="tabular-nums" ${look}>${xml(s)}</text>`

const svg = (w: number, h: number, body: string, left = 0): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w - left}" height="${h}" viewBox="${left} 0 ${w - left} ${h}">${STYLE}${body}</svg>`

const SEG_W = 5
const SEG_H = 4
const SEG_STEP = 8

/** A row of small segments round the line `y`, brighter toward a softly glowing head. */
const segments = (x: number, y: number, w: number, share: number, mood: Mood): string => {
  const { lit: base, head: bright } = COLORS[mood]
  const count = Math.max(1, Math.floor((w + SEG_STEP - SEG_W) / SEG_STEP))
  // Only a finished bar is full.
  const lit = share >= 1 ? count : Math.min(count - 1, Math.max(share > 0 ? 1 : 0, Math.round(count * share)))
  const seg = (i: number, look: string): string =>
    `<rect x="${x + i * SEG_STEP}" y="${y - SEG_H / 2}" width="${SEG_W}" height="${SEG_H}" rx="1" ${look}/>`
  const off = Array.from({ length: count - lit }, (_, i) => seg(lit + i, 'class="m" opacity="0.32"')).join('')
  if (!lit) return off
  const on = Array.from({ length: lit }, (_, i) => seg(i, `opacity="${(0.45 + (0.55 * (i + 1)) / lit).toFixed(2)}"`)).join('')
  const head = mood === 'done' ? '' : seg(lit - 1, `fill="${bright}"`)
  // The glow is a blurred copy underneath, so the segments stay sharp.
  return `${off}<defs><filter id="g" x="-20%" y="-400%" width="140%" height="900%"><feGaussianBlur stdDeviation="2"/></filter><filter id="h" x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="2.2"/></filter></defs>
<g filter="url(#g)" fill="${base}" opacity="${mood === 'done' ? 0.15 : 0.3}">${on}</g>${head ? `<g filter="url(#h)" opacity="0.8">${head}</g>` : ''}<g fill="${base}">${on}</g>${head ? `<g class="head">${head}</g>` : ''}`
}

/**
 * What an agent's row starts with. An image of its own that stays the same until the
 * mood changes, since a new image would start its film again.
 */
export const signOf = (w: number, barX: number, mood: Mood): string => {
  const x = indentOf(w, barX)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${x + SIGN}" height="${SIGN}" viewBox="${-x} 0 ${x + SIGN} ${SIGN}">${filmOf(mood)}</svg>`
}

const TITLE_H = 20
const ROW_H = SIGN
/** Where a row's strip starts, after its sign and number. */
const STRIP = 41
const TITLE_SIZE = 13
const NAME_SIZE = 12

/** Where the bars start: after the longest title, so that the bars of several chats line up. */
export const barStart = (w: number, titles: string[]): number =>
  Math.round(16 + Math.max(...titles.map(t => widthOf(fit(t, TITLE_SIZE, w * 0.28), TITLE_SIZE))) + 16)

/** The agents' rows start there too, or at the edge of a narrow band. */
const indentOf = (w: number, barX: number): number => (w < 480 ? 0 : barX)

export const titleRow = (w: number, barX: number, title: string, mood: Mood, share: number, percent: string, label: string): string => {
  const words = fit(title, TITLE_SIZE, w * 0.28)
  const labelX = w - 44
  const barW = labelX - widthOf(label, 11.5) - 12 - barX
  return svg(
    w,
    TITLE_H,
    `${text(GLYPH[mood], 5, 14, mood === 'working' ? 9 : 12, `font-weight="700" text-anchor="middle" fill="${COLORS[mood].text}"`)}
${text(words, 16, 14.5, TITLE_SIZE, 'class="t" font-weight="500"')}
${segments(barX, 10, barW, share, mood)}
${text(label, labelX, 14, 11.5, `text-anchor="end" fill="${COLORS[mood].text}"`)}
${text(percent, w, 14, 11.5, 'class="m" text-anchor="end"')}`,
  )
}

export type Row = {
  number: number
  name: string
  model: string
  /** What it is doing, or how it ended. */
  activity: string
  mood: Mood
  share: number
  percent: string
  time: string
}

/** The rest of an agent's row, to the right of its sign. */
export const agentRow = (w: number, barX: number, row: Row): string => {
  const x = indentOf(w, barX)
  const stripX = x + STRIP
  const stripW = w - stripX
  const { lit, text: tone } = COLORS[row.mood]
  const timeX = w - 10
  const percentX = timeX - 38
  const barW = stripW > 400 ? 93 : 45
  const ownX = percentX - 38 - barW
  // The name first, then what it is doing, then the model: a narrow row loses them in the opposite order.
  let at = stripX + 20
  const room = ownX - 10 - at
  const name = fit(row.name, NAME_SIZE, row.activity ? Math.max(room * 0.6, room - widthOf(row.activity, 11) - 10) : room)
  const model = `(${row.model})`
  const activityW = row.activity ? Math.min(widthOf(row.activity, 11), room * 0.4) + 12 : 0
  const hasModel = widthOf(name, NAME_SIZE) + 6 + widthOf(model, 11) + activityW <= room
  const parts = [text(name, at, 14.5, NAME_SIZE, 'class="t"')]
  at += widthOf(name, NAME_SIZE) + 6
  if (hasModel) {
    parts.push(text(model, at, 14.5, 11, 'class="s"'))
    at += widthOf(model, 11) + 6
  }
  const left = ownX - 10 - at - 4
  if (row.activity && left > 20) parts.push(text(fit(row.activity, 11, left), at + 4, 14.5, 11, `fill="${tone}"`))
  return svg(
    w,
    ROW_H,
    `${text(String(row.number), x + SIGN + 3, 14.5, 11.5, 'class="s"')}
<rect x="${stripX}" y="1" width="${stripW}" height="${ROW_H - 2}" rx="${(ROW_H - 2) / 2}" fill="${lit}" opacity="${row.mood === 'asking' ? 0.24 : 0.15}"/>
<circle cx="${stripX + 11}" cy="${ROW_H / 2}" r="3" fill="${tone}"/>${parts.join('')}
${segments(ownX, ROW_H / 2, barW, row.share, row.mood)}
${text(row.percent, percentX, 14.5, 11, 'class="s" text-anchor="end"')}${text(row.time, timeX, 14.5, 11, 'class="m" text-anchor="end"')}`,
    x + SIGN,
  )
}

export const moreRow = (w: number, barX: number, count: number, words: string): string => {
  const x = indentOf(w, barX)
  return svg(
    w,
    ROW_H,
    `<g class="m">${[7.5, 10.5, 13.5].map(cx => `<circle cx="${x + cx}" cy="${ROW_H / 2}" r="0.9"/>`).join('')}</g>${text(`+${count}`, x + SIGN + 2, 14.5, 11, 'class="m"')}
<rect class="m" x="${x + STRIP}" y="1" width="${w - x - STRIP}" height="${ROW_H - 2}" rx="${(ROW_H - 2) / 2}" opacity="0.12"/>${text(words, x + STRIP + 12, 14.5, 11, 'class="s"')}`,
  )
}

/** A thin line between two chats. */
export const divider = (w: number): string => svg(w, 9, `<rect class="m" x="0" y="4" width="${w}" height="1" opacity="0.25"/>`)
