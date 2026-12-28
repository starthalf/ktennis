-- 0003: 행 단위 보안 (RLS)
-- 읽기는 공개된 대회 기준, 쓰기는 대부분 0002의 함수로만.

alter table public.organizations      enable row level security;
alter table public.profiles           enable row level security;
alter table public.profile_grades     enable row level security;
alter table public.org_admins         enable row level security;
alter table public.tournaments        enable row level security;
alter table public.tournament_secrets enable row level security;
alter table public.venues             enable row level security;
alter table public.courts             enable row level security;
alter table public.divisions          enable row level security;
alter table public.entries            enable row level security;
alter table public.entry_invites      enable row level security;
alter table public.refunds            enable row level security;
alter table public.bank_transactions  enable row level security;
alter table public.staff              enable row level security;
alter table public.groups             enable row level security;
alter table public.group_entries      enable row level security;
alter table public.matches            enable row level security;
alter table public.match_logs         enable row level security;
alter table public.notices            enable row level security;
alter table public.notifications      enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.points             enable row level security;

-- 단체
create policy org_read on public.organizations for select using (true);
create policy org_insert on public.organizations for insert with check (public.is_platform_admin());
create policy org_update on public.organizations for update using (public.is_org_admin(id)) with check (public.is_org_admin(id));

-- 프로필: 이름·성별·클럽은 대회 참가자 목록에 나와서 공개
create policy profiles_read on public.profiles for select using (true);
create policy profiles_insert on public.profiles for insert with check (id = auth.uid() and not is_platform_admin);
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy grades_read on public.profile_grades for select using (true);
create policy grades_write on public.profile_grades for all
  using (user_id = auth.uid() or public.is_org_admin(org_id))
  with check (user_id = auth.uid() or public.is_org_admin(org_id));

create policy org_admins_read on public.org_admins for select using (auth.uid() is not null);
create policy org_admins_write on public.org_admins for all using (public.is_platform_admin()) with check (public.is_platform_admin());

-- 대회
-- 새로 만든 대회를 바로 읽을 수 있게 org_id로 직접 확인 (is_staff는 아직 안 보이는 행을 못 찾음)
create policy t_read on public.tournaments for select using (
  published or public.is_org_admin(org_id)
  or exists (select 1 from staff s where s.tournament_id = id and s.user_id = auth.uid()));
create policy t_insert on public.tournaments for insert with check (public.is_org_admin(org_id));
create policy t_update on public.tournaments for update using (public.is_org_admin(org_id)) with check (public.is_org_admin(org_id));
create policy t_delete on public.tournaments for delete using (public.is_org_admin(org_id));
-- tournament_secrets: 정책 없음 = 아무도 직접 못 읽음 (staff_token() 함수로만)

create policy v_read on public.venues for select using (public.tournament_visible(tournament_id));
create policy v_write on public.venues for all
  using (public.is_tournament_admin(tournament_id)) with check (public.is_tournament_admin(tournament_id));

create policy c_read on public.courts for select
  using (exists (select 1 from venues v where v.id = venue_id and public.tournament_visible(v.tournament_id)));
create policy c_write on public.courts for all
  using (exists (select 1 from venues v where v.id = venue_id and public.is_tournament_admin(v.tournament_id)))
  with check (exists (select 1 from venues v where v.id = venue_id and public.is_tournament_admin(v.tournament_id)));

create policy d_read on public.divisions for select using (public.tournament_visible(tournament_id));
create policy d_write on public.divisions for all
  using (public.is_tournament_admin(tournament_id)) with check (public.is_tournament_admin(tournament_id));

-- 신청: 참가팀 목록은 공개. 쓰기는 함수로만
create policy e_read on public.entries for select using (public.tournament_visible(tournament_id));
create policy inv_read on public.entry_invites for select
  using (exists (select 1 from entries e where e.id = entry_id and e.captain_id = auth.uid()));

create policy r_read on public.refunds for select
  using (exists (select 1 from entries e where e.id = entry_id
                 and (e.captain_id = auth.uid() or e.partner_id = auth.uid() or public.is_org_admin(e.org_id))));

create policy bt_read on public.bank_transactions for select using (public.is_org_admin(org_id));

-- 운영진
create policy staff_read on public.staff for select
  using (user_id = auth.uid() or public.is_staff(tournament_id));
create policy staff_write on public.staff for all
  using (public.is_tournament_admin(tournament_id)) with check (public.is_tournament_admin(tournament_id));

-- 대진: 공개 전에는 운영진만
create policy g_read on public.groups for select using (exists (
  select 1 from divisions d where d.id = division_id and (d.groups_published or public.is_staff(d.tournament_id))));
create policy ge_read on public.group_entries for select using (exists (
  select 1 from groups g join divisions d on d.id = g.division_id
  where g.id = group_id and (d.groups_published or public.is_staff(d.tournament_id))));
create policy m_read on public.matches for select using (exists (
  select 1 from divisions d where d.id = division_id and (
    (stage = 'group' and d.groups_published) or (stage = 'bracket' and d.bracket_published)
    or public.is_staff(d.tournament_id))));
create policy ml_read on public.match_logs for select using (exists (
  select 1 from matches m where m.id = match_id and public.is_staff(m.tournament_id)));

-- 공지
create policy n_read on public.notices for select using (public.tournament_visible(tournament_id));
create policy n_write on public.notices for all
  using (public.is_staff(tournament_id)) with check (public.is_staff(tournament_id));

-- 알림·푸시: 본인 것만
create policy noti_read on public.notifications for select using (user_id = auth.uid());
create policy noti_update on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy push_own on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 포인트
create policy pts_read on public.points for select using (true);

-- 실시간: 경기·신청·알림 변화를 화면에 바로 반영
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.matches, public.entries, public.notifications, public.notices;
  end if;
end $$;
