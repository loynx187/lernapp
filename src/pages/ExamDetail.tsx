import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useActive } from '../state'
import { cardMode, db } from '../lib/db'
import { loadStudyData } from '../lib/study'
import { addDays, daysUntil, formatCountdown, formatDate, isoDate } from '../lib/dates'
import { examStats, packageBlocks, sortPackages } from '../lib/stats'
import { exportPackage, movePackage, safeFileName, saveFile } from '../lib/packages'
import { deletedCards, removePackage, resetPackage, restorePackage } from '../lib/cards'
import { HistoryChart } from '../components/HistoryChart'
import { fieldLabel, PROFILE_FIELDS } from '../lib/profile'
import { Icon, PageHeader, Progress, Stat, pct } from '../components/ui'
import { backlogCards, backlogLabel } from '../lib/backlog'
import { sortOpen } from '../lib/homework'
import { dueLabel } from './Homework'
import { PendingDocs } from '../components/PendingDocs'
import { toggleChapterPause } from '../lib/pending'

/** Bei laufender Vorlesung: Hinweis, wenn so lange kein neues Paket kam. */
const LECTURE_REMINDER_DAYS = 14
/** Ab so vielen Kapiteln wird die Liste gekürzt: Schwachstellen und die nächsten offenen Kapitel. */
const CHAPTERS_SHORT = 8
const CHAPTERS_NEXT = 5
/** „Aktuell abrufbar“ erst ab so vielen begonnenen Karten – vorher sagt der Wert wenig. */
const RECALL_MIN_CARDS = 10

