# LMS Build Plan — One-Day Spike

A microservices Learning Management System built to explore the target stack end-to-end. Scope: **courses → lessons → quizzes**, with user auth, enrollment, async messaging, and blob storage. Everything runs in Docker on Linux, fronted by an API gateway, with a React/TypeScript SPA.

The goal is a **working vertical slice of every technology**, not a production LMS. Depth is deliberately shallow so all pieces connect by end of day.

---

## 1. Locked technology choices (verified July 2026)

| Concern | Choice | Why |
|---|---|---|
| Runtime | **.NET 10 (LTS)** / ASP.NET Core 10 | Current LTS (Nov 2025 → Nov 2028). |
| API gateway | **Ocelot 24.1.0** (latest stable) | Mature .NET-native gateway; single JSON config. Targets net8/net9, consumed fine by the net10 gateway. (25.x targets net10 but is still `25.0.0-beta.3`.) |
| Messaging | **MassTransit v8** over **RabbitMQ** | v8 is still free/OSS. v9 went commercial — free only for <$1M revenue orgs, so v8 avoids license friction for a spike. RabbitMQ is the simplest reliable transport in Docker. |
| Storage (files) | **Azurite** (Azure Storage emulator) — Blob + Queue | Emulates Azure Blob/Queue/Table locally; lets us write Azure SDK code with no cloud account. |
| Database | **SQLite** via EF Core, one file per service | Zero-config, file on a Docker volume. Per-service DB keeps services autonomous. |
| Identity | **ASP.NET Core Identity** + JWT bearer | Users/roles (Admin, Instructor, Student) in Identity service; issues JWT with role claims that the gateway & APIs validate. |
| Frontend | **React + TypeScript (Vite)** | Fast dev server, first-class TS. |
| Data fetching | **TanStack Query** | Caching, mutations, invalidation for the SPA. |
| Styling | **Tailwind CSS** | Utility-first, no design overhead. |
| Orchestration | **Docker Compose** on Linux | One `up` brings the whole system online. |

> Note on MassTransit: if you prefer the newest, MassTransit v9 is free for organizations under $1M annual revenue (requires a license file). This plan uses v8 to keep the spike license-free. Swapping to v9 later is mostly a package + license-file change.

> Note on Azure + MassTransit: Azurite does **not** emulate Service Bus, so MassTransit uses RabbitMQ here. Azurite is used purely for **blob/queue storage** of course content. (Alternative: the separate Azure Service Bus emulator — heavier, skipped for a one-day budget.)

---

## 2. Architecture

```
                       ┌──────────────────────────┐
   Browser  ──────────▶│  React SPA (Vite)         │
                       │  TanStack Query + Tailwind │
                       └─────────────┬──────────────┘
                                     │  HTTP (JWT)
                                     ▼
                       ┌──────────────────────────┐
                       │  API Gateway (Ocelot)     │  :8080
                       └───────┬───────────┬────────┘
                     /identity │           │ /lms
                               ▼           ▼
              ┌────────────────────┐  ┌────────────────────────┐
              │ Identity.Api :8081 │  │ Lms.Api :8082          │
              │ ASP.NET Identity   │  │ courses/lessons/quizzes│
              │ JWT issue          │  │ enrollments            │
              │ SQLite: identity.db│  │ SQLite: lms.db         │
              └────────────────────┘  └──────┬──────────┬───────┘
                                             │ publish   │ upload
                                             ▼           ▼
                                   ┌──────────────┐  ┌──────────┐
                                   │ RabbitMQ     │  │ Azurite  │
                                   │ (MassTransit)│  │ Blob/Que │
                                   └──────┬───────┘  └────┬─────┘
                                          │ consume       │ read
                                          ▼               │
                                   ┌────────────────────────────┐
                                   │ Worker (MassTransit)        │
                                   │ • NotificationConsumer      │
                                   │ • ContentProcessingConsumer │
                                   └────────────────────────────┘
```

**Services**
- `gateway` — Ocelot. Only public port. Routes `/identity/*` and `/lms/*`, validates JWT.
- `identity-api` — registration, login, JWT issuance, roles (Student/Instructor).
- `lms-api` — CRUD for courses, lessons, quizzes; enroll endpoint; content upload to Azurite blob. Publishes events.
- `worker` — MassTransit consumers (no HTTP surface).
- `rabbitmq`, `azurite` — infrastructure.
- `web` — React SPA.

**The two MassTransit jobs (each tech earns its place):**
1. `EnrollmentSubmitted` → **NotificationConsumer** writes a "welcome" notification to an Azurite queue/blob (stands in for email).
2. `ContentUploaded` → **ContentProcessingConsumer** reads the uploaded blob from Azurite, "processes" it (extract metadata / mark lesson ready), updates state.

