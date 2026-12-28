import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

/** 비동기 불러오기 + 다시 불러오기 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn); fnRef.current = fn
  const reload = useCallback(async () => {
    try { setError(null); setData(await fnRef.current()) }
    catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setLoading(true); reload() }, deps)
  return { data, error, loading, reload, setData }
}

/** 테이블이 바뀌면 다시 불러온다 (Supabase Realtime). 너무 자주 부르지 않게 0.4초 모아서 */
export function useLive(channel: string, tables: { table: string; filter?: string }[], onChange: () => void, enabled = true) {
  const cb = useRef(onChange); cb.current = onChange
  useEffect(() => {
    if (!enabled) return
    let t: ReturnType<typeof setTimeout> | undefined
    const fire = () => { clearTimeout(t); t = setTimeout(() => cb.current(), 400) }
    let ch = supabase.channel(channel + ':' + Math.random().toString(36).slice(2))
    for (const x of tables) {
      ch = ch.on('postgres_changes' as never, { event: '*', schema: 'public', table: x.table, ...(x.filter ? { filter: x.filter } : {}) } as never, fire)
    }
    ch.subscribe()
    // 화면으로 돌아오면 한 번 더 (백그라운드에서 놓친 변화)
    const vis = () => { if (document.visibilityState === 'visible') fire() }
    document.addEventListener('visibilitychange', vis)
    return () => { clearTimeout(t); supabase.removeChannel(ch); document.removeEventListener('visibilitychange', vis) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, enabled, JSON.stringify(tables)])
}

/** 1초(또는 원하는 간격)마다 다시 그리기: 남은 시간·경과 시간 */
export function useTick(ms = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(i) }, [ms])
  return now
}
