import { useLabWords } from '@/lib/lab-words'

/**
 * 0242 · A laboratory phrase said in the person's language, for a place that only has the words
 * the database keeps (in English): the name of an ordered test, a result written in words, its
 * conclusion. A phrase the laboratory typed itself shows as it was typed.
 */
export function LabSaid({
  test,
  text,
  impression,
}: {
  /** The name of an ordered test. */
  test?: string | null
  /** A result in words, one finding per line. */
  text?: string | null
  /** The conclusion of a result. */
  impression?: string | null
}) {
  const w = useLabWords()
  return <>{test != null ? w.test(test) : text != null ? w.text(text) : w.impression(impression)}</>
}
