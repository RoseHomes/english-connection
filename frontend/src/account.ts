import { useEffect, useState } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { request } from './api'
import { readLocal, writeLocal } from './routes'

type Config = { url: string; key: string }
const recoveryKey = 'english-connection.password-recovery'
const configKey = 'english-connection.auth-config'
const callback = new URLSearchParams(location.search).get('auth')
const callbackHash = new URLSearchParams(location.hash.slice(1))
const callbackError = callbackHash.has('error') || new URLSearchParams(location.search).has('error')
const callbackType = callbackHash.get('type')
let callbackToken = callbackHash.get('access_token')
callbackHash.delete('access_token')
callbackHash.delete('refresh_token')
let clientRequest: Promise<SupabaseClient | null> | undefined

function getClient() {
  clientRequest ??= request<Config | null>('/account/config', { signal: AbortSignal.timeout(5000) }).then(config => {
    writeLocal(configKey, config)
    return config
  }).catch(error => {
    const cached = readLocal<Config | null>(configKey, null)
    if (cached) return cached
    throw error
  }).then(async config => {
    if (!config) return null
    const { createClient } = await import('@supabase/supabase-js')
    return createClient(config.url, config.key, {
      auth: { flowType: 'implicit', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    })
  }).catch(() => { clientRequest = undefined; throw new Error('Auth configuration unavailable') })
  return clientRequest
}

export const authRedirect = (type: 'confirm' | 'recovery') => location.origin + '/?auth=' + type

function recoveryOwner(owner?: string | null) {
  try {
    if (owner === null) sessionStorage.removeItem(recoveryKey)
    else if (owner) sessionStorage.setItem(recoveryKey, owner)
    return sessionStorage.getItem(recoveryKey)
  } catch { return null }
}

function clearCallback() {
  const url = new URL(location.href)
  for (const key of ['auth', 'error', 'error_code', 'error_description']) url.searchParams.delete(key)
  if (url.hash && !url.hash.startsWith('#/')) url.hash = ''
  history.replaceState(history.state, '', url.pathname + url.search + url.hash)
}

export function useAccount() {
  const [client, setClient] = useState<SupabaseClient | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [recovery, setRecovery] = useState(false)
  const [notice, setNotice] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let closed = false
    let unsubscribe: (() => void) | undefined
    void getClient().then(value => {
      if (closed) return
      setClient(value)
      setUnavailable(false)
      if (!value) { setReady(true); return }
      let callbackHandled = false
      const listener = value.auth.onAuthStateChange((event, next) => {
        if (closed) return
        if (event === 'PASSWORD_RECOVERY' && next) {
          recoveryOwner(next.user.id)
          setRecovery(true)
        } else if (event === 'INITIAL_SESSION') {
          const callbackRecovery = callbackType === 'recovery' && !!next && next.access_token === callbackToken
          if (callbackRecovery) recoveryOwner(next.user.id)
          setRecovery(callbackRecovery || (!!next && recoveryOwner() === next.user.id))
        } else if (event === 'SIGNED_OUT') {
          recoveryOwner(null)
          setRecovery(false)
        }
        if (event === 'INITIAL_SESSION' && callback && !callbackHandled) {
          callbackHandled = true
          if (callbackError || !next || (callbackToken && next.access_token !== callbackToken)) {
            setNotice('ลิงก์หมดอายุหรือใช้แล้ว กรุณาขอลิงก์ใหม่')
          }
          else if (callback === 'confirm') setNotice('ยืนยันอีเมลเรียบร้อยแล้ว')
          callbackToken = null
          clearCallback()
          location.hash = '#/settings'
        }
        if (event === 'PASSWORD_RECOVERY') {
          clearCallback()
          location.hash = '#/settings'
        }
        setSession(next)
        setReady(true)
      })
      unsubscribe = () => listener.data.subscription.unsubscribe()
    }).catch(() => {
      if (!closed) { setUnavailable(true); setReady(true) }
    })
    return () => { closed = true; unsubscribe?.() }
  }, [retry])

  return {
    client, session, ready, unavailable, recovery, notice,
    retry: () => setRetry(n => n + 1),
    finishRecovery: () => { recoveryOwner(null); setRecovery(false) },
  }
}

export type AccountState = ReturnType<typeof useAccount>
