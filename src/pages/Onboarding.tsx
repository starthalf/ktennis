import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { Field, Seg, Spinner, TopBar, useAction } from '../components/ui'
import type { Gender } from '../lib/types'

/** 첫 로그인 / 프로필 고치기 */
export default function Onboarding() {
  const { session, profile, orgs, grades, loading, refresh } = useAuth()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const next = sp.get('next') || '/'
  const [name, setName] = useState('')
  const [gender, setGender] = useState<Gender>('F')
  const [club, setClub] = useState('')
  const [birth, setBirth] = useState('')
  const [g, setG] = useState<Record<string, string>>({})
  const [agree, setAgree] = useState(false)
  const { busy, run } = useAction()

  useEffect(() => {
    if (profile) { setName(profile.name); setGender(profile.gender); setClub(profile.club ?? ''); setBirth(profile.birth_year ? String(profile.birth_year) : ''); setAgree(true) }
    else if (session) setName((session.user.user_metadata?.full_name as string | undefined)?.slice(0, 20) ?? '')
    setG(grades)
  }, [profile, session, grades])

  if (loading) return <Spinner />
  if (!session) return <Navigate to="/login" replace />
  const editing = !!profile
  const valid = name.trim().length >= 2 && agree

  return (
    <>
      <TopBar back={editing} title={editing ? '프로필' : undefined} />
      <form className="page" onSubmit={e => { e.preventDefault(); run(async () => {
        const row = { id: session.user.id, name: name.trim(), gender, club: club.trim() || null, birth_year: birth ? Number(birth) : null }
        const { error } = editing
          ? await supabase.from('profiles').update(row).eq('id', session.user.id)
          : await supabase.from('profiles').insert(row)
        if (error) throw new Error(error.message)
        for (const o of orgs) {
          const v = g[o.id]
          if (v) { const r = await supabase.from('profile_grades').upsert({ user_id: session.user.id, org_id: o.id, grade: v }); if (r.error) throw new Error(r.error.message) }
          else if (grades[o.id]) await supabase.from('profile_grades').delete().match({ user_id: session.user.id, org_id: o.id })
        }
        await refresh()
        if (editing) nav(-1); else nav(next, { replace: true })
      }, editing ? '저장했어요' : undefined) }}>
        {!editing && <div className="stack"><h1 className="title">반가워요</h1><p className="sub">대회 신청에 쓰는 정보예요</p></div>}
        <Field label="이름 (실명)"><input className="input" value={name} maxLength={20} onChange={e => setName(e.target.value)} placeholder="홍길동" /></Field>
        <Field label="성별"><Seg value={gender} options={[['F', '여성'], ['M', '남성']]} onChange={setGender} /></Field>
        <Field label="클럽"><input className="input" value={club} onChange={e => setClub(e.target.value)} placeholder="파주목요" /></Field>
        <Field label="태어난 해 (베테랑부 확인용)"><input className="input" inputMode="numeric" maxLength={4} value={birth} onChange={e => setBirth(e.target.value.replace(/\D/g, ''))} placeholder="1975" /></Field>
        {orgs.filter(o => o.active).map(o => (
          <Field key={o.id} label={`${o.code} 등급`}>
            <select className="input" value={g[o.id] ?? ''} onChange={e => setG({ ...g, [o.id]: e.target.value })}>
              <option value="">없음</option>
              {o.grades.map(x => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
        ))}
        {!editing && (
          <label className="check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
            <span className="small">이름·성별·클럽이 참가자 명단과 대진표에 공개되는 데 동의해요</span></label>
        )}
        <button className="btn" disabled={!valid || busy}>{editing ? '저장' : '시작하기'}</button>
      </form>
    </>
  )
}
