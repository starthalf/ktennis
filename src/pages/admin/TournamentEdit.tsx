import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLoad } from '../../lib/hooks'
import { loadTournament } from '../../lib/data'
import { must, rpc, supabase } from '../../lib/supabase'
import { dateLabel, eventLabel, fromLocalInput, toLocalInput, won } from '../../lib/format'
import type { Division, EventType, Tournament, Venue } from '../../lib/types'
import { Badge, Empty, ErrorBox, Field, Seg, Sheet, Spinner, TopBar, shareLink, useAction, useToast } from '../../components/ui'
import { useAuth } from '../../lib/auth'

export default function TournamentEdit() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { orgs } = useAuth()
  const data = useLoad(() => loadTournament(id), [id])
  const staff = useLoad(async () => (await must(supabase.from('staff').select('user_id, role, profile:profiles(name, club)').eq('tournament_id', id))) as unknown as { user_id: string; role: string; profile: { name: string; club: string | null } }[], [id])
  const counts = useLoad(async () => {
    const r = (await must(supabase.from('entries').select('division_id, status').eq('tournament_id', id))) as { division_id: string; status: string }[]
    const c: Record<string, { ok: number; pay: number; wait: number }> = {}
    for (const x of r) { const k = (c[x.division_id] ??= { ok: 0, pay: 0, wait: 0 }); if (x.status === 'confirmed') k.ok++; if (x.status === 'payment_pending') k.pay++; if (x.status === 'waitlisted') k.wait++ }
    return c
  }, [id])
  const [t, setT] = useState<Tournament | null>(null)
  const [pointsText, setPointsText] = useState('')
  const [div, setDiv] = useState<Partial<Division> | null>(null)
  const [venueForm, setVenueForm] = useState<{ name: string; address: string; courts: number } | null>(null)
  const { busy, run } = useAction()

  useEffect(() => {
    if (data.data) {
      setT(data.data.tournament)
      setPointsText(Object.entries(data.data.tournament.points).map(([k, v]) => `${k} ${v}`).join('\n'))
    }
  }, [data.data])

  if (data.loading || !t) return <Spinner />
  if (data.error || !data.data) return <ErrorBox msg={data.error ?? ''} />
  const { divisions, venues, courts } = data.data
  const org = orgs.find(o => o.id === t.org_id)

  const saveInfo = () => run(async () => {
    const points: Record<string, number> = {}
    for (const line of pointsText.split('\n')) { const m = line.trim().match(/^(.+?)\s+(\d+)$/); if (m) points[m[1].trim()] = Number(m[2]) }
    await must(supabase.from('tournaments').update({ name: t.name, tier: t.tier || null, poster_url: t.poster_url || null, description: t.description || null, prize: t.prize || null, points }).eq('id', id))
    data.reload()
  }, '저장했어요')
  const togglePublish = () => run(async () => {
    if (!t.published && !org?.account_number) throw new Error('단체 설정에서 입금 계좌를 먼저 넣어 주세요')
    if (!t.published && !divisions.length) throw new Error('부서를 먼저 만들어 주세요')
    await must(supabase.from('tournaments').update({ published: !t.published }).eq('id', id)); data.reload()
  }, t.published ? '비공개로 바꿨어요' : '공개했어요')
  const uploadPoster = (file: File) => run(async () => {
    const path = `${id}/${Date.now()}-${file.name.replace(/[^\w.]/g, '')}`
    const up = await supabase.storage.from('posters').upload(path, file, { upsert: true })
    if (up.error) throw new Error('포스터 업로드 실패: ' + up.error.message)
    const url = supabase.storage.from('posters').getPublicUrl(path).data.publicUrl
    setT({ ...t, poster_url: url })
    await must(supabase.from('tournaments').update({ poster_url: url }).eq('id', id))
  }, '포스터를 올렸어요')

  return (
    <>
      <TopBar back="/admin" title={t.name} right={<Link className="btn sm ghost" to={`/t/${id}`}>보기</Link>} />
      <div className="page" style={{ maxWidth: 900, margin: '0 auto', width: '100%' }}>
        <div className="card">
          <div className="between"><b>공개</b><Badge tone={t.published ? 'green' : ''}>{t.published ? '공개 중' : '비공개'}</Badge></div>
          <span className="small">공개하면 대회 목록에 나오고, 접수 기간에 신청을 받아요.</span>
          <button className={'btn md ' + (t.published ? 'ghost' : '')} disabled={busy} onClick={togglePublish}>{t.published ? '비공개로 바꾸기' : '공개하기'}</button>
        </div>

        <h2 className="h2">기본 정보</h2>
        <div className="card">
          <Field label="대회 이름"><input className="input" value={t.name} onChange={e => setT({ ...t, name: e.target.value })} /></Field>
          <Field label="등급 (GA, A, B, C)"><input className="input" value={t.tier ?? ''} onChange={e => setT({ ...t, tier: e.target.value })} /></Field>
          <Field label="포스터">
            <div className="row">
              <input className="input grow" placeholder="이미지 주소" value={t.poster_url ?? ''} onChange={e => setT({ ...t, poster_url: e.target.value })} />
              <label className="btn md secondary">올리기<input type="file" accept="image/*" hidden onChange={e => e.target.files?.[0] && uploadPoster(e.target.files[0])} /></label>
            </div>
          </Field>
          <Field label="소개"><textarea className="input" value={t.description ?? ''} onChange={e => setT({ ...t, description: e.target.value })} /></Field>
          <Field label="상금"><textarea className="input" value={t.prize ?? ''} onChange={e => setT({ ...t, prize: e.target.value })} placeholder={'우승 상패 및 상품권 240만원\n준우승 상패 및 상품권 160만원'} /></Field>
          <Field label="포인트 (한 줄에 '순위 점수')"><textarea className="input" value={pointsText} onChange={e => setPointsText(e.target.value)} /></Field>
          <button className="btn md" disabled={busy} onClick={saveInfo}>저장</button>
        </div>

        <div className="between"><h2 className="h2">경기장</h2><button className="btn sm secondary" onClick={() => setVenueForm({ name: '', address: '', courts: 8 })}>경기장 추가</button></div>
        {!venues.length ? <Empty>경기장을 추가해 주세요</Empty> : venues.map(v => (
          <VenueCard key={v.id} v={v} courts={courts.filter(c => c.venue_id === v.id)} onChange={data.reload} />
        ))}

        <div className="between"><h2 className="h2">부서</h2>
          <button className="btn sm secondary" onClick={() => setDiv(newDivision(divisions, venues))}>부서 추가</button></div>
        {!divisions.length ? <Empty>부서를 추가해 주세요</Empty> : (
          <div className="list">
            {divisions.map(d => {
              const c = counts.data?.[d.id]
              return (
                <div key={d.id} className="between">
                  <Link to={`/admin/d/${d.id}`} className="grow">
                    <b>{d.name}</b> <span className="small">{eventLabel[d.event]}</span>
                    <div className="small">{dateLabel(d.play_date)} · {won(d.fee)} · 확정 {c?.ok ?? 0}/{d.capacity}{c?.pay ? ` · 입금 대기 ${c.pay}` : ''}{c?.wait ? ` · 대기 ${c.wait}` : ''}</div>
                  </Link>
                  <button className="btn sm ghost" onClick={() => setDiv(d)}>수정</button>
                </div>
              )
            })}
          </div>
        )}

        <h2 className="h2">운영진</h2>
        <div className="card">
          <span className="small">이 링크를 받은 사람은 현장 운영 화면(점수 입력, 코트 배정)을 쓸 수 있어요.</span>
          <button className="btn md secondary" disabled={busy} onClick={() => run(async () => {
            const token = await rpc<string>('staff_token', { p_tournament: id })
            await shareLink(`${location.origin}/staff/${token}`, `${t.name} 운영진 초대`, toast)
          })}>운영진 초대 링크</button>
          {(staff.data ?? []).map(s => (
            <div key={s.user_id} className="between">
              <span>{s.profile.name} <span className="small">{s.profile.club}</span></span>
              <button className="small red" onClick={() => run(async () => { await must(supabase.from('staff').delete().match({ tournament_id: id, user_id: s.user_id })); staff.reload() }, '뺐어요')}>빼기</button>
            </div>
          ))}
        </div>

        <button className="small red" style={{ alignSelf: 'flex-start', marginTop: 24 }} disabled={busy} onClick={() => {
          if (!confirm('대회를 지울까요? 신청과 경기 기록이 모두 지워져요.')) return
          run(async () => { await must(supabase.from('tournaments').delete().eq('id', id)); nav('/admin', { replace: true }) }, '지웠어요')
        }}>대회 지우기</button>
      </div>

      <DivisionSheet d={div} venues={venues} grades={org?.grades ?? []} tournamentId={id} onClose={() => setDiv(null)} onSaved={() => { setDiv(null); data.reload(); counts.reload() }} />

      <Sheet open={!!venueForm} onClose={() => setVenueForm(null)}>
        {venueForm && (
          <form className="stack-lg" onSubmit={e => { e.preventDefault(); run(async () => {
            const v = (await must(supabase.from('venues').insert({ tournament_id: id, name: venueForm.name.trim(), address: venueForm.address.trim() || null, sort: venues.length }).select().single())) as Venue
            if (venueForm.courts > 0) await must(supabase.from('courts').insert(Array.from({ length: venueForm.courts }, (_, i) => ({ venue_id: v.id, label: `${i + 1}코트`, sort: i + 1 }))))
            setVenueForm(null); data.reload()
          }, '추가했어요') }}>
            <h2 className="h2">경기장 추가</h2>
            <Field label="이름"><input className="input" required value={venueForm.name} onChange={e => setVenueForm({ ...venueForm, name: e.target.value })} placeholder="서남물재생센터공원테니스장" /></Field>
            <Field label="주소"><input className="input" value={venueForm.address} onChange={e => setVenueForm({ ...venueForm, address: e.target.value })} /></Field>
            <Field label="코트 수"><input className="input" type="number" min={0} max={60} value={venueForm.courts} onChange={e => setVenueForm({ ...venueForm, courts: Number(e.target.value) })} /></Field>
            <button className="btn" disabled={busy}>추가</button>
          </form>
        )}
      </Sheet>
    </>
  )
}

