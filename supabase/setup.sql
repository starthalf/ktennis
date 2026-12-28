-- 코트사이드 전체 설정: Supabase SQL Editor에 통째로 붙여넣고 실행하세요

-- ════════ 0001_schema.sql ════════
-- 코트사이드: 테니스 대회 신청·운영
-- 0001: 테이블

create extension if not exists pgcrypto;

-- ── 단체 ─────────────────────────────────────────────
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- KATA, KATO, KTA
  name text not null,
  bank_name text,
  account_number text,
  account_holder text,
  deposit_hours int not null default 12,     -- 신청 후 입금 마감 시간
  cancel_days int not null default 7,        -- 대회 며칠 전까지 취소 가능
  refund_fee int not null default 1000,      -- 취소 수수료
  grades text[] not null default '{}',       -- 이 단체의 선수 등급 목록
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ── 사람 ─────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 20),
  gender text not null check (gender in ('M','F')),
  club text,
  birth_year int check (birth_year between 1930 and 2020),
  avatar_url text,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- 단체별 선수 등급 (예: KATA 개나리부 / 국화부 / 오픈 …)
create table public.profile_grades (
  user_id uuid not null references public.profiles(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  grade text not null,
  primary key (user_id, org_id)
);

create table public.org_admins (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (org_id, user_id)
);

-- ── 대회 ─────────────────────────────────────────────
create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  name text not null,
  tier text,                                  -- GA, A, B, C
  poster_url text,
  description text,
  prize text,
  points jsonb not null default '{"우승":400,"준우승":280,"4강":180,"8강":80,"16강":40,"32강":20}',
  published boolean not null default false,
  auto_assign boolean not null default true,   -- 경기가 끝나면 그 코트에 다음 경기 자동 배정
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index on public.tournaments (org_id);

-- 운영진 초대 토큰 (관리자만 읽음)
create table public.tournament_secrets (
  tournament_id uuid primary key references public.tournaments(id) on delete cascade,
  staff_token text not null unique default encode(gen_random_bytes(9), 'hex')
);

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  name text not null,
  address text,
  sort int not null default 0
);
create index on public.venues (tournament_id);

create table public.courts (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete cascade,
  label text not null,
  sort int not null default 0
);
create index on public.courts (venue_id);

create table public.divisions (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  name text not null,                         -- 개나리부, 국화부, 오픈부 …
  event text not null default 'WD' check (event in ('MD','WD','XD','OD')),  -- 남복·여복·혼복·성별무관
  allowed_grades text[],                      -- null이면 제한 없음
  eligibility_note text,
  capacity int not null check (capacity > 1),
  fee int not null check (fee >= 0),
  entry_opens_at timestamptz not null,
  entry_closes_at timestamptz not null,
  play_date date not null,
  start_time time,
  group_venue_id uuid references public.venues(id) on delete set null,
  bracket_venue_id uuid references public.venues(id) on delete set null,
  group_size int not null default 3 check (group_size between 2 and 6),
  advance_per_group int not null default 2 check (advance_per_group between 1 and 4),
  games_to int not null default 6 check (games_to between 4 and 9),
  tiebreak_at int not null default 5,         -- 5:5에서 타이브레이크 → 6:5로 끝남
  groups_published boolean not null default false,
  bracket_published boolean not null default false,
  finalized boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  check (entry_closes_at > entry_opens_at),
  check (tiebreak_at in (games_to - 1, games_to))
);
create index on public.divisions (tournament_id);

-- ── 신청 ─────────────────────────────────────────────
create type public.entry_status as enum (
  'partner_pending',   -- 파트너 대기
  'payment_pending',   -- 입금 대기 (자리 잡아 둠)
  'confirmed',         -- 확정
  'waitlisted',        -- 대기 순번
  'expired',           -- 입금 기한 만료
  'cancelled',         -- 입금 전 취소
  'cancel_requested',  -- 입금 후 취소 요청 (환불 대기)
  'refunded'           -- 환불 완료
);

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  division_id uuid not null references public.divisions(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  captain_id uuid not null references public.profiles(id),
  partner_id uuid references public.profiles(id),
  status public.entry_status not null default 'partner_pending',
  deposit_name text,                    -- 입금자명: 이름+숫자 (예: 홍길동27)
  amount int not null,
  deadline timestamptz,                 -- 입금 마감
  waitlist_no int,
  confirmed_at timestamptz,
  paid_txn_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (partner_id is null or partner_id <> captain_id)
);
create index on public.entries (division_id, status);
create index on public.entries (captain_id);
create index on public.entries (partner_id);
create index on public.entries (org_id, deposit_name);

-- 파트너 초대 링크 토큰 (신청한 사람만 읽음)
create table public.entry_invites (
  entry_id uuid primary key references public.entries(id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(9), 'hex')
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null unique references public.entries(id) on delete cascade,
  bank_name text not null,
  account_number text not null,
  account_holder text not null,
  amount int not null,
  done_at timestamptz,
  done_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 은행 입금 내역 (엑셀 업로드 또는 조회 API)
create table public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  occurred_at timestamptz not null,
  depositor text not null,
  amount int not null check (amount > 0),
  entry_id uuid references public.entries(id) on delete set null,
  suggested_entry_id uuid references public.entries(id) on delete set null,
  match_type text check (match_type in ('auto','manual')),
  ignored boolean not null default false,
  uploaded_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (org_id, occurred_at, depositor, amount)
);
create index on public.bank_transactions (org_id, entry_id);

alter table public.entries
  add constraint entries_paid_txn_fk foreign key (paid_txn_id)
  references public.bank_transactions(id) on delete set null;

-- ── 운영진 ───────────────────────────────────────────
create table public.staff (
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'operator' check (role in ('operator','hq')),
  created_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

-- ── 대진 ─────────────────────────────────────────────
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  division_id uuid not null references public.divisions(id) on delete cascade,
  no int not null,
  unique (division_id, no)
);

create table public.group_entries (
  group_id uuid not null references public.groups(id) on delete cascade,
  entry_id uuid not null references public.entries(id) on delete cascade,
  seed int not null default 0,
  primary key (group_id, entry_id)
);
create unique index group_entries_entry_once on public.group_entries (entry_id);

