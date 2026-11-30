import {
  boxToCanvas,
  canRedo,
  canUndo,
  emptyHistory,
  hasInk,
  inkBottom,
  inkLines,
  historyReducer,
  MAX_HISTORY,
  planExport,
  readOnlyRows,
  snapToInk,
  type History,
  type HistoryAction,
  type Stroke,
} from './drawingHistory'

const stroke = (x: number, y: number, erase = false): Stroke => ({
  points: [
    { x, y, pressure: 0.5 },
    { x: x + 10, y: y + 5, pressure: 0.5 },
  ],
  erase,
})

const run = (...actions: HistoryAction[]): History => actions.reduce(historyReducer, emptyHistory)
const add = (s: Stroke): HistoryAction => ({ type: 'add', stroke: s })

describe('historyReducer', () => {
  const a = stroke(0, 0)
  const b = stroke(50, 50)
  const c = stroke(80, 80)

  it('adds strokes and undoes them one by one', () => {
    const h = run(add(a), add(b), { type: 'undo' })
    expect(h.present).toEqual([a])
    expect(canUndo(h)).toBe(true)
    expect(canRedo(h)).toBe(true)
  })

  it('redo restores the undone stroke', () => {
    const h = run(add(a), add(b), { type: 'undo' }, { type: 'redo' })
    expect(h.present).toEqual([a, b])
    expect(canRedo(h)).toBe(false)
  })

  it('a new stroke clears the redo stack', () => {
    const h = run(add(a), add(b), { type: 'undo' }, add(c))
    expect(h.present).toEqual([a, c])
    expect(canRedo(h)).toBe(false)
  })

  it('clear is undoable and redoable', () => {
    const cleared = run(add(a), add(b), { type: 'clear' })
    expect(cleared.present).toEqual([])
    const restored = historyReducer(cleared, { type: 'undo' })
    expect(restored.present).toEqual([a, b])
    expect(historyReducer(restored, { type: 'redo' }).present).toEqual([])
  })

  it('clearing an empty sheet changes nothing', () => {
    expect(run({ type: 'clear' })).toBe(emptyHistory)
  })

  it('undo/redo on empty stacks are no-ops', () => {
    expect(run({ type: 'undo' })).toBe(emptyHistory)
    expect(run({ type: 'redo' })).toBe(emptyHistory)
  })

  it('keeps at most MAX_HISTORY undo steps', () => {
    let h = emptyHistory
    for (let i = 0; i < MAX_HISTORY + 50; i++) h = historyReducer(h, add(stroke(i, 0)))
    expect(h.past).toHaveLength(MAX_HISTORY)
    expect(h.present).toHaveLength(MAX_HISTORY + 50) // nothing drawn is lost, only old undo steps
  })

  it('hasInk ignores erasers', () => {
    expect(hasInk([])).toBe(false)
    expect(hasInk([stroke(0, 0, true)])).toBe(false)
    expect(hasInk([stroke(0, 0, true), a])).toBe(true)
  })
})

describe('planExport', () => {
  const canvas = { width: 800, height: 600 }

  it('returns null if nothing was written', () => {
    expect(planExport([], canvas)).toBeNull()
    expect(planExport([stroke(10, 10, true)], canvas)).toBeNull()
  })

  it('crops to the written area plus margin, inside the canvas', () => {
    const plan = planExport([stroke(300, 200), stroke(500, 300)], canvas)!
    expect(plan.x).toBeGreaterThan(200)
    expect(plan.x).toBeLessThan(300)
    expect(plan.x + plan.width).toBeLessThanOrEqual(canvas.width)
    expect(plan.y + plan.height).toBeLessThanOrEqual(canvas.height)
    expect(plan.width).toBeLessThan(canvas.width)
    expect(plan.outWidth).toBe(Math.round(plan.width * plan.scale))
  })

  it('ignores eraser strokes for the crop', () => {
    const only = planExport([stroke(300, 200)], canvas)
    const withEraser = planExport([stroke(300, 200), stroke(10, 10, true)], canvas)
    expect(withEraser).toEqual(only)
  })

  it('clamps at the canvas border and keeps a minimum size', () => {
    const plan = planExport([stroke(2, 2)], canvas)!
    expect(plan.x).toBe(0)
    expect(plan.y).toBe(0)
    expect(plan.width).toBeGreaterThanOrEqual(120)
  })

  it('limits the long edge to 1600 px', () => {
    const plan = planExport([stroke(0, 0), stroke(3900, 100)], { width: 4000, height: 600 })!
    expect(Math.max(plan.outWidth, plan.outHeight)).toBeLessThanOrEqual(1600)
  })
})

