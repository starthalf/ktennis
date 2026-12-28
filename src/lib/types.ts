export type Gender = 'M' | 'F'
export type EventType = 'MD' | 'WD' | 'XD' | 'OD'
export type EntryStatus = 'partner_pending' | 'payment_pending' | 'confirmed' | 'waitlisted' | 'expired' | 'cancelled' | 'cancel_requested' | 'refunded'
export type MatchStatus = 'waiting' | 'called' | 'playing' | 'finished'

export interface Organization {
  active: boolean
  id: string; code: string; name: string; bank_name: string | null; account_number: string | null; account_holder: string | null
  deposit_hours: number; cancel_days: number; refund_fee: number; grades: string[]; sort: number; color: string
}
export interface Profile { id: string; name: string; gender: Gender; club: string | null; birth_year: number | null; is_platform_admin: boolean }
export interface Tournament {
  id: string; org_id: string; name: string; tier: string | null; poster_url: string | null; description: string | null
  prize: string | null; points: Record<string, number>; published: boolean; auto_assign: boolean; created_at: string
}
export interface Venue { id: string; tournament_id: string; name: string; address: string | null; sort: number }
export interface Court { id: string; venue_id: string; label: string; sort: number }
export interface Division {
  id: string; tournament_id: string; name: string; event: EventType; allowed_grades: string[] | null; eligibility_note: string | null
  capacity: number; fee: number; entry_opens_at: string; entry_closes_at: string; play_date: string; start_time: string | null
  group_venue_id: string | null; bracket_venue_id: string | null; group_size: number; advance_per_group: number
  games_to: number; tiebreak_at: number; groups_published: boolean; bracket_published: boolean; finalized: boolean; sort: number
}
export interface Entry {
  id: string; division_id: string; tournament_id: string; org_id: string; captain_id: string; partner_id: string | null
  status: EntryStatus; deposit_name: string | null; amount: number; deadline: string | null; waitlist_no: number | null
  confirmed_at: string | null; created_at: string
}
export interface Match {
  id: string; division_id: string; tournament_id: string; stage: 'group' | 'bracket'; group_id: string | null
  round: number; slot: number; match_no: number; entry_a: string | null; entry_b: string | null; is_bye: boolean
  next_match_id: string | null; next_slot: 'a' | 'b' | null; court_id: string | null; status: MatchStatus
  score_a: number | null; score_b: number | null; tb_a: number | null; tb_b: number | null; winner_entry: string | null
  result_type: 'normal' | 'walkover' | 'retired' | null; called_at: string | null; started_at: string | null; finished_at: string | null
}
export interface Group { id: string; division_id: string; no: number }
export interface GroupEntry { group_id: string; entry_id: string; seed: number }
export interface Notice { id: string; tournament_id: string; division_id: string | null; title: string; body: string | null; created_at: string }
export interface Notification { id: number; kind: string; title: string; body: string | null; url: string | null; read_at: string | null; created_at: string }
export interface Refund { entry_id: string; bank_name: string; account_number: string; account_holder: string; amount: number; done_at: string | null }
export interface BankTxn {
  id: string; org_id: string; occurred_at: string; depositor: string; amount: number; entry_id: string | null
  suggested_entry_id: string | null; match_type: 'auto' | 'manual' | null; ignored: boolean
}

/** 화면에 보여 줄 팀: 신청 + 선수 이름 */
export interface Team extends Entry { captain: Profile | null; partner: Profile | null }

export interface Banner {
  id: string; org_id: string | null; kind: 'notice' | 'ad'; label: string | null; title: string; body: string | null
  link_url: string | null; image_url: string | null; starts_at: string | null; ends_at: string | null; sort: number; active: boolean
}
