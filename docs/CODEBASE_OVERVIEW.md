# ResearchHub — Codebase Rundown & Onboarding Guide

> A general walkthrough of the repository structure, important files, data flow, and a guide to running the project locally.
>
> Generated from a full read-through of the repository (config, CI, backend, frontend, security, migrations, tests). Toolchain verified: Java 21.0.5, Node 22.14 / npm 10.9, Docker 28.5, Gradle wrapper 8.14.3, branch `main`.

---

## 1. What this project is

A research-collaboration platform bridging Central Asian and EU universities:

- **Professors** post research topics/projects; **students** apply and are screened; **admins** moderate content and approve professor registrations; **universities/professors get ranked** by activity.
- Multilingual UI (English + Uzbek), cookie-backed locale so SSR and client agree.
- Roles: `DEVELOPER` (platform super-admin), `UNIVERSITY_ADMIN`, `PROFESSOR`, `STUDENT`.

---

## 2. Repository map

```
ResearchHub/
├── compose.yaml              # Local/dev stack: frontend, backend, db, nginx
├── compose.prod.yaml         # Prod stack: pulls images from GHCR
├── README.md                 # High-level run/deploy instructions
├── .github/workflows/docker-build.yml   # CI: build+push images to GHCR on main
├── nginx/
│   ├── nginx.conf            # TLS config for usp.uz (443, letsencrypt)
│   └── nginx-http-only.conf  # HTTP-only variant (ACME bootstrap)
├── backend/                  # Spring Boot (Java 21) — Gradle
│   ├── build.gradle
│   ├── Dockerfile            # multi-stage: deps → test → bootJar → JRE runtime
│   ├── openapi.yaml          # partial API spec (13 paths documented)
│   ├── doc/                  # architecture.md, auth.md, sql.md
│   └── src/main/
│       ├── java/com/researchhub/backend/...
│       └── resources/{application.yaml, db/migration/V1..V10}
└── frontend/                 # Next.js 15 (App Router) — npm
    ├── package.json, next.config.ts, tailwind.config.ts, middleware.ts
    ├── app/                  # routes (App Router)
    ├── components/           # ui/, layout/, shared/, professor/, admin/, auth/
    ├── core/{domain,services,policies}   # Clean Architecture
    ├── lib/{api,auth,i18n,env.ts,utils.ts}
    └── e2e/, vitest.config.ts, playwright.config.ts
```

> Note: `backend/bin/` and `backend/build/` are stale build outputs (Eclipse/Gradle). **Source of truth is `backend/src/main/java`.** `backend/package-lock.json` at the root is leftover noise.

---

## 3. Runtime topology

```
Browser
  │  http://localhost (or https://usp.uz)
  ▼
Nginx :80/:443 ── "/"      ──▶ frontend :3000   (Next.js, standalone)
                └ "/api/"  ──▶ backend  :8080   (Spring Boot; trailing slash strips /api)
                                   │
                                   ▼
                             PostgreSQL 16 :5432  (db volume: postgres_data)
```

Key detail: the frontend is built with `NEXT_PUBLIC_API_URL=/api`, so browser calls are **same-origin** and Nginx removes the `/api` prefix (`proxy_pass http://backend:8080/`). The backend has **no `/api` prefix** in its controllers (`@RequestMapping("/projects")` etc.).

---

## 4. Backend (Spring Boot 3.5 / Java 21)

**Stack:** Spring Web, Security, Data JPA/Hibernate, Validation, OAuth2 client (Google), Flyway, PostgreSQL, Lombok, MapStruct, JJWT 0.11.5, Testcontainers.

### 4.1 Packaging — "package by feature, layered inside"

```
com.researchhub.backend
├── BackendApplication.java
├── auth/          AuthController, AuthService, JWT refresh tokens, OAuth2 handlers, DTOs
├── security/      SecurityConfig, JwtAuthenticationFilter, JwtUtils,
│                  UserDetailsServiceImpl, CurrentUserService, RoleHierarchyConfig, PasswordEncoderConfig
├── user/          User entity (JOINED inheritance), UserRole, UserService/Controller, UsersController
├── professor/     Professor entity/service/controller/mapper/spec + CV & avatar handling
├── student/       Student entity/service/controller
├── university/    University CRUD (DEVELOPER-only writes)
├── project/       Project entity/service/controller/mapper, tags, close/moderate
├── application/   Applications (student↔project), screening answers
├── topic/         research_topics catalog (admin-managed tag whitelist)
├── messaging/     conversations + messages
├── rankings/      public ranking endpoints
├── admin/         moderation, analytics, pending professor approvals
└── common/        ApiResponse, ApiResponsePage, ResponseMeta, GlobalExceptionHandler
```

