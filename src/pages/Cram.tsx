import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useParams } from 'react-router-dom'
import { db, type StudyCard } from '../lib/db'
import { sortPackages } from '../lib/stats'
import { answerCram, cramCards, currentCram, loadCram, openCram, repeatMissed, saveCram, startCram, type CramAnswer, type CramState } from '../lib/cram'
import { Rich } from '../components/Rich'
import { SlideViewer } from '../components/SlideViewer'
import { useActive } from '../state'
import { PageHeader, Progress } from '../components/ui'

/** Antwortseite einer Karte – Auswahl- und Zuordnen-Karten zeigen die Lösung direkt, ohne Abfrage. */
function Answer({ card }: { card: StudyCard }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      {card.type === 'mc' && card.options && (
        <ul className="cram-list">
          {card.options.map((o, i) => (
            <li key={i} className={card.correct?.includes(i) ? 'right' : 'wrong'}>
              {card.correct?.includes(i) ? '✔ ' : '✘ '}
              <Rich text={o} />
            </li>
          ))}
        </ul>
      )}
      {card.type === 'match' && card.pairs && (
        <ul className="cram-list">
          {card.pairs.map(([l, r], i) => (
            <li key={i}>
              <Rich text={`${l} → ${r}`} />
            </li>
          ))}
        </ul>
      )}
      {card.back.trim() && <Rich text={card.back} />}
    </div>
  )
}

