import { LightbulbIcon } from 'lucide-react'
import { useId } from 'react'
import { asMath } from '@/components/math/asMath'
import { DiagramView } from '@/components/math/DiagramView'
import { Formula } from '@/components/math/Formula'
import { RichText } from '@/components/math/RichText'
import { isBoardStep, type SolutionStep } from '@/features/exercises/schema'
import { GridPaper } from '@/components/paper/GridPaper'
import { MarginNote } from '@/components/paper/MarginNote'
import type { HandwritingResult, SubmitResult } from './api'
import { correctAnswerText } from './feedbackText'
import { splitAtEquals } from './splitEquation'

export type Graded = Extract<HandwritingResult, { status: 'graded' }>
export type Result = Pick<SubmitResult, 'correct' | 'answer' | 'solution'>

/** Correction of a typed answer (multiple choice / number) in the margin. */
export function ResultNote({ result }: { result: Result }) {
  const correctText = correctAnswerText(result.answer)
  return result.correct ? (
    <MarginNote status="correct" animate>
      Stimmt!
    </MarginNote>
  ) : (
    <MarginNote status="wrong" animate>
      Nicht ganz.
      {correctText && (
        <>
          {' '}
          Richtig ist: <RichText text={correctText} />
        </>
      )}
    </MarginNote>
  )
}

const stepFallback = {
  correct: 'Stimmt.',
  incorrect: 'Hier stimmt etwas nicht.',
  unclear: 'Das kann ich nicht sicher lesen.',
} as const
const finalFallback = {
  incorrect: 'Dein Endergebnis stimmt nicht.',
  missing: 'Ich finde kein Endergebnis. Schreib es zum Schluss deutlich auf.',
} as const

/** AI disclosure: stays visible wherever a handwritten solution was corrected. */
function AiNote() {
  return (
    <p className="text-fine text-muted-foreground mt-3 font-sans font-normal">
      Korrigiert von einer KI – sie kann sich irren.
    </p>
  )
}

/**
 * Yellow highlighter tip about tidiness. Only for `tidy === false`; never affects the verdict.
 * Icon + title + text, so it does not rely on colour.
 */
function PresentationTip({ presentation }: { presentation: Graded['presentation'] }) {
  if (!presentation || presentation.tidy !== false) return null
  return (
    <aside
      data-testid="presentation-tip"
      className="bg-marker text-marker-foreground mt-3 flex gap-2 rounded-[2px] px-3 py-2 font-sans"
    >
      <LightbulbIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="font-semibold">Tipp zur Darstellung</p>
        <p>
          <RichText
            text={presentation.comment || 'Schreib deine Schritte übersichtlich untereinander auf.'}
          />
        </p>
      </div>
    </aside>
  )
}

/**
 * Correction of a handwritten solution like a teacher: every step gets one short note in order –
 * check for correct ones, cross for wrong ones (underlined in the drawing with the same number),
 * question mark for unclear ones – then a closing line that tells "almost there" from "not quite".
 */
export function HandwritingNotes({
  result,
  showWork = false,
}: {
  result: Graded
  /** Quote every flagged line (no drawing with underlines next to it, e.g. exam results). */
  showWork?: boolean
}) {
  const listed = result.steps.map((step, i) => ({ step, n: i + 1 }))
  const noteOf = ({ step, n }: (typeof listed)[number], i: number) => {
    const verdict = step.verdict
    return (
      <MarginNote
        key={n}
        status={verdict === 'correct' ? 'correct' : verdict === 'incorrect' ? 'wrong' : 'unclear'}
        step={n}
        index={i}
        animate
      >
        {/* Without an underline in the drawing, quote the line so the student finds it. */}
        {(showWork || !step.box) && step.studentWork && (
          <span className="text-fine text-muted-foreground block font-sans font-normal">
            <RichText text={asMath(step.studentWork)} />
          </span>
        )}
        <RichText text={step.comment || stepFallback[verdict]} />
      </MarginNote>
    )
  }
  const stepNotes = listed.map(noteOf)

  // Solved: clear positive summary (notation remarks on single steps and the yellow tip stay).
  if (result.correct) {
    return (
      <div className="flex flex-col gap-3">
        {/* Only remarks (unclear, e.g. notation) – a clean solution gets one note. */}
        {listed.map((l, i) => (l.step.verdict === 'unclear' ? noteOf(l, i) : null))}
        <MarginNote status="correct" index={listed.length} animate>
          <span className="font-semibold">Richtig gelöst!</span>
          {result.summary && (
            <>
              {' '}
              <RichText text={result.summary} />
            </>
          )}
        </MarginNote>
        <PresentationTip presentation={result.presentation} />
        <AiNote />
      </div>
    )
  }

  const hasWrongStep = listed.some(({ step }) => step.verdict === 'incorrect')
  const hasCorrectStep = listed.some(({ step }) => step.verdict === 'correct')
  const correctText = correctAnswerText(result.answer)
  const final = result.final.verdict
  // Working right, only the result is not written down: fair wording (still counts as not solved).
  const almost = !hasWrongStep && hasCorrectStep && final === 'missing'

  return (
    <div className="flex flex-col gap-3">
      {stepNotes}
      {/* The result only gets its own line when no step explains what went wrong. */}
      {!hasWrongStep && final !== 'correct' && (
        <MarginNote
          status={final === 'missing' ? 'missing' : 'wrong'}
          index={listed.length}
          animate
        >
          <RichText text={result.final.comment || finalFallback[final]} />
        </MarginNote>
      )}
      <MarginNote status={almost ? 'missing' : 'wrong'} index={listed.length + 1} animate>
        {almost
          ? 'Fast geschafft – deine Rechnung stimmt, es fehlt nur das Endergebnis.'
          : 'Nicht ganz.'}
        {correctText && (
          <>
            {' '}
            Richtig ist: <RichText text={correctText} />
          </>
        )}
      </MarginNote>
      <PresentationTip presentation={result.presentation} />
      <AiNote />
    </div>
  )
}

