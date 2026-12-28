import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && key)
export const supabase = createClient(url || 'http://localhost:54321', key || 'public-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

/** RPC 호출: 실패하면 서버가 보낸 한국어 메시지로 던진다 */
export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(cleanError(error.message))
  return data as T
}

export function cleanError(msg: string): string {
  if (/JWT|session/i.test(msg)) return '다시 로그인해 주세요'
  if (/row-level security|permission denied/i.test(msg)) return '권한이 없어요'
  if (/Failed to fetch|NetworkError/i.test(msg)) return '인터넷 연결을 확인해 주세요'
  return msg
}

/** select 결과를 꺼내고 에러면 던진다 */
export async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(cleanError(error.message))
  return data as T
}
