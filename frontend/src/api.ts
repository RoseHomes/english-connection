export type ChapterCard = {
  id: string
  sequence: number
  level_target: string
  volume: number
  title_th: string
  title_en: string
  status: string
  lesson_count?: number
}

type Resource = { id: string; title_th?: string; size: number; formative_only?: boolean }
export type Chapter = Omit<ChapterCard, 'sequence'> & {
  version: string
  objectives_th: string[]
  prerequisites: { id: string; available: boolean }[]
  lessons: (Resource & { objective_th: string; estimated_minutes: number; sections: Section[] })[]
  checkpoints: Resource[]
}

export type Media = { media_state?: string | null; audio_url?: string; audio_cues_url?: string }
export type TextPair = Media & { en: string; th: string; title_th?: string }
export type Exercise = Media & {
  id: string
  type: string
  prompt: string
  options?: string[]
  status: 'ready' | 'audio_unavailable' | 'speaking_practice' | 'unsupported'
  speaking_example?: string
  speaking_hint?: string
  reading?: TextPair
}
export type ActivityCard = Pick<Exercise, 'id' | 'type' | 'status'>
export type Vocabulary = TextPair & { id: string; pos: string; ipa_us?: string | null; example_en: string; example_th: string; example_audio?: Media }
export type Reading = TextPair & { id: string; questions: string[] }
export type Dialogue = { id: string; title_th: string; turns: (TextPair & { speaker: string })[]; response_exercise_id?: string }
export type Concept = { id: string; title_th: string; objective_th: string; text_th: string; estimated_minutes: number;
  examples: (TextPair & { id: string })[]; practice_index: number | null }
export type ReviewSet = { id: string; day: number; note_th: string; exercise_ids: string[] }
export type Library<T> = { version: string; items: T[] }
export type Step = { index: number; total: number } & (
  | { type: 'explanation'; data: { text_th: string } }
  | { type: 'vocabulary_card'; data: Vocabulary }
  | { type: 'example_card'; data: TextPair }
  | { type: 'reading_card'; data: TextPair & { questions: string[] } }
  | { type: 'dialogue_card'; data: { title_th: string; turns: (TextPair & { speaker: string })[] } }
  | { type: 'exercise'; data: Exercise }
  | { type: 'unsupported'; data: Record<string, never> }
)
export type Section = { type: Step["type"] | string; start: number }
export type Result = 'correct' | 'incorrect' | 'matches_reference' | 'self_review'
export type Feedback = { result: Result; reference: string; explanation_th: string }

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(String(status))
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api/v1' + path, options)
  if (!response.ok) throw new ApiError(response.status)
  return response.json() as Promise<T>
}

export type ChaptersPage = { items: ChapterCard[]; next_after: number | null }