const noteClass = 'casual text-primary text-ui leading-snug'

/**
 * Model solution as written on a blackboard: equations below each other (aligned at the first
 * `=`), the operation behind a vertical bar, a handwritten note beside the line (below it on small
 * screens). DOM order = reading order: equation, operation, note.
 */
export function BoardSteps({ steps }: { steps: SolutionStep[] }) {
  return (
    <ol className="mt-3 grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-3 gap-y-2 overflow-x-auto pb-1 md:grid-cols-[auto_auto_auto_minmax(14rem,1fr)] md:gap-x-4">
      {steps.map((step, i) => {
        const diagram = step.diagram && <DiagramView diagram={step.diagram} />
        if ('text' in step) {
          return (
            <li key={i} className="col-span-full min-w-0">
              <RichText text={step.text} />
              {diagram}
            </li>
          )
        }
        if (!('math' in step)) {
          return (
            <li key={i} className="col-span-full min-w-0">
              <p className={noteClass}>
                <RichText text={step.note} />
              </p>
              {diagram}
            </li>
          )
        }
        const parts = splitAtEquals(step.math)
        return (
          <li key={i} className="col-span-full grid grid-cols-subgrid items-baseline">
            {parts ? (
              <>
                <span className="col-start-1 text-right">
                  <Formula tex={parts[0]} />
                </span>
                <span className="col-start-2">
                  <Formula tex={parts[1]} />
                </span>
              </>
            ) : (
              <span className="col-span-2 col-start-1">
                <Formula tex={step.math} />
              </span>
            )}
            {step.op && (
              <span className="text-muted-foreground col-start-3 border-l-2 pl-3">
                <span className="sr-only">Umformung: </span>
                <Formula tex={step.op} />
              </span>
            )}
            {step.note && (
              <p className={`${noteClass} col-span-3 col-start-1 md:col-span-1 md:col-start-4`}>
                <RichText text={step.note} />
              </p>
            )}
            {diagram && <div className="col-span-full min-w-0">{diagram}</div>}
          </li>
        )
      })}
    </ol>
  )
}

export function Solution({
  result,
  title = 'Musterlösung',
  headingLevel = 2,
}: {
  result: Pick<Result, 'solution'>
  /** Heading of the sheet (lesson pages: "Rechenweg"). */
  title?: string
  headingLevel?: 2 | 3
}) {
  const headingId = useId()
  const Heading = headingLevel === 3 ? 'h3' : 'h2'
  const { steps } = result.solution
  return (
    <GridPaper as="section" aria-labelledby={headingId} contentClassName="py-4">
      <Heading id={headingId} className="text-h3">
        {title}
      </Heading>
      {steps.some(isBoardStep) ? (
        <BoardSteps steps={steps} />
      ) : (
        <ol className="mt-3 space-y-4">
          {steps.map((step, i) =>
            'text' in step ? (
              <li key={i} className="flex gap-3">
                <span aria-hidden="true" className="casual text-primary w-6 shrink-0 text-lg">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <RichText text={step.text} />
                  {step.diagram && <DiagramView diagram={step.diagram} />}
                </div>
              </li>
            ) : null,
          )}
        </ol>
      )}
      <p className="mt-4 border-t-2 pt-3">
        <span className="font-semibold">Ergebnis: </span>
        <mark className="bg-marker text-marker-foreground rounded-[2px] px-1">
          <RichText text={result.solution.result} />
        </mark>
      </p>
    </GridPaper>
  )
}
