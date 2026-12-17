import { cardMode, type StudyCard } from './db'

/**
 * Notfall-Lernmodus („Alle Karten“, wie Lernen in Quizlet): alle Karteikarten einer Prüfung am Stück, unabhängig
 * vom Lernplan. Nicht gewusste Karten kommen ans Ende und wiederholen sich, bis alle gewusst sind. Der Lernstand
 * (FSRS) bleibt unberührt – es wird nichts als Wiederholung gespeichert.
 */
export interface CramState {
  /** Noch offene Karten in Reihenfolge; die erste ist die aktuelle. */
  queue: string[]
  known: string[]
  /** Wie oft eine Karte als „nicht gewusst“ markiert wurde. */
  misses: Record<string, number>
  /** Als „unsicher“ markierte Karten: kommen erst wieder, wenn `queue` leer ist (niedrigere Priorität). */
  later?: string[]
  /** Wie oft eine Karte als „unsicher“ markiert wurde. */
  unsure?: Record<string, number>
  packages: string[]
}

export type CramAnswer = boolean | 'unsure'

/** Aktuelle Karte: zuerst die offenen und nicht gewussten, danach die unsicheren. */
export const currentCram = (s: CramState): string | undefined => s.queue[0] ?? s.later?.[0]

/** Noch offene Karten insgesamt. */
export const openCram = (s: CramState) => s.queue.length + (s.later?.length ?? 0)

/**
 * Karten für den Notfall-Modus: alle Karteikarten (keine Schreibtischaufgaben), nicht gelöscht – in der Reihenfolge
 * der Pakete (`packages`, wie auf der Prüfungsseite) und innerhalb eines Pakets wie im Skript.
 */
export function cramCards(cards: StudyCard[], packages?: string[]): StudyCard[] {
  const rank = (id: string) => (packages ? packages.indexOf(id) : 0)
  return cards
    .filter((c) => !c.archived && !c.deletedAt && cardMode(c) === 'mobile' && (!packages || packages.includes(c.packageId)))
    .sort((a, b) => rank(a.packageId) - rank(b.packageId) || a.packageId.localeCompare(b.packageId) || a.order - b.order)
}

export function shuffle<T>(list: T[], random = Math.random): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function startCram(ids: string[], packages: string[], mixed: boolean, random = Math.random): CramState {
  return { queue: mixed ? shuffle(ids, random) : [...ids], known: [], misses: {}, packages }
}

/**
 * Antwort auf die aktuelle Karte: gewusst → erledigt · nicht gewusst → ans Ende der Runde ·
 * unsicher → kommt wieder, aber erst nach allen offenen und nicht gewussten Karten.
 */
export function answerCram(s: CramState, answer: CramAnswer): CramState {
  const fromQueue = s.queue.length > 0
  const id = currentCram(s)
  if (id === undefined) return s
  const queue = fromQueue ? s.queue.slice(1) : s.queue
  const later = fromQueue ? [...(s.later ?? [])] : (s.later ?? []).slice(1)
  if (answer === true) return { ...s, queue, later, known: [...s.known, id] }
  if (answer === 'unsure') return { ...s, queue, later: [...later, id], unsure: { ...s.unsure, [id]: (s.unsure?.[id] ?? 0) + 1 } }
  return { ...s, queue: [...queue, id], later, misses: { ...s.misses, [id]: (s.misses[id] ?? 0) + 1 } }
}

/** Nach dem Durchgang: nur die Karten erneut, die mindestens einmal nicht gewusst oder unsicher waren. */
export function repeatMissed(s: CramState, mixed: boolean, random = Math.random): CramState {
  const ids = s.known.filter((id) => s.misses[id] || s.unsure?.[id])
  return { ...startCram(ids, s.packages, mixed, random) }
}

const key = (examId: string) => `notfall:${examId}`

export function loadCram(examId: string): CramState | null {
  try {
    const v = JSON.parse(localStorage.getItem(key(examId)) ?? 'null')
    return v && Array.isArray(v.queue) && Array.isArray(v.known) ? v : null
  } catch {
    return null
  }
}

export function saveCram(examId: string, s: CramState | null) {
  try {
    if (s) localStorage.setItem(key(examId), JSON.stringify(s))
    else localStorage.removeItem(key(examId))
  } catch {
    // ohne Speicher gilt der Stand nur bis zum Neuladen
  }
}