function VenueCard({ v, courts, onChange }: { v: Venue; courts: { id: string; label: string; sort: number }[]; onChange: () => void }) {
  const { busy, run } = useAction()
  return (
    <div className="card">
      <div className="between"><div><b>{v.name}</b>{v.address && <div className="small">{v.address}</div>}</div>
        <button className="small red" disabled={busy} onClick={() => confirm(`${v.name}을 지울까요?`) && run(async () => { await must(supabase.from('venues').delete().eq('id', v.id)); onChange() })}>지우기</button></div>
      <div className="chips" style={{ flexWrap: 'wrap' }}>
        {courts.map(c => (
          <span key={c.id} className="chip">{c.label}
            <button className="tiny" aria-label="코트 빼기" disabled={busy} onClick={() => run(async () => { await must(supabase.from('courts').delete().eq('id', c.id)); onChange() })}>✕</button></span>
        ))}
        <button className="chip on" disabled={busy} onClick={() => run(async () => {
          const n = Math.max(0, ...courts.map(c => c.sort)) + 1
          await must(supabase.from('courts').insert({ venue_id: v.id, label: `${n}코트`, sort: n })); onChange()
        })}>+ 코트</button>
      </div>
    </div>
  )
}

function newDivision(ds: Division[], venues: Venue[]): Partial<Division> {
  const last = ds[ds.length - 1]
  return {
    name: '', event: last?.event ?? 'WD', capacity: last?.capacity ?? 72, fee: last?.fee ?? 70000,
    entry_opens_at: last?.entry_opens_at, entry_closes_at: last?.entry_closes_at, play_date: last?.play_date,
    group_venue_id: last?.group_venue_id ?? venues[0]?.id ?? null, bracket_venue_id: last?.bracket_venue_id ?? venues[0]?.id ?? null,
    group_size: 3, advance_per_group: 2, games_to: 6, tiebreak_at: 5, allowed_grades: null, sort: ds.length,
  }
}

