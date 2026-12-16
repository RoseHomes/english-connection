import type { Result } from './api'
import { parseRoute, type Resume } from './routes'

export type Bookmark = { href: string; title: string; detail: string }
export type ExerciseIdentity = { chapter: string; version: string; id: string }
export type Attempt = { key: string; href: string; title: string; result: Result; at: number; exercise?: ExerciseIdentity }
export type StudyRecord = { seen: number[]; done: boolean; at: number }
export type Rating = 'again' | 'hard' | 'good' | 'easy'
export type Change =
  | ({ type: 'study'; key: string; resume?: Resume } & Omit<StudyRecord, 'at'>)
  | { type: 'resume'; resume: Resume }
  | ({ type: 'bookmark'; saved: boolean } & Bookmark)
  | ({ type: 'attempt' } & Omit<Attempt, 'at'>)
  | { type: 'rating'; href: string; rating: Rating; previous?: string }
export type LearningEvent = Change & { id: string; at: number }
export type Activity = { bookmarks: Bookmark[]; attempts: Attempt[]; study: Record<string, StudyRecord> }
export const emptyActivity: Activity = { bookmarks: [], attempts: [], study: {} }

const DAY = 86_400_000
const MINUTE = 60_000
export type Schedule = { due: number; interval: number; repetitions: number; lapses: number; lastId: string }
export type ReviewCard = Schedule & {
  key: string; kind: 'vocabulary' | 'mistake'; href: string; title: string; exercise?: ExerciseIdentity
}

export function schedule(previous: Schedule | undefined, rating: Rating, at: number, lastId: string): Schedule {
  const interval = previous?.interval ?? 0
  const days = rating === 'again' ? 0 : rating === 'hard' ? Math.max(1, Math.round(interval * 1.2))
    : rating === 'easy' ? Math.max(4, Math.round(interval * 2.8))
      : interval === 0 ? 1 : interval === 1 ? 3 : Math.max(7, Math.round(interval * 2))
  const next = Math.min(days, 365)
  return {
    due: at + (next ? next * DAY : 10 * MINUTE), interval: next, lastId,
    repetitions: (previous?.repetitions ?? 0) + 1,
    lapses: (previous?.lapses ?? 0) + Number(rating === 'again'),
  }
}

export function mastery(card: Schedule) {
  return card.interval >= 21 ? 'mastered' : card.repetitions ? 'learning' : 'new'
}

function newCard(at: number, id: string): Schedule {
  return { due: at, interval: 0, repetitions: 0, lapses: 0, lastId: id }
}

export function uniqueEvents(...lists: LearningEvent[][]) {
  return [...new Map(lists.flat().map(event => [event.id, event])).values()]
}

export function projectLearning(events: LearningEvent[]) {
  const activity: Activity = { bookmarks: [], attempts: [], study: Object.create(null) }
  const bookmarks = new Map<string, Bookmark>()
  const vocabulary = new Map<string, ReviewCard>()
  const mistakes = new Map<string, ReviewCard>()
  const reviewTimes: number[] = []
  let resume: Resume | undefined
  const ordered = [...events].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  const exerciseKey = (exercise: ExerciseIdentity) => JSON.stringify([exercise.chapter, exercise.version, exercise.id])
  const aliases = new Map<string, ExerciseIdentity>()
  for (const event of ordered) {
    if (event.type === 'attempt' && event.exercise) aliases.set(event.href + '\0' + event.key, event.exercise)
  }
  for (const event of ordered) {
    switch (event.type) {
      case 'study': {
        const old = activity.study[event.key]
        activity.study[event.key] = {
          seen: [...new Set([...(old?.seen ?? []), ...event.seen])].sort((a, b) => a - b),
          done: (old?.done ?? false) || event.done, at: event.at,
        }
        if (event.resume) resume = event.resume
        break
      }
      case 'resume':
        resume = event.resume
        break
      case 'bookmark': {
        if (event.saved) {
          const { href, title, detail } = event
          bookmarks.set(href, { href, title, detail })
          const route = parseRoute(href)
          if (route.page === 'library' && route.destination === 'vocabulary' && route.id && !vocabulary.has(href)) {
            vocabulary.set(href, { key: href, kind: 'vocabulary', href, title, ...newCard(event.at, event.id) })
          }
        } else bookmarks.delete(event.href)
        break
      }
      case 'rating': {
        const old = vocabulary.get(event.href)
        if (!old || event.previous !== old.lastId) break
        vocabulary.set(event.href, { ...old, ...schedule(old, event.rating, event.at, event.id) })
        reviewTimes.push(event.at)
        break
      }
      case 'attempt': {
        activity.attempts.push(event)
        const exercise = event.exercise ?? aliases.get(event.href + '\0' + event.key)
        const key = exercise ? exerciseKey(exercise) : event.key || event.href
        const old = mistakes.get(key)
        if (event.result === 'incorrect') {
          const next = old ? schedule(old, 'again', event.at, event.id) : newCard(event.at, event.id)
          if (old) reviewTimes.push(event.at)
          mistakes.set(key, { key, kind: 'mistake', href: event.href, title: event.title, exercise, ...next })
        } else if (old && (old.interval === 0 || old.due <= event.at)
          && (event.result === 'correct' || event.result === 'matches_reference')) {
          mistakes.set(key, { ...old, ...schedule(old, 'good', event.at, event.id) })
          reviewTimes.push(event.at)
        }
        break
      }
    }
  }
  activity.bookmarks = [...bookmarks.values()].reverse()
  const cards = [...vocabulary.values()].filter(card => bookmarks.has(card.href)).concat([...mistakes.values()])
  return { activity, resume, cards, reviewTimes }
}

export function dailyQueue(cards: ReviewCard[], now: number) {
  return cards.filter(card => card.due <= now).sort((a, b) => a.due - b.due || a.key.localeCompare(b.key))
}