Every feature folder follows the documented flow:

```
Controller → Service → Repository → DB
     ↕           ↕
    DTOs      Entities (+ MapStruct mappers)
```

- **Controllers** are thin: HTTP in/out only, wrapped in `ApiResponse<T>` / `ApiResponsePage<T>` (`{ meta, data }`, plus `pagination` for pages).
- **Services** hold business rules, ownership checks, `@Transactional`, and tag validation (`ResearchTopicService.assertValidProjectTags`).
- **Repositories** are Spring Data JPA interfaces (method-name queries + custom filtered queries for search/tags).
- **Entities never leave the service layer** — mapped to `*Response` DTOs.
- Errors are centralized in `common/GlobalExceptionHandler` → `ApiException`, `AccessDeniedException` (403), bad requests (400), upload too large (413), and a catch-all 500 with generic message.

### 4.2 Security model (important)

`security/SecurityConfig.java` is the single authorization source of truth:

- Stateless sessions, CSRF disabled (JWT in header / cookie).
- Public (`permitAll`): `GET /projects/**`, `/professors/**`, `/students/**`, `/universities/**`, `/rankings/**`, `/research-topics/**`, all `/auth/**` except `/auth/me`.
- Role-gated writes: e.g. project create = `PROFESSOR`; student POST = `UNIVERSITY_ADMIN`; professor PATCH = `PROFESSOR|UNIVERSITY_ADMIN`; admin routes = `DEVELOPER|UNIVERSITY_ADMIN`.
- **`anyRequest().hasRole("DEVELOPER")`** — any new/unmatched endpoint defaults to the strictest role. Remember this when adding controllers.
- `RoleHierarchyConfig`: `DEVELOPER > PROFESSOR`, `> STUDENT`, `> UNIVERSITY_ADMIN` (developer implicitly passes those checks; no hierarchy among the other three).
- `JwtAuthenticationFilter` reads the token from **`Authorization: Bearer …` OR the `access_token` cookie**, loads the user by email, sets the `SecurityContext`.
- `CurrentUserService` exposes `getCurrentUser()`, `getCurrentProfessorOrNull()`, etc., used for ownership checks (e.g. "you can only edit your own projects").

### 4.3 Token lifecycle (matches `doc/auth.md`)

| Token | Lifetime | Storage | Notes |
|---|---|---|---|
| Access JWT | 15 min | `access_token` HttpOnly cookie (path `/`) **and** JSON body → Zustand/localStorage | Subject = email; HS256 with `JWT_SECRET` (must Base64-decode to ≥32 bytes) |
| Refresh token | 30 days | `refreshToken` HttpOnly cookie, path `/api/auth/refresh`, **and** DB `refresh_tokens` | Rotated on every refresh; invalidated on logout |

Endpoints: `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/register`, `/auth/register-professor` (multipart + CV), `GET /auth/me`, `POST /auth/bootstrap` (first admin, only while no `DEVELOPER` exists), `GET /auth/bootstrap-available`.

OAuth2 Google login is wired (`/oauth2/**`, `/login/oauth2/**`) with success/failure handlers.

### 4.4 Persistence

- **Flyway** migrations `V1…V10` run automatically at startup (`spring.flyway.enabled=true`); Hibernate `ddl-auto: validate` fails fast on drift.
- `users` is the base table; `students` and `professors` use **JOINED inheritance** (`PK = FK → users.id`), so a user is one row in `users` plus one in its subtype table.
- Tables: `users`, `user_roles`, `refresh_tokens`, `universities`, `students`, `professors`, `projects`, `project_tags`, `applications` (with `cv_file BYTEA`, `screening_answers JSONB`), `research_topics`, `message_conversations`, `messages`.
- `interview_questions` and `screening_answers` are `JSONB` via `hibernate-types` `JsonType`.
- Migrations of note: `V6` removed seeded demo data → **a fresh DB has no users/projects**; `V7` adds professor `status` (`PENDING`/`CONFIRMED`) + CV; `V8` creates the `research_topics` whitelist; `V9` messaging; `V10` rich professor profile (avatar, title, department, contact, interests).

### 4.5 Runtime config

