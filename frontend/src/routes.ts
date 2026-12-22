export type Workspace = { chapter: string; kind: 'lesson' | 'checkpoint'; id: string; index: number }
export type Resume = Workspace & { version: string; title: string }
export const destinations = ['vocabulary', 'grammar', 'reading', 'listening', 'speaking', 'writing',
  'dialogues', 'review', 'assessments', 'progress', 'saved'] as const
export type Destination = typeof destinations[number]
export type Route = { page: 'home' } | { page: 'curriculum' } | { page: 'chapter'; chapter: string } |
  { page: 'settings' } | { page: 'account' } |
  { page: 'placement'; id?: string; results?: boolean } |
  ({ page: 'study' } & Workspace) | { page: 'library'; destination: Destination; chapter?: string; id?: string } |
  { page: 'practice'; chapter: string; group: string; id: string }

export const CHAPTER_PATH = '#/curriculum/'
export const RESUME_KEY = 'english-connection.resume.v1'

export function placementLink(id?: string, results = false) {
  return id ? '#/placement/' + (results ? 'results/' : 'test/') + id : '#/placement'
}

export function studyLink(work: Workspace): string {
  return CHAPTER_PATH + [work.chapter, work.kind, work.id, work.index].map(encodeURIComponent).join('/')
}

export function libraryLink(destination: Destination, chapter?: string, id?: string) {
  return '#/' + [destination, chapter, id].filter(Boolean).map(item => encodeURIComponent(item!)).join('/')
}

export function practiceLink(chapter: string, group: string, id: string) {
  return '#/practice/' + [chapter, group, id].map(encodeURIComponent).join('/')
}

export function parseRoute(hash: string): Route {
  if (hash === '#/curriculum') return { page: 'curriculum' }
  if (hash === '#/settings') return { page: 'settings' }
  if (hash === '#/account') return { page: 'account' }
  if (hash === '#/placement') return { page: 'placement' }
  const placement = /^#\/placement\/(test|results)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(hash)
  if (placement) return { page: 'placement', id: placement[2], results: placement[1] === 'results' }
  const parts = /^#\/([a-z]+)(?:\/(ec-v\d+-u\d+))?(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(hash)
  if (parts) {
    const [, name, chapter, resource, activity] = parts
    try {
      if (name === 'practice' && chapter && resource && activity) {
        return { page: 'practice', chapter, group: decodeURIComponent(resource), id: decodeURIComponent(activity) }
      }
      if (destinations.includes(name as Destination) && !activity && (!resource || chapter)) {
        return { page: 'library', destination: name as Destination, chapter, id: resource ? decodeURIComponent(resource) : undefined }
      }
    } catch {
      return { page: 'home' }
    }
  }
  const match = /^#\/curriculum\/(ec-v\d+-u\d+)(?:\/(lesson|checkpoint)\/([^/]+)\/(\d{1,4}))?$/.exec(hash)
  if (!match) return { page: 'home' }
  const [, chapter, kind, item, index] = match
  if (kind !== 'lesson' && kind !== 'checkpoint') return { page: 'chapter', chapter }
  try {
    return { page: 'study', chapter, kind, id: decodeURIComponent(item), index: Number(index) }
  } catch {
    return { page: 'chapter', chapter }
  }
}

export function savedResume(): Resume | null {
  const saved = readLocal<Resume | null>(RESUME_KEY, null)
  if (!saved || typeof saved.title !== 'string' || !/^[0-9a-f]{64}$/.test(saved.version) ||
      typeof saved.id !== 'string' || !Number.isInteger(saved.index) || saved.index < 0 ||
      !['lesson', 'checkpoint'].includes(saved.kind) || !/^ec-v\d+-u\d+$/.test(saved.chapter)) return null
  return saved
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T ?? fallback
  } catch {
    return fallback
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Study still works when browser storage is unavailable.
  }
}

