# LMS — one-day tech spike

Microservices Learning Management System exploring: Docker, Linux, ASP.NET Core 10 (C#) APIs,
Azurite (Azure Storage emulator), MassTransit + RabbitMQ, SQLite, ASP.NET Core Identity,
React + TypeScript, TanStack Query, Tailwind, and an Ocelot API gateway.

See **PLAN.md** for architecture and the hour-by-hour schedule, and **MANUAL.md** to run it.

## Layout
- `backend/src/ApiGateway`   — Ocelot gateway (only public port, validates JWT)
- `backend/src/Identity.Api`  — ASP.NET Core Identity, issues JWT, SQLite
- `backend/src/Lms.Api`       — courses/lessons/quizzes/enroll, Azurite blob upload, publishes events, SQLite
- `backend/src/Lms.Worker`    — MassTransit consumers (notification + content processing)
- `backend/src/Lms.Contracts` — shared event records
- `frontend`                  — Vite React-TS SPA (TanStack Query + Tailwind, login/logout, role-aware UI, instructor authoring)

## Run
```bash
cp .env.example .env          # then edit JWT__KEY to a long random value
docker compose up --build
```
- SPA:            http://localhost:5173
- Gateway:        http://localhost:8080
- RabbitMQ UI:    http://localhost:15672  (guest/guest)
- Azurite blob:   http://localhost:10010  (host-remapped from 10000)

## Seeded accounts (all password `Passw0rd!`)
| Email | Role | Can do |
|---|---|---|
| `admin@lms.dev` | Admin | Instructor rights + delete courses + view all enrollments |
| `instructor@lms.dev` | Instructor | create courses/lessons/quizzes, upload content |
| `student@lms.dev` | Student | browse, enroll, take quizzes |

New sign-ups via the SPA / `/identity/register` are created as **Student**. Log out from the header
to switch accounts (the JWT is held in memory, so a page refresh also signs you out).

## Smoke test (through the gateway)
```bash
# 1. log in (create needs an Instructor/Admin token)
TOKEN=$(curl -s -X POST localhost:8080/identity/login -H 'Content-Type: application/json' \
  -d '{"email":"instructor@lms.dev","password":"Passw0rd!"}' | jq -r .token)

# 2. create a course (Instructor/Admin only)
curl -s -X POST localhost:8080/lms/courses -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"title":"Intro to RL","description":"Q-learning basics"}'

# 3. list courses
curl -s localhost:8080/lms/courses -H "Authorization: Bearer $TOKEN"

# 4. enroll -> fires EnrollmentSubmitted -> Worker writes an Azurite queue notification
curl -s -X POST localhost:8080/lms/courses/<COURSE_ID>/enroll -H "Authorization: Bearer $TOKEN"
```

## Request lifecycle (enroll)
`Browser → nginx (/api) → Ocelot gateway (validates JWT) → LMS API → SQLite (INSERT)`, and in
parallel `LMS API → RabbitMQ → Worker → Azurite` as fire-and-forget. The `200 + JSON` returns up the
same chain without waiting for the async branch; TanStack Query then invalidates its cache and the UI
re-renders. See **MANUAL.md → Request lifecycle** for the full step-by-step.

## Notes / decisions
- **API gateway**: Ocelot **24.1.0** (latest stable; targets net8/net9, consumed fine by the net10
  gateway). 25.x targets net10 but is still `25.0.0-beta.3` — switch when it goes stable.
- **MassTransit v8** (free/OSS). v9 is commercial (free under $1M revenue, needs a license file).
- **RabbitMQ** is the MassTransit transport; **Azurite** stores content blobs + notification queue
  messages (Azurite does not emulate Service Bus).
- **SQLite**: one DB file per service on a Docker volume; `EnsureCreated()` + seed-on-boot (swap for
  EF migrations for real work).
- **Auth**: Identity issues JWTs with role claims; the gateway and LMS API both validate them. Policies:
  read = any authenticated user, create/upload = Instructor (Admins inherit), `/admin/*` = Admin.

## Status: scaffold
Runnable end-to-end (login/logout, roles, instructor authoring, enroll, quiz-taking, async messaging,
blob upload with an auto lesson→`Ready` flip), but a spike, not production. Still open: EF migrations,
and persisting the session across refresh.
