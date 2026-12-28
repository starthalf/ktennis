import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import * as XLSX from 'xlsx'
import { useLive, useLoad } from '../../lib/hooks'
import { loadDraw, loadTeams, teamMap } from '../../lib/data'
import { must, rpc, supabase } from '../../lib/supabase'
import { autoGroups, buildBracket, groupStandings, roundName, type MatchLite, type Qualifier } from '../../lib/domain'
import { parseBankSheet, type BankRow } from '../../lib/bank'
import { dateTime, statusLabel, statusTone, teamClub, teamName, won } from '../../lib/format'
import type { BankTxn, Division, EntryStatus, Refund, Team, Tournament } from '../../lib/types'
import { Badge, Empty, ErrorBox, Sheet, Spinner, Tabs, TopBar, useAction } from '../../components/ui'

type Tab = 'entries' | 'bank' | 'groups' | 'bracket' | 'close'

export default function DivisionAdmin() {
  const { id = '' } = useParams()
  const [tab, setTab] = useState<Tab>('entries')
  const base = useLoad(async () => {
    const d = (await must(supabase.from('divisions').select('*, tournament:tournaments(*)').eq('id', id).maybeSingle())) as (Division & { tournament: Tournament }) | null
    if (!d) throw new Error('부서를 찾을 수 없어요')
    return d
  }, [id])
  const teams = useLoad(() => loadTeams({ division: id }), [id])
  const draw = useLoad(() => loadDraw([id]), [id])
  useLive('adm-' + id, [{ table: 'entries', filter: `division_id=eq.${id}` }], () => teams.reload())
  useLive('adm-m-' + id, [{ table: 'matches', filter: `division_id=eq.${id}` }], () => draw.reload())

  if (base.loading) return <Spinner />
  if (base.error || !base.data) return <ErrorBox msg={base.error ?? ''} />
  const d = base.data
  const reloadAll = () => { base.reload(); teams.reload(); draw.reload() }
  return (
    <>
      <TopBar back={`/admin/t/${d.tournament_id}`} title={`${d.tournament.name} · ${d.name}`} right={<Link className="btn sm ghost" to={`/d/${id}`}>보기</Link>} />
      <div className="page" style={{ maxWidth: 1000, margin: '0 auto', width: '100%', paddingTop: 0 }}>
        <Tabs value={tab} onChange={setTab} options={[['entries', '접수'], ['bank', '입금'], ['groups', '조 편성'], ['bracket', '본선'], ['close', '마감']]} />
        {teams.loading ? <Spinner /> : (
          <>
            {tab === 'entries' && <EntriesTab d={d} teams={teams.data ?? []} reload={teams.reload} />}
            {tab === 'bank' && <BankTab d={d} teams={teams.data ?? []} reload={teams.reload} />}
            {tab === 'groups' && <GroupsTab d={d} teams={teams.data ?? []} draw={draw.data} reload={reloadAll} />}
            {tab === 'bracket' && <BracketTab d={d} teams={teams.data ?? []} draw={draw.data} reload={reloadAll} />}
            {tab === 'close' && <CloseTab d={d} draw={draw.data} reload={reloadAll} />}
          </>
        )}
      </div>
    </>
  )
}

