# 코트사이드 (가칭)

테니스 대회 **신청 · 입금 확인 · 조 편성 · 본선 대진 · 현장 운영(점수·코트 호출)** 앱입니다.
KATA부터 시작해 KATO, KTA까지 같은 앱에서 운영할 수 있게 단체(organizations) 단위로 만들었습니다.

- 프론트: React 18 + Vite + TypeScript (PWA, 홈 화면 설치·푸시 알림)
- 백엔드: Supabase (Postgres · Auth · Realtime · Storage · Edge Functions)
- 배포: Vercel

## 화면

| 누가 | 주소 | 하는 일 |
|---|---|---|
| 참가자 | `/` 첫 화면 | 배너(공지·광고), KATA·KATO·KTA 단체 카드, 오늘 진행 중인 대회. 하단 탭 없음 |
| | `/o/:단체코드` 단체 홈 | 공지 한 줄 → 참가 중인 대회(LIVE 코트 호출·다음 경기, 초대·입금 할 일) → 바로가기 → 접수 중 → 랭킹 상위 |
| | `/o/:단체코드/notices` | 단체 공지 + 그 단체 대회 공지 |
| | `/o/:단체코드/tournaments`, `/ranking`, `/me` | 그 단체의 대회 일정 · 랭킹 · 내 신청. 단체에 들어가면 하단 탭(단체홈·대회·랭킹·MY)도 그 단체 것만 보여요 |
| | (앱 열 때 팝업) | 코트 호출 · 파트너 초대 · 입금 대기를 차례로. 한 번 본 건 다시 안 뜸 |
| | `/t/:id`, `/d/:id` | 대회 → 부서(정보 · 참가팀 · 대진 · 코트). 들어오면 그 대회의 단체 탭으로 바뀜 |
| | `/apply/:부서id` | 파트너 이름 검색 또는 초대 링크로 신청 |
| | `/join/:token`, `/invite/:id` | 파트너 초대 수락 |
| | `/me` | 모든 단체의 내 신청·알림 (첫 화면 알림 버튼), 푸시 켜기 |
| 현장 운영진 (폰) | `/ops/:대회id` | 코트 카드 → 경기 넣기 · 호출 · 시작 · 점수(큰 버튼) · 기권 · 정정. 신호가 약하면 저장했다가 자동 전송 |
| 본부 (태블릿) | `/hq/:대회id` | 전체 코트판, 다음 경기 대기열(선수 겹침 표시), 눌러서 배정, 지연 알림, 공지 보내기 |
| 단체 관리자 | `/admin` | 배너·공지(플랫폼 관리자는 첫 화면 배너도), 입금 계좌·취소 규정, 대회 만들기·복사, 경기장·코트, 부서, 운영진 초대 링크 |
| | `/admin/d/:부서id` | 접수 · 입금(은행 엑셀 올리기→자동 대조) · 조 편성(자동+수정) · 본선(자동 시드+수정) · 마감(포인트) |

## 규칙 (서버 함수에서 검사)

- **신청**: 부서 성별(여복·남복·혼복)과 등급을 확인. 한 사람은 한 부서에 한 팀만. 수락 전 초대는 여러 명이 같은 사람을 초대할 수 있음.
- **자리**: 파트너가 수락하는 순간 정원 안이면 '입금 대기'(자리를 잡아 둠), 넘으면 '대기 n번'. 동시에 몰려도 부서 행을 잠가서 정원을 넘지 않음.
- **입금**: 단체 통장으로 직접. 입금자명 = 이름+숫자 2자리(예: 홍길동27). 마감(기본 12시간)이 지나면 자동 취소되고 대기 1번에게 입금 안내.
- **대조**: 은행 거래내역 엑셀을 올리면 ① 입금자명+금액이 맞으면 자동 확정 ② 기한 지난 뒤 입금·숫자 빠진 입금은 '후보'로만 ③ 나머지는 관리자가 연결/무시. 같은 파일을 다시 올려도 겹치지 않음.
- **취소**: 입금 전엔 바로 취소. 입금 후엔 대회 7일 전까지 환불 계좌를 받아 '환불 대기' → 관리자가 보내고 '보냈어요'. 수수료 1,000원. 조 편성 뒤엔 운영진 문의.
- **예선**: 조당 3팀 기본(남으면 4팀 조), 강한 팀 지그재그, 같은 클럽은 다른 조. 리그 경기 번호는 조를 번갈아 매겨 쉬는 시간이 생김. 순위: 승수 → (두 팀 동률이면) 승자승 → 게임 득실 → 딴 게임.
- **본선**: 조 1위는 시드 자리, 부전승은 상위 시드에, 같은 조 1·2위는 반대쪽 절반. 부전승은 자동으로 다음 라운드로.
- **점수**: 6게임, 5:5에서 타이브레이크(6:5로 끝남)가 기본. 부서마다 6:6 타이브레이크(7:6)로 바꿀 수 있음. 기권·중단은 승자를 고름.
- **현장**: 경기가 끝나면 그 코트에 다음 경기 자동 배정(본부에서 끌 수 있음). 다른 코트에서 뛰거나 호출된 선수가 있는 경기는 건너뜀. 호출하면 네 명에게 푸시.
- **정정**: 본선은 다음 경기가 시작 전일 때만. 모든 입력은 `match_logs`에 남음.
- **포인트**: 마감하면 대회 포인트 정책대로(우승 400 · 준우승 280 · 4강 180 · 8강 80 · 16강 40 · 32강 20) 선수별로 넣고 랭킹에 반영.

## 시작하기

### 1. Supabase

