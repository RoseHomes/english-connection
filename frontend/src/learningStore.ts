import { createStore, get, update } from 'idb-keyval'
import { useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { request } from './api'
import { emptyActivity, projectLearning, uniqueEvents, type Activity, type Change, type LearningEvent } from './learningEvents'
import { readLocal, savedResume } from './routes'

const vaultKey = 'vault'
const legacyKey = 'english-connection.activity.v1'
const accountKey = (owner: string) => 'account:' + owner
const db = createStore('english-connection.learning', 'learning')
const notifications = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('english-connection-learning')
const notify = () => {
  window.dispatchEvent(new Event('learning-change'))
  notifications?.postMessage(null)
}
type Vault = { guest: LearningEvent[]; outbox: Record<string, LearningEvent[]> }
type Account = { cursor: string; events: LearningEvent[] }
type Page = Account & { more: boolean }
type Snapshot = { events: LearningEvent[]; guestCount: number; pending: number }
const emptyAccount: Account = { cursor: '0', events: [] }
const emptySnapshot: Snapshot = { events: [], guestCount: 0, pending: 0 }
const batchSize = 64
let volatileVault: Vault | undefined

function makeEvent(change: Change, at = Date.now()): LearningEvent {
  return { ...change, at, id: crypto.randomUUID() }
}

function legacyVault(): Vault {
  const old = readLocal<Activity>(legacyKey, emptyActivity)
  const guest: LearningEvent[] = []
  for (const [index, item] of (Array.isArray(old.bookmarks) ? old.bookmarks : []).entries()) {
    if (item && typeof item.href === 'string' && /^#\/\S*$/.test(item.href) && typeof item.title === 'string' && typeof item.detail === 'string') {
      const { href, title, detail } = item
      guest.push(makeEvent({ type: 'bookmark', href, title, detail, saved: true }, index))
    }
  }
  for (const item of Array.isArray(old.attempts) ? old.attempts : []) {
    if (item && typeof item.key === 'string' && typeof item.href === 'string' && /^#\/\S*$/.test(item.href)
      && typeof item.title === 'string' && Number.isSafeInteger(item.at) && item.at >= 0
      && ['correct', 'incorrect', 'matches_reference', 'self_review'].includes(item.result)) {
      const { at, key, href, title, result } = item
      guest.push(makeEvent({ type: 'attempt', key, href, title, result }, at))
    }
  }
  for (const [key, item] of Object.entries(old.study ?? {})) {
    if (item && Array.isArray(item.seen) && Number.isSafeInteger(item.at) && item.at >= 0) {
      guest.push(makeEvent({ type: 'study', key, seen: item.seen.filter(i => Number.isInteger(i) && i >= 0 && i <= 5000),
        done: item.done === true }, item.at))
    }
  }
  const resume = savedResume()
  if (resume) {
    const { chapter, version, kind, id, index, title } = resume
    const key = [chapter, version, kind, id].join(':')
    guest.push(makeEvent({ type: 'resume', resume: { chapter, version, kind, id, index, title } }, old.study?.[key]?.at ?? 0))
  }
  return { guest, outbox: {} }
}

async function readVault() {
  try {
    const stored = await get<Vault>(vaultKey, db)
    if (stored) return stored
    let initial: Vault | undefined
    await update<Vault>(vaultKey, current => (initial = current ?? legacyVault()), db)
    return initial!
  } catch {
    volatileVault ??= legacyVault()
    return volatileVault
  }
}

async function readSnapshot(owner?: string): Promise<Snapshot> {
  const vault = await readVault()
  if (!owner) return { events: vault.guest, guestCount: vault.guest.length, pending: 0 }
  const account = await get<Account>(accountKey(owner), db) ?? emptyAccount
  const pending = vault.outbox[owner] ?? []
  return { events: uniqueEvents(pending, account.events), guestCount: vault.guest.length, pending: pending.length }
}

async function append(owner: string | undefined, event: LearningEvent) {
  try {
    await update<Vault>(vaultKey, stored => {
      const vault = stored ?? legacyVault()
      if (owner) vault.outbox[owner] = [...(vault.outbox[owner] ?? []), event]
      else vault.guest.push(event)
      return vault
    }, db)
    notify()
    return true
  } catch {
    if (!owner) {
      volatileVault ??= legacyVault()
      volatileVault.guest.push(event)
      notify()
    }
    return false
  }
}

async function moveGuest(owner: string) {
  await update<Vault>(vaultKey, stored => {
    const vault = stored ?? legacyVault()
    vault.outbox[owner] = uniqueEvents(vault.outbox[owner] ?? [], vault.guest)
    vault.guest = []
    return vault
  }, db)
  notify()
}

function laterCursor(a: string, b: string) {
  return BigInt(a) >= BigInt(b) ? a : b
}

async function synchronize(session: Session, signal: AbortSignal) {
  const owner = session.user.id
  const headers = { Authorization: 'Bearer ' + session.access_token }
  const { outbox } = await readVault()
  const key = accountKey(owner)
  const pending = outbox[owner] ?? []
  for (let i = 0; i < pending.length; i += batchSize) {
    await request('/account/events', {
      method: 'POST', signal, headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: pending.slice(i, i + batchSize) }),
    })
  }
  let after = (await get<Account>(key, db))?.cursor ?? '0'
  let more = true
  const incoming: LearningEvent[] = []
  while (more) {
    const page: Page = await request('/account/events?after=' + after, { headers, signal, cache: 'no-store' })
    after = page.cursor
    more = page.more
    incoming.push(...page.events)
  }
  signal.throwIfAborted()
  if (!incoming.length && !pending.length) return
  await update<Account>(key, current => ({
    events: uniqueEvents(current?.events ?? [], incoming),
    cursor: laterCursor(current?.cursor ?? '0', after),
  }), db)
  if (pending.length) {
    const accepted = new Set(pending.map(event => event.id))
    await update<Vault>(vaultKey, stored => {
      const vault = stored ?? legacyVault()
      vault.outbox[owner] = (vault.outbox[owner] ?? []).filter(event => !accepted.has(event.id))
      return vault
    }, db)
  }
  notify()
}