// ── 접수 ──────────────────────────────────────────
function EntriesTab({ d, teams, reload }: { d: Division; teams: Team[]; reload: () => void }) {
  const [f, setF] = useState<EntryStatus | 'all'>('all')
  const [q, setQ] = useState('')
  const { busy, run } = useAction()
  const refunds = useLoad(async () => (await must(supabase.from('refunds').select('*').in('entry_id', teams.map(t => t.id).length ? teams.map(t => t.id) : ['00000000-0000-0000-0000-000000000000']))) as Refund[], [teams.length])
  const count = (s: EntryStatus) => teams.filter(t => t.status === s).length
  const list = teams.filter(t => (f === 'all' || t.status === f) && (!q || (teamName(t) + teamClub(t) + (t.deposit_name ?? '')).includes(q)))
    .sort((a, b) => (a.status === 'waitlisted' && b.status === 'waitlisted' ? (a.waitlist_no ?? 0) - (b.waitlist_no ?? 0) : 0))
  const csv = () => {
    const rows = [['상태', '선수1', '클럽1', '선수2', '클럽2', '입금자명', '금액', '신청'], ...teams.map(t => [statusLabel[t.status], t.captain?.name, t.captain?.club, t.partner?.name, t.partner?.club, t.deposit_name, t.amount, dateTime(t.created_at)])]
    const blob = new Blob(['﻿' + rows.map(r => r.map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${d.name}_신청.csv`; a.click()
  }
  const chips: [EntryStatus | 'all', string][] = [['all', `전체 ${teams.length}`], ['confirmed', `확정 ${count('confirmed')}`], ['payment_pending', `입금 대기 ${count('payment_pending')}`], ['waitlisted', `대기 ${count('waitlisted')}`], ['partner_pending', `파트너 대기 ${count('partner_pending')}`], ['cancel_requested', `환불 대기 ${count('cancel_requested')}`], ['expired', `만료 ${count('expired')}`]]
  return (
    <div className="stack-lg">
      <div className="between"><span className="small">확정 {count('confirmed')}/{d.capacity}팀 · 참가비 {won(d.fee)}</span><button className="btn sm ghost" onClick={csv}>엑셀로 받기</button></div>
      <div className="chips">{chips.map(([k, l]) => <button key={k} className={'chip ' + (f === k ? 'on' : '')} onClick={() => setF(k)}>{l}</button>)}</div>
      <input className="input" placeholder="이름·클럽·입금자명" value={q} onChange={e => setQ(e.target.value)} />
      {!list.length ? <Empty>해당하는 신청이 없어요</Empty> : (
        <div className="admin-wrap"><table className="admin-table">
          <thead><tr><th>상태</th><th>팀</th><th>입금자명</th><th>신청</th><th></th></tr></thead>
          <tbody>{list.map(t => {
            const r = refunds.data?.find(x => x.entry_id === t.id)
            return (
              <tr key={t.id}>
                <td><Badge tone={statusTone[t.status]}>{t.status === 'waitlisted' ? `대기 ${t.waitlist_no}` : statusLabel[t.status]}</Badge></td>
                <td><b>{teamName(t) || t.captain?.name}</b><div className="tiny">{teamClub(t)}</div></td>
                <td className="num">{t.deposit_name ?? '-'}{t.status === 'payment_pending' && t.deadline && <div className="tiny red">{dateTime(t.deadline)} 마감</div>}</td>
                <td className="small num">{dateTime(t.created_at)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {['payment_pending', 'expired', 'waitlisted'].includes(t.status) && <button className="btn sm" disabled={busy} onClick={() => run(() => rpc('admin_confirm_entry', { p_entry: t.id }).then(reload), '확정했어요')}>입금 확인</button>}{' '}
                  {['partner_pending', 'payment_pending', 'waitlisted'].includes(t.status) && <button className="btn sm ghost" disabled={busy} onClick={() => confirm('이 신청을 취소할까요?') && run(() => rpc('admin_cancel_entry', { p_entry: t.id }).then(reload), '취소했어요')}>취소</button>}
                  {t.status === 'cancel_requested' && r && (
                    <div className="stack" style={{ gap: 4 }}>
                      <span className="small">{r.bank_name} {r.account_number} {r.account_holder} · <b>{won(r.amount)}</b></span>
                      <button className="btn sm" disabled={busy} onClick={() => run(() => rpc('admin_mark_refunded', { p_entry: t.id }).then(() => { reload(); refunds.reload() }), '환불 완료로 바꿨어요')}>보냈어요</button>
                    </div>
                  )}
                </td>
              </tr>
            )
          })}</tbody>
        </table></div>
      )}
    </div>
  )
}

// ── 입금 대조 ─────────────────────────────────────
function BankTab({ d, teams, reload }: { d: Division & { tournament: Tournament }; teams: Team[]; reload: () => void }) {
  const orgId = d.tournament.org_id
  const [preview, setPreview] = useState<{ rows: BankRow[]; skipped: number; name: string } | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [linkTxn, setLinkTxn] = useState<BankTxn | null>(null)
  const { busy, run } = useAction()
  const txns = useLoad(async () => (await must(supabase.from('bank_transactions').select('*').eq('org_id', orgId).order('occurred_at', { ascending: false }).limit(300))) as BankTxn[], [orgId])
  const byId = teamMap(teams)
  const open = (txns.data ?? []).filter(t => !t.entry_id && !t.ignored)
  const candidates = teams.filter(t => ['payment_pending', 'expired', 'waitlisted'].includes(t.status))

  const onFile = (file: File) => run(async () => {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false })
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' })
    const p = parseBankSheet(grid)
    if (!p) throw new Error('입금액·거래일시 칸을 찾지 못했어요. 은행에서 받은 원본 파일을 올려 주세요')
    setPreview({ rows: p.rows, skipped: p.skipped, name: file.name }); setResult(null)
  })
  const upload = () => preview && run(async () => {
    const r = await rpc<{ inserted: number; duplicates: number; matched: number }>('import_bank_transactions', { p_org: orgId, p_rows: preview.rows })
    setResult(`새 입금 ${r.inserted}건 · 이미 올린 ${r.duplicates}건 · 자동 확정 ${r.matched}건`)
    setPreview(null); txns.reload(); reload()
  })

  return (
    <div className="stack-lg">
      <div className="card tint">
        <b>은행 거래내역 올리기</b>
        <span className="small">인터넷뱅킹에서 받은 거래내역 엑셀(xls·xlsx·csv)을 그대로 올리세요. 입금자명과 금액이 맞으면 자동으로 확정돼요. 같은 파일을 다시 올려도 겹치지 않아요.</span>
        <label className="btn md">파일 고르기<input type="file" hidden accept=".xls,.xlsx,.csv" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} /></label>
        {result && <b className="green">{result}</b>}
      </div>
      {preview && (
        <div className="card">
          <b>{preview.name}</b>
          <span className="small">입금 {preview.rows.length}건을 찾았어요 (출금·빈 줄 {preview.skipped}줄 제외)</span>
          <div className="admin-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}><table className="admin-table"><tbody>
            {preview.rows.slice(0, 50).map((r, i) => <tr key={i}><td className="small num">{dateTime(r.occurred_at)}</td><td>{r.depositor}</td><td className="num">{won(r.amount)}</td></tr>)}
          </tbody></table></div>
          <div className="btn-row"><button className="btn md ghost" onClick={() => setPreview(null)}>취소</button><button className="btn md" disabled={busy || !preview.rows.length} onClick={upload}>올리고 대조하기</button></div>
        </div>
      )}
      <div className="between"><h2 className="h2">확인이 필요한 입금 {open.length}</h2>
        <button className="btn sm ghost" disabled={busy} onClick={() => run(async () => { const n = await rpc<number>('match_bank_transactions', { p_org: orgId }); txns.reload(); reload(); setResult(`자동 확정 ${n}건`) })}>다시 대조</button></div>
      {!open.length ? <Empty>모든 입금이 연결됐어요</Empty> : (
        <div className="admin-wrap"><table className="admin-table">
          <thead><tr><th>일시</th><th>입금자</th><th>금액</th><th>후보</th><th></th></tr></thead>
          <tbody>{open.map(t => {
            const sug = t.suggested_entry_id ? byId.get(t.suggested_entry_id) : undefined
            return (
              <tr key={t.id}>
                <td className="small num">{dateTime(t.occurred_at)}</td>
                <td><b>{t.depositor}</b></td>
                <td className="num">{won(t.amount)}</td>
                <td>{sug ? <span className="small">{teamName(sug)} <Badge tone={statusTone[sug.status]}>{statusLabel[sug.status]}</Badge></span> : <span className="tiny">없음</span>}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {sug && <button className="btn sm" disabled={busy} onClick={() => run(() => rpc('admin_confirm_entry', { p_entry: sug.id, p_txn: t.id }).then(() => { txns.reload(); reload() }), '연결했어요')}>연결</button>}{' '}
                  <button className="btn sm ghost" onClick={() => setLinkTxn(t)}>직접 고르기</button>{' '}
                  <button className="btn sm ghost" disabled={busy} onClick={() => run(() => rpc('admin_ignore_transaction', { p_txn: t.id, p_ignore: true }).then(txns.reload))}>무시</button>
                </td>
              </tr>
            )
          })}</tbody>
        </table></div>
      )}
      <p className="tiny">다른 부서·대회 입금도 같은 계좌로 들어오면 여기 함께 보여요.</p>
      <Sheet open={!!linkTxn} onClose={() => setLinkTxn(null)}>
        {linkTxn && (
          <>
            <h2 className="h2">{linkTxn.depositor} · {won(linkTxn.amount)}</h2>
            <span className="small">이 부서에서 연결할 신청을 고르세요</span>
            <div className="list">
              {candidates.map(t => (
                <button key={t.id} className="between" style={{ textAlign: 'left' }} disabled={busy}
                  onClick={() => run(async () => { await rpc('admin_confirm_entry', { p_entry: t.id, p_txn: linkTxn.id }); setLinkTxn(null); txns.reload(); reload() }, '확정했어요')}>
                  <div className="grow"><b>{teamName(t)}</b><div className="small">{t.deposit_name} · {won(t.amount)}</div></div>
                  <Badge tone={statusTone[t.status]}>{statusLabel[t.status]}</Badge>
                </button>
              ))}
              {!candidates.length && <Empty>입금 대기 중인 신청이 없어요</Empty>}
            </div>
          </>
        )}
      </Sheet>
    </div>
  )
}

// ── 조 편성 ───────────────────────────────────────
function GroupsTab({ d, teams, draw, reload }: { d: Division & { tournament: Tournament }; teams: Team[]; draw?: Awaited<ReturnType<typeof loadDraw>>; reload: () => void }) {
  const confirmed = teams.filter(t => t.status === 'confirmed')
  const byId = teamMap(teams)
  const [groups, setGroups] = useState<string[][]>([])
  const [picked, setPicked] = useState<{ g: number; i: number } | null>(null)
  const [dirty, setDirty] = useState(false)
  const { busy, run } = useAction()
  const started = (draw?.matches ?? []).some(m => m.stage === 'group' && m.status !== 'waiting')
  const saved = (draw?.groups ?? []).length > 0
  const pts = useLoad(async () => (await must(supabase.from('points').select('user_id, points').eq('org_id', d.tournament.org_id).eq('season', Number(d.play_date.slice(0, 4))))) as { user_id: string; points: number }[], [d.id])

  useEffect(() => {
    if (dirty || !draw) return
    setGroups(draw.groups.map(g => draw.groupEntries.filter(x => x.group_id === g.id).sort((a, b) => a.seed - b.seed).map(x => x.entry_id)))
  }, [draw, dirty])

  const strength = (t: Team) => (pts.data ?? []).filter(p => p.user_id === t.captain_id || p.user_id === t.partner_id).reduce((s, p) => s + p.points, 0)
  const auto = () => {
    setGroups(autoGroups(confirmed.map(t => ({ id: t.id, clubs: [t.captain?.club ?? '', t.partner?.club ?? ''].filter(Boolean), strength: strength(t) })), d.group_size))
    setDirty(true); setPicked(null)
  }
  const tap = (g: number, i: number) => {
    if (!picked) return setPicked({ g, i })
    const next = groups.map(x => [...x])
    if (i === -1) { // 다른 조 빈자리로 옮기기
      const [moved] = next[picked.g].splice(picked.i, 1); next[g].push(moved)
    } else {
      const tmp = next[g][i]; next[g][i] = next[picked.g][picked.i]; next[picked.g][picked.i] = tmp
    }
    setGroups(next.filter(x => x.length)); setPicked(null); setDirty(true)
  }
  const missing = confirmed.filter(t => !groups.flat().includes(t.id))
  const clubClash = (ids: string[]) => {
    const clubs = ids.flatMap(id => { const t = byId.get(id); return [...new Set([t?.captain?.club, t?.partner?.club].filter(Boolean) as string[])] })
    return clubs.filter((c, i) => clubs.indexOf(c) !== i)
  }

  return (
    <div className="stack-lg">
      <div className="card tint">
        <b>확정 {confirmed.length}팀 · 조당 {d.group_size}팀</b>
        <span className="small">자동 편성은 올해 포인트가 높은 팀부터 지그재그로 나누고, 같은 클럽은 다른 조로 보내요. 팀을 누르고 다른 팀을 누르면 자리가 바뀌어요.</span>
        {started && <span className="small red">예선 경기가 시작돼서 다시 편성할 수 없어요</span>}
        <div className="btn-row">
          <button className="btn md secondary" disabled={busy || started || confirmed.length < 2} onClick={auto}>{groups.length ? '다시 자동 편성' : '자동 편성'}</button>
          <button className="btn md" disabled={busy || started || !groups.length || !dirty || missing.length > 0}
            onClick={() => run(async () => { const n = await rpc<number>('save_groups', { p_division: d.id, p_groups: groups }); setDirty(false); reload(); return n }, '저장했어요. 예선 경기를 만들었어요')}>저장</button>
          <button className={'btn md ' + (d.groups_published ? 'ghost' : 'dark')} disabled={busy || !saved || dirty}
            onClick={() => run(() => rpc('publish_groups', { p_division: d.id, p_on: !d.groups_published }).then(reload), d.groups_published ? '비공개로 바꿨어요' : '공개했어요. 참가자에게 알렸어요')}>{d.groups_published ? '공개 취소' : '공개'}</button>
        </div>
        {dirty && <span className="small red">저장하지 않은 변경이 있어요</span>}
        {missing.length > 0 && groups.length > 0 && <span className="small red">조에 없는 확정 팀 {missing.length}팀: {missing.map(teamName).join(', ')}</span>}
      </div>
      {!groups.length ? <Empty>자동 편성을 눌러 주세요</Empty> : (
        <div className="group-board">
          {groups.map((g, gi) => {
            const clash = clubClash(g)
            return (
              <div key={gi} className={'g ' + (picked && picked.g !== gi ? 'target' : '')}>
                <div className="between"><b>{gi + 1}조</b>{clash.length > 0 && <Badge tone="yellow">같은 클럽 {clash[0]}</Badge>}</div>
                {g.map((id, i) => {
                  const t = byId.get(id)
                  return (
                    <button key={id} className={'team-pill ' + (picked?.g === gi && picked.i === i ? 'picked' : '')} disabled={started} onClick={() => tap(gi, i)}>
                      <div style={{ fontWeight: 600 }}>{teamName(t)}</div><div className="small">{teamClub(t)} · {t ? strength(t) : 0}점</div>
                    </button>
                  )
                })}
                {picked && picked.g !== gi && <button className="small blue" onClick={() => tap(gi, -1)}>여기로 옮기기</button>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── 본선 ──────────────────────────────────────────
function BracketTab({ d, teams, draw, reload }: { d: Division; teams: Team[]; draw?: Awaited<ReturnType<typeof loadDraw>>; reload: () => void }) {
  const byId = teamMap(teams)
  const [slots, setSlots] = useState<(string | null)[]>([])
  const [picked, setPicked] = useState<number | null>(null)
  const [dirty, setDirty] = useState(false)
  const { busy, run } = useAction()
  const gm = (draw?.matches ?? []).filter(m => m.stage === 'group')
  const br = (draw?.matches ?? []).filter(m => m.stage === 'bracket')
  const groupsDone = gm.length > 0 && gm.every(m => m.status === 'finished')
  const started = br.some(m => !m.is_bye && m.status !== 'waiting')

  const qualifiers = useMemo<Qualifier[]>(() => {
    if (!draw) return []
    return draw.groups.flatMap(g => {
      const ids = draw.groupEntries.filter(x => x.group_id === g.id).sort((a, b) => a.seed - b.seed).map(x => x.entry_id)
      return groupStandings(ids, gm.filter(m => m.group_id === g.id) as MatchLite[]).slice(0, d.advance_per_group)
        .map(r => ({ entryId: r.entryId, groupNo: g.no, rank: r.rank, wins: r.wins, diff: r.gamesFor - r.gamesAgainst }))
    })
  }, [draw, d.advance_per_group]) // eslint-disable-line

  useEffect(() => {
    if (dirty) return
    const first = br.filter(m => m.round === 1).sort((a, b) => a.slot - b.slot)
    setSlots(first.flatMap(m => [m.entry_a, m.entry_b]))
  }, [draw]) // eslint-disable-line

  const label = (id: string | null) => {
    if (!id) return '부전승'
    const q = qualifiers.find(x => x.entryId === id)
    return `${teamName(byId.get(id))}${q ? ` (${q.groupNo}조 ${q.rank}위)` : ''}`
  }
  const tap = (i: number) => {
    if (picked === null) return setPicked(i)
    const n = [...slots]; [n[i], n[picked]] = [n[picked], n[i]]; setSlots(n); setPicked(null); setDirty(true)
  }
  const rounds = Math.log2(Math.max(2, slots.length))
  const allConfirmed = teams.filter(t => t.status === 'confirmed')

  return (
    <div className="stack-lg">
      <div className="card tint">
        <b>본선 진출 {qualifiers.length}팀{qualifiers.length ? ` · ${roundName(1, Math.ceil(Math.log2(qualifiers.length)) || 1)}부터` : ''}</b>
        <span className="small">조 1위는 시드 자리에, 부전승은 상위 시드에 가요. 같은 조 1·2위는 서로 반대쪽에 놓여 결승 전에는 만나지 않아요. 두 자리를 차례로 누르면 바뀌어요.</span>
        {!groupsDone && gm.length > 0 && <span className="small red">예선이 끝나지 않았어요 ({gm.filter(m => m.status === 'finished').length}/{gm.length})</span>}
        {started && <span className="small red">본선이 시작돼서 대진을 바꿀 수 없어요</span>}
        <div className="btn-row">
          <button className="btn md secondary" disabled={busy || started || (!qualifiers.length && !gm.length && allConfirmed.length < 2)} onClick={() => {
            // 예선 없이 바로 본선인 부서는 확정 팀 전체로
            const q = qualifiers.length ? qualifiers : allConfirmed.map((t, i) => ({ entryId: t.id, groupNo: i + 1, rank: 1, wins: 0, diff: 0 }))
            setSlots(buildBracket(q)); setDirty(true); setPicked(null)
          }}>대진 만들기</button>
          <button className="btn md" disabled={busy || started || !slots.length || !dirty}
            onClick={() => run(async () => { await rpc('save_bracket', { p_division: d.id, p_slots: slots }); setDirty(false); reload() }, '저장했어요')}>저장</button>
          <button className={'btn md ' + (d.bracket_published ? 'ghost' : 'dark')} disabled={busy || !br.length || dirty}
            onClick={() => run(() => rpc('publish_bracket', { p_division: d.id, p_on: !d.bracket_published }).then(reload), d.bracket_published ? '비공개로 바꿨어요' : '공개했어요. 참가자에게 알렸어요')}>{d.bracket_published ? '공개 취소' : '공개'}</button>
        </div>
        {dirty && <span className="small red">저장하지 않은 변경이 있어요</span>}
      </div>
      {!slots.length ? <Empty>대진 만들기를 눌러 주세요</Empty> : (
        <div className="stack">
          <b>{roundName(1, rounds)} · {slots.length / 2}경기</b>
          {Array.from({ length: slots.length / 2 }, (_, k) => (
            <div key={k} className="match">
              <div className="meta">{k + 1}경기{k === slots.length / 4 - 1 && <span className="tiny"> · 여기까지 위쪽 절반</span>}</div>
              {[2 * k, 2 * k + 1].map(i => (
                <button key={i} className={'team-pill ' + (picked === i ? 'picked' : '')} disabled={started} onClick={() => tap(i)}>{label(slots[i])}</button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── 마감 ──────────────────────────────────────────
function CloseTab({ d, draw, reload }: { d: Division; draw?: Awaited<ReturnType<typeof loadDraw>>; reload: () => void }) {
  const { busy, run } = useAction()
  const br = (draw?.matches ?? []).filter(m => m.stage === 'bracket')
  const left = br.filter(m => m.status !== 'finished').length
  const pts = useLoad(async () => (await must(supabase.from('points').select('placement, points, profile:profiles(name)').eq('division_id', d.id).order('points', { ascending: false }))) as unknown as { placement: string; points: number; profile: { name: string } }[], [d.id, d.finalized])
  return (
    <div className="stack-lg">
      <div className="card tint">
        <b>대회 마감</b>
        <span className="small">본선이 모두 끝나면 순위대로 포인트를 넣어요. 다시 누르면 새로 계산해요.</span>
        {left > 0 && <span className="small red">남은 본선 경기 {left}개</span>}
        <button className="btn md" disabled={busy || !br.length || left > 0} onClick={() => run(async () => { await rpc('finalize_division', { p_division: d.id }); reload(); pts.reload() }, '포인트를 넣었어요')}>{d.finalized ? '포인트 다시 계산' : '마감하고 포인트 넣기'}</button>
      </div>
      {(pts.data ?? []).length > 0 && (
        <div className="list">{(pts.data ?? []).map((p, i) => <div key={i} className="between"><span>{p.profile.name}</span><span className="small">{p.placement} · <b className="blue">{p.points}</b></span></div>)}</div>
      )}
    </div>
  )
}
