import { useEffect, useState } from 'react'
import { ApiError, request } from './api'

export function useRequest<T>(path: string, token?: string) {
  const [retryToken, setRetryToken] = useState(0)
  const [outcome, setOutcome] = useState<{ path: string; value?: T; error?: unknown }>()
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    request<T>(path, { signal: controller.signal, headers: token ? { Authorization: 'Bearer ' + token } : undefined }).then(
      value => { if (!controller.signal.aborted) setOutcome({ path, value }) },
      error => { if (!controller.signal.aborted) setOutcome({ path, error }) },
    )
    return () => controller.abort()
  }, [path, retryToken, token])
  return {
    value: outcome?.path === path ? outcome.value : undefined,
    error: outcome?.path === path ? outcome.error : undefined,
    retry: () => { setOutcome(undefined); setRetryToken(token => token + 1) },
  }
}

export function Loading() {
  return <div role="status" className="loading-state">
    <span className="sr-only">กำลังโหลดเนื้อหา…</span>
    <span /><span /><span />
  </div>
}

export function RequestError({ error, retry }: { error: unknown; retry: () => void }) {
  const message = error instanceof ApiError && error.status === 404 ? 'ไม่พบเนื้อหานี้' : 'โหลดเนื้อหาไม่สำเร็จ'
  return <div className="notice" role="alert"><p>{message}</p><button onClick={retry}>ลองอีกครั้ง</button></div>
}
