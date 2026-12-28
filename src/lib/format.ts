import type { Division, EntryStatus, EventType, Team } from './types'

export const won = (n: number) => n.toLocaleString('ko-KR') + '원'
const days = ['일', '월', '화', '수', '목', '금', '토']
const kst = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600e3)

/** 12월 10일 (목) */
export function dateLabel(d: string): string {
  const dt = d.length <= 10 ? new Date(d + 'T00:00:00+09:00') : new Date(d)
  const k = kst(dt.toISOString())
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 (${days[k.getUTCDay()]})`
}
/** 12/10 14:00 */
export function dateTime(iso: string): string {
  const k = kst(iso)
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()} ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`
}
export function hm(iso: string): string {
  const k = kst(iso)
  return `${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`
}
/** 남은 시간: 3시간 12분 / 8분 */
export function remain(iso: string, now = Date.now()): string {
  const ms = new Date(iso).getTime() - now
  if (ms <= 0) return '마감'
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60)
  if (h >= 24) return `${Math.floor(h / 24)}일 ${h % 24}시간`
  return h ? `${h}시간 ${m % 60}분` : `${m}분`
}
export function elapsed(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000)) + '분'
}
export function todayKst(): string { return kst(new Date().toISOString()).toISOString().slice(0, 10) }

export const eventLabel: Record<EventType, string> = { MD: '남자 복식', WD: '여자 복식', XD: '혼합 복식', OD: '복식' }

export const statusLabel: Record<EntryStatus, string> = {
  partner_pending: '파트너 대기', payment_pending: '입금 대기', confirmed: '확정', waitlisted: '대기',
  expired: '기한 만료', cancelled: '취소', cancel_requested: '환불 대기', refunded: '환불 완료',
}
export const statusTone: Record<EntryStatus, string> = {
  partner_pending: 'yellow', payment_pending: 'blue', confirmed: '', waitlisted: 'blue',
  expired: '', cancelled: '', cancel_requested: 'yellow', refunded: '',
}
export const ACTIVE: EntryStatus[] = ['partner_pending', 'payment_pending', 'confirmed', 'waitlisted', 'cancel_requested']

export type Phase = 'soon' | 'open' | 'closed' | 'today' | 'done'
export function divisionPhase(d: Division, now = Date.now()): Phase {
  if (d.finalized) return 'done'
  const today = todayKst()
  if (d.play_date === today) return 'today'
  if (d.play_date < today) return 'done'
  if (now < new Date(d.entry_opens_at).getTime()) return 'soon'
  if (now <= new Date(d.entry_closes_at).getTime()) return 'open'
  return 'closed'
}
export const phaseLabel: Record<Phase, string> = { soon: '접수 예정', open: '접수 중', closed: '접수 마감', today: '오늘 경기', done: '종료' }
export const phaseTone: Record<Phase, string> = { soon: '', open: 'blue', closed: '', today: 'dark', done: '' }

export const teamName = (t?: Team | null) => !t ? '미정' : [t.captain?.name, t.partner?.name].filter(Boolean).join(' · ')
export const teamClub = (t?: Team | null) => !t ? '' : [...new Set([t.captain?.club, t.partner?.club].filter(Boolean))].join(' · ')
export const isMine = (t: Team | null | undefined, uid?: string) => !!t && !!uid && (t.captain_id === uid || t.partner_id === uid)

/** <input type="datetime-local"> ↔ ISO (한국 시간) */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  return kst(iso).toISOString().slice(0, 16)
}
export const fromLocalInput = (v: string) => (v ? `${v}:00+09:00` : null)
