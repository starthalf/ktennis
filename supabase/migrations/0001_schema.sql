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