1. 새 프로젝트 (리전 Seoul).
2. **SQL Editor**에 `supabase/setup.sql`을 통째로 붙여넣고 실행. (`migrations/0001~0007`을 합친 파일입니다.)
3. **Authentication → URL Configuration**: Site URL = Vercel 주소, Redirect URLs = Vercel 주소와 `http://localhost:5173`.
4. **Authentication → Providers**: Email 켜기, Google 켜기 (Google Cloud에서 OAuth 클라이언트 → 승인된 리디렉션 URI에 `https://<프로젝트>.supabase.co/auth/v1/callback`).
5. **Database → Extensions**에서 `pg_cron`을 켜고 아래 실행 (10분마다: 입금 마감 2시간 전 알림 + 기한 지난 신청 정리):
   ```sql
   select cron.schedule('courtside-housekeeping', '*/10 * * * *', 'select public.housekeeping()');
   ```
   켜지 않아도 앱을 열 때마다 같은 정리를 합니다. ('곧 경기예요' 알림은 점수 입력·코트 배정 때 자동으로 갑니다.)
6. 가입 후 관리자 지정:
   ```sql
   -- 나를 플랫폼 관리자로 (모든 단체 관리 가능)
   update public.profiles set is_platform_admin = true where name = '내이름';
   -- 또는 KATA 담당자만
   insert into public.org_admins (org_id, user_id)
   select o.id, p.id from public.organizations o, public.profiles p where o.code = 'KATA' and p.name = '담당자이름';
   ```

### 2. 푸시 알림

1. 키 만들기: `npx web-push generate-vapid-keys`
2. Edge Function 배포:
   ```bash
   supabase functions deploy push-send --no-verify-jwt
   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:나@메일 PUSH_WEBHOOK_SECRET=아무긴문자열
   ```
3. **Database → Webhooks → Create**: 테이블 `notifications`, 이벤트 `Insert`, 종류 Supabase Edge Functions → `push-send`, HTTP 헤더에 `x-webhook-secret: (위 문자열)`.
4. Vercel 환경 변수에 `VITE_VAPID_PUBLIC_KEY`(공개키).

아이폰은 사파리에서 **홈 화면에 추가**한 앱에서만 푸시가 옵니다(iOS 16.4+). MY 화면에 안내가 나옵니다.

### 3. 로컬 실행

```bash
cp .env.example .env    # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_VAPID_PUBLIC_KEY
npm install
npm run dev             # http://localhost:5173  (화면 확인용 /__demo)
npm test                # 점수·순위·조 편성·본선 시드·은행 엑셀 (18개)
npm run test:sql        # 실제 Postgres(PGlite)에서 신청→결승→포인트 전 과정 (76개)
```

### 4. Vercel

GitHub 저장소 Import → Framework **Vite** → 환경 변수 3개 → Deploy. `vercel.json`이 새로고침 404를 막습니다.

## 데모 데이터

`supabase/demo/demo_seed.sql`을 SQL Editor에서 실행하면 KATA에 오늘 진행 중인 대회(본선·예선 진행 상태), 접수 중·예정 대회, 끝난 대회(랭킹 포인트), 배너가 들어갑니다.
맨 위 `my_email`에 내 로그인 이메일을 넣으면 내 팀이 오늘 대회에서 코트 호출 상태가 되고 입금 대기도 하나 생깁니다.
지우기는 `supabase/demo/demo_reset.sql`. '오늘' 대회라서 날짜가 바뀌면 지우고 다시 넣으세요. 검사: `node scripts/demo-test.mjs`.

단체 켜고 끄기: `/admin` → 단체 설정 → '앱 첫 화면에 열기'. 처음엔 KATO·KTA가 꺼져 있습니다.

## 처음 대회 열기

1. `/admin` → 단체 설정에서 **입금 계좌** 넣기
2. 새 대회 → 기본 정보·포스터 → 경기장 추가(코트 수) → 부서 추가(접수 기간, 경기 날짜, 정원, 참가비, 등급)
3. **공개하기** → 접수 시작 시각부터 신청 가능
4. 입금 확인: 부서 관리 → 입금 → 은행 엑셀 올리기 (하루 몇 번)
5. 접수 마감 뒤: 조 편성 → 자동 편성 → 손보기 → 저장 → 공개
6. 대회 날: 대회 관리의 **운영진 초대 링크**를 현장 운영진에게 → 폰으로 `/ops`, 본부 태블릿은 `/hq`
7. 예선 끝: 본선 → 대진 만들기 → 저장 → 공개
8. 결승 끝: 마감 → 포인트 넣기

## 폴더

```
src/
  pages/            참가자 화면 · ops/ 현장·본부 · admin/ 관리자
  components/       공통 UI, 대진(draw), 운영(ops: 점수 시트·오프라인 전송)
  lib/              supabase, 로그인, 규칙 계산(domain.ts), 은행 엑셀(bank.ts), 푸시
  sw.ts             서비스워커 (오프라인 캐시 · 푸시)
supabase/
  migrations/       0001 테이블 · 0002 함수 · 0003 보안 · 0004 단체 · 0005 포스터·예약
  setup.sql         위 5개를 합친 파일
  functions/push-send   알림 → 웹 푸시
scripts/sql-test.mjs    SQL 시나리오 테스트
```

## 출시 전 확인

- KATA 공식 조 순위·경기 방식 규정과 맞는지 (승자승, 타이브레이크)
- 선수 등급을 자기 신고로 받을지, KATA 명단과 맞출지
- 개인정보 처리방침 · 이용약관 (이름·성별·클럽 공개 동의는 가입 화면에 있음)
- 앱 이름 확정 (`index.html`, `vite.config.ts`, `src/sw.ts`의 '코트사이드')