create type public.match_status as enum ('waiting','called','playing','finished');

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  division_id uuid not null references public.divisions(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  stage text not null check (stage in ('group','bracket')),
  group_id uuid references public.groups(id) on delete cascade,
  round int not null default 1,          -- 예선: 조 안의 순서, 본선: 1 = 첫 라운드
  slot int not null default 0,           -- 본선: 라운드 안 위치 (0부터)
  match_no int not null default 0,       -- 부서 안 경기 번호
  entry_a uuid references public.entries(id) on delete set null,
  entry_b uuid references public.entries(id) on delete set null,
  is_bye boolean not null default false,
  next_match_id uuid references public.matches(id) on delete set null,
  next_slot text check (next_slot in ('a','b')),
  court_id uuid references public.courts(id) on delete set null,
  status public.match_status not null default 'waiting',
  score_a int, score_b int, tb_a int, tb_b int,
  winner_entry uuid references public.entries(id) on delete set null,
  result_type text check (result_type in ('normal','walkover','retired')),
  called_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index on public.matches (division_id, stage);
create index on public.matches (tournament_id, status);
create index on public.matches (court_id);
create index on public.matches (next_match_id);

create table public.match_logs (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid references public.profiles(id),
  action text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);
create index on public.match_logs (match_id);

-- ── 공지·알림 ────────────────────────────────────────
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  division_id uuid references public.divisions(id) on delete cascade,
  title text not null,
  body text,
  pinned boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index on public.notices (tournament_id);

create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  url text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- ── 포인트 ───────────────────────────────────────────
create table public.points (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  division_id uuid not null references public.divisions(id) on delete cascade,
  division_name text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  entry_id uuid not null references public.entries(id) on delete cascade,
  placement text not null,
  points int not null,
  season int not null,
  created_at timestamptz not null default now(),
  unique (division_id, user_id)
);
create index on public.points (org_id, season, division_name);

-- ════════ 0002_functions.sql ════════
-- 0002: 함수와 RPC
-- 모든 쓰기 규칙은 여기서 검사합니다. 화면은 이 함수들만 부릅니다.

-- ── 권한 도우미 ──────────────────────────────────────
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_platform_admin from profiles where id = auth.uid()), false)
$$;

create or replace function public.is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
      or exists (select 1 from org_admins where org_id = p_org and user_id = auth.uid())
$$;

create or replace function public.is_tournament_admin(p_t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tournaments t where t.id = p_t and public.is_org_admin(t.org_id))
$$;