`src/main/resources/application.yaml`:
- `spring.datasource.url: jdbc:postgresql://db:5432/appdb` (Docker Compose hostname; override for host runs)
- `username: ${DB_USER}`, `password: ${DB_PASSWORD}`, `JWT_SECRET` required (injected via env)
- Multipart: 10 MB file / 12 MB request (professor CVs; avatars capped at 2 MB in service)
- Google OAuth env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FRONTEND_URL` (default `https://usp.uz`)
- Port 8080 (Spring default)

Tests: JUnit 5 + Spring Boot Test + **Testcontainers** (Postgres) — `src/test/java/.../TestcontainersConfiguration.java`, so `./gradlew test` needs Docker running.

---

## 5. Frontend (Next.js 15 App Router / React 19 / TS strict)

**Stack:** Tailwind 3.4 + CVA, TanStack Query 5 (server state), Zustand 5 (client state, persisted), Zod 3, Axios, next-themes, lucide-react, Vitest + Playwright, ESLint/Prettier/Husky/lint-staged.

### 5.1 Clean Architecture layers

| Layer | Path | Rule |
|---|---|---|
| Domain | `core/domain/` | Entities + Zod schemas + error classes; no framework deps (`user.ts`, `project.ts`, `application.ts`, `professor.ts`, `messaging.ts`, `research-topic.ts`, `errors.ts`) |
| Application | `core/services/`, `core/policies/` | Services call the API client and normalize data; policies = RBAC (`permissions.ts`, `project-policy.ts`) |
| Infrastructure | `lib/` | `api/` (axios client + refresh), `auth/` (Zustand store), `i18n/`, `env.ts`, `utils.ts` |
| Presentation | `app/`, `components/` | Routes + UI; no business logic |

### 5.2 Routes

- Public: `/`, `/login`, `/register`, `/projects`, `/projects/[id]`, `/professors/[id]`, `/students/[id]`, `/rankings`, `/about`, `/privacy`, `/terms`
- Protected: `/dashboard` (redirects by role), `/dashboard/student`, `/dashboard/professor` (+ `profile`, `projects/new`, `projects/[id]/applications`), `/dashboard/admin` (+ `analytics`, `content`, `professors/pending`, `users`), `/dashboard/messages`, `/dashboard/notifications`, `/dashboard/settings`, `/dashboard/account`

`middleware.ts` only checks whether the `access_token` cookie exists for `/dashboard/*` (cheap edge check); real authorization is enforced by the backend. `app/dashboard/page.tsx` does the role-based redirect.

### 5.3 The API client (the most important frontend file)

```
lib/api/client.ts     axios factory: baseURL, withCredentials, Bearer header,
                      FormData Content-Type fix, single retry on 401 via refreshSession,
                      maps HTTP errors → domain errors (UnauthorizedError, NotFoundError, ValidationError, DomainError)
lib/api/refresh.ts    raw axios POST {base}/auth/refresh (avoids interceptor recursion)
lib/api/instance.ts   the shared singleton: getToken from Zustand, single-flight refresh,
                      on 401 → clearAuth + redirect /login
```

`core/services/*.service.ts` call `apiClient.get/post/patch`, parse/validate with Zod, and **map backend DTO shapes to frontend domain models** (see `mapBackendProjectToFrontend` and pagination unwrapping in `project.service.ts`). TanStack Query consumes these in components.

### 5.4 State & auth store

- `lib/auth/store.ts` — Zustand + `persist` under localStorage key **`auth-storage`**; holds `user`, `accessToken`, `refreshToken`, `isAuthenticated`; actions `setAuth`, `setTokens`, `setAuthFromCookies`, `clearAuth`, `updateUser`.
- `components/auth/session-sync.tsx` runs after hydration and calls `GET /auth/me` to clear stale local state when the cookie/JWT expired.
- `components/layout/header.tsx` reads the store directly for conditional nav; `core/policies/permissions.ts` maps roles → permissions for UI gating.

> Security note: despite the backend also setting an HttpOnly access cookie, the access/refresh tokens returned in JSON are persisted in localStorage by Zustand — worth knowing if you're auditing XSS exposure.

### 5.5 i18n

`lib/i18n/`: `LOCALES = ['en','uz']`, messages in `messages/en.ts` (source of truth) and `uz.ts` typed as `Record<MessageKey, string>` so missing keys are compile errors. The active locale lives in a **`locale` cookie**; `app/layout.tsx` reads it server-side, sets `<html lang>` and seeds `I18nProvider` → no hydration mismatch. Adding a language = 3 edits documented in the root README.