export function Cram() {
  const { id = '' } = useParams()
  const { profile } = useActive()
  const data = useLiveQuery(async () => ({
    exam: await db.exams.get(id),
    packages: sortPackages(await db.packages.where('examId').equals(id).toArray()),
    cards: await db.cards.where('[examId+archived]').equals([id, 0]).toArray(),
  }), [id])
  const [state, setState] = useState<CramState | null>(() => loadCram(id))
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [mixed, setMixed] = useState(true)
  const [revealed, setRevealed] = useState(false)
  const [showSlide, setShowSlide] = useState(false)

  useEffect(() => saveCram(id, state), [id, state])

  const all = useMemo(() => (data ? cramCards(data.cards, data.packages.map((p) => p.packageId)) : []), [data])
  const byId = useMemo(() => new Map(all.map((c) => [c.id, c])), [all])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!state || !openCram(state) || showSlide) return
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
      } else if (revealed && ['1', '2', '3'].includes(e.key)) answer(e.key === '3' ? true : e.key === '2' ? 'unsure' : false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!data) return null
  if (!data.exam) return <PageHeader back title="Prüfung nicht gefunden" />
  const exam = data.exam
  // Pakete mit Karteikarten; Standard: alle
  const pkgs = data.packages.filter((p) => all.some((c) => c.packageId === p.packageId))
  const selected = chosen ?? pkgs.map((p) => p.packageId)
  const count = all.filter((c) => selected.includes(c.packageId)).length

  function answer(a: CramAnswer) {
    setState((s) => (s ? answerCram(s, a) : s))
    setRevealed(false)
    setShowSlide(false)
  }

  function reset() {
    if (!confirm('Fortschritt dieser Runde zurücksetzen? Du kannst danach neu auswählen und von vorn beginnen.')) return
    setState(null)
    setRevealed(false)
    setShowSlide(false)
  }

  function start() {
    setState(startCram(all.filter((c) => selected.includes(c.packageId)).map((c) => c.id), selected, mixed))
    setRevealed(false)
  }

  // Einrichtung
  if (!state) {
    return (
      <>
        <PageHeader back eyebrow={exam.name} title="Notfall-Lernmodus" subtitle="Alle Karten am Stück, wie in Quizlet" />
        <div className="card stack">
          <p className="muted" style={{ margin: 0 }}>
            Alle Karteikarten der Prüfung nacheinander, unabhängig vom Lernplan. Was du nicht weißt, kommt am Ende der Runde wieder – bis du alles gewusst hast. Dein Lernstand und der Lernplan bleiben unverändert.
          </p>
          <div className="stack" style={{ gap: 6 }}>
            <b>Pakete</b>
            {pkgs.map((p) => (
              <label key={p.packageId} className="row" style={{ gap: 10 }}>
                <input
                  type="checkbox"
                  checked={selected.includes(p.packageId)}
                  onChange={(e) => setChosen(e.target.checked ? [...selected, p.packageId] : selected.filter((x) => x !== p.packageId))}
                />
                <span>
                  {p.title} <small className="muted">({all.filter((c) => c.packageId === p.packageId).length})</small>
                </span>
              </label>
            ))}
          </div>
          <label className="row" style={{ gap: 10 }}>
            <input type="checkbox" checked={mixed} onChange={(e) => setMixed(e.target.checked)} />
            <span>Karten mischen</span>
          </label>
          <button className="btn primary block" onClick={start} disabled={count === 0}>
            {count} Karten lernen
          </button>
        </div>
      </>
    )
  }

  const total = openCram(state) + state.known.length
  const card = byId.get(currentCram(state) ?? '')

  // Fertig
  if (!openCram(state) || !card) {
    const missed = state.known.filter((k) => state.misses[k] || state.unsure?.[k]).length
    return (
      <>
        <PageHeader back eyebrow={exam.name} title="Notfall-Lernmodus" />
        <div className="card empty stack">
          <h2>Alle {state.known.length} Karten gewusst!</h2>
          <p className="muted">{missed ? `${missed} davon waren nicht gewusst oder unsicher.` : 'Alles beim ersten Mal sicher gewusst.'}</p>
          {missed > 0 && (
            <button className="btn primary block" onClick={() => setState(repeatMissed(state, mixed))}>
              Schwierige Karten nochmal ({missed})
            </button>
          )}
          <button className="btn block" onClick={() => setState(null)}>Neue Runde einrichten</button>
          <Link className="btn block" to={`/pruefung/${exam.id}`} replace>Zur Prüfung</Link>
          <Link className="btn block" to="/" replace>Zur Übersicht</Link>
        </div>
      </>
    )
  }

  return (
    <>
      <div className="session-top">
        <Link className="btn ghost small" to="/" replace aria-label="Notfall-Lernmodus verlassen">✕</Link>
        <Progress value={total ? state.known.length / total : 1} />
        <small className="session-count" aria-label={`${state.known.length} von ${total} gewusst`}>
          {state.known.length}/{total}
        </small>
        <button className="btn ghost small" onClick={reset} aria-label="Fortschritt zurücksetzen">
          Zurücksetzen
        </button>
      </div>
      <div className="card flashcard stack cram-card">
        <div className="meta">
          <span className="chip">Notfall-Modus</span>
          {state.misses[card.id] ? <span className="chip">{state.misses[card.id]}× nicht gewusst</span> : null}
          {state.unsure?.[card.id] ? <span className="chip">{state.unsure[card.id]}× unsicher</span> : null}
        </div>
        <Rich text={card.front} cloze={card.type === 'cloze' ? (revealed ? 'back' : 'front') : 'none'} />
        {revealed && (
          <>
            <hr />
            <Answer card={card} />
            {card.source && (card.source.file || card.source.slide !== undefined) && (
              <div className="source row between">
                <span>
                  Quelle: {card.source.file ?? 'Skript'}
                  {card.source.slide !== undefined && `, Folie ${card.source.slide}`}
                </span>
                {card.source.file && (card.source.page || Number(card.source.slide) > 0) && (
                  <button className="btn small ghost" style={{ color: 'var(--accent)' }} onClick={() => setShowSlide(true)}>
                    Folie ansehen
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {showSlide && card.source?.file && (
        <SlideViewer
          file={card.source.file}
          page={card.source.page ?? Number(card.source.slide)}
          profileId={profile.id}
          onClose={() => setShowSlide(false)}
        />
      )}
      {!revealed ? (
        <button className="btn primary block" onClick={() => setRevealed(true)}>Antwort zeigen</button>
      ) : (
        <div className="row cram-buttons">
          <button className="btn grow" onClick={() => answer(false)}>Nicht gewusst</button>
          <button className="btn grow" onClick={() => answer('unsure')}>Unsicher</button>
          <button className="btn primary grow" onClick={() => answer(true)}>Gewusst</button>
        </div>
      )}
      <p className="muted" style={{ textAlign: 'center', fontSize: 13 }}>
        Noch {openCram(state)} offen{state.later?.length ? ` (davon ${state.later.length} unsicher – kommen zum Schluss)` : ''} · Lernstand bleibt unverändert
      </p>
    </>
  )
}
