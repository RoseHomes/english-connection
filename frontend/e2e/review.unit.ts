import { expect, test } from '@playwright/test'
import { dailyQueue, mastery, projectLearning, schedule, uniqueEvents, type LearningEvent } from '../src/learningEvents'

const day = 86_400_000
const word = '#/vocabulary/ec-v01-u01/word'

test('intervals grow following recall, failed recall returns in ten minutes', () => {
  const first = schedule(undefined, 'good', day, '1')
  const second = schedule(first, 'good', first.due, '2')
  const third = schedule(second, 'easy', second.due, '3')
  const fourth = schedule(third, 'easy', third.due, '4')
  expect([first.interval, second.interval, third.interval, fourth.interval]).toEqual([1, 3, 8, 22])
  expect(mastery(fourth)).toBe('mastered')
  const lapse = schedule(fourth, 'again', fourth.due, '5')
  expect(lapse).toMatchObject({ interval: 0, due: fourth.due + 600_000, lapses: 1 })
})

test('replays repeated uploads, concurrent ratings, lesson progress and removal consistently', () => {
  const saved: LearningEvent = { id: 'a', at: 1, type: 'bookmark', href: word, title: 'word', detail: '', saved: true }
  const rating: LearningEvent = { id: 'b', at: 2, type: 'rating', href: word, rating: 'good', previous: saved.id }
  const concurrent: LearningEvent = { ...rating, id: 'c', rating: 'easy' }
  const lesson: LearningEvent = { id: 'd', at: 3, type: 'study', key: 'lesson', seen: [1, 2], done: false }
  const complete: LearningEvent = { ...lesson, id: 'e', at: 4, seen: [0, 2], done: true }
  const removed: LearningEvent = { ...saved, id: 'f', at: 5, saved: false }
  const events = uniqueEvents([concurrent, complete], [saved, rating, lesson, rating])
  const state = projectLearning(events)
  expect(state.activity.study.lesson).toEqual({ seen: [0, 1, 2], done: true, at: 4 })
  expect(state.cards[0]).toMatchObject({ interval: 1, repetitions: 1 })
  expect(projectLearning([...events].reverse())).toEqual(state)
  expect(dailyQueue(state.cards, day + 1)).toEqual([])
  expect(dailyQueue(state.cards, day + 2)).toHaveLength(1)
  expect(projectLearning([...events, removed]).cards).toEqual([])
})

test('mistakes share a schedule across lesson and library attempts', () => {
  const exercise = { chapter: 'ec-v01-u01', version: 'a'.repeat(64), id: 'exercise' }
  const wrong: LearningEvent = { id: '1', at: 2, type: 'attempt', href: '#/lesson', key: 'lesson:1',
    title: 'question', result: 'incorrect', exercise }
  const right: LearningEvent = { ...wrong, id: '2', at: 3, href: '#/practice', key: 'activity:exercise', result: 'correct' }
  expect(dailyQueue(projectLearning([wrong]).cards, 2)).toHaveLength(1)
  const state = projectLearning([wrong, right])
  expect(state.cards).toHaveLength(1)
  expect(state.cards[0]).toMatchObject({ due: day + 3, kind: 'mistake', repetitions: 1 })
  expect(state.activity.attempts).toHaveLength(2)
})
