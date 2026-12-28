import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useOrg } from '../lib/org'

// ── 토스트 ─────────────────────────────────────────
type ToastFn = (msg: string, kind?: 'ok' | 'error') => void
const ToastCtx = createContext<ToastFn>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; kind: string; id: number } | null>(null)
  const show = useCallback<ToastFn>((msg, kind = 'ok') => setT({ msg, kind, id: Date.now() }), [])
  useEffect(() => { if (!t) return; const i = setTimeout(() => setT(null), 2600); return () => clearTimeout(i) }, [t])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && <div key={t.id} className={'toast ' + (t.kind === 'error' ? 'error' : '')}>{t.msg}</div>}
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

/** 버튼 동작을 감싸 진행 중 표시·에러 토스트를 처리 */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn: () => Promise<unknown>, okMsg?: string) => {
    if (busy) return false
    setBusy(true)
    try { await fn(); if (okMsg) toast(okMsg); return true }
    catch (e) { toast((e as Error).message, 'error'); return false }
    finally { setBusy(false) }
  }, [busy, toast])
  return { busy, run }
}

// ── 레이아웃 ───────────────────────────────────────
/** back: true면 앱 안에서 온 곳으로(처음 연 화면이면 fallback), 문자열이면 그 주소로 */
export function TopBar({ title, back, right, fallback }: { title?: ReactNode; back?: boolean | string; right?: ReactNode; fallback?: string }) {
  const { path } = useOrg()
  const nav = useNavigate()
  return (
    <header className="topbar">
      {back && (
        <button className="icon-btn" aria-label="뒤로" onClick={() => (typeof back === 'string' ? nav(back) : (window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(fallback ?? path()))}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
      )}
      <h1>{title}</h1>
      {right}
    </header>
  )
}

const icons = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  trophy: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></>,
  rank: <path d="M4 21V11h4v10M10 21V4h4v17M16 21v-7h4v7" />,
  me: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  mine: <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M8.5 15.5l2.2 2 4.8-4.5" /></>,
}
export function TabBar() {
  const { org, path } = useOrg()
  const item = (to: string, label: string, icon: ReactNode) => (
    <NavLink to={to} end={to === path()} className={({ isActive }) => (isActive ? 'active' : '')}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
      {label}
    </NavLink>
  )
  return (
    <div className="tabbar"><nav>
      {item(path(), org?.code ?? '홈', icons.home)}
      {item(path('/tournaments'), '대회', icons.trophy)}
      {item(path('/me'), '내 대회', icons.mine)}
      {item(path('/ranking'), '랭킹', icons.rank)}
    </nav></div>
  )
}

// ── 조각 ───────────────────────────────────────────
export const Spinner = () => <div className="spinner" />
export const Empty = ({ children, emoji = '🎾' }: { children: ReactNode; emoji?: string }) => <div className="empty"><span className="empty-emoji" aria-hidden="true">{emoji}</span>{children}</div>
export const Badge = ({ tone = '', children }: { tone?: string; children: ReactNode }) => <span className={'badge ' + tone}>{children}</span>
export const ErrorBox = ({ msg }: { msg: string }) => <div className="empty red">{msg}</div>

export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()} role="dialog">{children}</div>
    </div>
  )
}

export function CopyButton({ text, label = '복사' }: { text: string; label?: string }) {
  const toast = useToast()
  return (
    <button className="btn sm secondary" onClick={async () => {
      try { await navigator.clipboard.writeText(text); toast('복사했어요') } catch { toast(text) }
    }}>{label}</button>
  )
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => <button key={v} type="button" className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  )
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="tabs">
      {options.map(([v, l]) => <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export const LinkCard = ({ to, children, className = '' }: { to: string; children: ReactNode; className?: string }) =>
  <Link to={to} className={'card tap ' + className}>{children}</Link>

/** 카카오톡 등으로 링크 공유. 안 되면 복사 */
export async function shareLink(url: string, title: string, toast: ToastFn) {
  if (navigator.share) { try { await navigator.share({ title, url }); return } catch { /* 취소 */ } }
  try { await navigator.clipboard.writeText(url); toast('링크를 복사했어요') } catch { toast(url) }
}
