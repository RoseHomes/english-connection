import { createContext, useContext } from 'react'
import type { Result } from './api'
import { readLocal, writeLocal } from './routes'

export const PREFERENCES = 'english-connection.preferences.v1'
export const ACTIVITY = 'english-connection.activity.v1'
export type TranslationMode = 'english' | 'hints' | 'bilingual'
export type Preferences = { dark: boolean; translation: TranslationMode; collapsed: boolean; sessionSize: 5 | 10 | 15; audioSpeed: string }
export const readPreferences = (): Preferences => {
  const stored = readLocal<Partial<Preferences> & { translations?: boolean }>(PREFERENCES, {})
  return {
    dark: stored.dark === true,
    translation: stored.translation && ['english', 'hints', 'bilingual'].includes(stored.translation)
      ? stored.translation : stored.translations === false ? 'english' : stored.translations === true ? 'bilingual' : 'hints',
    collapsed: stored.collapsed === true,
    sessionSize: stored.sessionSize === 5 || stored.sessionSize === 15 ? stored.sessionSize : 10,
    audioSpeed: ['0.75', '1', '1.25'].includes(stored.audioSpeed ?? '') ? stored.audioSpeed! : '1',
  }
}

export type Bookmark = { href: string; title: string; detail: string }
export type Attempt = { key: string; href: string; title: string; result: Result; at: number }
export type StudyRecord = { seen: number[]; done: boolean; at: number }
type Activity = { bookmarks: Bookmark[]; attempts: Attempt[]; study: Record<string, StudyRecord> }
const EMPTY: Activity = { bookmarks: [], attempts: [], study: {} }
export const readActivity = () => readLocal(ACTIVITY, EMPTY)
export function changeActivity(update: (activity: Activity) => Activity) {
  const next = update(readActivity())
  writeLocal(ACTIVITY, next)
  window.dispatchEvent(new CustomEvent('study-activity', { detail: next }))
}
export function markStep(key: string, index: number, total: number, complete: boolean) {
  changeActivity(state => {
    const old = state.study[key]
    const seen = [...new Set([...(old?.seen ?? []), index])]
    return { ...state, study: { ...state.study, [key]: { seen, done: (old?.done ?? false) || (complete && seen.length === total), at: Date.now() } } }
  })
}

export const LearningContext = createContext<{
  prefs: Preferences; change: (patch: Partial<Preferences>) => void; activity: Activity
}>({ prefs: { dark: false, translation: 'hints', collapsed: false, sessionSize: 10, audioSpeed: '1' }, change: () => {}, activity: EMPTY })
export const useLearning = () => useContext(LearningContext)
