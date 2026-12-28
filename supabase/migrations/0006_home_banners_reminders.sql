-- 0006: 첫 화면(단체 색·배너) + 곧 경기 알림 + 입금 마감 전 알림

-- 단체 카드 색
alter table public.organizations add column if not exists color text not null default '#2468CC';
update public.organizations set color = '#2468CC' where code = 'KATA';
update public.organizations set color = '#184F9E' where code = 'KATO';
update public.organizations set color = '#3A6FB5' where code = 'KTA';

-- 배너: 첫 화면(전체) 또는 단체 홈 위쪽의 공지·광고
create table if not exists public.banners (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,   -- null이면 첫 화면(전체)
  kind text not null default 'notice' check (kind in ('notice','ad')),
  label text,                          -- 'KATA 공지', '광고' 같은 작은 머리말
  title text not null,
  body text,
  link_url text,
  image_url text,
  starts_at timestamptz,
  ends_at timestamptz,
  sort int not null default 0,
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists banners_org on public.banners (org_id, sort);
alter table public.banners enable row level security;
drop policy if exists banners_read on public.banners;
create policy banners_read on public.banners for select using (
  (active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()))
  or (org_id is null and public.is_platform_admin())
  or (org_id is not null and public.is_org_admin(org_id)));
drop policy if exists banners_write on public.banners;
create policy banners_write on public.banners for all
  using (case when org_id is null then public.is_platform_admin() else public.is_org_admin(org_id) end)
  with check (case when org_id is null then public.is_platform_admin() else public.is_org_admin(org_id) end);

-- 알림 한 번만 보내기 표시
alter table public.matches add column if not exists soon_notified boolean not null default false;
alter table public.entries add column if not exists deposit_reminded boolean not null default false;

-- 대기열 앞쪽 두 경기의 선수에게 "곧 경기예요"
create or replace function public.notify_soon(p_tournament uuid) returns int
language plpgsql security definer set search_path = public as $$
declare m matches; p uuid; n int := 0; pos int := 0;
begin
  for m in
    select mt.* from matches mt join divisions d on d.id = mt.division_id
     where mt.tournament_id = p_tournament and mt.status = 'waiting' and mt.court_id is null
       and mt.entry_a is not null and mt.entry_b is not null
       and ((mt.stage = 'group' and d.groups_published) or (mt.stage = 'bracket' and d.bracket_published))
     order by d.play_date, d.sort, mt.stage desc, mt.match_no
     limit 2
  loop
    pos := pos + 1;
    if not m.soon_notified then
      foreach p in array public.match_players(m) loop
        perform public.notify(p, 'soon', '곧 경기예요', '앞에 ' || pos || '경기 남았어요. 코트 근처에서 기다려 주세요', '/');
      end loop;
      update matches set soon_notified = true where id = m.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- notify_soon은 0002의 record_result·assign_court 끝에서 부른다 (자동 배정까지 끝난 뒤의 대기열 기준)

-- 입금 마감 2시간 전 알림 + 기한 지난 신청 정리 (pg_cron 10분마다)
create or replace function public.remind_deposits() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    update entries set deposit_reminded = true
     where status = 'payment_pending' and not deposit_reminded
       and deadline > now() and deadline < now() + interval '2 hours'
    returning id, amount, deposit_name
  loop
    perform public.notify_entry(r.id, 'deposit_soon', '입금 마감 2시간 전',
      r.amount || '원 · 입금자명 ' || r.deposit_name || ' · 마감이 지나면 신청이 취소돼요', '/');
    n := n + 1;
  end loop;
  return n;
end $$;

-- expire_entries를 부를 때 알림도 같이
create or replace function public.housekeeping() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return jsonb_build_object('reminded', public.remind_deposits(), 'expired', public.expire_entries());
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('courtside-expire') where exists (select 1 from cron.job where jobname = 'courtside-expire');
    perform cron.schedule('courtside-housekeeping', '*/10 * * * *', 'select public.housekeeping()');
  end if;
end $$;
