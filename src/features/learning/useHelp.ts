import { useState } from 'react'
import {
  fetchHint,
  requestStepHint,
  revealSolutionStep,
  type RevealedStep,
  type StepHintResult,
} from './api'

type AiHint = Extract<StepHintResult, { status: 'hint' }>

export type HelpEntry =
  | ({ kind: 'ai' } & Pick<
      AiHint,
      'hint' | 'targetStep' | 'revealIndex' | 'lastStep' | 'onReferencePath'
    >)
  | { kind: 'static'; number: number; text: string }
  | ({ kind: 'step'; number: number } & RevealedStep)

/** Where the AI help gets its picture from (null = nothing to look at, e.g. empty sheet). */
export type HelpSource = {
  kind: 'drawing' | 'photo'
  /** Changes whenever the drawing/photo changes: an unchanged picture is not sent again. */
  version: string | number
  getImage: () => string | null
} | null

const MAX_PREVIOUS_HINTS = 3

const unreadableText =
  'Ich kann deine Rechnung noch nicht sicher lesen. Schreib etwas größer – oder nimm einen normalen Hinweis.'
const noWorkText = 'Dazu habe ich gerade keinen passenden Tipp. Nimm einen normalen Hinweis.'
const finishedText = 'Sieht fertig aus – gib deine Lösung ab.'

/**
 * State and actions of the help below the task ("Wo hänge ich?", static hints, revealing steps).
 * Lives in the exercise card (one instance per exercise), so the tool bar button can use it too.
 */
export function useHelp({
  exerciseId,
  partIndex,
  source,
}: {
  exerciseId: string
  partIndex?: number
  source: HelpSource
}) {
  const [entries, setEntries] = useState<HelpEntry[]>([])
  const [busy, setBusy] = useState<'ai' | 'static' | 'step' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [aiFailed, setAiFailed] = useState(false) // fall back to static hints
  const [askedVersion, setAskedVersion] = useState<string | number | null>(null)
  const [noMoreStatic, setNoMoreStatic] = useState(false)
  const [next, setNext] = useState({ index: 0, number: 1 }) // next step in order
  const [done, setDone] = useState(false) // last step revealed

  const staticCount = entries.filter((e) => e.kind === 'static').length
  const revealed = new Set(entries.flatMap((e) => (e.kind === 'step' ? [e.index] : [])))
  const lastAi = entries.findLast((e) => e.kind === 'ai')
  // "Schritt n anzeigen": the step of the latest AI hint, otherwise the next one in order.
  const offer = done
    ? null
    : lastAi && lastAi.kind === 'ai' && !revealed.has(lastAi.revealIndex)
      ? { index: lastAi.revealIndex, number: lastAi.targetStep }
      : entries.length > 0
        ? next
        : null
  const unchanged = source !== null && askedVersion === source.version
  const canAskAi = source !== null && !aiFailed && !unchanged

  async function askStatic() {
    if (busy || noMoreStatic) return
    setBusy('static')
    setNotice(null)
    try {
      const text = await fetchHint(exerciseId, staticCount, partIndex)
      if (text) setEntries((e) => [...e, { kind: 'static', number: staticCount + 1, text }])
      else setNoMoreStatic(true)
    } catch {
      setNotice('Der Hinweis konnte nicht geladen werden. Versuch es noch einmal.')
    } finally {
      setBusy(null)
    }
  }

  async function askAi() {
    if (busy || !source || unchanged) return
    if (aiFailed) return askStatic()
    const image = source.getImage()
    if (!image) return askStatic()
    setBusy('ai')
    setNotice(null)
    setAskedVersion(source.version)
    try {
      const previousHints = entries
        .flatMap((e) => (e.kind === 'ai' ? [e.hint] : []))
        .slice(-MAX_PREVIOUS_HINTS)
      const res = await requestStepHint({
        exerciseId,
        image,
        kind: source.kind,
        ...(partIndex !== undefined && { partIndex }),
        previousHints,
      })
      if (res.status === 'hint') {
        const { status: _status, ...hint } = res
        setEntries((e) => [...e, { kind: 'ai', ...hint }])
      } else if (res.status === 'finished') setNotice(finishedText)
      else {
        setNotice(res.status === 'unreadable' ? unreadableText : noWorkText)
        if (res.status === 'no_work') setAiFailed(true)
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : noWorkText)
      setAiFailed(true)
      setAskedVersion(null)
    } finally {
      setBusy(null)
    }
  }

  async function reveal() {
    if (busy || !offer) return
    setBusy('step')
    setNotice(null)
    try {
      const step = await revealSolutionStep(exerciseId, offer.index, partIndex)
      if (!step) {
        setNotice('Dieser Schritt kann gerade nicht angezeigt werden.')
        return
      }
      setEntries((e) => [...e, { kind: 'step', number: offer.number, ...step }])
      setNext({ index: step.index + 1, number: offer.number + 1 })
      if (step.last) setDone(true)
    } catch {
      setNotice('Der Schritt konnte nicht geladen werden. Versuch es noch einmal.')
    } finally {
      setBusy(null)
    }
  }

  return {
    entries,
    busy,
    notice,
    offer,
    source,
    canAskAi,
    unchanged,
    aiFailed,
    noMoreStatic,
    askAi,
    askStatic,
    reveal,
    /** Main action of the compact tool bar button: AI help if possible, else a static hint. */
    ask: () => (source && !aiFailed && !unchanged ? askAi() : askStatic()),
  }
}

export type Help = ReturnType<typeof useHelp>
