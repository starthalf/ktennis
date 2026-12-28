import { must, supabase } from './supabase'
import type { Court, Division, Group, GroupEntry, Match, Notice, Team, Tournament, Venue } from './types'

export const TEAM_SELECT = '*, captain:profiles!entries_captain_id_fkey(*), partner:profiles!entries_partner_id_fkey(*)'

export interface TournamentBundle {
  tournament: Tournament
  divisions: Division[]
  venues: Venue[]
  courts: Court[]
  notices: Notice[]
}

export async function loadTournament(id: string): Promise<TournamentBundle> {
  const [t, d, v, n] = await Promise.all([
    must(supabase.from('tournaments').select('*').eq('id', id).maybeSingle()),
    must(supabase.from('divisions').select('*').eq('tournament_id', id).order('play_date').order('sort')),
    must(supabase.from('venues').select('*').eq('tournament_id', id).order('sort')),
    must(supabase.from('notices').select('*').eq('tournament_id', id).order('created_at', { ascending: false })),
  ])
  if (!t) throw new Error('대회를 찾을 수 없어요')
  const venues = v as Venue[]
  const courts = venues.length
    ? (await must(supabase.from('courts').select('*').in('venue_id', venues.map(x => x.id)).order('sort'))) as Court[]
    : []
  return { tournament: t as Tournament, divisions: d as Division[], venues, courts, notices: n as Notice[] }
}

export async function loadTeams(by: { division?: string; tournament?: string; ids?: string[] }): Promise<Team[]> {
  let q = supabase.from('entries').select(TEAM_SELECT)
  if (by.division) q = q.eq('division_id', by.division)
  if (by.tournament) q = q.eq('tournament_id', by.tournament)
  if (by.ids) q = q.in('id', by.ids.length ? by.ids : ['00000000-0000-0000-0000-000000000000'])
  return (await must(q.order('created_at'))) as Team[]
}

export interface DrawBundle { groups: Group[]; groupEntries: GroupEntry[]; matches: Match[] }

export async function loadDraw(divisionIds: string[]): Promise<DrawBundle> {
  if (!divisionIds.length) return { groups: [], groupEntries: [], matches: [] }
  const [g, m] = await Promise.all([
    must(supabase.from('groups').select('*').in('division_id', divisionIds).order('no')),
    must(supabase.from('matches').select('*').in('division_id', divisionIds).order('match_no')),
  ])
  const groups = g as Group[]
  const ge = groups.length
    ? ((await must(supabase.from('group_entries').select('*').in('group_id', groups.map(x => x.id)).order('seed'))) as GroupEntry[])
    : []
  return { groups, groupEntries: ge, matches: m as Match[] }
}

/** 팀 id → 선수 id 목록 (대기열에서 겹침 확인용) */
export const playersOf = (teams: Map<string, Team>, ids: (string | null)[]) =>
  ids.flatMap(id => { const t = id ? teams.get(id) : undefined; return t ? [t.captain_id, t.partner_id].filter(Boolean) as string[] : [] })

export const teamMap = (teams: Team[]) => new Map(teams.map(t => [t.id, t]))
