import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Organization, Profile } from './types'

interface AuthState {
  session: Session | null
  uid: string | undefined
  profile: Profile | null
  grades: Record<string, string>        // org_id → 등급
  adminOrgs: string[]                    // 내가 관리하는 단체
  orgs: Organization[]
  loading: boolean
  refresh: () => Promise<void>
}

const Ctx = createContext<AuthState>({} as AuthState)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [grades, setGrades] = useState<Record<string, string>>({})
  const [adminOrgs, setAdminOrgs] = useState<string[]>([])
  const [orgs, setOrgs] = useState<Organization[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (s: Session | null) => {
    try { await loadInner(s) } catch (e) { console.error(e) } finally { setLoading(false) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const loadInner = async (s: Session | null) => {
    const { data: o } = await supabase.from('organizations').select('*').eq('active', true).order('sort')
    setOrgs((o as Organization[]) ?? [])
    if (!s) { setProfile(null); setGrades({}); setAdminOrgs([]); return }
    const uid = s.user.id
    const [p, g, a] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
      supabase.from('profile_grades').select('org_id, grade').eq('user_id', uid),
      supabase.from('org_admins').select('org_id').eq('user_id', uid),
    ])
    const prof = (p.data as Profile) ?? null
    setProfile(prof)
    setGrades(Object.fromEntries(((g.data as { org_id: string; grade: string }[]) ?? []).map(x => [x.org_id, x.grade])))
    setAdminOrgs(prof?.is_platform_admin ? ((o as Organization[]) ?? []).map(x => x.id) : ((a.data as { org_id: string }[]) ?? []).map(x => x.org_id))
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); load(data.session) })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); load(s) })
    return () => sub.subscription.unsubscribe()
  }, [load])

  const refresh = useCallback(() => load(session), [load, session])
  return (
    <Ctx.Provider value={{ session, uid: session?.user.id, profile, grades, adminOrgs, orgs, loading, refresh }}>
      {children}
    </Ctx.Provider>
  )
}

export const useAuth = () => useContext(Ctx)