---

## 3. Domain model (kept intentionally small)

- **Course**: Id, Title, Description, InstructorId, Published
- **Lesson**: Id, CourseId, Title, Order, ContentBlobUri, Status(Draft/Ready)
- **Quiz**: Id, LessonId, Title
- **Question**: Id, QuizId, Text, Choices(json), CorrectIndex
- **Enrollment**: Id, CourseId, StudentId, EnrolledAt
- **QuizAttempt**: Id, QuizId, StudentId, Score, SubmittedAt

Events (in `Lms.Contracts`): `EnrollmentSubmitted(CourseId, StudentId)`, `ContentUploaded(LessonId, BlobUri)`.

---

## 4. Hour-by-hour schedule (~8 hours)

| Block | Time | Deliverable |
|---|---|---|
| **0. Setup** | 0:00–0:30 | Repo + Docker Compose skeleton up: rabbitmq + azurite containers healthy. `docker compose up` runs. |
| **1. Identity** | 0:30–1:45 | Identity.Api: Identity + EF/SQLite, register/login, JWT issuing. Test with curl. |
| **2. Gateway** | 1:45–2:30 | Ocelot routes to Identity.Api; JWT validation at gateway. `/identity/login` works through :8080. |
| **3. LMS core** | 2:30–4:00 | Lms.Api: Course/Lesson/Quiz entities, EF/SQLite, CRUD endpoints, `[Authorize]`. Wire into gateway `/lms/*`. |
| **4. Messaging** | 4:00–5:15 | MassTransit + RabbitMQ. Enroll endpoint publishes `EnrollmentSubmitted`; Worker consumes → notification to Azurite. |
| **5. Storage** | 5:15–6:00 | Lms.Api content upload → Azurite blob → publishes `ContentUploaded`; Worker processes → marks lesson Ready. |
| **6. Frontend** | 6:00–7:30 | Vite React-TS + Tailwind + TanStack Query. Login, course list, course detail w/ lessons, enroll button, simple quiz take. |
| **7. Polish** | 7:30–8:00 | Seed data, README run steps, smoke test full flow through Docker. |

**Cut-line if behind:** drop quizzes (block 3 stops at lessons), keep the messaging + storage + frontend slice — that still demonstrates every listed technology.

---

## 5. Definition of done

Through the gateway on `http://localhost:8080` (SPA on `http://localhost:5173`):
1. Register + log in, receive JWT.
2. Instructor creates a course + lesson; uploads lesson content → lands in Azurite blob; Worker marks it Ready.
3. Student enrolls → `EnrollmentSubmitted` fires → Worker writes a notification.
4. Student views lessons and takes a quiz; score persists.
5. `docker compose up` from a clean checkout brings the whole system online.

### Implementation status (as built)

Done: three roles (**Admin / Instructor / Student**) with a seeded user each; JWT with role claims;
role-gated endpoints (read = any user, create/upload = Instructor+Admin, `/admin/*` = Admin);
enroll → RabbitMQ → Worker → Azurite queue; content upload → Azurite blob → `ContentUploaded`;
SPA with **login/logout**, role-aware UI (admin delete + enrollments panel), course detail, quiz-taking.

Deviations from the original plan: Ocelot pinned to **24.1.0** (25.x still beta); gateway needed an
explicit `Microsoft.AspNetCore.Authentication.JwtBearer` package; Azurite host ports remapped to
`1001x`; **Admin** role added beyond the original Student/Instructor; instructor **authoring UI**
(create course/lesson, upload content, add quiz) added to the SPA.

Content-ready loop (closed): upload → `ContentUploaded` → Worker processes blob → `LessonContentProcessed`
→ Lms.Api consumer flips the lesson to `Ready`, so the SPA badge updates on its own.

Still open: `EnsureCreated()` instead of EF migrations; JWT is in-memory so a refresh logs you out.

---

## 6. Repo layout

```
LMS/
├─ PLAN.md
├─ README.md
├─ MANUAL.md
├─ docker-compose.yml
├─ .env.example
├─ backend/
│  ├─ Lms.sln
│  └─ src/
│     ├─ ApiGateway/            # Ocelot gateway
│     ├─ Identity.Api/          # ASP.NET Identity + JWT
│     ├─ Lms.Api/              # courses/lessons/quizzes/enroll/admin
│     ├─ Lms.Worker/           # MassTransit consumers
│     └─ Lms.Contracts/        # shared event records
└─ frontend/
   ├─ Dockerfile / nginx.conf
   ├─ package.json / vite.config.ts / tsconfig.json
   └─ src/
      ├─ App.tsx               # shell, login/logout, routing
      ├─ api/client.ts         # fetch wrapper + role helpers
      └─ pages/                # CoursesPage, CourseDetailPage
```