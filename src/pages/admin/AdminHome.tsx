import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { useLoad } from '../../lib/hooks'
import { must, supabase } from '../../lib/supabase'
import { dateLabel } from '../../lib/format'
import type { Banner, Division, Organization, Tournament } from '../../lib/types'
import { fromLocalInput, toLocalInput } from '../../lib/format'
import { Badge, Empty, Field, Sheet, Spinner, TopBar, useAction } from '../../components/ui'

type T = Tournament & { divisions: Division[] }

export default function AdminHome() {
  const { adminOrgs, orgs, refresh, profile } = useAuth()
  const nav = useNavigate()
  const [org, setOrg] = useState('')
  const [edit, setEdit] = useState<Organization | null>(null)
  const [banner, setBanner] = useState<Partial<Banner> | null>(null)
  const [scope, setScope] = useState<'org' | 'all'>('org')
  const { busy, run } = useAction()
  const mine = orgs.filter(o => adminOrgs.includes(o.id))
  const orgId = org || mine[0]?.id || ''
  const list = useLoad(async () => orgId ? (await must(supabase.from('tournaments').select('*, divisions(*)').eq('org_id', orgId).order('created_at', { ascending: false }))) as T[] : [], [orgId])

  const bannerOrg = scope === 'all' ? null : orgId
  const banners = useLoad(async () => {
    const q = supabase.from('banners').select('*').order('sort').order('created_at', { ascending: false })
    return (await must(bannerOrg ? q.eq('org_id', bannerOrg) : q.is('org_id', null))) as Banner[]
  }, [bannerOrg])

  if (!adminOrgs.length) return <Navigate to="/" replace />
  const o = mine.find(x => x.id === orgId)

  const create = () => run(async () => {
    const t = (await must(supabase.from('tournaments').insert({ org_id: orgId, name: '새 대회' }).select().single())) as Tournament
    nav(`/admin/t/${t.id}`)
  })
  const copy = (src: T) => run(async () => {
    const t = (await must(supabase.from('tournaments').insert({
      org_id: src.org_id, name: src.name + ' (복사)', tier: src.tier, description: src.description, prize: src.prize, points: src.points,
    }).select().single())) as Tournament
    const venues = (await must(supabase.from('venues').select('*, courts(*)').eq('tournament_id', src.id))) as { id: string; name: string; address: string | null; sort: number; courts: { label: string; sort: number }[] }[]
    const vmap = new Map<string, string>()
    for (const v of venues) {
      const nv = (await must(supabase.from('venues').insert({ tournament_id: t.id, name: v.name, address: v.address, sort: v.sort }).select().single())) as { id: string }
      vmap.set(v.id, nv.id)
      if (v.courts.length) await must(supabase.from('courts').insert(v.courts.map(c => ({ venue_id: nv.id, label: c.label, sort: c.sort }))))
    }
    if (src.divisions.length) {
      await must(supabase.from('divisions').insert(src.divisions.map(({ id: _id, tournament_id: _t, groups_published: _g, bracket_published: _b, finalized: _f, ...d }) => ({
        ...d, tournament_id: t.id, group_venue_id: d.group_venue_id ? vmap.get(d.group_venue_id) ?? null : null,
        bracket_venue_id: d.bracket_venue_id ? vmap.get(d.bracket_venue_id) ?? null : null,
      })).map(d => { delete (d as Record<string, unknown>).created_at; return d })))
    }
    nav(`/admin/t/${t.id}`)
  }, '복사했어요. 날짜를 바꿔 주세요')

  return (
    <>
      <TopBar back="/me" title="단체 관리" />
      <div className="page" style={{ maxWidth: 900, margin: '0 auto', width: '100%' }}>
        {mine.length > 1 && <div className="chips">{mine.map(x => <button key={x.id} className={'chip ' + (x.id === orgId ? 'on' : '')} onClick={() => setOrg(x.id)}>{x.code}</button>)}</div>}
        {o && (
          <div className="card">
            <div className="between"><b>{o.name}</b><button className="btn sm ghost" onClick={() => setEdit(o)}>설정</button></div>
            <span className="small">입금 계좌: {o.bank_name ? `${o.bank_name} ${o.account_number} (${o.account_holder})` : <span className="red">아직 없어요</span>}</span>
            <span className="small">입금 마감 {o.deposit_hours}시간 · 대회 {o.cancel_days}일 전까지 취소 · 수수료 {o.refund_fee.toLocaleString()}원</span>
          </div>
        )}
        <div className="between">
          <h2 className="h2">배너 · 공지</h2>
          <button className="btn md ghost" onClick={() => setBanner({ org_id: bannerOrg, kind: 'notice', active: true, sort: 0 })}>추가</button>
        </div>
        {profile?.is_platform_admin && (
          <div className="chips">
            <button className={'chip ' + (scope === 'org' ? 'on' : '')} onClick={() => setScope('org')}>{o?.code} 홈</button>
            <button className={'chip ' + (scope === 'all' ? 'on' : '')} onClick={() => setScope('all')}>첫 화면</button>
          </div>
        )}
        {banners.loading ? <Spinner /> : !(banners.data ?? []).length ? <Empty>{scope === 'all' ? '첫 화면 배너가 없어요' : '단체 홈 공지가 없어요'}</Empty> : (
          <div className="list">
            {(banners.data ?? []).map(b => {
              const now = Date.now()
              const on = b.active && (!b.starts_at || new Date(b.starts_at).getTime() <= now) && (!b.ends_at || new Date(b.ends_at).getTime() > now)
              return (
                <button key={b.id} className="between" style={{ textAlign: 'left' }} onClick={() => setBanner(b)}>
                  <div className="grow"><div className="row"><Badge tone={b.kind === 'ad' ? '' : 'blue'}>{b.kind === 'ad' ? '광고' : '공지'}</Badge><b className="ellipsis">{b.title}</b></div>
                    <div className="tiny">{b.ends_at ? `${dateLabel(b.ends_at.slice(0, 10))}까지` : '기간 없음'} · 순서 {b.sort}</div></div>
                  <Badge tone={on ? 'blue' : ''}>{on ? '노출 중' : '숨김'}</Badge>
                </button>
              )
            })}
          </div>
        )}
        <div className="between"><h2 className="h2">대회</h2><button className="btn md" disabled={busy} onClick={create}>새 대회</button></div>
        {list.loading ? <Spinner /> : !(list.data ?? []).length ? <Empty>대회가 없어요</Empty> : (
          <div className="list">
            {(list.data ?? []).map(t => (
              <div key={t.id} className="between">
                <Link to={`/admin/t/${t.id}`} className="grow">
                  <div className="row"><b className="ellipsis">{t.name}</b>{!t.published && <Badge>비공개</Badge>}</div>
                  <div className="small">{t.divisions.length}개 부서{t.divisions[0] ? ` · ${dateLabel([...t.divisions].sort((a, b) => a.play_date.localeCompare(b.play_date))[0].play_date)}` : ''}</div>
                </Link>
                <button className="btn sm ghost" disabled={busy} onClick={() => copy(t)}>복사</button>
              </div>
            ))}
          </div>
        )}
      </div>
      <BannerSheet value={banner} onClose={() => setBanner(null)} onSaved={() => { setBanner(null); banners.reload() }} />
      <OrgSheet org={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); refresh() }} />
    </>
  )
}

