import { createContext, useContext } from 'react'
import { emptyActivity, type Activity, type Change, type ReviewCard } from './learningEvents'
import { readLocal, type Resume } from './routes'

export const PREFERENCES = 'english-connection.preferences.v1'
export const playbackSpeeds = ['0.75', '1', '1.25'] as const
export type PlaybackSpeed = typeof playbackSpeeds[number]
export type TranslationMode = 'english' | 'hints' | 'bilingual'
export type Preferences = { dark: boolean; translation: TranslationMode; collapsed: boolean; sessionSize: 5 | 10 | 15; audioSpeed: PlaybackSpeed }
export const readPreferences = (): Preferences => {
  const stored = readLocal<Partial<Preferences> & { translations?: boolean }>(PREFERENCES, {})
  return {
    dark: stored.dark === true,
    translation: stored.translation && ['english', 'hints', 'bilingual'].includes(stored.translation)
      ? stored.translation : stored.translations === false ? 'english' : stored.translations === true ? 'bilingual' : 'hints',
    collapsed: stored.collapsed === true,
    sessionSize: stored.sessionSize === 5 || stored.sessionSize === 15 ? stored.sessionSize : 10,
    audioSpeed: playbackSpeeds.find(speed => speed === stored.audioSpeed) ?? '1',
  }
}

export const LearningContext = createContext<{
  prefs: Preferences; change: (patch: Partial<Preferences>) => void; activity: Activity; resume?: Resume
  cards: ReviewCard[]; reviewTimes: number[]; status: 'guest' | 'ready' | 'syncing' | 'error'
  guestCount: number; pending: number; record: (change: Change) => Promise<boolean>; importGuest: () => Promise<void>; retry: () => void
}>({
  prefs: { dark: false, translation: 'hints', collapsed: false, sessionSize: 10, audioSpeed: '1' },
  change: () => {}, activity: emptyActivity, cards: [], reviewTimes: [], status: 'guest', guestCount: 0, pending: 0,
  record: async () => false, importGuest: async () => {}, retry: () => {},
})
export const useLearning = () => useContext(LearningContext)
