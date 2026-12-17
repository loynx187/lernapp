import { describe, expect, it } from 'vitest'
import { answerCram, cramCards, currentCram, openCram, repeatMissed, startCram } from './cram'
import type { StudyCard } from './db'

const card = (id: string, over: Partial<StudyCard> = {}) => ({ id, packageId: 'p', order: Number(id.slice(1)), type: 'basic', archived: 0, front: id, back: '', ...over }) as StudyCard

describe('Notfall-Lernmodus', () => {
  it('nimmt alle Karteikarten, aber keine Aufgaben und keine gelöschten', () => {
    const cards = [card('k2'), card('k1'), card('a1', { type: 'task' }), card('k3', { deletedAt: 1, archived: 1 })]
    expect(cramCards(cards).map((c) => c.id)).toEqual(['k1', 'k2'])
  })

  it('wiederholt nicht gewusste Karten, bis alle gewusst sind', () => {
    let s = startCram(['a', 'b', 'c'], ['p'], false)
    s = answerCram(s, true) // a gewusst
    s = answerCram(s, false) // b nicht gewusst → ans Ende
    expect(s.queue).toEqual(['c', 'b'])
    s = answerCram(s, true)
    s = answerCram(s, true)
    expect(s.queue).toEqual([])
    expect(s.known).toEqual(['a', 'c', 'b'])
    expect(repeatMissed(s, false).queue).toEqual(['b'])
  })

  it('mischt auf Wunsch, ohne Karten zu verlieren', () => {
    const ids = Array.from({ length: 20 }, (_, i) => `c${i}`)
    const s = startCram(ids, [], true)
    expect([...s.queue].sort()).toEqual([...ids].sort())
  })

  it('unsichere Karten kommen erst nach den nicht gewussten wieder', () => {
    let s = startCram(['a', 'b', 'c'], ['p'], false)
    s = answerCram(s, 'unsure') // a unsicher → ganz nach hinten
    s = answerCram(s, false) // b nicht gewusst → ans Ende der Runde, aber vor a
    expect([s.queue, s.later]).toEqual([['c', 'b'], ['a']])
    s = answerCram(s, true) // c
    s = answerCram(s, true) // b
    expect(currentCram(s)).toBe('a')
    expect(openCram(s)).toBe(1)
    s = answerCram(s, true)
    expect(openCram(s)).toBe(0)
    expect(repeatMissed(s, false).queue).toEqual(['b', 'a'])
  })
})