describe('boxToCanvas', () => {
  it('maps a normalised box of the cropped image back to canvas px', () => {
    const plan = { x: 100, y: 40, width: 400, height: 200 }
    expect(boxToCanvas([500, 250, 1000, 750], plan)).toEqual({
      x0: 200,
      x1: 400,
      top: 140,
      y: 240,
    })
  })
})

describe('inkBottom / readOnlyRows', () => {
  it('finds the lowest pen point and ignores erasing', () => {
    expect(inkBottom([])).toBe(0)
    expect(inkBottom([stroke(0, 100), stroke(0, 300, true), stroke(0, 200)])).toBe(205)
  })

  it('rounds up to Karo rows, adds slack and clamps', () => {
    const o = { karo: 20, slack: 3, minRows: 8, maxRows: 60 }
    expect(readOnlyRows(410, o)).toBe(24)
    expect(readOnlyRows(0, o)).toBe(8)
    expect(readOnlyRows(5000, o)).toBe(60)
  })
})

describe('inkLines / snapToInk', () => {
  const at = (x: number, y: number, h = 20, w = 30): Stroke => ({
    points: [
      { x, y, pressure: 0.5 },
      { x: x + w, y: y + h, pressure: 0.5 },
    ],
    erase: false,
  })
  // three lines (like the screenshot): y 40-60, 140-160, 240-260; a dot and a bar belong to line 1
  const strokes = [
    at(100, 40),
    at(150, 42, 18),
    at(300, 30, 40, 2), // tall bar next to line 1
    at(100, 140),
    at(160, 142, 16, 60),
    at(100, 240),
    at(400, 52, 0, 0), // dot
    { ...at(0, 500), erase: true },
  ]

  it('groups strokes into lines top to bottom and ignores erasing', () => {
    const lines = inkLines(strokes)
    expect(lines).toHaveLength(3)
    expect(lines[0]).toMatchObject({ left: 100, right: 400, top: 30, bottom: 70 })
    expect(lines[1]).toMatchObject({ left: 100, right: 220 })
    expect(lines[2]!.top).toBe(240)
    expect(inkLines([])).toEqual([])
  })

  it('takes position and extent from the ink, the box only picks the line', () => {
    const lines = inkLines(strokes)
    // box roughly on line 2 but shifted down and too far right
    const snapped = snapToInk({ x0: 120, x1: 500, top: 150, y: 175 }, lines)
    expect(snapped).toEqual({ x0: 120, x1: 220, bottom: 160, mid: 150, lineRight: 220 })
  })

  it('uses the whole line when the box does not hit it horizontally', () => {
    const lines = inkLines(strokes)
    expect(snapToInk({ x0: 600, x1: 700, top: 140, y: 160 }, lines)).toMatchObject({
      x0: 100,
      x1: 220,
    })
  })

  it('prefers the line with the largest overlap and gives up without a plausible line', () => {
    const lines = inkLines(strokes)
    expect(snapToInk({ x0: 0, x1: 900, top: 100, y: 250 }, lines)).toMatchObject({ bottom: 160 })
    expect(snapToInk({ x0: 0, x1: 900, top: 330, y: 380 }, lines)).toBeNull()
    expect(snapToInk({ x0: 0, x1: 900, top: 0, y: 10 }, [])).toBeNull()
  })
})