### 5.6 Providers & rendering

`app/providers.tsx`: `QueryClientProvider` (staleTime 30s, refetch on focus) → `I18nProvider` → `ThemeProvider` (class, system) → `SessionSync`. Root layout is async (reads cookies), so routes render on demand; `next.config.ts` sets `output: 'standalone'`, security headers, avif/webp images. Note `typedRoutes: false` (so `href` casts like `as const` are used).

### 5.7 Tests

- Vitest (jsdom, `@` alias) — `npm test`; config in `vitest.config.ts`, setup `vitest.setup.ts`.
- Playwright — `e2e/smoke.spec.ts`, `baseURL http://localhost:3000`, auto-starts `npm run dev` via `webServer` with `reuseExistingServer` locally.
- Husky pre-commit → lint-staged.

CI (`.github/workflows/docker-build.yml`) builds/pushes both images to `ghcr.io/<owner>/researchhub-*` on push to `main` (frontend build arg `NEXT_PUBLIC_API_URL=/api`).

---

## 6. Data flow walkthroughs

### 6.1 Browsing projects (public)

```
/projects page (client component)
 → <ProjectsList/> → TanStack Query
 → project.service.fetchProjects() → apiClient.get('/projects', {page,size,search,tags})
 → GET /api/projects?… → nginx strips /api
 → ProjectController.getProjects → ProjectService.getProjects
 → ProjectRepository (findAll / findFiltered / findFilteredWithTags)
 → ProjectMapper → ProjectResponse → ApiResponsePage
 ← { meta, pagination, data:[…] }
 → mapBackendProjectToFrontend → domain Project[] → cached by React Query → re-render
```

### 6.2 Login & session refresh

```
Login form → auth.service.login()
 → POST /api/auth/login → AuthService.login
   → AuthenticationManager → UserDetailsServiceImpl + BCrypt (PasswordEncoderConfig)
   → JwtUtils.generateToken(email) 15 min
   → RefreshTokenService.create(userId) 30 days (DB) — rotation
   → Set-Cookie access_token (path /) + refreshToken (path /api/auth/refresh)
   → JSON { user, accessToken, refreshToken }
 → useAuthStore.setAuth(...) (persisted)

Later request → 401 (expired JWT)
 → apiClient interceptor → refreshSession() (single-flight)
 → POST /api/auth/refresh with HttpOnly refresh cookie
 → new tokens → store.setTokens → retry original request
 → if refresh fails → clearAuth + redirect /login
```

### 6.3 Professor creates a project

```
/dashboard/professor/projects/new → createProject()
 → requires user.role === 'PROFESSOR' (client guard)
 → POST /api/projects {title, description, maxStudents, field, regionFocus, status, tags, interviewQuestions}
 → SecurityConfig: POST /projects/** hasRole(PROFESSOR)
 → ProjectService.createProject:
     CurrentUserService → professor must exist and be CONFIRMED (else 403 with "pending approval")
     MapStruct toEntity → set professor
     tags required, deduped, validated against research_topics whitelist
     save → ProjectResponse
```

### 6.4 Student applies

```
Projects → Apply → POST /api/applications (STUDENT only) with CV/screening answers
 → ApplicationService: duplicate check, project open/limit checks
 → applications row (status PENDING, cv_file BYTEA, screening_answers JSONB)
Professor → GET /api/applications/my-projects → accept/reject (PATCH)
```

### 6.5 End-to-end onboarding (fresh DB — also a great way to learn the domain)

1. `/login` → **Create first admin** → `POST /auth/bootstrap` creates `DEVELOPER`.
2. As developer: create a university (`POST /universities`), then a `UNIVERSITY_ADMIN` (`POST /users`).
3. A professor self-registers with a CV (`POST /auth/register-professor`) → status `PENDING`.
4. Admin → `/dashboard/admin/professors/pending` → approve (`PATCH /admin/professors/{id}/approve`).
5. Professor creates a project; student registers and applies; professor reviews applications; admin sees analytics.

---

## 7. Must-read files (in this order to get productive fast)

