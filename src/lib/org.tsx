import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from './auth'

/**
 * 지금 들어가 있는 단체. 단체를 누르고 들어가면 대회·랭킹·MY·하단 탭이 모두 그 단체 것만 보인다.
 * /o/:code 주소면 거기서, 대회·부서 화면이면 그 대회의 단체로 정한다. 첫 화면(/)으로 나가면 풀린다.
 */
const KEY = 'current-org'
const Ctx = createContext<{ code: string | null; set: (c: string | null) => void }>({ code: null, set: () => {} })

export function OrgProvider({ children }: { children: ReactNode }) {
  const loc = useLocation()
  const [code, setCode] = useState<string | null>(() => { try { return sessionStorage.getItem(KEY) } catch { return null } })
  const set = (c: string | null) => {
    setCode(c)
    try { c ? sessionStorage.setItem(KEY, c) : sessionStorage.removeItem(KEY) } catch { /* 저장 못 해도 됨 */ }
  }
  useEffect(() => {
    const m = loc.pathname.match(/^\/o\/([^/]+)/)
    if (m) { if (m[1].toUpperCase() !== code) set(m[1].toUpperCase()) }
    else if (loc.pathname === '/') set(null)
  }, [loc.pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  return <Ctx.Provider value={{ code, set }}>{children}</Ctx.Provider>
}

/** 지금 단체 코드와, 그 단체 안의 주소를 만드는 함수 */
export function useOrg() {
  const { code } = useContext(Ctx)
  const { orgs } = useAuth()
  const org = orgs.find(o => o.code === code) ?? null
  const path = (sub = '') => (code ? `/o/${code}${sub}` : sub || '/')
  return { code, org, path }
}

/** 대회·부서 화면에서 그 대회의 단체로 맞춘다 */
export function useEnterOrg(orgId: string | undefined) {
  const { orgs } = useAuth()
  const { code, set } = useContext(Ctx)
  useEffect(() => {
    const o = orgs.find(x => x.id === orgId)
    if (o && o.code !== code) set(o.code)
  }, [orgId, orgs]) // eslint-disable-line react-hooks/exhaustive-deps
}
