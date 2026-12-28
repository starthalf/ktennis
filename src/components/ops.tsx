import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLive, useLoad } from '../lib/hooks'
import { loadDraw, loadTeams, loadTournament, playersOf, teamMap } from '../lib/data'
import { rpc } from '../lib/supabase'
import { buildQueue, needsTiebreak, roundName, validScore, type QueueMatch } from '../lib/domain'
import { elapsed, teamClub, teamName } from '../lib/format'
import type { Division, Match, Team } from '../lib/types'
import { Badge, Seg, Sheet, useToast } from './ui'

/** 대회 전체 운영 데이터 (운영진은 공개 전 대진도 볼 수 있음) */
export function useOpsData(tid: string) {
  const base = useLoad(() => loadTournament(tid), [tid])
  const teams = useLoad(() => loadTeams({ tournament: tid }), [tid])
  const divIds = (base.data?.divisions ?? []).map(d => d.id)
  const draw = useLoad(() => loadDraw(divIds), [divIds.join(',')])
  useLive('ops-' + tid, [{ table: 'matches', filter: `tournament_id=eq.${tid}` }], () => draw.reload())
  useLive('ops-e-' + tid, [{ table: 'entries', filter: `tournament_id=eq.${tid}` }], () => teams.reload())
  const tm = useMemo(() => teamMap(teams.data ?? []), [teams.data])
  const matches = draw.data?.matches ?? []
  const queue = useMemo(() => buildQueue(matches.map(m => ({ ...m, players: playersOf(tm, [m.entry_a, m.entry_b]) }) as Match & QueueMatch)), [matches, tm])
  return { base, teams, draw, tm, matches, queue, reload: () => { draw.reload(); teams.reload() } }
}

// ── 신호가 약할 때: 못 보낸 입력을 저장했다가 다시 보낸다 ───────
const KEY = 'ops-outbox'
type Job = { fn: string; args: Record<string, unknown>; at: number }
const readBox = (): Job[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }
const writeBox = (j: Job[]) => localStorage.setItem(KEY, JSON.stringify(j))

export function useOutbox(onSent: () => void) {
  const [n, setN] = useState(readBox().length)
  const toast = useToast()
  const flush = useCallback(async () => {
    const jobs = readBox()
    if (!jobs.length || !navigator.onLine) return
    const left: Job[] = []
    for (const j of jobs) {
      try { await rpc(j.fn, j.args) }
      catch (e) {
        const msg = (e as Error).message
        if (/인터넷/.test(msg)) left.push(j)
        else toast(`저장 못 한 입력이 있어요: ${msg}`, 'error')   // 규칙 위반은 버림 (이미 다른 사람이 처리 등)
      }
    }
    writeBox(left); setN(left.length)
    if (left.length < jobs.length) onSent()
  }, [onSent, toast])
  useEffect(() => {
    window.addEventListener('online', flush)
    const i = setInterval(flush, 15000)
    flush()
    return () => { window.removeEventListener('online', flush); clearInterval(i) }
  }, [flush])
  /** 보내 보고, 연결 문제면 저장해 둔다 */
  const send = useCallback(async (fn: string, args: Record<string, unknown>) => {
    try { await rpc(fn, args); return 'sent' as const }
    catch (e) {
      if (/인터넷/.test((e as Error).message)) {
        const jobs = [...readBox(), { fn, args, at: Date.now() }]; writeBox(jobs); setN(jobs.length)
        return 'queued' as const
      }
      throw e
    }
  }, [])
  return { pending: n, send, flush }
}