| # | File | Why |
|---|---|---|
| 1 | `README.md` | Product + deploy basics |
| 2 | `.cursor/rules/researchhub-context.mdc` | Condensed, accurate project conventions (better than the frontend README in places) |
| 3 | `compose.yaml` + `nginx/nginx.conf` | How services connect and how `/api` is routed |
| 4 | `backend/build.gradle` + `application.yaml` | Stack, env vars, datasource |
| 5 | `backend/security/SecurityConfig.java` | **The** authorization contract |
| 6 | `backend/security/JwtAuthenticationFilter.java` + `JwtUtils.java` + `auth/AuthController.java` + `auth/AuthService.java` | Auth/token flow |
| 7 | `backend/project/*` | Canonical layered example (entity → repo → service → controller → mapper → DTO) |
| 8 | `backend/common/*` | Response envelope + error handling |
| 9 | `db/migration/V1__init.sql` (+ V7–V10) | Data model truth |
| 10 | `frontend/lib/api/{client,instance,refresh}.ts` + `lib/auth/store.ts` | Frontend networking & state core |
| 11 | `frontend/core/domain/project.ts` + `core/services/project.service.ts` | Domain + service + backend→frontend mapping |
| 12 | `frontend/app/layout.tsx`, `app/providers.tsx`, `middleware.ts`, `app/dashboard/page.tsx` | Rendering, providers, route protection, role routing |
| 13 | `frontend/ARCHITECTURE.md` + `backend/doc/architecture.md` / `auth.md` / `sql.md` | Design intent & naming conventions |
| 14 | `frontend/components/shared/projects-list.tsx` + `components/layout/header.tsx` | Representative UI patterns |

---

## 8. Running it locally

### Prerequisites

- **Docker Desktop** (Windows: use **WSL2** backend)
- **JDK 21** (for host-run backend)
- **Node ≥ 18** (Node 22 present) — use **npm** (there's a `package-lock.json` and the Dockerfile uses npm; the frontend README's `pnpm` instructions are stale)
- Root `.env` (not present yet)

### 8.1 Create `.env` at the repo root

```env
DB_USER=admin
DB_PASSWORD=password
JWT_SECRET=<base64 of ≥32 random bytes>
```

`JwtUtils` does `Decoders.BASE64.decode(JWT_SECRET)` and HMAC-SHA256 requires ≥32 bytes. Generate with:

```bash
openssl rand -base64 32
```

PowerShell alternative (no OpenSSL needed):

```powershell
[Convert]::ToBase64String([byte[]](1..32 | ForEach-Object { Get-Random -Maximum 256 }))
```

### 8.2 Option A — Full stack with Docker (closest to prod)

> **Important local gotcha:** `compose.yaml` mounts `./nginx/nginx.conf`, which listens on **443 with TLS certificates from `/etc/letsencrypt/...` that the local compose file does *not* mount**. On a fresh machine Nginx will fail to start ("cannot load certificate"), and port 80 only redirects to HTTPS. Also, the `frontend` service publishes **no host port**, so it's reachable only through Nginx.

Fix for local (pick one):

1. **Point Nginx at the HTTP-only config** — edit `compose.yaml`:
   ```yaml
   volumes:
     - ./nginx/nginx-http-only.conf:/etc/nginx/nginx.conf:ro
   ```
2. Or keep `compose.yaml` untouched and add a `compose.override.yaml` with that volume, plus optionally:
   ```yaml
   services:
     frontend:
       ports: ["3000:3000"]   # direct access for debugging
   ```

Then:

```powershell
cd d:\VS_stuff\ResearchHub\ResearchHub
docker compose up -d --build
docker compose logs -f backend        # watch Flyway migrations + startup
```

- App: **http://localhost/** (Nginx :80 → frontend)
- API directly: **http://localhost:8080/** (e.g. `/auth/bootstrap-available`)
- DB: `localhost:5432` (`appdb`, user/pass from `.env`)
- First admin: open `/login` → **Create first admin** (only works while zero developers exist)
- Stop: `docker compose down` (add `-v` to wipe the DB volume and re-run migrations from scratch)

### 8.3 Option B — Hybrid (fast iteration: DB in Docker, apps on host)

```powershell
# 1) DB only
cd d:\VS_stuff\ResearchHub\ResearchHub
docker compose up -d db

# 2) Backend on host
cd .\backend
$env:DB_USER="admin"
$env:DB_PASSWORD="password"
$env:JWT_SECRET="<your base64 secret>"
$env:SPRING_DATASOURCE_URL="jdbc:postgresql://localhost:5432/appdb"   # override the docker hostname `db`
.\gradlew.bat bootRun
# → http://localhost:8080

# 3) Frontend on host
cd ..\frontend
Copy-Item .env.example .env.local
#   set NEXT_PUBLIC_API_URL=http://localhost:8080/api
npm install
npm run dev
# → http://localhost:3000
```