create or replace function public.is_staff(p_t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_tournament_admin(p_t)
      or exists (select 1 from staff where tournament_id = p_t and user_id = auth.uid())
$$;

create or replace function public.tournament_visible(p_t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tournaments where id = p_t and published) or public.is_staff(p_t)
$$;

-- ── 공통 도우미 ──────────────────────────────────────
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create trigger entries_touch before update on public.entries
  for each row execute function public.touch_updated_at();
create trigger matches_touch before update on public.matches
  for each row execute function public.touch_updated_at();

-- 대회를 만들면 운영진 초대 토큰도 만든다
create or replace function public.tournament_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into tournament_secrets (tournament_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger tournaments_secret after insert on public.tournaments
  for each row execute function public.tournament_after_insert();

-- 플랫폼 관리자 표시는 본인이 바꿀 수 없다 (SQL 편집기에서만)
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_platform_admin is distinct from old.is_platform_admin
     and auth.uid() is not null and not public.is_platform_admin() then
    raise exception '권한이 없어요';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();

create or replace function public.notify(p_user uuid, p_kind text, p_title text, p_body text, p_url text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, kind, title, body, url)
  select p_user, p_kind, p_title, p_body, p_url where p_user is not null
$$;

create or replace function public.notify_entry(p_entry uuid, p_kind text, p_title text, p_body text, p_url text)
returns void language plpgsql security definer set search_path = public as $$
declare e entries;
begin
  select * into e from entries where id = p_entry;
  perform public.notify(e.captain_id, p_kind, p_title, p_body, p_url);
  if e.partner_id is not null then
    perform public.notify(e.partner_id, p_kind, p_title, p_body, p_url);
  end if;
end $$;

create or replace function public.entry_label(p_entry uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(c.name, '') || coalesce(' · ' || p.name, '')
  from entries e join profiles c on c.id = e.captain_id
  left join profiles p on p.id = e.partner_id
  where e.id = p_entry
$$;

-- 점수가 규칙에 맞는지 (6게임, 5:5 타이브레이크면 6:5로 끝남 / 6:6 타이브레이크면 7:6)
create or replace function public.valid_score(p_to int, p_tb int, a int, b int) returns boolean
language sql immutable as $$
  select case
    when a is null or b is null or a < 0 or b < 0 or a = b then false
    when p_tb = p_to - 1 then greatest(a,b) = p_to and least(a,b) <= p_to - 1
    else (greatest(a,b) = p_to and least(a,b) <= p_to - 2)
      or (greatest(a,b) = p_to + 1 and least(a,b) in (p_to - 1, p_to))
  end
$$;

-- ── 신청 자격 ────────────────────────────────────────
create or replace function public.check_eligible(p_division uuid, p_user uuid, p_role text, p_exclude uuid default null)
returns void language plpgsql stable security definer set search_path = public as $$
declare d divisions; t tournaments; pr profiles; g text;
begin
  select * into d from divisions where id = p_division;
  select * into t from tournaments where id = d.tournament_id;
  select * into pr from profiles where id = p_user;
  if pr.id is null then raise exception '프로필을 먼저 만들어 주세요'; end if;
  if d.event = 'WD' and pr.gender <> 'F' then raise exception '% 님은 여자 복식에 나갈 수 없어요', pr.name; end if;
  if d.event = 'MD' and pr.gender <> 'M' then raise exception '% 님은 남자 복식에 나갈 수 없어요', pr.name; end if;
  if d.allowed_grades is not null and array_length(d.allowed_grades, 1) > 0 then
    select grade into g from profile_grades where user_id = p_user and org_id = t.org_id;
    if g is null or not (g = any(d.allowed_grades)) then
      raise exception '% 님 등급(%)으로는 이 부서에 나갈 수 없어요', pr.name, coalesce(g, '미입력');
    end if;
  end if;
  if exists (
    select 1 from entries e
    where e.division_id = p_division
      and e.id is distinct from p_exclude
      and e.status not in ('expired','cancelled','refunded')
      -- 받기 전인 초대는 막지 않는다 (여러 명이 같은 사람을 초대할 수 있음)
      and (e.captain_id = p_user or (e.partner_id = p_user and e.status <> 'partner_pending'))
  ) then
    raise exception '% 님은 이미 이 부서에 신청했어요', pr.name;
  end if;
end $$;

create or replace function public.division_open(d divisions) returns boolean
language sql stable as $$
  select now() between d.entry_opens_at and d.entry_closes_at
$$;

-- 입금자명: 신청자 이름 + 숫자 2자리 (단체 안에서 겹치지 않게)
create or replace function public.make_deposit_name(p_org uuid, p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare base text; cand text; i int := 0;
begin
  select regexp_replace(name, '\s', '', 'g') into base from profiles where id = p_user;
  loop
    i := i + 1;
    cand := base || lpad((floor(random() * case when i < 60 then 90 else 900 end) + 10)::int::text, 2, '0');
    exit when not exists (
      select 1 from entries
      where org_id = p_org and deposit_name = cand
        and status in ('payment_pending','confirmed','waitlisted','partner_pending','cancel_requested')
    );
    if i > 200 then raise exception '입금자명을 만들지 못했어요'; end if;
  end loop;
  return cand;
end $$;

-- 자리를 잡거나 대기 순번을 준다 (부서 행을 잠가서 동시에 들어와도 정원을 넘지 않게)
create or replace function public.allocate_seat(p_entry uuid) returns entries
language plpgsql security definer set search_path = public as $$
declare e entries; d divisions; o organizations; taken int; n int;
begin
  select * into e from entries where id = p_entry;
  select * into d from divisions where id = e.division_id for update;
  select * into o from organizations where id = e.org_id;
  select count(*) into taken from entries
    where division_id = d.id and status in ('payment_pending','confirmed') and id <> e.id;
  if taken < d.capacity then
    if e.amount = 0 then
      update entries set status = 'confirmed', confirmed_at = now(), deadline = null, waitlist_no = null
        where id = e.id returning * into e;
      perform public.notify_entry(e.id, 'confirmed', '참가 확정', d.name || ' 참가가 확정됐어요', '/me');
    else
      update entries set status = 'payment_pending',
        deadline = now() + make_interval(hours => o.deposit_hours),
        deposit_name = coalesce(deposit_name, public.make_deposit_name(e.org_id, e.captain_id)),
        waitlist_no = null
        where id = e.id returning * into e;
      perform public.notify_entry(e.id, 'payment', '입금해 주세요',
        coalesce(o.bank_name, '') || ' ' || coalesce(o.account_number, '') || ' · ' || e.amount || '원 · 입금자명 ' || e.deposit_name, '/');
    end if;
  else
    select coalesce(max(waitlist_no), 0) + 1 into n from entries where division_id = d.id and status = 'waitlisted';
    update entries set status = 'waitlisted', waitlist_no = n, deadline = null where id = e.id returning * into e;
    perform public.notify_entry(e.id, 'waitlisted', '대기 ' || n || '번', d.name || ' 정원이 차서 대기 순번을 받았어요', '/me');
  end if;
  return e;
end $$;

-- 빈자리가 생기면 대기 순번대로 입금 안내
create or replace function public.promote_waitlist(p_division uuid) returns int
language plpgsql security definer set search_path = public as $$
declare d divisions; nxt uuid; promoted int := 0; taken int;
begin
  select * into d from divisions where id = p_division for update;
  if d.play_date < (now() at time zone 'Asia/Seoul')::date then return 0; end if;
  loop
    select count(*) into taken from entries where division_id = d.id and status in ('payment_pending','confirmed');
    exit when taken >= d.capacity;
    select id into nxt from entries where division_id = d.id and status = 'waitlisted'
      order by waitlist_no limit 1;
    exit when nxt is null;
    perform public.allocate_seat(nxt);
    promoted := promoted + 1;
  end loop;
  return promoted;
end $$;

-- ── 신청 RPC ─────────────────────────────────────────
-- 파트너를 지정하면 파트너에게 초대가 가고, 비워 두면 초대 링크로 받는다
create or replace function public.apply_entry(p_division uuid, p_partner uuid default null)
returns entries language plpgsql security definer set search_path = public as $$
declare d divisions; t tournaments; e entries; me uuid := auth.uid();
begin
  if me is null then raise exception '로그인해 주세요'; end if;
  select * into d from divisions where id = p_division;
  if d.id is null then raise exception '부서를 찾을 수 없어요'; end if;
  select * into t from tournaments where id = d.tournament_id;
  if not t.published then raise exception '아직 공개되지 않은 대회예요'; end if;
  if not public.division_open(d) then raise exception '접수 기간이 아니에요'; end if;
  perform public.check_eligible(p_division, me, 'captain');
  if p_partner is not null then
    if p_partner = me then raise exception '본인은 파트너가 될 수 없어요'; end if;
    perform public.check_eligible(p_division, p_partner, 'partner');
  end if;
  if d.event = 'XD' and p_partner is not null and
     (select gender from profiles where id = me) = (select gender from profiles where id = p_partner) then
    raise exception '혼합 복식은 남녀 한 명씩이에요';
  end if;

  insert into entries (division_id, tournament_id, org_id, captain_id, partner_id, amount, status)
  values (d.id, d.tournament_id, t.org_id, me, p_partner, d.fee, 'partner_pending')
  returning * into e;
  insert into entry_invites (entry_id) values (e.id);

  if p_partner is not null then
    perform public.notify(p_partner, 'invite', '파트너 초대',
      (select name from profiles where id = me) || ' 님이 ' || t.name || ' ' || d.name || ' 파트너로 초대했어요',
      '/invite/' || e.id);
  end if;
  return e;
end $$;

-- 파트너가 초대를 받거나 거절한다 (지정 초대는 entry id, 링크 초대는 token)
create or replace function public.respond_invite(p_entry uuid default null, p_token text default null, p_accept boolean default true)
returns entries language plpgsql security definer set search_path = public as $$
declare e entries; d divisions; me uuid := auth.uid(); cap_gender text; my_gender text;
begin
  if me is null then raise exception '로그인해 주세요'; end if;
  if p_token is not null then
    select en.* into e from entries en join entry_invites i on i.entry_id = en.id where i.token = p_token for update of en;
  else
    select * into e from entries where id = p_entry for update;
  end if;
  if e.id is null then raise exception '초대를 찾을 수 없어요'; end if;
  if e.status <> 'partner_pending' then raise exception '이미 처리된 초대예요'; end if;
  if e.captain_id = me then raise exception '본인 초대는 받을 수 없어요'; end if;
  if e.partner_id is not null and e.partner_id <> me then raise exception '다른 분에게 간 초대예요'; end if;
  if e.partner_id is null and p_token is null then raise exception '초대 링크로 들어와 주세요'; end if;
  select * into d from divisions where id = e.division_id;

  if not p_accept then
    update entries set partner_id = null where id = e.id returning * into e;
    perform public.notify(e.captain_id, 'invite_declined', '파트너 초대 거절',
      (select name from profiles where id = me) || ' 님이 초대를 거절했어요. 다른 파트너를 찾아 주세요', '/me');
    return e;
  end if;

  if now() > d.entry_closes_at then raise exception '접수가 마감됐어요'; end if;
  perform public.check_eligible(e.division_id, me, 'partner', e.id);
  select gender into cap_gender from profiles where id = e.captain_id;
  select gender into my_gender from profiles where id = me;
  if d.event = 'XD' and cap_gender = my_gender then raise exception '혼합 복식은 남녀 한 명씩이에요'; end if;

  update entries set partner_id = me where id = e.id;
  e := public.allocate_seat(e.id);
  perform public.notify(e.captain_id, 'invite_accepted', '파트너 수락',
    (select name from profiles where id = me) || ' 님이 파트너 초대를 수락했어요', '/');
  return e;
end $$;

-- 파트너를 바꾸거나 새로 지정 (파트너 대기 중일 때만)
create or replace function public.change_partner(p_entry uuid, p_partner uuid)
returns entries language plpgsql security definer set search_path = public as $$
declare e entries; d divisions; t tournaments;
begin
  select * into e from entries where id = p_entry for update;
  if e.captain_id is distinct from auth.uid() then raise exception '신청한 분만 바꿀 수 있어요'; end if;
  if e.status <> 'partner_pending' then raise exception '파트너 대기 중일 때만 바꿀 수 있어요'; end if;
  if p_partner = e.captain_id then raise exception '본인은 파트너가 될 수 없어요'; end if;
  select * into d from divisions where id = e.division_id;
  select * into t from tournaments where id = d.tournament_id;
  perform public.check_eligible(e.division_id, p_partner, 'partner');
  if d.event = 'XD' and (select gender from profiles where id = e.captain_id) = (select gender from profiles where id = p_partner) then
    raise exception '혼합 복식은 남녀 한 명씩이에요';
  end if;
  update entries set partner_id = p_partner where id = e.id returning * into e;
  perform public.notify(p_partner, 'invite', '파트너 초대',
    (select name from profiles where id = e.captain_id) || ' 님이 ' || t.name || ' ' || d.name || ' 파트너로 초대했어요',
    '/invite/' || e.id);
  return e;
end $$;

-- 본인 취소. 입금 후라면 환불 계좌를 받는다
create or replace function public.cancel_entry(p_entry uuid, p_bank text default null, p_account text default null, p_holder text default null)
returns entries language plpgsql security definer set search_path = public as $$
declare e entries; d divisions; o organizations; me uuid := auth.uid(); last_day date;
begin
  select * into e from entries where id = p_entry for update;
  if e.id is null or (e.captain_id is distinct from me and e.partner_id is distinct from me) then
    raise exception '내 신청만 취소할 수 있어요';
  end if;
  select * into d from divisions where id = e.division_id;
  select * into o from organizations where id = e.org_id;

  if e.status in ('partner_pending','payment_pending','waitlisted') then
    update entries set status = 'cancelled', deadline = null, waitlist_no = null where id = e.id returning * into e;
  elsif e.status = 'confirmed' then
    last_day := d.play_date - o.cancel_days;
    if (now() at time zone 'Asia/Seoul')::date > last_day then
      raise exception '취소 기한(%)이 지났어요. 운영진에게 문의해 주세요', to_char(last_day, 'MM/DD');
    end if;
    if exists (select 1 from group_entries where entry_id = e.id) then
      raise exception '조 편성 뒤에는 운영진에게 문의해 주세요';
    end if;
    if coalesce(p_bank, '') = '' or coalesce(p_account, '') = '' or coalesce(p_holder, '') = '' then
      raise exception '환불 받을 계좌를 적어 주세요';
    end if;
    insert into refunds (entry_id, bank_name, account_number, account_holder, amount)
    values (e.id, p_bank, p_account, p_holder, greatest(e.amount - o.refund_fee, 0));
    update entries set status = 'cancel_requested' where id = e.id returning * into e;
  else
    raise exception '취소할 수 없는 상태예요';
  end if;

  if e.partner_id is not null then
    perform public.notify(case when me = e.captain_id then e.partner_id else e.captain_id end,
      'cancelled', '신청 취소', d.name || ' 신청이 취소됐어요', '/me');
  end if;
  perform public.promote_waitlist(d.id);
  return e;
end $$;

-- 입금 기한이 지난 신청 정리 (pg_cron으로 10분마다, 화면을 열 때도 부름)
create or replace function public.expire_entries() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    update entries set status = 'expired', deadline = deadline
    where status = 'payment_pending' and deadline < now()
    returning id, division_id
  loop
    n := n + 1;
    perform public.notify_entry(r.id, 'expired', '입금 기한 만료', '입금 기한이 지나 신청이 취소됐어요', '/me');
  end loop;
  if n > 0 then
    perform public.promote_waitlist(x.division_id)
    from (select distinct division_id from entries where status = 'waitlisted') x;
  end if;
  return n;
end $$;

-- ── 입금 대조 (단체 관리자) ──────────────────────────
create or replace function public.confirm_entry_paid(p_entry uuid, p_txn uuid, p_type text)
returns void language plpgsql security definer set search_path = public as $$
declare e entries;
begin
  update entries set status = 'confirmed', confirmed_at = now(), deadline = null, waitlist_no = null,
         paid_txn_id = coalesce(p_txn, paid_txn_id)
   where id = p_entry returning * into e;
  if p_txn is not null then
    update bank_transactions set entry_id = p_entry, suggested_entry_id = null, match_type = p_type where id = p_txn;
  end if;
  perform public.notify_entry(p_entry, 'confirmed', '참가 확정',
    (select d.name from divisions d where d.id = e.division_id) || ' 입금이 확인돼 참가가 확정됐어요', '/');
end $$;

create or replace function public.match_bank_transactions(p_org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare t record; cand uuid; cnt int; matched int := 0; norm text;
begin
  if auth.uid() is not null and not public.is_org_admin(p_org) then raise exception '권한이 없어요'; end if;
  for t in select * from bank_transactions where org_id = p_org and entry_id is null and not ignored order by occurred_at loop
    norm := regexp_replace(t.depositor, '\s', '', 'g');
    -- 1) 입금자명과 금액이 정확히 맞으면 바로 확정
    select count(*), min(id::text)::uuid into cnt, cand from entries
      where org_id = p_org and deposit_name = norm and amount = t.amount and status = 'payment_pending';
    if cnt = 1 then
      perform public.confirm_entry_paid(cand, t.id, 'auto');
      matched := matched + 1;
      continue;
    end if;
    -- 2) 기한이 지난 뒤 들어온 입금 → 후보로만
    select count(*), min(id::text)::uuid into cnt, cand from entries
      where org_id = p_org and deposit_name = norm and amount = t.amount and status in ('expired','waitlisted');
    if cnt = 1 then
      update bank_transactions set suggested_entry_id = cand where id = t.id;
      continue;
    end if;
    -- 3) 이름만 맞으면 후보로만 (숫자를 빼먹고 보낸 경우)
    select count(*), min(e.id::text)::uuid into cnt, cand from entries e
      join profiles c on c.id = e.captain_id left join profiles p on p.id = e.partner_id
      where e.org_id = p_org and e.amount = t.amount and e.status = 'payment_pending'
        and (norm like regexp_replace(c.name, '\s', '', 'g') || '%' or norm like regexp_replace(coalesce(p.name, '#'), '\s', '', 'g') || '%');
    update bank_transactions set suggested_entry_id = case when cnt = 1 then cand end where id = t.id;
  end loop;
  return matched;
end $$;

-- 엑셀에서 읽은 입금 내역 올리기: [{occurred_at, depositor, amount}]
create or replace function public.import_bank_transactions(p_org uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ins int; total int; valid int; m int;
begin
  if not public.is_org_admin(p_org) then raise exception '권한이 없어요'; end if;
  total := jsonb_array_length(p_rows);
  select count(*) into valid from jsonb_array_elements(p_rows) x
   where (x->>'amount')::int > 0 and coalesce(trim(x->>'depositor'), '') <> '';
  with r as (
    insert into bank_transactions (org_id, occurred_at, depositor, amount, uploaded_by)
    select p_org, (x->>'occurred_at')::timestamptz, trim(x->>'depositor'), (x->>'amount')::int, auth.uid()
    from jsonb_array_elements(p_rows) x
    where (x->>'amount')::int > 0 and coalesce(trim(x->>'depositor'), '') <> ''
    on conflict do nothing
    returning 1
  ) select count(*) into ins from r;
  m := public.match_bank_transactions(p_org);
  return jsonb_build_object('rows', total, 'inserted', ins, 'duplicates', valid - ins, 'skipped', total - valid, 'matched', m);
end $$;

-- 관리자가 직접 확정 (입금 내역을 골라 연결하거나, 내역 없이)
create or replace function public.admin_confirm_entry(p_entry uuid, p_txn uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare e entries;
begin
  select * into e from entries where id = p_entry for update;
  if not public.is_org_admin(e.org_id) then raise exception '권한이 없어요'; end if;
  if e.status not in ('payment_pending','expired','waitlisted') then raise exception '확정할 수 없는 상태예요'; end if;
  if p_txn is not null and exists (select 1 from bank_transactions where id = p_txn and entry_id is not null) then
    raise exception '이미 다른 신청에 연결된 입금이에요';
  end if;
  perform public.confirm_entry_paid(p_entry, p_txn, 'manual');
end $$;

create or replace function public.admin_ignore_transaction(p_txn uuid, p_ignore boolean)
returns void language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select org_id into o from bank_transactions where id = p_txn;
  if not public.is_org_admin(o) then raise exception '권한이 없어요'; end if;
  update bank_transactions set ignored = p_ignore where id = p_txn;
end $$;

-- 관리자 취소 (입금 전 신청 정리)
create or replace function public.admin_cancel_entry(p_entry uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e entries;
begin
  select * into e from entries where id = p_entry for update;
  if not public.is_org_admin(e.org_id) then raise exception '권한이 없어요'; end if;
  if e.status in ('confirmed','cancel_requested','refunded') then
    raise exception '입금된 신청은 환불 절차로 처리해 주세요';
  end if;
  update entries set status = 'cancelled', deadline = null, waitlist_no = null where id = e.id;
  perform public.notify_entry(e.id, 'cancelled', '신청 취소', '운영진이 신청을 취소했어요', '/me');
  perform public.promote_waitlist(e.division_id);
end $$;

create or replace function public.admin_mark_refunded(p_entry uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e entries;
begin
  select * into e from entries where id = p_entry for update;
  if not public.is_org_admin(e.org_id) then raise exception '권한이 없어요'; end if;
  if e.status <> 'cancel_requested' then raise exception '환불 요청 상태가 아니에요'; end if;
  update refunds set done_at = now(), done_by = auth.uid() where entry_id = e.id;
  update entries set status = 'refunded' where id = e.id;
  perform public.notify_entry(e.id, 'refunded', '환불 완료',
    (select amount from refunds where entry_id = e.id) || '원을 보냈어요', '/me');
end $$;

-- ── 조 편성 ──────────────────────────────────────────
-- p_groups: [[entry_id, ...], ...]  화면에서 만든 편성을 그대로 저장하고 조별 경기를 만든다
create or replace function public.save_groups(p_division uuid, p_groups jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare d divisions; gi int; grp jsonb; gid uuid; ids uuid[]; n int; r int; i int; a int; b int;
        arr int[]; total int; given int; mno int := 0; made int := 0;
begin
  select * into d from divisions where id = p_division for update;
  if not public.is_tournament_admin(d.tournament_id) then raise exception '권한이 없어요'; end if;
  if exists (select 1 from matches where division_id = d.id and stage = 'group' and status <> 'waiting') then
    raise exception '이미 시작된 예선 경기가 있어 다시 편성할 수 없어요';
  end if;
  if exists (select 1 from matches where division_id = d.id and stage = 'bracket') then
    raise exception '본선 대진을 먼저 지워 주세요';
  end if;

  select count(*) into total from entries where division_id = d.id and status = 'confirmed';
  select count(distinct v) into given from jsonb_array_elements(p_groups) g, jsonb_array_elements_text(g) v;
  if given <> (select count(*) from jsonb_array_elements(p_groups) g, jsonb_array_elements_text(g) v) then
    raise exception '한 팀이 두 조에 들어가 있어요';
  end if;
  if given <> total then raise exception '확정 팀 %팀 중 %팀만 편성됐어요', total, given; end if;
  if exists (
    select 1 from jsonb_array_elements(p_groups) g, jsonb_array_elements_text(g) v
    where not exists (select 1 from entries e where e.id = v::uuid and e.division_id = d.id and e.status = 'confirmed')
  ) then raise exception '확정되지 않은 팀이 들어 있어요'; end if;

  delete from groups where division_id = d.id;   -- 조별 경기도 같이 지워짐

  -- 조를 만들고
  gi := 0;
  for grp in select * from jsonb_array_elements(p_groups) loop
    if jsonb_array_length(grp) < 2 then raise exception '%조에 팀이 2팀 미만이에요', gi + 1; end if;
    gi := gi + 1;
    insert into groups (division_id, no) values (d.id, gi) returning id into gid;
    insert into group_entries (group_id, entry_id, seed)
      select gid, v::uuid, ord - 1 from jsonb_array_elements_text(grp) with ordinality as x(v, ord);
  end loop;

  -- 조마다 리그 경기 (서클 방식). 라운드별로 조를 번갈아 번호를 매겨서 쉬는 시간이 생기게
  for r in 1..(select max(jsonb_array_length(g)) from jsonb_array_elements(p_groups) g) loop
    for gid, ids in
      select g.id, array_agg(ge.entry_id order by ge.seed)
      from groups g join group_entries ge on ge.group_id = g.id
      where g.division_id = d.id group by g.id, g.no order by g.no
    loop
      n := array_length(ids, 1);
      -- 서클 방식: 홀수면 빈자리(0) 추가
      arr := array(select generate_series(1, n));
      if n % 2 = 1 then arr := arr || 0; end if;
      continue when r > array_length(arr, 1) - 1;
      -- r번째 라운드 배치를 만든다: 첫 자리 고정, 나머지를 r-1번 회전
      for i in 1..(r - 1) loop
        arr := arr[1:1] || arr[array_length(arr,1):array_length(arr,1)] || arr[2:array_length(arr,1)-1];
      end loop;
      for i in 1..(array_length(arr, 1) / 2) loop
        a := arr[i]; b := arr[array_length(arr, 1) + 1 - i];
        if a <> 0 and b <> 0 then
          mno := mno + 1;
          insert into matches (division_id, tournament_id, stage, group_id, round, match_no, entry_a, entry_b)
          values (d.id, d.tournament_id, 'group', gid, r, mno, ids[least(a,b)], ids[greatest(a,b)]);
          made := made + 1;
        end if;
      end loop;
    end loop;
  end loop;
  return made;
end $$;

create or replace function public.publish_groups(p_division uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare d divisions; r record;
begin
  select * into d from divisions where id = p_division;
  if not public.is_tournament_admin(d.tournament_id) then raise exception '권한이 없어요'; end if;
  if p_on and not exists (select 1 from groups where division_id = d.id) then raise exception '조 편성을 먼저 저장해 주세요'; end if;
  update divisions set groups_published = p_on where id = d.id;
  if p_on and not d.groups_published then
    for r in select id from entries where division_id = d.id and status = 'confirmed' loop
      perform public.notify_entry(r.id, 'groups', '조 편성 공개', d.name || ' 조 편성이 나왔어요', '/d/' || d.id || '?tab=draw');
    end loop;
  end if;
end $$;

-- ── 본선 대진 ────────────────────────────────────────
-- 우승자를 다음 경기로 올리고, 상대가 없으면(부전승) 계속 올린다
create or replace function public.advance_winner(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; nx matches; feeders int; done int; other uuid;
begin
  select * into m from matches where id = p_match;
  if m.next_match_id is null then return; end if;
  if m.next_slot = 'a' then
    update matches set entry_a = m.winner_entry where id = m.next_match_id returning * into nx;
  else
    update matches set entry_b = m.winner_entry where id = m.next_match_id returning * into nx;
  end if;
  select count(*), count(*) filter (where status = 'finished') into feeders, done
    from matches where next_match_id = nx.id;
  if feeders = done and nx.status = 'waiting' and (nx.entry_a is null or nx.entry_b is null) then
    other := coalesce(nx.entry_a, nx.entry_b);
    update matches set is_bye = true, status = 'finished', winner_entry = other,
           result_type = 'walkover', finished_at = now()
     where id = nx.id;
    perform public.advance_winner(nx.id);
  end if;
end $$;

-- p_slots: 첫 라운드 자리 순서대로 entry_id 또는 null(부전승). 길이는 2의 거듭제곱
create or replace function public.save_bracket(p_division uuid, p_slots jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare d divisions; size int; rounds int; r int; s int; cnt int; prev uuid[]; cur uuid[]; mid uuid;
        ea uuid; eb uuid; base int; made int := 0; mno int; m record;
begin
  select * into d from divisions where id = p_division for update;
  if not public.is_tournament_admin(d.tournament_id) then raise exception '권한이 없어요'; end if;
  size := jsonb_array_length(p_slots);
  if size < 2 or (size & (size - 1)) <> 0 then raise exception '자리 수는 2, 4, 8, 16 … 이어야 해요'; end if;
  if exists (select 1 from matches where division_id = d.id and stage = 'bracket' and not is_bye and status <> 'waiting') then
    raise exception '이미 시작된 본선 경기가 있어요';
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(p_slots) v
    where v is not null and not exists (select 1 from entries e where e.id = v::uuid and e.division_id = d.id and e.status = 'confirmed')
  ) then raise exception '이 부서의 확정 팀만 넣을 수 있어요'; end if;
  if (select count(v) - count(distinct v) from jsonb_array_elements_text(p_slots) v) > 0 then
    raise exception '같은 팀이 두 자리에 있어요';
  end if;

  delete from matches where division_id = d.id and stage = 'bracket';
  rounds := 0; cnt := size; while cnt > 1 loop rounds := rounds + 1; cnt := cnt / 2; end loop;
  select coalesce(max(match_no), 0) into base from matches where division_id = d.id;

  prev := null;
  for r in reverse rounds..1 loop
    cur := '{}';
    cnt := size / (2 ^ r)::int;
    for s in 0..cnt - 1 loop
      ea := null; eb := null;
      if r = 1 then
        ea := nullif(p_slots->>(2*s), '')::uuid;
        eb := nullif(p_slots->>(2*s + 1), '')::uuid;
      end if;
      insert into matches (division_id, tournament_id, stage, round, slot, entry_a, entry_b, next_match_id, next_slot)
      values (d.id, d.tournament_id, 'bracket', r, s, ea, eb,
              case when prev is null then null else prev[s / 2 + 1] end,
              case when prev is null then null when s % 2 = 0 then 'a' else 'b' end)
      returning id into mid;
      cur := cur || mid;
      made := made + 1;
    end loop;
    prev := cur;
  end loop;

  -- 경기 번호: 라운드, 자리 순
  mno := base;
  for m in select id from matches where division_id = d.id and stage = 'bracket' order by round, slot loop
    mno := mno + 1;
    update matches set match_no = mno where id = m.id;
  end loop;

  -- 첫 라운드 부전승 처리
  for m in select * from matches where division_id = d.id and stage = 'bracket' and round = 1 and (entry_a is null or entry_b is null) loop
    update matches set is_bye = true, status = 'finished', winner_entry = coalesce(m.entry_a, m.entry_b),
           result_type = 'walkover', finished_at = now() where id = m.id;
  end loop;
  for m in select id from matches where division_id = d.id and stage = 'bracket' and round = 1 and is_bye order by slot loop
    perform public.advance_winner(m.id);
  end loop;
  return made;
end $$;

create or replace function public.publish_bracket(p_division uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare d divisions; r record;
begin
  select * into d from divisions where id = p_division;
  if not public.is_tournament_admin(d.tournament_id) then raise exception '권한이 없어요'; end if;
  if p_on and not exists (select 1 from matches where division_id = d.id and stage = 'bracket') then
    raise exception '본선 대진을 먼저 저장해 주세요';
  end if;
  update divisions set bracket_published = p_on where id = d.id;
  if p_on and not d.bracket_published then
    for r in select distinct unnest(array[entry_a, entry_b]) as eid from matches
             where division_id = d.id and stage = 'bracket' and round = 1 loop
      if r.eid is not null then
        perform public.notify_entry(r.eid, 'bracket', '본선 대진 공개', d.name || ' 본선 대진이 나왔어요', '/d/' || d.id || '?tab=draw');
      end if;
    end loop;
  end if;
end $$;

-- ── 현장 운영 ────────────────────────────────────────
create or replace function public.match_players(m matches) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x) filter (where x is not null), '{}')
  from entries e, unnest(array[e.captain_id, e.partner_id]) x
  where e.id in (m.entry_a, m.entry_b)
$$;

-- 이 경기의 선수가 지금 다른 코트에서 뛰거나 호출된 상태인지
create or replace function public.players_busy(p_match uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from matches o, matches m
    where m.id = p_match and o.id <> m.id and o.tournament_id = m.tournament_id
      and o.status in ('called','playing')
      and public.match_players(o) && public.match_players(m)
  )
$$;

-- 코트가 비면 그 경기장의 다음 경기를 넣는다
create or replace function public.auto_assign_court(p_court uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; t uuid; nxt uuid;
begin
  select c.venue_id, vn.tournament_id into v, t from courts c join venues vn on vn.id = c.venue_id where c.id = p_court;
  if not (select auto_assign from tournaments where id = t) then return null; end if;
  if exists (select 1 from matches where court_id = p_court and status <> 'finished') then return null; end if;
  select m.id into nxt from matches m join divisions d on d.id = m.division_id
   where m.tournament_id = t and m.status = 'waiting' and m.court_id is null
     and m.entry_a is not null and m.entry_b is not null
     and ((m.stage = 'group' and d.groups_published and coalesce(d.group_venue_id, v) = v)
       or (m.stage = 'bracket' and d.bracket_published and coalesce(d.bracket_venue_id, v) = v))
     and not public.players_busy(m.id)
   order by d.play_date, d.sort, m.stage desc, m.match_no
   limit 1;
  if nxt is not null then
    update matches set court_id = p_court where id = nxt;
    insert into match_logs (match_id, user_id, action, payload) values (nxt, auth.uid(), 'auto_assign', jsonb_build_object('court', p_court));
  end if;
  return nxt;
end $$;

create or replace function public.staff_match(p_match uuid) returns matches
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception '경기를 찾을 수 없어요'; end if;
  if not public.is_staff(m.tournament_id) then raise exception '운영진만 할 수 있어요'; end if;
  return m;
end $$;

create or replace function public.assign_court(p_match uuid, p_court uuid) returns matches
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  m := public.staff_match(p_match);
  if m.status = 'finished' then raise exception '끝난 경기예요'; end if;
  if m.status = 'playing' then raise exception '진행 중인 경기는 코트를 바꿀 수 없어요'; end if;
  if p_court is not null then
    if not exists (select 1 from courts c join venues v on v.id = c.venue_id where c.id = p_court and v.tournament_id = m.tournament_id) then
      raise exception '이 대회의 코트가 아니에요';
    end if;
    if exists (select 1 from matches where court_id = p_court and status <> 'finished' and id <> m.id) then
      raise exception '이 코트에 이미 배정된 경기가 있어요';
    end if;
  end if;
  update matches set court_id = p_court, updated_by = auth.uid(),
         status = case when p_court is null then 'waiting' else status end,
         called_at = case when p_court is null then null else called_at end
   where id = m.id returning * into m;
  insert into match_logs (match_id, user_id, action, payload) values (m.id, auth.uid(), 'assign', jsonb_build_object('court', p_court));
  perform public.notify_soon(m.tournament_id);   -- 0006
  return m;
end $$;

create or replace function public.call_match(p_match uuid) returns matches
language plpgsql security definer set search_path = public as $$
declare m matches; cl text; p uuid;
begin
  m := public.staff_match(p_match);
  if m.court_id is null then raise exception '코트를 먼저 배정해 주세요'; end if;
  if m.entry_a is null or m.entry_b is null then raise exception '아직 상대가 정해지지 않았어요'; end if;
  if m.status not in ('waiting','called') then raise exception '이미 시작했거나 끝난 경기예요'; end if;
  update matches set status = 'called', called_at = now(), updated_by = auth.uid() where id = m.id returning * into m;
  select v.name || ' ' || c.label into cl from courts c join venues v on v.id = c.venue_id where c.id = m.court_id;
  foreach p in array public.match_players(m) loop
    perform public.notify(p, 'call', cl || '로 와 주세요', '5분 안에 코트로 와 주세요', '/');
  end loop;
  insert into match_logs (match_id, user_id, action) values (m.id, auth.uid(), 'call');
  return m;
end $$;

create or replace function public.start_match(p_match uuid) returns matches
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  m := public.staff_match(p_match);
  if m.court_id is null then raise exception '코트를 먼저 배정해 주세요'; end if;
  if m.entry_a is null or m.entry_b is null then raise exception '아직 상대가 정해지지 않았어요'; end if;
  if m.status not in ('waiting','called') then raise exception '이미 시작했거나 끝난 경기예요'; end if;
  update matches set status = 'playing', started_at = now(), called_at = coalesce(called_at, now()), updated_by = auth.uid()
   where id = m.id returning * into m;
  insert into match_logs (match_id, user_id, action) values (m.id, auth.uid(), 'start');
  return m;
end $$;

-- 결과 입력. 정상 경기는 점수로 승자를 정하고, 기권·중단은 승자를 고른다
create or replace function public.apply_result(m matches, a int, b int, tba int, tbb int, p_type text, p_winner text)
returns matches language plpgsql security definer set search_path = public as $$
declare d divisions; w uuid;
begin
  select * into d from divisions where id = m.division_id;
  p_type := coalesce(p_type, 'normal');
  if p_type = 'normal' then
    if not public.valid_score(d.games_to, d.tiebreak_at, a, b) then
      raise exception '점수를 확인해 주세요 (%:%)', a, b;
    end if;
    w := case when a > b then m.entry_a else m.entry_b end;
  else
    if p_winner not in ('a','b') then raise exception '이긴 팀을 골라 주세요'; end if;
    w := case when p_winner = 'a' then m.entry_a else m.entry_b end;
  end if;
  update matches set status = 'finished', score_a = a, score_b = b, tb_a = tba, tb_b = tbb,
         result_type = p_type, winner_entry = w, finished_at = now(),
         started_at = coalesce(started_at, now()), called_at = coalesce(called_at, now()), updated_by = auth.uid()
   where id = m.id returning * into m;
  return m;
end $$;

create or replace function public.record_result(p_match uuid, p_a int, p_b int, p_tb_a int default null, p_tb_b int default null,
                                                p_type text default 'normal', p_winner text default null)
returns matches language plpgsql security definer set search_path = public as $$
declare m matches; court uuid; lbl text; p uuid;
begin
  m := public.staff_match(p_match);
  if m.status = 'finished' then raise exception '이미 끝난 경기예요. 정정을 써 주세요'; end if;
  if m.entry_a is null or m.entry_b is null then raise exception '아직 상대가 정해지지 않았어요'; end if;
  court := m.court_id;
  m := public.apply_result(m, p_a, p_b, p_tb_a, p_tb_b, p_type, p_winner);
  insert into match_logs (match_id, user_id, action, payload)
  values (m.id, auth.uid(), 'result', jsonb_build_object('a', p_a, 'b', p_b, 'tb_a', p_tb_a, 'tb_b', p_tb_b, 'type', p_type, 'winner', p_winner));
  lbl := coalesce(p_a::text, '-') || ':' || coalesce(p_b::text, '-');
  foreach p in array public.match_players(m) loop
    perform public.notify(p, 'result', '경기 결과 ' || lbl,
      public.entry_label(m.entry_a) || ' vs ' || public.entry_label(m.entry_b), '/d/' || m.division_id || '?tab=draw');
  end loop;
  if m.stage = 'bracket' then perform public.advance_winner(m.id); end if;
  if court is not null then perform public.auto_assign_court(court); end if;
  perform public.notify_soon(m.tournament_id);   -- 0006
  return m;
end $$;

-- 결과 정정. 본선이면 다음 경기가 아직 시작 전이어야 한다
create or replace function public.correct_result(p_match uuid, p_a int, p_b int, p_tb_a int default null, p_tb_b int default null,
                                                 p_type text default 'normal', p_winner text default null)
returns matches language plpgsql security definer set search_path = public as $$
declare m matches; nx matches; old jsonb;
begin
  m := public.staff_match(p_match);
  if m.status <> 'finished' or m.is_bye then raise exception '끝난 경기만 정정할 수 있어요'; end if;
  old := jsonb_build_object('a', m.score_a, 'b', m.score_b, 'winner', m.winner_entry);
  if m.next_match_id is not null then
    select * into nx from matches where id = m.next_match_id for update;
    if nx.status <> 'waiting' then raise exception '다음 경기가 이미 시작돼 정정할 수 없어요'; end if;
    if m.next_slot = 'a' then update matches set entry_a = null where id = nx.id;
    else update matches set entry_b = null where id = nx.id; end if;
  end if;
  m := public.apply_result(m, p_a, p_b, p_tb_a, p_tb_b, p_type, p_winner);
  insert into match_logs (match_id, user_id, action, payload)
  values (m.id, auth.uid(), 'correct', jsonb_build_object('old', old, 'a', p_a, 'b', p_b, 'type', p_type));
  if m.stage = 'bracket' then perform public.advance_winner(m.id); end if;
  return m;
end $$;

-- 호출·시작을 되돌린다 (코트는 그대로)
create or replace function public.reset_match(p_match uuid) returns matches
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  m := public.staff_match(p_match);
  if m.status = 'finished' then raise exception '끝난 경기는 정정을 써 주세요'; end if;
  update matches set status = 'waiting', called_at = null, started_at = null, updated_by = auth.uid()
   where id = m.id returning * into m;
  insert into match_logs (match_id, user_id, action) values (m.id, auth.uid(), 'reset');
  return m;
end $$;

-- 운영진 초대 링크로 합류
create or replace function public.join_staff(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception '로그인해 주세요'; end if;
  select tournament_id into t from tournament_secrets where staff_token = p_token;
  if t is null then raise exception '초대 링크가 맞지 않아요'; end if;
  insert into staff (tournament_id, user_id) values (t, auth.uid()) on conflict do nothing;
  return t;
end $$;

create or replace function public.staff_token(p_tournament uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_tournament_admin(p_tournament) then raise exception '권한이 없어요'; end if;
  return (select staff_token from tournament_secrets where tournament_id = p_tournament);
end $$;

-- 공지: 앱 공지 + 참가자 알림
create or replace function public.send_notice(p_tournament uuid, p_division uuid, p_title text, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid; u uuid;
begin
  if not public.is_staff(p_tournament) then raise exception '운영진만 할 수 있어요'; end if;
  insert into notices (tournament_id, division_id, title, body, created_by)
  values (p_tournament, p_division, p_title, p_body, auth.uid()) returning id into nid;
  for u in
    select distinct x from entries e, unnest(array[e.captain_id, e.partner_id]) x
    where e.tournament_id = p_tournament and (p_division is null or e.division_id = p_division)
      and e.status in ('confirmed','payment_pending') and x is not null
  loop
    perform public.notify(u, 'notice', p_title, p_body, '/t/' || p_tournament);
  end loop;
  return nid;
end $$;

-- ── 마감: 포인트 ─────────────────────────────────────
create or replace function public.finalize_division(p_division uuid) returns int
language plpgsql security definer set search_path = public as $$
declare d divisions; t tournaments; rounds int; m record; lbl text; loser uuid; pts int; n int := 0; season int; uid uuid;
begin
  select * into d from divisions where id = p_division for update;
  select * into t from tournaments where id = d.tournament_id;
  if not public.is_tournament_admin(t.id) then raise exception '권한이 없어요'; end if;
  select max(round) into rounds from matches where division_id = d.id and stage = 'bracket';
  if rounds is null then raise exception '본선 대진이 없어요'; end if;
  if exists (select 1 from matches where division_id = d.id and stage = 'bracket' and status <> 'finished') then
    raise exception '끝나지 않은 본선 경기가 있어요';
  end if;
  season := extract(year from d.play_date);
  delete from points where division_id = d.id;

  for m in select * from matches where division_id = d.id and stage = 'bracket' and not is_bye loop
    loser := case when m.winner_entry = m.entry_a then m.entry_b else m.entry_a end;
    lbl := case when m.round = rounds then '준우승' else (2 ^ (rounds - m.round + 1))::int || '강' end;
    pts := coalesce((t.points->>lbl)::int, 0);
    if loser is not null then
      for uid in select unnest(array[captain_id, partner_id]) from entries where id = loser loop
        if uid is not null then
          insert into points (org_id, division_id, division_name, user_id, entry_id, placement, points, season)
          values (t.org_id, d.id, d.name, uid, loser, lbl, pts, season);
          n := n + 1;
        end if;
      end loop;
    end if;
    if m.round = rounds then
      for uid in select unnest(array[captain_id, partner_id]) from entries where id = m.winner_entry loop
        if uid is not null then
          insert into points (org_id, division_id, division_name, user_id, entry_id, placement, points, season)
          values (t.org_id, d.id, d.name, uid, m.winner_entry, '우승', coalesce((t.points->>'우승')::int, 0), season);
          n := n + 1;
        end if;
      end loop;
    end if;
  end loop;
  update divisions set finalized = true where id = d.id;
  return n;
end $$;

-- 랭킹: 단체·시즌·부서별 합계
create or replace function public.ranking(p_org uuid, p_season int, p_division_name text default null)
returns table (user_id uuid, name text, club text, total int, events int, rank bigint)
language sql stable security definer set search_path = public as $$
  select p.user_id, pr.name, pr.club, sum(p.points)::int, count(*)::int,
         rank() over (order by sum(p.points) desc)
  from points p join profiles pr on pr.id = p.user_id
  where p.org_id = p_org and p.season = p_season
    and (p_division_name is null or p.division_name = p_division_name)
  group by p.user_id, pr.name, pr.club
  order by 4 desc, 2
$$;

-- 파트너 찾기: 이름으로 검색하면 클럽·성별·등급을 같이 보여 준다
create or replace function public.search_players(p_q text, p_org uuid default null)
returns table (id uuid, name text, gender text, club text, grade text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.gender, p.club, g.grade
  from profiles p left join profile_grades g on g.user_id = p.id and g.org_id = p_org
  where auth.uid() is not null and p.id <> auth.uid()
    and char_length(trim(p_q)) >= 2 and p.name like '%' || trim(p_q) || '%'
  order by p.name = trim(p_q) desc, p.name
  limit 30
$$;

-- 초대 링크 정보 (로그인 전에도 누가 초대했는지 보여 줌)
create or replace function public.invite_info(p_token text)
returns table (entry_id uuid, division_id uuid, division_name text, tournament_name text, captain_name text, status entry_status, has_partner boolean)
language sql stable security definer set search_path = public as $$
  select e.id, d.id, d.name, t.name, c.name, e.status, e.partner_id is not null
  from entry_invites i join entries e on e.id = i.entry_id
  join divisions d on d.id = e.division_id join tournaments t on t.id = d.tournament_id
  join profiles c on c.id = e.captain_id
  where i.token = p_token
$$;

-- ════════ 0003_rls.sql ════════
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

-- ════════ 0004_seed.sql ════════
-- 0004: 기본 단체
-- 입금 계좌는 관리자 화면 → 단체 설정에서 넣습니다.
insert into public.organizations (code, name, grades, sort) values
  ('KATA', '한국아마추어테니스협회', array['신인','개나리','국화','오픈','베테랑','챌린저','마스터스'], 1),
  ('KATO', '한국테니스발전협의회', array['신인','개나리','국화','오픈','베테랑'], 2),
  ('KTA', '대한테니스협회', array['신인','개나리','국화','오픈','베테랑'], 3)
on conflict (code) do nothing;

-- ════════ 0005_storage_cron.sql ════════
-- 0005: 포스터 저장소 + 예약 작업
-- Supabase에서만 동작하는 부분이라, 없으면 건너뜁니다.

-- 포스터 이미지 (공개 읽기, 단체 관리자만 올리기)
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('posters', 'posters', true) on conflict (id) do nothing;
    execute $p$create policy "posters read" on storage.objects for select using (bucket_id = 'posters')$p$;
    execute $p$create policy "posters write" on storage.objects for insert to authenticated
      with check (bucket_id = 'posters' and exists (select 1 from public.tournaments t
        where t.id::text = (storage.foldername(name))[1] and public.is_org_admin(t.org_id)))$p$;
    execute $p$create policy "posters update" on storage.objects for update to authenticated
      using (bucket_id = 'posters' and exists (select 1 from public.tournaments t
        where t.id::text = (storage.foldername(name))[1] and public.is_org_admin(t.org_id)))$p$;
  end if;
end $$;

-- 입금 기한 정리: 10분마다 (pg_cron 확장이 켜져 있을 때)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('courtside-expire', '*/10 * * * *', 'select public.expire_entries()');
  end if;
end $$;

-- ════════ 0006_home_banners_reminders.sql ════════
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

-- ════════ 0007_org_active.sql ════════
-- 0007: 단체 켜고 끄기. 꺼진 단체는 첫 화면에 '준비 중'으로만 보이고 들어갈 수 없다
alter table public.organizations add column if not exists active boolean not null default true;
update public.organizations set active = false where code in ('KATO', 'KTA');
