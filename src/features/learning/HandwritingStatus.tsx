import { useEffect, useState } from 'react'
import { MarginNote } from '@/components/paper/MarginNote'
import type { UnreadableReason } from './api'

/** Progress text while grading; says so when it takes longer than a few seconds. Mounted only while pending. */
export function PendingNote({ afterMs = 8000 }: { afterMs?: number }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), afterMs)
    return () => clearTimeout(id)
  }, [afterMs])
  return (
    <p className="casual text-ui text-muted-foreground">
      {slow ? 'Dauert noch einen Moment …' : 'Deine Lösung wird gelesen …'}
    </p>
  )
}

const unreadableTips: Record<UnreadableReason, string> = {
  empty: 'Auf dem Blatt steht noch nichts, das ich lesen kann.',
  illegible: 'Schreib deutlicher, mit etwas mehr Abstand zwischen den Zeilen.',
  off_topic: 'Das sieht nicht nach einer Lösung zu dieser Aufgabe aus.',
  photo_quality: 'Mach das Foto bei gutem Licht, gerade und scharf.',
}

const photoTips: Record<UnreadableReason, string> = {
  empty: 'Auf dem Foto sehe ich noch keinen Rechenweg.',
  illegible: 'Schreib deutlicher oder fotografier näher ran, sodass die Schrift das Bild füllt.',
  off_topic: 'Das sieht nicht nach einer Lösung zu dieser Aufgabe aus.',
  photo_quality:
    'Mach das Foto bei gutem Licht, halte die Kamera gerade über das Blatt und warte, bis das Bild scharf ist.',
}

export function UnreadableNote({ reason, photo }: { reason: UnreadableReason; photo: boolean }) {
  return (
    <MarginNote status="unreadable">
      {photo
        ? 'Nicht lesbar – mach ein neues Foto und gib nochmal ab.'
        : 'Nicht lesbar – schreib etwas größer und gib nochmal ab.'}
      <span className="text-fine text-muted-foreground block font-sans font-normal">
        {(photo ? photoTips : unreadableTips)[reason]} Das zählt nicht als Versuch.
      </span>
    </MarginNote>
  )
}