> **CORS gotcha for Option B:** there is **no** `CorsConfiguration` / `@CrossOrigin` / `WebMvcConfigurer` CORS setup anywhere in the backend. A browser calling `http://localhost:8080` from `http://localhost:3000` is cross-origin and will be blocked. To use the hybrid setup you must either:
> - add a Next.js rewrite in `next.config.ts` (`/api/:path*` → `http://localhost:8080/:path*`) and keep `NEXT_PUBLIC_API_URL=/api` (recommended: same-origin, cookies work), **or**
> - add a small `CorsConfigurationSource` bean + `.cors()` in `SecurityConfig`.
>
> Without one of those, use **Option A** (everything behind Nginx) — that's the path the app is designed for.

`NEXT_PUBLIC_API_URL` is **required**: `lib/env.ts` validates it with Zod at import time and throws if missing.

### 8.4 Build / test / quality commands

```powershell
# Backend (Docker must be running for Testcontainers)
cd backend
.\gradlew.bat test
.\gradlew.bat build            # bootJar → build/libs/*.jar
.\gradlew.bat bootRun

# Frontend
cd frontend
npm install
npm run dev                    # localhost:3000
npm run build; npm start       # production (standalone)
npm run lint
npm run type-check             # tsc --noEmit (strict, noUncheckedIndexedAccess, noUnused*)
npm test                       # Vitest
npm run test:coverage
npm run e2e                    # Playwright; auto-starts dev server on :3000
npx playwright install         # one-time browser install
```

### 8.5 Operational gotchas (worth writing on a sticky note)

1. **Nginx TLS vs local** (8.2) — biggest blocker for `docker compose up`.
2. **`.env` user must match the DB volume** — if the volume was initialized with a different `DB_USER`, reset with `docker compose down -v`.
3. **`JWT_SECRET` must be Base64 and ≥32 bytes** or JWT signing throws.
4. **No `/api` prefix in backend controllers** — the prefix exists only at the Nginx / `NEXT_PUBLIC_API_URL` layer.
5. **`anyRequest().hasRole("DEVELOPER")`** — a new endpoint you forget to add to `SecurityConfig` will 403 for everyone except developers.
6. **Fresh DB is empty** (V6 removed demo data); professor accounts start `PENDING` and can't create projects until an admin approves them.
7. **Windows + Podman**: start `podman.socket` before compose; otherwise use Docker Desktop + WSL2.
8. **Password min length** is 8 (login/register/bootstrap).
9. `frontend/README.md` describes a `(public)/` / `(auth)/` route-group structure that **does not exist** — actual routes are flat under `app/`. Trust the filesystem over that section.
10. `app/layout.tsx` reads the locale cookie ⇒ everything is server-rendered on demand (deliberate trade-off, documented in `ARCHITECTURE.md`).

---

## 9. Suggested "get familiar" path (half a day)

1. **Read** the first 6 files in section 7 (~40 min) — you'll know the product, topology, and auth.
2. **Run Option A** with the HTTP-only Nginx fix (~15 min including build), then bootstrap the first admin and walk the onboarding in 6.5. This exercises every layer.
3. **Follow one vertical slice** — "projects": `app/projects/page.tsx` → `components/shared/projects-list.tsx` → `project.service.ts` → `lib/api/client.ts` → `SecurityConfig` → `ProjectController` → `ProjectService` → `ProjectMapper` → `Project` → `V1__init.sql`. Then do the same for "applications".
4. **Try a small change** to validate your mental model, e.g. add a `sort=oldest` branch in `ProjectService.getProjects` (the frontend `ProjectFilters` already has `sort` but it's currently unused) and expose it through the controller. If it flows end-to-end without surprises, you're onboarded.
5. **Run the test suites**: `.\gradlew.bat test` (backend / Testcontainers) and `npm run type-check; npm test` (frontend).

---

## 10. Verified vs. inferred

- **Verified by reading code/config:** all architectural claims, auth/token details, RBAC matrix, routes, migrations, response envelope, error handling, CI, compose service graph, absence of CORS config, Gradle/Java/Node/Docker versions, compose file validity, `main` branch, missing `.env` and `node_modules`.
- **Inferred (not executed):** the exact failure mode of Nginx on a fresh `docker compose up` (deterministic from the missing cert mount + `ssl_certificate` directives) and the CORS block in the hybrid setup (deterministic from the absence of any CORS configuration). Both fixes are given above.

---

_Document generated as an onboarding aid. Last updated: 2026-12-07._