// ── 경기 시트: 호출·시작·점수 ───────────────────────
export function MatchSheet({ m, div, tm, courtName, now, onClose, send, onDone }: {
  m: Match | null; div?: Division; tm: Map<string, Team>; courtName: string | null; now: number
  onClose: () => void; send: (fn: string, args: Record<string, unknown>) => Promise<'sent' | 'queued'>; onDone: () => void
}) {
  const toast = useToast()
  const [a, setA] = useState<number | null>(null)
  const [b, setB] = useState<number | null>(null)
  const [tbA, setTbA] = useState('')
  const [tbB, setTbB] = useState('')
  const [mode, setMode] = useState<'normal' | 'walkover' | 'retired'>('normal')
  const [winner, setWinner] = useState<'a' | 'b' | ''>('')
  const [busy, setBusy] = useState(false)
  const [fix, setFix] = useState(false)
  useEffect(() => { setA(m?.score_a ?? null); setB(m?.score_b ?? null); setTbA(''); setTbB(''); setMode('normal'); setWinner(''); setFix(false) }, [m?.id]) // eslint-disable-line

  if (!m) return null
  const gTo = div?.games_to ?? 6, tbAt = div?.tiebreak_at ?? gTo - 1
  const ta = m.entry_a ? tm.get(m.entry_a) : undefined, tb = m.entry_b ? tm.get(m.entry_b) : undefined
  const scores = Array.from({ length: (tbAt === gTo ? gTo + 1 : gTo) + 1 }, (_, i) => i)
  const ok = mode === 'normal' ? a !== null && b !== null && validScore(gTo, tbAt, a, b) : winner !== ''
  const tbNeeded = mode === 'normal' && a !== null && b !== null && needsTiebreak(gTo, tbAt, a, b)

  const act = async (fn: string, args: Record<string, unknown> = {}, msg?: string) => {
    setBusy(true)
    try {
      const r = await send(fn, { p_match: m.id, ...args })
      toast(r === 'queued' ? '연결되면 보낼게요' : msg ?? '저장했어요')
      onDone()
    } catch (e) { toast((e as Error).message, 'error') }
    finally { setBusy(false) }
  }
  const save = () => act(m.status === 'finished' ? 'correct_result' : 'record_result', {
    p_a: mode === 'normal' ? a : a ?? 0, p_b: mode === 'normal' ? b : b ?? 0,
    p_tb_a: tbNeeded && tbA ? Number(tbA) : null, p_tb_b: tbNeeded && tbB ? Number(tbB) : null,
    p_type: mode, p_winner: mode === 'normal' ? null : winner,
  }, '결과를 저장했어요')

  const pad = (val: number | null, set: (n: number) => void) => (
    <div className="score-pad">{scores.map(s => <button key={s} type="button" className={val === s ? 'on' : ''} onClick={() => set(s)}>{s}</button>)}</div>
  )
  const showScore = m.status === 'playing' || m.status === 'called' || fix || (m.status === 'waiting' && m.court_id)
  return (
    <Sheet open onClose={onClose}>
      <div className="ops stack-lg">
        <div className="between">
          <b>{courtName ?? '코트 미정'} · {m.stage === 'group' ? '예선' : '본선'} {m.match_no}번</b>
          {m.status === 'called' && <Badge tone="yellow">호출 {elapsed(m.called_at, now)}</Badge>}
          {m.status === 'playing' && <Badge tone="blue">경기 중 {elapsed(m.started_at, now)}</Badge>}
          {m.status === 'finished' && <Badge tone="green">종료</Badge>}
        </div>
        {[['A', ta], ['B', tb]].map(([k, t]) => (
          <div key={k as string}><b style={{ fontSize: 19 }}>{teamName(t as Team)}</b><div className="small">{teamClub(t as Team)}</div></div>
        ))}

        {m.status === 'waiting' && m.court_id && (
          <div className="btn-row">
            <button className="btn" style={{ background: 'var(--yellow)', color: 'var(--ink)' }} disabled={busy} onClick={() => act('call_match', {}, '호출했어요')}>호출</button>
            <button className="btn dark" disabled={busy} onClick={() => act('start_match', {}, '시작했어요')}>바로 시작</button>
          </div>
        )}
        {m.status === 'called' && (
          <div className="btn-row">
            <button className="btn dark" disabled={busy} onClick={() => act('start_match', {}, '시작했어요')}>시작</button>
            <button className="btn ghost" disabled={busy} onClick={() => act('call_match', {}, '다시 호출했어요')}>다시 호출</button>
          </div>
        )}
        {m.status === 'finished' && !fix && <button className="btn ghost" onClick={() => setFix(true)}>결과 정정</button>}

        {showScore && m.entry_a && m.entry_b && (
          <div className="stack-lg">
            <Seg value={mode} onChange={setMode} options={[['normal', '점수'], ['walkover', '기권'], ['retired', '중단']]} />
            {mode === 'normal' ? (
              <>
                <div className="stack"><span className="small">{teamName(ta)}</span>{pad(a, setA)}</div>
                <div className="stack"><span className="small">{teamName(tb)}</span>{pad(b, setB)}</div>
                {tbNeeded && (
                  <div className="row">
                    <span className="small">타이브레이크</span>
                    <input className="input" style={{ width: 80 }} inputMode="numeric" value={tbA} onChange={e => setTbA(e.target.value.replace(/\D/g, ''))} />
                    <span>:</span>
                    <input className="input" style={{ width: 80 }} inputMode="numeric" value={tbB} onChange={e => setTbB(e.target.value.replace(/\D/g, ''))} />
                  </div>
                )}
                {a !== null && b !== null && !ok && <span className="small red">{a}:{b}는 끝난 점수가 아니에요</span>}
              </>
            ) : (
              <div className="stack">
                <span className="small">이긴 팀</span>
                <Seg value={winner} onChange={setWinner} options={[['a', teamName(ta)], ['b', teamName(tb)]]} />
              </div>
            )}
            <button className="btn xl" disabled={!ok || busy} onClick={save}>
              {mode === 'normal' && a !== null && b !== null ? `${a} : ${b} 저장` : '결과 저장'}
            </button>
          </div>
        )}
        {(m.status === 'called' || m.status === 'playing') && (
          <button className="small" style={{ color: 'var(--faint)' }} disabled={busy} onClick={() => act('reset_match', {}, '되돌렸어요')}>호출·시작 되돌리기</button>
        )}
        {m.status !== 'playing' && m.status !== 'finished' && m.court_id && (
          <button className="small" style={{ color: 'var(--faint)' }} disabled={busy} onClick={() => act('assign_court', { p_court: null }, '코트에서 뺐어요')}>코트에서 빼기</button>
        )}
      </div>
    </Sheet>
  )
}

export const matchTitle = (m: Match, matches: Match[]) => {
  if (m.stage === 'group') return `예선 ${m.match_no}번`
  const rounds = Math.max(...matches.filter(x => x.division_id === m.division_id && x.stage === 'bracket').map(x => x.round))
  return `${roundName(m.round, rounds)} ${m.match_no}번`
}