export function ExamDetail() {
  const { id = '' } = useParams()
  const { profile } = useActive()
  const [allChapters, setAllChapters] = useState(false)
  const data = useLiveQuery(async () => {
    const exam = await db.exams.get(id)
    if (!exam) return { exam: undefined }
    const [cards, deleted, snapshots, packages, reports, study, homework] = await Promise.all([
      db.cards.where('[examId+archived]').equals([id, 0]).toArray(),
      deletedCards(id),
      db.snapshots.where('examId').equals(id).toArray(),
      db.packages.where('examId').equals(id).toArray().then(sortPackages),
      db.reports.where('examId').equals(id).toArray(),
      loadStudyData(profile),
      db.homework.where('examId').equals(id).toArray(),
    ])
    return { exam, cards, deleted, snapshots, packages, reports, homework: sortOpen(homework), plan: study.plan.exams.find((p) => p.examId === id) }
  }, [id, profile])

  if (!data) return null
  const { exam } = data
  if (!exam) {
    return (
      <div className="card empty">
        <p>Prüfung nicht gefunden.</p>
        <Link to="/pruefungen">Zur Übersicht</Link>
      </div>
    )
  }
  const { cards, deleted, snapshots, packages, reports, homework, plan } = data
  const cardIds = new Set(cards.map((c) => c.id))
  const active = packages.filter((p) => !p.removedAt)
  const removed = packages.filter((p) => p.removedAt)
  const openReports = reports.filter((r) => !r.resolvedAt && cardIds.has(r.cardId))
  const stats = examStats(exam, cards, Date.now(), profile.retention, packageBlocks(packages))
  const days = daysUntil(exam.date)
  const hasDesk = cards.some((c) => cardMode(c) === 'desk')
  const hasMobile = cards.some((c) => cardMode(c) === 'mobile')
  const suggested = exam.profile?.suggested ?? []
  const lastImport = Math.max(0, ...packages.map((p) => p.importedAt))
  const sinceImport = lastImport ? Math.floor((Date.now() - lastImport) / 864e5) : 0
  const staleLecture = exam.ongoing && days > 0 && sinceImport >= LECTURE_REMINDER_DAYS ? sinceImport : 0
  const isWeak = (ch: (typeof stats.chapters)[number]) => !ch.paused && ch.introduced > 0 && ch.recall < 0.8
  const shortList = stats.chapters.length > CHAPTERS_SHORT && !allChapters
  const nextOpen = new Set(stats.chapters.filter((ch) => !ch.paused && ch.introduced < ch.total).slice(0, CHAPTERS_NEXT).map((ch) => ch.chapter))
  const shownChapters = shortList ? stats.chapters.filter((ch) => isWeak(ch) || nextOpen.has(ch.chapter)) : stats.chapters
  const pausedCount = stats.chapters.filter((ch) => ch.paused).length
  const filled = PROFILE_FIELDS.filter((f) => exam.profile?.[f.key] !== undefined)
  const profileSummary = filled.length
    ? [exam.profile?.form, exam.profile?.duration && `${exam.profile.duration} min`, exam.profile?.taskShare && `Rechenaufgaben: ${exam.profile.taskShare}`]
        .filter(Boolean)
        .join(' · ') || `${filled.length} von ${PROFILE_FIELDS.length} Angaben`
    : 'Noch leer – optional, Claude fragt sonst nach.'

  async function share(packageId: string) {
    const pkg = await exportPackage(exam!, packageId)
    await saveFile(`${safeFileName(pkg.title)}.lernpaket.json`, JSON.stringify(pkg, null, 1))
  }

  return (
    <>
      <PageHeader
        back
        action={<Link className="btn small" to={`/pruefung/${exam.id}/bearbeiten`}>Bearbeiten</Link>}
        eyebrow={
          <span className="row" style={{ gap: 6 }}>
            <span className="dot" style={{ background: exam.color, width: 8, height: 8 }} />
            Klausur {formatCountdown(days)}
          </span>
        }
        title={exam.name}
        subtitle={formatDate(exam.date)}
      />

      <div className="exam-layout">
      <div className="exam-main">

      {exam.pausedAt && (
        <div className="notice row between" style={{ alignItems: 'center', gap: 12 }}>
          <span>
            <b>Pausiert</b> seit {new Date(exam.pausedAt).toLocaleDateString('de-DE')} – die Prüfung wird nicht abgefragt und nicht eingeplant. Dein Lernstand bleibt erhalten.
          </span>
          <button className="btn small primary" onClick={() => db.exams.update(exam.id, { pausedAt: undefined })}>Fortsetzen</button>
        </div>
      )}

      {staleLecture > 0 && !exam.pausedAt && (
        <div className="notice">
          <b>Neue Unterlagen da?</b> Seit {staleLecture} Tagen kam kein neues Kartenpaket. Auf der Seite <Link to="/pruefungen">Prüfungen</Link> „Auftrag für Claude kopieren“ und die neuen Folien anhängen – oder unter <Link to={`/pruefung/${exam.id}/bearbeiten`}>Bearbeiten</Link> „Vorlesung läuft noch“ ausschalten, wenn alles da ist.
        </div>
      )}

      {stats.total + stats.tasks.total === 0 ? (
        <div className="card empty stack">
          <p className="muted">Für diese Prüfung gibt es noch keine Karten.</p>
          <Link className="btn primary" to={`/import?exam=${exam.id}`}>Karten importieren</Link>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="stats">
              <Stat value={pct(stats.introduced, stats.total)} label="begonnen" />
              <Stat
                value={plan ? `${Math.round(plan.forecastShare * profile.retention * 100)} %` : pct(stats.secure, stats.total)}
                label={plan ? `${exam.ongoing ? 'Prognose (vorläufig)' : 'Prognose Klausurtag'} · Ziel ${Math.round(profile.retention * 100)} %` : 'sicher zur Klausur'}
              />
              <Stat
                value={stats.introduced >= RECALL_MIN_CARDS ? `${Math.round(stats.recall * 100)} %` : '–'}
                label={stats.introduced >= RECALL_MIN_CARDS ? 'aktuell abrufbar' : `abrufbar – ab ${RECALL_MIN_CARDS} begonnenen Karten`}
              />
            </div>
            {stats.tasks.total > 0 && (
              <p className="muted" style={{ marginTop: 12, marginBottom: 0, fontSize: 14 }}>
                Schreibtischaufgaben: {stats.tasks.practiced} von {stats.tasks.total} geübt – sie sind Zusatz und zählen nicht zum Fortschritt.
              </p>
            )}
            {plan && days > 0 && (
              <p style={{ marginTop: 12, marginBottom: 0, fontSize: 14 }}>
                {plan.modes.mobile.newRemaining > 0 ? (
                  <>
                    {exam.ongoing ? (
                      <>Vorhandener neuer Stoff wird bis <b>{formatDate(isoDate(addDays(Date.now(), plan.introDeadline - 1)))}</b> begonnen – die Vorlesung läuft noch.{' '}</>
                    ) : (
                      <>Neuer Stoff bis <b>{formatDate(isoDate(addDays(Date.now(), plan.introDeadline - 1)))}</b>, danach nur noch Wiederholung.{' '}</>
                    )}
                    {plan.behind ? (
                      <span className="badge-warn">
                        {backlogLabel(backlogCards(plan))}: So viele neue Karten des Kernstoffs fehlen heute zum Soll von {plan.modes.mobile.quota} – das Zeitbudget reicht nicht für alle.
                      </span>
                    ) : (
                      <span className="badge-good">Im Plan.</span>
                    )}
                  </>
                ) : exam.ongoing ? (
                  <span className="badge-good">Aller bisherige Stoff ist begonnen – bis die nächsten Unterlagen kommen, wird gefestigt.</span>
                ) : (
                  <span className="badge-good">Aller Stoff ist begonnen – jetzt wird bis zur Klausur gefestigt.</span>
                )}
              </p>
            )}
            {plan && (
              <details className="explain">
                <summary>Wie wird die Prognose berechnet?</summary>
                <p style={{ margin: '6px 0 0' }}>
                Prognose: Anteil der Karten, die du am Klausurtag voraussichtlich abrufen kannst, wenn du täglich dein heutiges Pensum lernst. Zusatzstoff (Relevanz 1) kommt nur dran, wenn Zeit übrig ist; Schreibtischaufgaben werden nach Empfehlung geübt.
                {exam.ongoing && ' Vorläufig, weil noch Unterlagen fehlen – sie bezieht sich nur auf den bisherigen Stoff.'} Liegst du im Plan, entspricht sie deiner Zielsicherheit (Einstellungen); bei Rückstand sinkt sie.
                </p>
              </details>
            )}
          </div>

          <div className="exam-actions">
            {hasMobile && !exam.pausedAt && <Link className="btn grow" to={`/lernen/mobile?exam=${exam.id}`}>Karten üben</Link>}
            {hasDesk && !exam.pausedAt && <Link className="btn grow" to={`/lernen/desk?exam=${exam.id}`}>Aufgaben üben</Link>}
            <Link className="btn grow" to={`/probeklausur/${exam.id}`}>Probeklausur</Link>
            {hasMobile && <Link className="btn grow" to={`/notfall/${exam.id}`}>Notfall-Lernmodus</Link>}
          </div>

          <div className="section-title">Verlauf</div>
          <div className="card">
            <HistoryChart snapshots={snapshots} examDate={exam.date} color={exam.color} />
          </div>

          <div className="section-title">Kapitel</div>
          <div className="card chapters">
            {shownChapters.map((ch) => {
              const weak = isWeak(ch)
              return (
                <div className={`chapter-row${ch.paused ? ' paused' : ''}`} key={ch.chapter}>
                  <span>{ch.title}</span>
                  <small className={weak ? 'badge-warn' : ''}>
                    {ch.paused ? 'pausiert · ' : ''}
                    {ch.introduced}/{ch.total}
                    {ch.introduced > 0 && ` · ${Math.round(ch.recall * 100)} %`}
                  </small>
                  <button
                    className="chapter-pause"
                    onClick={() => toggleChapterPause(exam, ch.chapter)}
                    aria-label={`${ch.title} ${ch.paused ? 'fortsetzen' : 'pausieren'}`}
                    title={ch.paused ? 'Kapitel fortsetzen' : 'Kapitel pausieren (noch nicht in der Vorlesung)'}
                  >
                    <Icon name={ch.paused ? 'play' : 'pause'} size={16} />
                  </button>
                  <Progress value={ch.total ? ch.introduced / ch.total : 0} color={ch.paused ? 'var(--subtle)' : weak ? 'var(--warn)' : exam.color} />
                </div>
              )
            })}
            {stats.chapters.length > CHAPTERS_SHORT && (
              <button className="btn small ghost chapters-toggle" onClick={() => setAllChapters((v) => !v)} aria-expanded={allChapters}>
                {allChapters
                  ? 'Weniger anzeigen'
                  : `Alle ${stats.chapters.length} Kapitel anzeigen${pausedCount ? ` (${pausedCount} pausiert)` : ''}`}
              </button>
            )}
            <small>{shortList && 'Gezeigt: Schwachstellen und die nächsten Kapitel. '}Zahlen: begonnene Karten / alle · aktuelle Abrufwahrscheinlichkeit. Orange = Schwachstelle. Das Pause-Symbol pausiert ein Kapitel, das in der Vorlesung noch nicht dran war: Seine neuen Karten kommen erst nach dem Fortsetzen, schon gelernte werden weiter wiederholt.</small>
          </div>
        </>
      )}

      </div>
      <div className="exam-side">
      {(cards.length > 0 || deleted.length > 0) && (
        <>
          <div className="section-title">Karten</div>
          <div className="list">
            <Link className="list-item" to={`/pruefung/${exam.id}/karten`}>
              <span className="grow">Alle Karten ansehen</span>
              <small>{cards.length}</small>
            </Link>
            {openReports.length > 0 && (
              <Link className="list-item" to={`/pruefung/${exam.id}/karten?filter=gemeldet`}>
                <span className="grow">{openReports.length === 1 ? '1 offene Meldung' : `${openReports.length} offene Meldungen`}</span>
                <small>prüfen, exportieren</small>
              </Link>
            )}
            {deleted.length > 0 && (
              <Link className="list-item" to={`/pruefung/${exam.id}/karten?filter=geloescht`}>
                <span className="grow">{deleted.length === 1 ? '1 gelöschte Karte' : `${deleted.length} gelöschte Karten`}</span>
                <small>wiederherstellen</small>
              </Link>
            )}
          </div>
          <p className="muted" style={{ fontSize: 14, marginTop: -4 }}>
            Karten nachlesen, melden oder löschen. Offene Meldungen stehen automatisch im Auftrag für Claude.
          </p>
        </>
      )}

      <div className="section-title">Hausaufgaben</div>
      <div className="list">
        {homework.slice(0, 5).map((h) => (
          <Link key={h.id} className="list-item" to={`/hausaufgabe/${h.id}`}>
            <span className="grow">
              <span className="truncate" style={{ display: 'block', fontWeight: 500 }}>{h.title}</span>
              <small className="muted">{dueLabel(h)} · ca. {h.minutes} min</small>
            </span>
          </Link>
        ))}
        {homework.length > 5 && (
          <Link className="list-item" to={`/hausaufgaben?exam=${exam.id}`}>
            <span className="grow">Alle {homework.length} offenen Hausaufgaben</span>
          </Link>
        )}
        <Link className="list-item" to={`/hausaufgabe/neu?exam=${exam.id}`}>
          <span className="grow" style={{ color: 'var(--accent)' }}>Hausaufgabe hinzufügen</span>
        </Link>
      </div>

      <div className="section-title">Fehlende Unterlagen</div>
      <PendingDocs exam={exam} />

      <div className="section-title">Kartenpakete</div>
      <div className="card stack">
        {active.length === 0 && <p className="muted">Noch keine Pakete importiert.</p>}
        {active.map((p, i) => (
          <div key={p.id} className="stack" style={{ gap: 6 }}>
            <div className="row between">
              <div className="grow" style={{ minWidth: 0 }}>
                <b>
                  {active.length > 1 && `${i + 1}. `}
                  {p.title}
                </b>
                <br />
                <small>
                  Version {p.version} · {p.cardCount} Karten · importiert {new Date(p.importedAt).toLocaleDateString('de-DE')}
                </small>
              </div>
              {active.length > 1 && (
                <>
                  <button className="btn small" aria-label={`${p.title} früher lernen`} disabled={i === 0} onClick={() => movePackage(exam.id, p.packageId, -1)}>↑</button>
                  <button className="btn small" aria-label={`${p.title} später lernen`} disabled={i === active.length - 1} onClick={() => movePackage(exam.id, p.packageId, 1)}>↓</button>
                </>
              )}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn small" onClick={() => share(p.packageId)}>Teilen</button>
              <button
                className="btn small ghost"
                aria-label={`Lernstand von ${p.title} zurücksetzen`}
                onClick={async () => {
                  if (!confirm(`Lernstand von „${p.title}“ zurücksetzen? Alle Karten des Pakets gelten wieder als neu und kommen wie neue Karten in der Reihenfolge der Pakete dran. Das lässt sich nicht rückgängig machen.`)) return
                  const n = await resetPackage(exam.id, p.packageId)
                  alert(n ? `${n === 1 ? '1 Karte' : `${n} Karten`} zurückgesetzt.` : 'Aus diesem Paket wurde noch nichts gelernt.')
                }}
              >
                Zurücksetzen
              </button>
              <button
                className="btn small ghost danger"
                aria-label={`${p.title} entfernen`}
                onClick={() => {
                  if (confirm(`„${p.title}“ entfernen? Die Karten werden nicht mehr abgefragt. Dein Lernfortschritt bleibt gespeichert – du kannst das Paket unten wiederherstellen.`)) removePackage(exam.id, p.packageId)
                }}
              >
                Entfernen
              </button>
            </div>
          </div>
        ))}
        {active.length > 1 && (
          <small className="muted">
            Neue Karten kommen Paket für Paket in dieser Reihenfolge dran, innerhalb eines Pakets wie im Skript. Erst in den letzten 14 Tagen vor der Klausur wird gemischt. Zu früh gelernt? „Zurücksetzen“ macht die Karten eines Pakets wieder neu; mit ↓ kommt es später dran.
          </small>
        )}
        {removed.length > 0 && (
          <>
            <b style={{ marginTop: 4 }}>Entfernte Pakete</b>
            {removed.map((p) => (
              <div key={p.id} className="row between">
                <div className="grow" style={{ minWidth: 0 }}>
                  <span className="muted">{p.title}</span>
                  <br />
                  <small>entfernt am {new Date(p.removedAt!).toLocaleDateString('de-DE')} · Fortschritt gespeichert</small>
                </div>
                <button className="btn small" aria-label={`${p.title} wiederherstellen`} onClick={() => restorePackage(exam.id, p.packageId)}>Wiederherstellen</button>
              </div>
            ))}
          </>
        )}
        <Link className="btn block" to="/unterlagen">Skripte für „Folie ansehen“</Link>
      </div>

      <div className="section-title">Prüfung pausieren</div>
      <div className="card stack">
        <small>
          Lernst du für diese Prüfung gerade anders (z. B. mit Übungen oder Altklausuren)? Pausiert wird sie nicht mehr abgefragt und nicht eingeplant; die Zeit geht an die übrigen Prüfungen. Karten, Lernstand und Hausaufgaben bleiben erhalten. Nach dem Fortsetzen sind die zwischenzeitlich fälligen Wiederholungen nachzuholen.
        </small>
        {exam.pausedAt ? (
          <button className="btn" onClick={() => db.exams.update(exam.id, { pausedAt: undefined })}>Prüfung fortsetzen</button>
        ) : (
          <button className="btn" onClick={() => db.exams.update(exam.id, { pausedAt: Date.now() })}>Prüfung pausieren</button>
        )}
      </div>

      <div className="section-title">Fachprofil für Claude</div>
      <div className="card stack">
        <div className="row between">
          <div className="grow">
            <b>Fachprofil</b>
            <br />
            <small>{profileSummary}</small>
          </div>
          <Link className="btn small" to={`/pruefung/${exam.id}/profil`}>{suggested.length ? 'Prüfen' : filled.length ? 'Ändern' : 'Ausfüllen'}</Link>
        </div>
        {suggested.length > 0 && (
          <div className="notice" style={{ margin: 0 }}>
            Claude hat {suggested.map(fieldLabel).join(', ')} vorgeschlagen – bitte prüfen und speichern.
          </div>
        )}
        <small className="muted">
          Den Auftrag für Claude kopierst du auf der Seite <Link to="/pruefungen">Prüfungen</Link> – er enthält alle Fächer. Neue Pakete ordnet der Import selbst dieser Prüfung zu.
        </small>
      </div>
      </div>
      </div>
    </>
  )
}