function OrgSheet({ org, onClose, onSaved }: { org: Organization | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Organization | null>(null)
  const { busy, run } = useAction()
  useEffect(() => { setF(org ? { ...org } : null) }, [org])
  if (!org || !f) return null
  const set = (k: keyof Organization, v: unknown) => setF({ ...f, [k]: v })
  return (
    <Sheet open onClose={onClose}>
      <form className="stack-lg" onSubmit={e => { e.preventDefault(); run(async () => {
        await must(supabase.from('organizations').update({
          bank_name: f.bank_name, account_number: f.account_number, account_holder: f.account_holder,
          deposit_hours: f.deposit_hours, cancel_days: f.cancel_days, refund_fee: f.refund_fee, grades: f.grades, active: f.active,
        }).eq('id', f.id))
        onSaved()
      }, '저장했어요') }}>
        <h2 className="h2">{f.code} 설정</h2>
        <Field label="은행"><input className="input" value={f.bank_name ?? ''} onChange={e => set('bank_name', e.target.value)} /></Field>
        <Field label="계좌번호"><input className="input" value={f.account_number ?? ''} onChange={e => set('account_number', e.target.value)} /></Field>
        <Field label="예금주"><input className="input" value={f.account_holder ?? ''} onChange={e => set('account_holder', e.target.value)} /></Field>
        <div className="btn-row">
          <Field label="입금 마감(시간)"><input className="input" type="number" min={1} value={f.deposit_hours} onChange={e => set('deposit_hours', Number(e.target.value))} /></Field>
          <Field label="취소 기한(일 전)"><input className="input" type="number" min={0} value={f.cancel_days} onChange={e => set('cancel_days', Number(e.target.value))} /></Field>
          <Field label="수수료(원)"><input className="input" type="number" min={0} step={500} value={f.refund_fee} onChange={e => set('refund_fee', Number(e.target.value))} /></Field>
        </div>
        <Field label="선수 등급 (쉼표로 구분)"><input className="input" value={f.grades.join(', ')} onChange={e => set('grades', e.target.value.split(',').map(s => s.trim()).filter(Boolean))} /></Field>
        <label className="row"><input type="checkbox" checked={f.active} onChange={e => set('active', e.target.checked)} /> 앱 첫 화면에 열기 (끄면 '준비 중'으로 보이고 들어갈 수 없어요)</label>
        <button className="btn" disabled={busy}>저장</button>
      </form>
    </Sheet>
  )
}

function BannerSheet({ value, onClose, onSaved }: { value: Partial<Banner> | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Banner> | null>(null)
  const { busy, run } = useAction()
  useEffect(() => { setF(value ? { ...value } : null) }, [value])
  if (!value || !f) return null
  const set = (k: keyof Banner, v: unknown) => setF({ ...f, [k]: v })
  const save = () => run(async () => {
    if (!f.title?.trim()) throw new Error('제목을 적어 주세요')
    const row = {
      org_id: f.org_id ?? null, kind: f.kind ?? 'notice', label: f.label || null, title: f.title.trim(), body: f.body || null,
      link_url: f.link_url || null, image_url: f.image_url || null, starts_at: f.starts_at || null, ends_at: f.ends_at || null,
      sort: Number(f.sort ?? 0), active: f.active ?? true,
    }
    await must(f.id ? supabase.from('banners').update(row).eq('id', f.id) : supabase.from('banners').insert(row))
    onSaved()
  }, '저장했어요')
  const remove = () => run(async () => { if (f.id && confirm('이 배너를 지울까요?')) { await must(supabase.from('banners').delete().eq('id', f.id)); onSaved() } })
  return (
    <Sheet open onClose={onClose}>
      <form className="stack-lg" onSubmit={e => { e.preventDefault(); save() }}>
        <h2 className="h2">{f.id ? '배너 고치기' : '배너 추가'} · {f.org_id ? '단체 홈' : '첫 화면'}</h2>
        <div className="chips">
          <button type="button" className={'chip ' + (f.kind !== 'ad' ? 'on' : '')} onClick={() => set('kind', 'notice')}>공지</button>
          <button type="button" className={'chip ' + (f.kind === 'ad' ? 'on' : '')} onClick={() => set('kind', 'ad')}>광고</button>
        </div>
        <Field label="머리말 (예: KATA 공지)"><input className="input" value={f.label ?? ''} onChange={e => set('label', e.target.value)} /></Field>
        <Field label="제목"><input className="input" required value={f.title ?? ''} onChange={e => set('title', e.target.value)} /></Field>
        <Field label="내용 (공지사항 화면에 보여요)"><textarea className="input" rows={4} value={f.body ?? ''} onChange={e => set('body', e.target.value)} /></Field>
        <Field label="누르면 갈 주소 (앱 안이면 /t/… 처럼)"><input className="input" value={f.link_url ?? ''} onChange={e => set('link_url', e.target.value)} /></Field>
        <Field label="이미지 주소 (선택)"><input className="input" value={f.image_url ?? ''} onChange={e => set('image_url', e.target.value)} /></Field>
        <div className="btn-row">
          <Field label="시작"><input className="input" type="datetime-local" value={toLocalInput(f.starts_at)} onChange={e => set('starts_at', fromLocalInput(e.target.value))} /></Field>
          <Field label="끝"><input className="input" type="datetime-local" value={toLocalInput(f.ends_at)} onChange={e => set('ends_at', fromLocalInput(e.target.value))} /></Field>
        </div>
        <div className="btn-row">
          <Field label="순서 (작을수록 먼저)"><input className="input" type="number" value={f.sort ?? 0} onChange={e => set('sort', Number(e.target.value))} /></Field>
          <Field label="노출"><label className="row" style={{ height: 48 }}><input type="checkbox" checked={f.active ?? true} onChange={e => set('active', e.target.checked)} /> 보이기</label></Field>
        </div>
        <button className="btn" disabled={busy}>저장</button>
        {f.id && <button type="button" className="btn ghost" disabled={busy} onClick={remove}>지우기</button>}
      </form>
    </Sheet>
  )
}
