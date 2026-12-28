import { useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { TopBar, useAction } from '../components/ui'

export default function Login() {
  const [sp] = useSearchParams()
  const next = sp.get('next') || '/'
  const { session } = useAuth()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const { busy, run } = useAction()
  if (session) return <Navigate to={next} replace />
  const redirectTo = location.origin + next
  return (
    <>
      <TopBar back />
      <div className="page" style={{ paddingTop: 32 }}>
        <div className="stack">
          <h1 className="title">코트사이드</h1>
          <p className="sub">대회 신청부터 내 경기 호출까지</p>
        </div>
        <button className="btn ghost" style={{ marginTop: 24 }} disabled={busy}
          onClick={() => run(async () => {
            const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
            if (error) throw error
          })}>
          <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z" /><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" /><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" /></svg>
          구글로 계속하기
        </button>
        <div className="row tiny" style={{ justifyContent: 'center' }}>또는</div>
        {sent ? (
          <div className="card tint"><b>{email}</b><span className="small">메일함에서 로그인 링크를 눌러 주세요</span></div>
        ) : (
          <form className="stack" onSubmit={e => { e.preventDefault(); run(async () => {
            const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirectTo } })
            if (error) throw error
            setSent(true)
          }) }}>
            <input className="input" type="email" required placeholder="이메일" value={email} onChange={e => setEmail(e.target.value)} />
            <button className="btn secondary" disabled={busy || !email}>메일로 로그인 링크 받기</button>
          </form>
        )}
      </div>
    </>
  )
}