function DivisionSheet({ d, venues, grades, tournamentId, onClose, onSaved }: {
  d: Partial<Division> | null; venues: Venue[]; grades: string[]; tournamentId: string; onClose: () => void; onSaved: () => void
}) {
  const [f, setF] = useState<Partial<Division>>({})
  const { busy, run } = useAction()
  useEffect(() => { if (d) setF({ ...d }) }, [d])
  if (!d) return null
  const set = <K extends keyof Division>(k: K, v: Division[K] | null) => setF(x => ({ ...x, [k]: v }))
  const save = () => run(async () => {
    if (!f.name?.trim()) throw new Error('부서 이름을 넣어 주세요')
    if (!f.entry_opens_at || !f.entry_closes_at || !f.play_date) throw new Error('접수 기간과 경기 날짜를 넣어 주세요')
    const row = {
      tournament_id: tournamentId, name: f.name.trim(), event: f.event, allowed_grades: f.allowed_grades?.length ? f.allowed_grades : null,
      eligibility_note: f.eligibility_note || null, capacity: f.capacity, fee: f.fee, entry_opens_at: f.entry_opens_at, entry_closes_at: f.entry_closes_at,
      play_date: f.play_date, start_time: f.start_time || null, group_venue_id: f.group_venue_id || null, bracket_venue_id: f.bracket_venue_id || null,
      group_size: f.group_size, advance_per_group: f.advance_per_group, games_to: f.games_to, tiebreak_at: f.tiebreak_at, sort: f.sort ?? 0,
    }
    if (f.id) await must(supabase.from('divisions').update(row).eq('id', f.id))
    else await must(supabase.from('divisions').insert(row))
    onSaved()
  }, '저장했어요')
  const del = () => confirm('부서를 지울까요? 신청도 같이 지워져요.') && run(async () => { await must(supabase.from('divisions').delete().eq('id', f.id!)); onSaved() }, '지웠어요')
  const num = (k: keyof Division) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, Number(e.target.value) as never)
  return (
    <Sheet open onClose={onClose}>
      <form className="stack-lg" onSubmit={e => { e.preventDefault(); save() }}>
        <h2 className="h2">{f.id ? '부서 수정' : '부서 추가'}</h2>
        <Field label="이름"><input className="input" value={f.name ?? ''} onChange={e => set('name', e.target.value)} placeholder="개나리부" /></Field>
        <Field label="종목"><Seg value={(f.event ?? 'WD') as EventType} onChange={v => set('event', v)} options={[['WD', '여복'], ['MD', '남복'], ['XD', '혼복'], ['OD', '무관']]} /></Field>
        <Field label="참가 등급 (안 고르면 누구나)">
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            {grades.map(g => {
              const on = f.allowed_grades?.includes(g)
              return <button type="button" key={g} className={'chip ' + (on ? 'on' : '')} onClick={() => set('allowed_grades', on ? (f.allowed_grades ?? []).filter(x => x !== g) : [...(f.allowed_grades ?? []), g])}>{g}</button>
            })}
          </div>
        </Field>
        <Field label="자격 안내"><input className="input" value={f.eligibility_note ?? ''} onChange={e => set('eligibility_note', e.target.value)} placeholder="입상 경력 없는 분" /></Field>
        <div className="btn-row">
          <Field label="모집 팀"><input className="input" type="number" min={2} value={f.capacity ?? 0} onChange={num('capacity')} /></Field>
          <Field label="참가비(원)"><input className="input" type="number" min={0} step={1000} value={f.fee ?? 0} onChange={num('fee')} /></Field>
        </div>
        <Field label="접수 시작"><input className="input" type="datetime-local" value={toLocalInput(f.entry_opens_at)} onChange={e => set('entry_opens_at', fromLocalInput(e.target.value))} /></Field>
        <Field label="접수 마감"><input className="input" type="datetime-local" value={toLocalInput(f.entry_closes_at)} onChange={e => set('entry_closes_at', fromLocalInput(e.target.value))} /></Field>
        <div className="btn-row">
          <Field label="경기 날짜"><input className="input" type="date" value={f.play_date ?? ''} onChange={e => set('play_date', e.target.value)} /></Field>
          <Field label="시작 시간"><input className="input" type="time" value={f.start_time?.slice(0, 5) ?? ''} onChange={e => set('start_time', e.target.value || null)} /></Field>
        </div>
        <div className="btn-row">
          <Field label="예선 경기장"><select className="input" value={f.group_venue_id ?? ''} onChange={e => set('group_venue_id', e.target.value || null)}><option value="">미정</option>{venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
          <Field label="본선 경기장"><select className="input" value={f.bracket_venue_id ?? ''} onChange={e => set('bracket_venue_id', e.target.value || null)}><option value="">미정</option>{venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
        </div>
        <div className="btn-row">
          <Field label="조당 팀"><input className="input" type="number" min={2} max={6} value={f.group_size ?? 3} onChange={num('group_size')} /></Field>
          <Field label="본선 진출"><input className="input" type="number" min={1} max={4} value={f.advance_per_group ?? 2} onChange={num('advance_per_group')} /></Field>
        </div>
        <div className="btn-row">
          <Field label="게임 수"><input className="input" type="number" min={4} max={9} value={f.games_to ?? 6} onChange={e => { const g = Number(e.target.value); setF(x => ({ ...x, games_to: g, tiebreak_at: g - 1 })) }} /></Field>
          <Field label="타이브레이크"><select className="input" value={f.tiebreak_at ?? 5} onChange={e => set('tiebreak_at', Number(e.target.value))}>
            <option value={(f.games_to ?? 6) - 1}>{(f.games_to ?? 6) - 1}:{(f.games_to ?? 6) - 1}에서</option>
            <option value={f.games_to ?? 6}>{f.games_to ?? 6}:{f.games_to ?? 6}에서</option>
          </select></Field>
        </div>
        <button className="btn" disabled={busy}>저장</button>
        {f.id && <button type="button" className="small red" onClick={del}>부서 지우기</button>}
      </form>
    </Sheet>
  )
}
