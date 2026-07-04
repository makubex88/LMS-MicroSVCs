# LMS — Run Manual

How to build, run, verify, and tear down the LMS spike. Everything runs in Docker; you do not need .NET, Node, or SQLite installed on the host to *run* it — only Docker.

---

## 1. Prerequisites

- **Docker Desktop** (or Docker Engine + Compose v2) — Linux, macOS, or Windows/WSL2.
  Verify: `docker --version` and `docker compose version`.
- Ports free on the host: **5173** (SPA), **8080** (gateway), **5672/15672** (RabbitMQ), **10000–10002** (Azurite).
- Optional, only for the curl smoke test: `jq`.

You do **not** need the .NET SDK or Node installed — the Dockerfiles build inside containers.
(You'd only install those if you want to run a service outside Docker for debugging — see §7.)

---

## 2. First run

```bash
cd ReinforcementLearning-Tech

# 1. Create your env file and set a real JWT signing key (any long random string)
cp .env.example .env
#   edit .env -> JWT__KEY must be the SAME value used by identity-api, lms-api and gateway
#   (it already is, because all three read it from .env)

# 2. Build images and start everything
docker compose up --build
```

First build pulls the .NET 10 SDK/runtime, Node, RabbitMQ, Azurite, and nginx images and
compiles the four .NET services — expect a few minutes. Leave it running; logs stream to the console.

When it's up you'll see the worker connect to RabbitMQ and the APIs report listening on their ports.

### What starts

| Service | Container role | Host URL |
|---|---|---|
| web | React SPA (nginx) | http://localhost:5173 |
| gateway | Ocelot — the only public API entry | http://localhost:8080 |
| identity-api | Auth + JWT (internal) | via gateway `/identity/*` |
| lms-api | Courses/lessons/quizzes (internal) | via gateway `/lms/*` |
| worker | MassTransit consumers (no HTTP) | — |
| rabbitmq | Message broker + mgmt UI | http://localhost:15672 (guest/guest) |
| azurite | Azure Storage emulator | http://localhost:10010 (host-remapped from 10000) |

Run detached instead with `docker compose up --build -d`, then follow logs with `docker compose logs -f`.

---

## 3. Seeded accounts and data

On boot the services seed themselves, so there's data immediately:

- **Users** (password `Passw0rd!` for all three):
  - `admin@lms.dev` — role **Admin** (everything an Instructor can, plus delete courses and view all enrollments)
  - `instructor@lms.dev` — role **Instructor** (create courses/lessons/quizzes, upload content)
  - `student@lms.dev` — role **Student** (browse, enroll, take quizzes)
- **Course**: "Intro to Reinforcement Learning" with one lesson and a 2-question quiz.
- New sign-ups via the SPA/`/register` are created as **Student**.

Role gating: read endpoints need any logged-in user; create/upload require **Instructor** (Admins pass too);
`/admin/*` endpoints require **Admin**. Log in as `admin@lms.dev` to see the Delete buttons and the
platform-wide enrollments panel in the SPA.

---

## 4. Verify it works (UI walkthrough)

1. Open **http://localhost:5173**.
2. Log in as `student@lms.dev` / `Passw0rd!`.
3. You should see the seeded course. Click **Enroll** — this publishes an `EnrollmentSubmitted`
   message; the worker consumes it and writes a notification to an Azurite queue (see §5).
4. Click the course title → the detail page lists the lesson and its quiz.
5. Answer the quiz questions and **Submit** — you get a score back from `lms-api`.
6. Use **Log out** in the header to switch users. Log back in as `admin@lms.dev` to see the
   Admin-only **Delete** buttons and the platform-wide **All enrollments** panel.

> The JWT is held in memory, so refreshing the page signs you out — that's expected for the spike.

---

## 5. Verify each technology (per-service checks)

**Gateway (Ocelot)** — everything you hit on `:8080` is proxied. Requests to `/lms/*` without a
valid JWT return 401 at the gateway:
```bash
curl -i localhost:8080/lms/courses           # -> 401 (no token)
```

**Identity + JWT:**
```bash
TOKEN=$(curl -s -X POST localhost:8080/identity/login -H 'Content-Type: application/json' \
  -d '{"email":"instructor@lms.dev","password":"Passw0rd!"}' | jq -r .token)
echo "$TOKEN" | cut -c1-20        # a JWT
```

**LMS API + SQLite (role-gated create):**
```bash
# Instructor/Admin can create:
curl -s -X POST localhost:8080/lms/courses -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"title":"Deep RL","description":"DQN, policy gradients"}'
# A Student token on the same call returns 403.
```

**Admin-only endpoints:**
```bash
ADMIN=$(curl -s -X POST localhost:8080/identity/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@lms.dev","password":"Passw0rd!"}' | jq -r .token)
curl -s localhost:8080/lms/admin/enrollments -H "Authorization: Bearer $ADMIN"      # every enrollment
curl -i -X DELETE localhost:8080/lms/admin/courses/<COURSE_ID> -H "Authorization: Bearer $ADMIN"
# The same calls with an Instructor or Student token return 403.
```

**MassTransit + RabbitMQ:** open **http://localhost:15672** (guest/guest) → *Queues*. After an
enroll or content upload you'll see the consumer queues and message counts. Also:
```bash
docker compose logs worker | grep -E 'Enrollment|Processed'
```

**Azurite (blob + queue):** upload lesson content (Instructor token), which stores a blob and
publishes `ContentUploaded`:
```bash
# get a lesson id
CID=$(curl -s localhost:8080/lms/courses -H "Authorization: Bearer $TOKEN" | jq -r '.[0].id')
LID=$(curl -s localhost:8080/lms/courses/$CID -H "Authorization: Bearer $TOKEN" | jq -r '.lessons[0].id')
echo "hello world" > note.txt
curl -s -X POST localhost:8080/lms/lessons/$LID/content \
  -H "Authorization: Bearer $TOKEN" -F "file=@note.txt"
docker compose logs worker | grep Processed     # worker read the blob back from Azurite
```

---

## 6. Common operations

| Task | Command |
|---|---|
| Start (foreground) | `docker compose up --build` |
| Start (background) | `docker compose up --build -d` |
| Tail all logs | `docker compose logs -f` |
| Logs for one service | `docker compose logs -f lms-api` |
| Rebuild one service | `docker compose up -d --build lms-api` |
| Restart one service | `docker compose restart worker` |
| Stop (keep data) | `docker compose stop` |
| Stop + remove containers | `docker compose down` |
| **Reset everything (wipe DBs/blobs)** | `docker compose down -v` |

The `-v` flag removes the `identity-data`, `lms-data`, and `azurite-data` volumes — use it when you
want a clean re-seed.

---

## 7. Run a service outside Docker (optional, for debugging)

Requires the **.NET 10 SDK** and **Node 22+** on the host.

```bash
# infra only in Docker
docker compose up -d rabbitmq azurite

# a backend service on the host (point config at localhost)
cd backend/src/Lms.Api
dotnet run    # set env: JWT__KEY, RABBITMQ__HOST=localhost, AZURE_STORAGE_CONNECTION_STRING=...

# the SPA with hot reload (proxies /api -> localhost:8080)
cd frontend && npm install && npm run dev
```

---

## 8. Troubleshooting

- **Port already in use** — another process holds 8080/5173/5672/10010-10012. Azurite's host ports are
  already remapped to `1001x` (from `10000-2`) to dodge a host Azurite; change the left side of any
  `"HOST:CONTAINER"` mapping in `docker-compose.yml` if something else clashes.
- **401 on `/lms/*`** — token missing/expired, or `JWT__KEY` differs between services. All three read
  the same value from `.env`; confirm you didn't override one. Log in again (tokens last 8h).
- **403 on create endpoints** — you're using a Student token; use `instructor@lms.dev`.
- **worker keeps restarting / can't reach broker** — RabbitMQ wasn't healthy yet. Compose waits on a
  healthcheck, but on slow machines just `docker compose restart worker`.
- **Azurite connection errors** — the dev connection string in `.env.example` is the well-known
  Azurite key and must point at host `azurite` (inside Docker). Don't change the account key.
- **Frontend can't reach API** — in Docker, nginx proxies `/api` → `gateway:8080` (see `frontend/nginx.conf`);
  in `npm run dev`, Vite proxies `/api` → `localhost:8080` (see `vite.config.ts`). Make sure the gateway is up.
- **Stale data after schema changes** — this spike uses `EnsureCreated()` (no migrations). After
  changing entities, run `docker compose down -v` to drop and re-seed.

---

## 9. Request lifecycle (how data travels: request → response)

Using **enroll** as the example, because it exercises the whole stack:

**Synchronous path (request 1–4, response 8–12):**
1. Browser sends `POST /api/lms/courses/{id}/enroll` with `Authorization: Bearer <JWT>`.
2. `web` (nginx) proxies `/api/*` → `gateway:8080`.
3. Ocelot **validates the JWT** and routes `/lms/*` → `lms-api:8082`.
4. LMS API (`[Authorize]`) inserts an `Enrollment` row into SQLite via EF Core.
8–11. The API returns `200 + JSON`, which travels back up the same chain (LMS API → gateway → nginx → browser).
12. TanStack Query invalidates its `["courses"]`/`["enrollments"]` cache and the UI re-renders.

**Async branch (5–7) — fire-and-forget, does NOT block the response:**
5. At step 4 the API also publishes `EnrollmentSubmitted` to **RabbitMQ** (MassTransit).
6. The **Worker** consumes the message.
7. The Worker writes a "welcome" notification to an **Azurite** queue.

The response (step 8) is sent as soon as the DB write + publish complete — it never waits for
steps 5–7. That's the point of the message bus: slow side-effects run off the request thread.

The **content-upload** path is the same shape, and closes a full round-trip through the bus: LMS API
stores the file in an Azurite **blob** and publishes `ContentUploaded` → the Worker processes the blob
and publishes `LessonContentProcessed` → an LMS API consumer flips the lesson to **Ready**. The SPA
re-fetches a couple seconds after upload, so the status badge updates from Draft → Ready on its own.

---

## 10. Architecture reference

See **PLAN.md** for the full architecture diagram, technology decisions, and the build schedule.
Short version: SPA → Ocelot gateway → Identity/LMS APIs (SQLite each) → RabbitMQ (MassTransit) →
Worker → Azurite blob/queue.
