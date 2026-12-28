import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { roundName } from '../lib/domain'
import { isMine } from '../lib/format'
import type { Match, Team } from '../lib/types'

const W = 184          // 경기 상자 너비
const H = 62           // 경기 상자 높이 (두 팀)
const GAP = 14         // 1라운드 상자 사이
const COL = 44         // 라운드 사이 (연결선 자리)
const HEAD = 34        // 라운드 이름 줄

const short = (t?: Team) => !t ? '' : [t.captain?.name, t.partner?.name].filter(Boolean).join('·')

/** 본선 전체를 나무 모양으로 그린다. 1라운드부터 결승까지, 이긴 팀이 다음 칸으로 이어지는 선 */
export function BracketTree({ matches, teams, uid, onPick }: {
  matches: Match[]; teams: Map<string, Team>; uid?: string; onPick?: (m: Match) => void
}) {
  const br = matches.filter(m => m.stage === 'bracket')
  const rounds = Math.max(0, ...br.map(m => m.round))
  const first = 2 ** (rounds - 1)
  const unit = H + GAP
  const width = rounds * W + (rounds - 1) * COL
  const height = HEAD + first * unit
  const pos = (round: number, slot: number) => {
    const span = 2 ** (round - 1)
    return { x: (round - 1) * (W + COL), y: HEAD + (slot + 0.5) * span * unit - H / 2 }
  }
  const byKey = new Map(br.map(m => [`${m.round}:${m.slot}`, m]))

  const lines: string[] = []
  for (const m of br) {
    if (m.round >= rounds) continue
    const a = pos(m.round, m.slot), b = pos(m.round + 1, Math.floor(m.slot / 2))
    const x1 = a.x + W, y1 = a.y + H / 2, xm = x1 + COL / 2, x2 = b.x, y2 = b.y + H / 2
    lines.push(`M${x1} ${y1}H${xm}V${y2}H${x2}`)
  }
  // 내 팀이 지나온 길은 파랗게
  const myPath = br.filter(m => m.round < rounds && m.winner_entry && isMine(teams.get(m.winner_entry), uid)).map(m => {
    const a = pos(m.round, m.slot), b = pos(m.round + 1, Math.floor(m.slot / 2))
    return `M${a.x + W} ${a.y + H / 2}H${a.x + W + COL / 2}V${b.y + H / 2}H${b.x}`
  })

  return (
    <div className="btree" style={{ width, height }}>
      <svg width={width} height={height} className="btree-lines" aria-hidden="true">
        {lines.map((d, i) => <path key={i} d={d} />)}
        {myPath.map((d, i) => <path key={'m' + i} d={d} className="mine" />)}
      </svg>
      {Array.from({ length: rounds }, (_, i) => (
        <div key={i} className="btree-head" style={{ left: i * (W + COL), width: W }}>{roundName(i + 1, rounds)}</div>
      ))}
      {Array.from({ length: rounds }, (_, r) => Array.from({ length: 2 ** (rounds - r - 1) }, (_, s) => {
        const m = byKey.get(`${r + 1}:${s}`)
        const p = pos(r + 1, s)
        return <Box key={`${r}:${s}`} m={m} x={p.x} y={p.y} teams={teams} uid={uid} final={r + 1 === rounds} onPick={onPick} />
      }))}
    </div>
  )
}

function Box({ m, x, y, teams, uid, final, onPick }: {
  m?: Match; x: number; y: number; teams: Map<string, Team>; uid?: string; final: boolean; onPick?: (m: Match) => void
}) {
  const a = m?.entry_a ? teams.get(m.entry_a) : undefined
  const b = m?.entry_b ? teams.get(m.entry_b) : undefined
  const done = m?.status === 'finished'
  const mine = isMine(a, uid) || isMine(b, uid)
  const row = (t: Team | undefined, id: string | null | undefined, score: number | null | undefined, tb: number | null | undefined) => {
    const won = done && !!id && m?.winner_entry === id
    const lost = done && !!id && m?.winner_entry !== id
    return (
      <div className={'btree-row' + (won ? ' won' : '') + (lost ? ' lost' : '') + (isMine(t, uid) ? ' me' : '')}>
        <span className="nm">{t ? short(t) : m?.is_bye && !id ? '부전승' : <i>미정</i>}</span>
        {done && !m?.is_bye && <span className="sc">{score ?? ''}{tb != null ? <sup>{tb}</sup> : null}</span>}
      </div>
    )
  }
  return (
    <button type="button" className={'btree-box' + (mine ? ' mine' : '') + (final ? ' final' : '') + (m?.is_bye ? ' bye' : '')}
      style={{ left: x, top: y, width: W, height: H }} onClick={() => m && onPick?.(m)} disabled={!m || !onPick}>
      {row(a, m?.entry_a, m?.score_a, m?.tb_a)}
      {row(b, m?.entry_b, m?.score_b, m?.tb_b)}
      {m?.status === 'playing' && <span className="btree-tag live">경기 중</span>}
      {m?.status === 'called' && <span className="btree-tag">호출</span>}
    </button>
  )
}

/** 화면 가득 대진표. 손가락으로 밀어 보고, +/−로 크기 조절 */
export function BracketFull({ title, matches, teams, uid, onClose }: {
  title: string; matches: Match[]; teams: Map<string, Team>; uid?: string; onClose: () => void
}) {
  const rounds = Math.max(0, ...matches.filter(m => m.stage === 'bracket').map(m => m.round))
  const width = rounds * W + (rounds - 1) * COL + 32
  const fit = useMemo(() => Math.max(0.45, Math.min(1, (window.innerWidth - 8) / width)), [width])
  const [scale, setScale] = useState(fit)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', esc) }
  }, [onClose])
  // 내 경기 쪽으로 스크롤
  useEffect(() => {
    const el = box.current?.querySelector('.btree-box.mine') as HTMLElement | null
    el?.scrollIntoView({ block: 'center', inline: 'center' })
  }, [])
  const treeH = HEAD + 2 ** Math.max(0, rounds - 1) * (H + GAP) + 32
  return createPortal(
    <div className="bfull" role="dialog" aria-modal="true" aria-label={title}>
      <header>
        <button className="icon-btn" onClick={onClose} aria-label="닫기">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        <b className="grow ellipsis">{title}</b>
        <div className="zoom">
          <button onClick={() => setScale(s => Math.max(0.4, +(s - 0.15).toFixed(2)))} aria-label="작게">−</button>
          <button onClick={() => setScale(fit)} className="fit">맞춤</button>
          <button onClick={() => setScale(s => Math.min(1.6, +(s + 0.15).toFixed(2)))} aria-label="크게">+</button>
        </div>
      </header>
      <div className="bfull-body" ref={box}>
        <div style={{ width: width * scale, height: treeH * scale }}>
          <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', padding: 16, width }}>
            <BracketTree matches={matches} teams={teams} uid={uid} />
          </div>
        </div>
      </div>
      <footer className="tiny">이긴 팀은 굵게 · 내 팀은 파란색 · 밀어서 넘겨 보세요</footer>
    </div>,
    document.body,
  )
}