export function useLearningStore(session: Session | null, authReady: boolean) {
  const owner = session?.user.id
  const scope = owner ?? 'guest'
  const [loaded, setLoaded] = useState<{ scope: string; snapshot: Snapshot }>()
  const [status, setStatus] = useState<{ scope: string; state: 'syncing' | 'ready' | 'error' }>()
  const [storageIssue, setStorageIssue] = useState('')

  useEffect(() => {
    if (!authReady) return
    let version = 0
    let closed = false
    function refresh() {
      const index = ++version
      void readSnapshot(owner).then(snapshot => {
        if (!closed && index === version) setLoaded({ scope, snapshot })
      }).catch(() => {
        if (!closed) {
          setStorageIssue(scope)
          setLoaded(current => current?.scope === scope ? current : { scope, snapshot: emptySnapshot })
        }
      })
    }
    refresh()
    window.addEventListener('learning-change', refresh)
    notifications?.addEventListener('message', refresh)
    return () => {
      closed = true
      window.removeEventListener('learning-change', refresh)
      notifications?.removeEventListener('message', refresh)
    }
  }, [authReady, owner, scope])

  useEffect(() => {
    if (!session || !authReady) return
    const controller = new AbortController()
    let running = false
    let queued = false
    async function sync() {
      if (controller.signal.aborted || !session) return
      if (running) { queued = true; return }
      running = true
      setStatus({ scope, state: 'syncing' })
      try {
        await synchronize(session, controller.signal)
        if (!controller.signal.aborted) setStatus({ scope, state: 'ready' })
      } catch {
        if (!controller.signal.aborted) setStatus({ scope, state: 'error' })
      } finally {
        running = false
        if (queued) { queued = false; void sync() }
      }
    }
    const trigger = () => { if (!document.hidden) void sync() }
    void sync()
    const interval = window.setInterval(trigger, 15_000)
    window.addEventListener('online', trigger)
    window.addEventListener('focus', trigger)
    window.addEventListener('learning-change', trigger)
    document.addEventListener('visibilitychange', trigger)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      window.removeEventListener('online', trigger)
      window.removeEventListener('focus', trigger)
      window.removeEventListener('learning-change', trigger)
      document.removeEventListener('visibilitychange', trigger)
    }
  }, [authReady, scope, session])

  const snapshot = loaded?.scope === scope ? loaded.snapshot : emptySnapshot
  const projection = useMemo(() => projectLearning(snapshot.events), [snapshot.events])
  return {
    ...projection, ready: authReady && loaded?.scope === scope,
    status: owner ? status?.scope === scope ? status.state : 'syncing' : 'guest',
    storageIssue: storageIssue === scope || (!owner && !!volatileVault),
    guestCount: snapshot.guestCount, pending: snapshot.pending,
    record: async (change: Change) => {
      const durable = await append(owner, makeEvent(change))
      if (!durable) setStorageIssue(scope)
      return durable || !owner
    },
    importGuest: async () => {
      if (owner) await moveGuest(owner)
    },
    retry: notify,
  } as const
}
