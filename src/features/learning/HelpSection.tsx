import { Eye, Lightbulb, Search } from 'lucide-react'
import { forwardRef } from 'react'
import { RichText } from '@/components/math/RichText'
import { StatusMark } from '@/components/paper/StatusMark'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BoardSteps } from './Feedback'
import type { Help, HelpEntry } from './useHelp'

const verdictText = {
  correct: 'Dein letzter Schritt stimmt.',
  incorrect: 'Schau dir deinen letzten Schritt noch mal an',
  unclear: 'Deinen letzten Schritt kann ich nicht sicher lesen.',
} as const
const verdictStatus = { correct: 'correct', incorrect: 'wrong', unclear: 'unclear' } as const

function Entry({ entry }: { entry: HelpEntry }) {
  if (entry.kind === 'step') {
    return (
      <li className="border-primary/40 border-l-4 pl-3">
        <p className="flex items-center gap-2 font-semibold">
          <Eye aria-hidden="true" className="size-5 shrink-0" />
          Schritt {entry.number} der Musterlösung
        </p>
        <BoardSteps steps={entry.steps} />
        {entry.last && entry.result && (
          <p className="mt-2">
            <span className="font-semibold">Ergebnis: </span>
            <RichText text={entry.result} />
          </p>
        )}
      </li>
    )
  }
  const ai = entry.kind === 'ai'
  return (
    <li className="bg-marker text-marker-foreground rounded-[2px] px-3 py-2">
      <p className="flex items-center gap-2 font-semibold">
        <Lightbulb aria-hidden="true" className="size-5 shrink-0" />
        {ai ? `Hinweis zu Schritt ${entry.targetStep}` : `Hinweis ${entry.number}`}
      </p>
      {ai && entry.lastStep && (
        <p className="mt-1 flex items-start gap-2">
          <StatusMark status={verdictStatus[entry.lastStep.verdict]} compact />
          <span>
            {verdictText[entry.lastStep.verdict]}
            {entry.lastStep.verdict === 'incorrect' && (
              <>
                {entry.lastStep.comment ? ': ' : '.'}
                {entry.lastStep.comment && <RichText text={entry.lastStep.comment} />}
              </>
            )}
          </span>
        </p>
      )}
      <p className="mt-1">
        <RichText text={ai ? entry.hint : entry.text} />
      </p>
      {ai && !entry.onReferencePath && (
        <p className="text-fine mt-1">
          Du rechnest anders als die Musterlösung – das ist okay. „Schritt anzeigen“ zeigt, wie es
          dort weitergeht.
        </p>
      )}
    </li>
  )
}

/**
 * Help directly below the task: hints (AI hint for the own working or static hints) and revealing
 * the model solution step by step. Newest entry at the bottom. Hidden once there is a result.
 */
export const HelpSection = forwardRef<
  HTMLElement,
  { help: Help; disabled?: boolean; className?: string }
>(function HelpSection({ help, disabled = false, className }, ref) {
  const { entries, busy, notice, offer, source } = help
  const off = disabled || busy !== null
  const showStatic = !source || help.aiFailed
  return (
    <section ref={ref} aria-label="Hilfe" className={cn('mt-3 scroll-mt-4', className)}>
      {entries.length > 0 && (
        <ol className="flex flex-col gap-2" aria-label="Bisherige Hilfe">
          {entries.map((e, i) => (
            <Entry key={i} entry={e} />
          ))}
        </ol>
      )}
      {entries.some((e) => e.kind === 'ai') && (
        <p className="text-fine text-muted-foreground mt-1">
          Hinweise von einer KI – sie kann sich irren.
        </p>
      )}
      <p role="status" aria-live="polite" className="text-fine mt-2 empty:hidden">
        {busy === 'ai' ? 'Ich schaue mir deine Rechnung an …' : (notice ?? '')}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {source && !help.aiFailed && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={off || help.unchanged}
            onClick={() => void help.askAi()}
          >
            <Search aria-hidden="true" />
            {help.unchanged ? 'Schreib erst weiter' : 'Wo hänge ich?'}
          </Button>
        )}
        {showStatic &&
          (help.noMoreStatic ? (
            <span className="text-fine text-muted-foreground self-center">
              Keine weiteren Hinweise
            </span>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={off}
              onClick={() => void help.askStatic()}
            >
              <Lightbulb aria-hidden="true" />
              {entries.some((e) => e.kind === 'static') ? 'Noch ein Hinweis' : 'Hinweis'}
            </Button>
          ))}
        {offer && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={off}
            onClick={() => void help.reveal()}
          >
            <Eye aria-hidden="true" />
            Schritt {offer.number} anzeigen
          </Button>
        )}
      </div>
    </section>
  )
})
