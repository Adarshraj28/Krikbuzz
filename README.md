# Krikbuzz Live

A full-stack, real-time cricket match centre with AI. Fans follow a continuously simulated demo match ball by ball, predict the next over, compete on a live leaderboard, chat with AI moderation, and ask an AI assistant that answers only from stored match data.

**Stack:** Next.js 15 (App Router) · TypeScript · Tailwind CSS · Framer Motion · Zustand · Socket.IO · Express · PostgreSQL + Prisma · Redis pub/sub · JWT (FAN / ADMIN) · Groq or Gemini with deterministic fallbacks.

---

## Table of contents

1. [What works](#what-works)
2. [Architecture](#architecture)
3. [Project structure](#project-structure)
4. [Quick start](#quick-start)
5. [Environment variables](#environment-variables)
6. [API reference](#api-reference)
7. [WebSocket protocol and replay](#websocket-protocol-and-replay)
8. [Cricket scoring engine](#cricket-scoring-engine)
9. [Predictions and leaderboard](#predictions-and-leaderboard)
10. [Fan chat and moderation](#fan-chat-and-moderation)
11. [AI services and grounding](#ai-services-and-grounding)
12. [Simulator and leader lock](#simulator-and-leader-lock)
13. [Testing and measured results](#testing-and-measured-results)
14. [Deployment](#deployment)
15. [Assumptions and limitations](#assumptions-and-limitations)

---

## What works

- **Live scoreboard** — runs, wickets, overs, run rate, target/required rate, batting and bowling scorecards, partnership, recent balls and last wicket.
- **Ball-by-ball feed** — every delivery persisted in PostgreSQL with a strictly increasing `seq` per match.
- **Automatic demo simulator** — match id `demo`, one delivery every 2.5 s (configurable ≤ 3000 ms), runs with no connected clients, and restarts a fresh cycle automatically when a match ends while `seq` keeps increasing.
- **Real-time delivery** — Socket.IO at path `/ws`, Redis pub/sub for multi-instance broadcast with an in-process fallback, reliable reconnect, missed-ball replay and per-sequence deduplication.
- **Over predictions** — buckets `0-5`, `6-10`, `11+`; one prediction per fan per innings per over; locked automatically when the over starts; scored 10 / 3 / 0 points when the over completes (or the innings ends mid-over).
- **Live leaderboard** — match-specific and global rankings, user rank, points, correct calls and accuracy; refreshed on over completion events.
- **Fan chat** — authenticated fans, 5 messages per 10 seconds per user (Redis-backed, in-memory fallback), AI + rule moderation, HTTP 422 for rejected messages, persisted and broadcast live.
- **AI commentary** — one line per delivery generated asynchronously after the ball is broadcast; grounded validation; deterministic fallback.
- **Ask the Match** — rule-based intent detection + database queries first, optional LLM rephrasing, numeric grounding check, explicit refusal for unavailable or out-of-scope data.
- **Innings summaries** — generated when an innings ends (stored with 3 highlights), refined asynchronously by AI when available.
- **Admin dashboard** — start/stop/tick/reset the simulator, inspect match state and engine memory, view users, moderation log, system health. Every admin route is JWT + ADMIN role protected on the backend.
- **Frontend** — landing, signup/login, dashboard, live match centre, leaderboard, admin. Mobile bottom navigation, desktop sidebar, loading skeletons, empty states, error states, toasts, keyboard-accessible controls and Framer Motion transitions.

---

## Architecture

```
                         ┌──────────────────────────────┐
                         │  Next.js frontend (Vercel)   │
                         │  REST + Socket.IO client     │
                         └──────────────┬───────────────┘
                                        │ HTTPS / WSS (/ws)
                       ┌────────────────▼────────────────┐
                       │  Express + Socket.IO backend    │
                       │  ├─ auth (JWT, bcrypt)          │
                       │  ├─ matches / predictions / chat│
                       │  ├─ admin                       │
                       │  ├─ AI services (provider layer)│
                       │  ├─ async AI queue              │
                       │  └─ simulator worker            │
                       └───┬───────────┬─────────┬───────┘
                           │           │         │
                ┌──────────▼──┐  ┌─────▼────┐ ┌──▼─────────────┐
                │ PostgreSQL  │  │  Redis   │ │ Groq / Gemini  │
                │ (Prisma)    │  │ pub/sub  │ │ (optional;     │
                │ source of   │  │ + rate   │ │ fallbacks used │
                │ truth       │  │ limit    │ │ without keys)  │
                └─────────────┘  └──────────┘ └────────────────┘
```

**Delivery pipeline** (`backend/src/simulator/service.ts`):

1. Simulator (or admin tick) produces a delivery.
2. Transaction locks the match row (`SELECT … FOR UPDATE`).
3. Delivery is validated by the pure scoring engine.
4. Next `seq` is assigned (`lastSeq + 1`).
5. Ball is inserted into `Ball` (immutable delivery record).
6. `Match` state is updated (score, wickets, legal balls, innings, engine memory).
7. Over predictions are scored when the over completes.
8. Innings summary is created if the innings ended.
9. Commit → event published through Redis → Socket.IO clients receive it.
10. AI commentary runs in the background queue and publishes a `commentary` update.

The AI is never awaited before broadcasting a ball.

**Data model** (`backend/prisma/schema.prisma`): `User`, `Match`, `Ball`, `Prediction`, `ChatMessage`, `InningsSummary`, `SimulatorLock`.
Constraints: unique `(matchId, seq)` on `Ball`; unique `(userId, matchId, cycle, innings, over)` on `Prediction`; unique `(matchId, cycle, innings)` on `InningsSummary`; cascade deletes from `Match`/`User`; indexes for replay, current-cycle queries and leaderboard aggregation.

**Demo cycle:** `Match` has a `cycle` counter. When the demo match finishes, the next simulator tick starts a new cycle (fresh innings 1, same match id) and `lastSeq` keeps increasing so reconnecting clients never regress. `cycle` is included in prediction and summary uniqueness so every cycle has clean state.

---

## Project structure

```
krikbuzz-live/
  frontend/
    app/                  # landing, login, signup, dashboard, matches/[id], leaderboard, admin
    components/           # AppShell, Scoreboard, BallFeed, PredictionPanel, ChatPanel, AskPanel, ...
    hooks/useMatchSocket.ts
    stores/               # authStore, matchStore, toastStore (Zustand)
    lib/                  # api client, types, formatting
  backend/
    prisma/               # schema + migrations + seed entry
    src/
      auth/               # signup/login service + routes
      matches/            # match queries, serializers, routes
      simulator/          # generator, delivery pipeline, worker + lease
      websocket/          # Socket.IO server + replay protocol
      predictions/        # prediction service, leaderboard, routes
      chat/               # chat service + routes
      ai/                 # provider layer, commentary, ask, moderation, summary, grounding
      admin/              # admin routes
      middleware/         # auth, error handling, rate limiter
      workers/aiQueue.ts  # async AI job queue
      config/             # env, prisma, redis, logger
      cricket/            # pure scoring engine, scorecard builder, squads
      realtime/bus.ts     # Redis pub/sub event bus with local fallback
      seed.ts             # idempotent seed (demo match, admin, listings)
      app.ts / server.ts
    tests/                # unit, contract, realtime, predictions, chat, AI, load, multi-instance
  scripts/local-services.mjs  # local PostgreSQL (embedded) + Redis for dev/test
  docker-compose.yml
  render.yaml
  vercel.json
  .env.example
```

---

## Quick start

### Prerequisites

- Node.js 20+ (tested on Node 24)
- PostgreSQL and Redis — either via Docker, or the bundled local service script

### Option A — Docker Compose (PostgreSQL + Redis + backend + frontend)

```bash
cp .env.example backend/.env         # set JWT_SECRET, ADMIN_PASSWORD, optional AI keys
docker compose up --build
```

Open http://localhost:3000. The backend runs migrations on start and seeds the demo match + admin account.

### Option B — Local development (no Docker)

This repository includes a local helper that starts project-local PostgreSQL 18 (via `embedded-postgres`) and a Redis binary in `tools/redis`.

```bash
# 1. Install dependencies
npm install
npm --prefix backend install
npm --prefix frontend install

# 2. Start PostgreSQL (127.0.0.1:5432, user/password: postgres/postgres, DBs: krikbuzz, krikbuzz_test) and Redis (127.0.0.1:6379)
npm run services          # keep this terminal open

# 3. Prepare database (in a second terminal)
npm --prefix backend exec prisma migrate deploy

# 4. Start backend (http://localhost:4000) and frontend (http://localhost:3000)
npm run dev:backend
npm run dev:frontend
```

Backend `.env` (already present for local dev; see `.env.example`) and `frontend/.env.local` (`NEXT_PUBLIC_API_URL=http://localhost:4000`) are preconfigured for this setup.

**Seeded admin (local defaults):** `admin@krikbuzz.local` / `admin12345` (override with `ADMIN_EMAIL` / `ADMIN_PASSWORD`). Change these in production. Fans can sign up from `/signup`.

**Redis binary note:** `tools/redis/redis-server.exe` is a local Windows Redis build from the tporadowski/redis project and is gitignored. If it is missing, the helper prints a warning and the backend runs in single-instance fallback mode (in-process bus + in-memory rate limiter). Install Redis or use Docker for full pub/sub.

---

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` in deployed environments |
| `PORT` | `4000` | Backend HTTP + WebSocket port |
| `DATABASE_URL` | — | PostgreSQL connection string (Neon, Render, Railway, Docker, local) |
| `REDIS_URL` | — | Redis URL for pub/sub + rate limiting. Empty → in-process fallback (single instance) |
| `JWT_SECRET` | dev value | HMAC secret for JWTs — use a long random value in production |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed browser origins |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@krikbuzz.local` / `admin12345` | Admin account seeded at boot |
| `SIMULATOR_AUTOSTART` | `true` | Start the demo simulator worker |
| `SIMULATOR_INTERVAL_MS` | `2500` | Delay between deliveries (capped at 3000 ms) |
| `AI_PROVIDER` | auto | `groq`, `gemini`, or `none`; auto-detects from keys when empty |
| `GROQ_API_KEY` / `GROQ_MODEL` | — / `llama-3.1-8b-instant` | Groq provider |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | — / `gemini-2.0-flash` | Gemini provider |
| `AI_TIMEOUT_MS` | `4000` | Timeout for AI calls; failures fall back deterministically |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Frontend → backend base URL (frontend `.env.local`) |

With no AI key, the app is fully functional using deterministic commentary, rule-based moderation, and database-built Ask the Match answers. Add a key to enable LLM phrasing.

---

## API reference

Base URL: `http://localhost:4000`. JSON in, JSON out. Authenticated routes expect `Authorization: Bearer <token>`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | — | Returns `{"status":"ok"}` |
| POST | `/api/auth/signup` | — | `{email, password, name}` → `201 {token, user}` (always creates `FAN`) |
| POST | `/api/auth/login` | — | `{email, password}` → `200 {token, user}`; `401` on bad credentials |
| GET | `/api/auth/me` | FAN/ADMIN | Current user from DB |
| GET | `/api/matches` | — | `{matches: [...]}` — live, upcoming and completed matches |
| GET | `/api/matches/:id` | — | Match centre snapshot: match, scorecard, summaries, recent balls, `lastSeq`, `predictionWindow` |
| GET | `/api/matches/:id/balls?since=<seq>` | — | `{balls: [...]}` with `seq > since` in ascending order (newest 200 when `since` is omitted) |
| GET | `/api/matches/:id/summaries` | — | Stored innings summaries |
| POST | `/api/matches/:id/predictions` | FAN | `{innings, over, bucket}` → `201 {prediction}` |
| GET | `/api/matches/:id/predictions` | FAN | My predictions for the current cycle + current prediction window |
| GET | `/api/matches/:id/leaderboard` | optional | `{leaderboard, global, userRank, cycle, updatedAt}` |
| GET | `/api/matches/:id/chat?limit=50` | — | Recent approved messages |
| POST | `/api/matches/:id/chat` | FAN | `{text}` → `201 {message}`; `422` rejected; `429` rate limited |
| POST | `/api/matches/:id/ask` | optional | `{question}` → `{answer, source, intent}` |
| POST | `/api/matches/:id/simulate` | ADMIN | `{action: "start" \| "stop" \| "reset" \| "tick", delivery?}` → `{ok: true, ...}` |
| GET | `/api/admin/users` | ADMIN | Users list |
| GET | `/api/admin/chat?status=&matchId=` | ADMIN | Moderation log (approved + rejected) |
| GET | `/api/admin/matches/:id/state` | ADMIN | Match state + engine memory |
| GET | `/api/admin/health` | ADMIN | DB, Redis, AI queue, simulator status, counts |

Additional fields beyond the required contract are additive; the required keys (`status`, `token`, `user`, `balls`, `answer`, `prediction`, etc.) always match the contract.

Error format: `{error: "CODE", message: "Human readable", details?, issues?}`. Common codes: `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `MATCH_NOT_FOUND` (404), `ALREADY_PREDICTED` (409), `OVER_LOCKED` (409), `MATCH_NOT_LIVE` (409), `MESSAGE_REJECTED` (422), `RATE_LIMITED` (429).

### Prediction example

```bash
TOKEN=$(curl -s -X POST http://localhost:4000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"fan@example.com","password":"password123"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

curl -X POST http://localhost:4000/api/matches/demo/predictions \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"innings":1,"over":15,"bucket":"6-10"}'
```

`over` is the 0-indexed over number, identical to `Ball.over`. The UI always targets the next over returned by `predictionWindow`. Any over that has not yet started in the current innings can be predicted; it locks when its first ball is persisted. Duplicate attempts return `409 ALREADY_PREDICTED`.

### Admin simulation example

```bash
curl -X POST http://localhost:4000/api/matches/demo/simulate \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"action":"tick","delivery":{"batsmanRuns":4,"extras":0,"extraType":"none","wicket":false}}'
```

`delivery` is optional for `tick`; when omitted a random delivery from the simulator probability model is used.

---

## WebSocket protocol and replay

- **Engine:** Socket.IO at path `/ws` (also accepts polling as a fallback; WebSocket is preferred).
- **Connection:** `/ws?matchId=<id>&since=<seq>` — via Socket.IO client `query: { matchId, since }`. An optional `token` (`auth.token` or query) is validated when supplied; an invalid token is rejected. Unknown match ids are rejected with `MATCH_NOT_FOUND`.
- **Event name:** `event`. Every payload has a `type`.

Ball event (required contract fields in **bold**):

```json
{
  "type": "ball",
  "seq": 42,
  "matchId": "demo",
  "innings": 1,
  "over": 6,
  "ball": 6,
  "totalRuns": 4,
  "batsmanRuns": 4,
  "extras": 0,
  "extraType": "none",
  "wicket": false,
  "wicketType": null,
  "batsman": "Arjun Mehta",
  "bowler": "Sanjay Balaji",
  "commentary": "Sanjay Balaji to Arjun Mehta, FOUR! ...",
  "commentarySource": "fallback",
  "createdAt": "2026-12-21T18:30:00.000Z",
  "score": { "totalRuns": 63, "wickets": 2, "legalBalls": 42, "overs": "7.0", "currentInnings": 1, "status": "LIVE", "cycle": 1 }
}
```

`totalRuns` on the ball event is the runs scored on that delivery (bat + extras); `score` carries the team total after the ball.

Other events: `commentary` (`seq`, `commentary`, `commentarySource`), `chat` (`message`), `over_complete` (`innings`, `over`, `runs`, `predictionsScored`), `innings_end` (`summary`), `innings_summary` (AI-refined), `match_end` (`resultText`), `reset` (`match`), and per-socket `replay_complete` (`since`, `lastSeq`, `missed`).

**Replay algorithm (server, per socket):**

1. Subscribe to the match's live bus events **first** and buffer them while replaying.
2. Read persisted balls with `seq > since` from PostgreSQL in ascending order and send them (`replayed: true`).
3. Drain buffered live events in arrival order, skipping any ball with `seq <= lastSeq` (dedupe).
4. Switch to live mode and emit `replay_complete`.

Example: a fan disconnected after seq 25. Balls 26–30 occur. Reconnecting with `since=25` delivers 26, 27, 28, 29, 30 in order, then continues live with no duplicates or gaps. The browser store additionally deduplicates by `seq` and re-syncs the full scorecard on `replay_complete` and every ball.

**Scaling:** each backend instance publishes to Redis channel `krikbuzz:events:<matchId>` and pattern-subscribes to all match channels; the event is fanned out to local sockets. Without Redis the bus falls back to an in-process emitter (single instance only). Connection payloads are small; chat rate limiting uses Redis so limits hold across instances.

---

## Cricket scoring engine

Pure module: `backend/src/cricket/engine.ts` (no I/O, unit tested).

- Legal deliveries increment `legalBalls`; wides and no-balls do **not**.
- Wides: `batsmanRuns = 0`, `extras ≥ 1`, runs added, not a legal ball.
- No-balls: `extras ≥ 1` plus optional bat runs, not a legal ball.
- Byes / leg-byes: legal ball, bat runs 0, extras added.
- Wickets increment `wickets`; a wicket delivery cannot carry bat runs or be a wide/no-ball (simulator constraint) and the incoming batter replaces the striker.
- Overs are formatted from legal balls only: `formatOvers(7) === "1.1"` — never decimal overs.
- `runRate = totalRuns / (legalBalls / 6)`, rounded to 2 decimals; required run rate uses balls remaining.
- Innings ends on `legalBalls === overs × 6`, all out (`maxWickets`), or when the chasing side reaches `target` (`firstInningsRuns + 1`).
- Strike rotates on odd bat runs and odd byes/leg-byes, not on wides; it also rotates at the end of each over, and the bowler changes.
- Scorecards, partnerships, fall of wickets, batting/bowling figures and recent-ball labels are derived from stored deliveries (`backend/src/cricket/scorecard.ts`).

---

## Predictions and leaderboard

- Buckets: `0-5`, `6-10`, `11+` based on total runs in the over (including extras).
- Exact bucket: **10 points**. Adjacent bucket (one step in order `0-5 ↔ 6-10 ↔ 11+`): **3 points**. Otherwise 0.
- One prediction per user per match cycle/innings/over (unique constraint + row-locked transaction).
- Locking: rejected with `409 OVER_LOCKED` once any ball of that over (or later) exists. There is no edit route.
- Scoring runs inside the delivery transaction when the over completes, or when the innings ends mid-over (partial over is scored by its actual runs).
- Leaderboard aggregates scored and pending predictions per user: `totalPoints`, `correctPredictions` (points > 0), `exactPredictions`, `totalPredictions`, `scoredPredictions`, `accuracy` (correct / scored). Ties share a rank. The client refreshes on `over_complete`.

---

## Fan chat and moderation

- Authentication required (`401` otherwise).
- Rate limit: **5 messages per 10 seconds per user** (`429` with `Retry-After`). Attempts that are later rejected by moderation also count.
- Moderation: local rule list (profanity, abuse, threats, links/spam, repeated-character spam) runs first; then the AI classifier (`SAFE`/`UNSAFE`) with a 2.5 s timeout when a provider is configured. If AI is unavailable or errors, the message is allowed after passing the local rules (fail-safe) — abuse is still blocked by rules.
- Rejected messages return **HTTP 422** (`MESSAGE_REJECTED`), are not broadcast, and are stored with `REJECTED` for the admin moderation log.
- Approved messages are persisted, published on the bus and broadcast as `chat` events with username and timestamp. Live updates never wait for moderation of other messages.

---

## AI services and grounding

All providers implement one interface (`backend/src/ai/provider.ts`): `generate({system, prompt, maxTokens, timeoutMs})`. Groq and Gemini are included; `AI_PROVIDER=none` or missing keys use deterministic fallbacks. Tests can inject a provider.

| Service | Behaviour | Fallback |
| --- | --- | --- |
| **Commentary** | One short line per delivery from the delivery facts only. Runs in the async queue after broadcast. | Deterministic phrase bank with team score |
| **Ask the Match** | Rule-based intent detection → queries the database → builds a verified answer. Optionally asks the LLM to rephrase; the answer is rejected if it contains any number not present in the verified facts. | Verified database answer |
| **Moderation** | Local rules, then AI SAFE/UNSAFE classification with timeout | Local rules only |
| **Innings summary** | AI returns JSON `{summary, highlights[3]}`, validated against the innings facts; stored and broadcast | Deterministic summary + 3 highlights |

**Ask the Match** supports: top scorer, a named batter's runs, current batter, wickets fallen, current/required run rate, runs needed / target, current batsmen, current bowler, partnership, boundaries, extras, last ball, innings summary, match result, and player info. Out-of-scope questions (other tournaments, weather, predictions about the future, personal details) return exactly: `The match data does not contain the answer to that question.` Missing data (for example a chase target before the second innings) is reported as unavailable rather than guessed.

---

## Simulator and leader lock

- Demo match `demo`: Mumbai Titans vs Chennai Chargers, 20 overs, 10 wickets.
- Probability model (`backend/src/simulator/generator.ts`): wide ~2.5%, no-ball ~1.8%, bye ~0.8%, leg-bye ~2%, wicket ~4.5% of legal balls, otherwise 0/1/2/3/4/6 with T20-like frequencies. All generated deliveries pass the same validation as admin ticks.
- The worker ticks every `SIMULATOR_INTERVAL_MS` (default 2500 ms, capped at 3000 ms).
- **Leader election:** before each tick the worker claims/renews a lease row in `SimulatorLock` (`INSERT … ON CONFLICT DO UPDATE … WHERE ownerId = mine OR expiresAt < now`), lease 6 s. Only the lease holder simulates, so multiple backend instances do not create duplicate balls.
- When a match completes, the next tick resets to a new cycle (`cycle + 1`, `seq` continues increasing).
- Admin endpoint `POST /api/matches/:id/simulate` controls `start`, `stop`, `reset` and `tick`. `tick` also works while the worker is stopped.

---

## Testing and measured results

```bash
npm --prefix backend test
```

The suite runs against the dedicated `krikbuzz_test` database (reset and migrated automatically) and local Redis. 7 test files, **51 tests, all passing**:

| File | Covers |
| --- | --- |
| `tests/engine.test.ts` | Delivery validation, wides/no-balls/byes/leg-byes, wickets, over completion, innings/chase end, overs formatting, run rate, prediction scoring, strike rotation, labels, generator validity over 4000 seeded deliveries |
| `tests/auth.test.ts` | Health contract, signup (role escalation ignored, hashed password), duplicate/invalid input, login, invalid credentials, `/me`, 401/403/200 admin protection, matches list |
| `tests/realtime.test.ts` | Increasing seq, broadcast order, DB persistence, required event fields, score calculation, extras/wicket pipeline, scorecard accounting, over completion event, disconnect + reconnect replay, live-vs-replay race without duplicates, invalid match/token rejection |
| `tests/predictions.test.ts` | Auth + validation, duplicate rejection, locking after over start, exact/adjacent/miss scoring, leaderboard values and rank, userRank, global board, next-over acceptance, innings-ending partial over scoring |
| `tests/chat.test.ts` | Auth requirement, clean message persisted + broadcast, 422 for abuse/spam without broadcast, AI moderation rejection, provider-down fallback, 5-per-10s rate limit with `Retry-After` |
| `tests/ai.test.ts` | Grounded Ask answers for each supported statistic, refusals for out-of-scope questions, hallucinated numbers rejected, grounded rephrasing accepted, async commentary with a slow provider (ball broadcast is not delayed), fallback commentary, innings summary, match end + auto reset, AI summary refinement |
| `tests/load.test.ts` | 50 simultaneous WebSocket clients; two real backend processes sharing Redis and PostgreSQL |

**Measured load results (local Windows machine, PostgreSQL 18 + Redis on localhost):**

- **50 simultaneous clients × 10 balls = 500 deliveries**: all clients received every ball in order with no duplicates. Client-side latency from tick start to WebSocket receipt (final test run): **p50 22 ms, p95 34 ms, p99 35 ms, max 35 ms** (target: < 1000 ms). Earlier runs measured 19–29 ms; run-to-run variation is a few milliseconds.
- **Reconnection under load**: 10 of the 50 clients disconnected mid-stream, 3 balls were bowled, and each reconnected client received exactly the 3 missed balls in order, then live balls.
- **Multi-instance** (two backend processes, both connected to Redis, simulator off in instance B; final run):
  - ball produced on instance A → client on A: **14 ms**
  - ball produced on instance A → client on B (via Redis pub/sub): **13 ms**
  - ball produced on instance B → client on A: **61 ms** (earlier run: 165 ms; includes first-request connection overhead)
  - reconnect to the other instance with `since` replayed the missed ball from PostgreSQL.

These numbers cover 50 clients and two instances. **No claim is made for 100,000 concurrent users**; that would require a dedicated load-testing campaign (see limitations).

---

## Deployment

### Frontend — Vercel

- Root directory `frontend` (or use the included `vercel.json`).
- Environment variable: `NEXT_PUBLIC_API_URL=https://<your-backend-domain>`.
- Build: `npm run build`; start: `next start` (or Vercel default).
- `frontend/Dockerfile` is provided for container hosting.

### Backend — Render / Railway / Fly.io

- Use `render.yaml` (Render Blueprint) or create a Node web service with root `backend`:
  - Build: `npm ci && npx prisma generate && npm run build`
  - Start: `npx prisma migrate deploy && node dist/server.js`
  - Health check: `/api/health`
- Environment:
  - `DATABASE_URL` → Neon PostgreSQL (or any managed PostgreSQL)
  - `REDIS_URL` → Render Redis / Upstash (required for multi-instance Socket.IO and distributed rate limits)
  - `JWT_SECRET` → long random string
  - `CORS_ORIGINS` → your Vercel domain (comma separated)
  - `ADMIN_EMAIL`, `ADMIN_PASSWORD` → your admin credentials
  - Optional AI: `AI_PROVIDER=groq`, `GROQ_API_KEY` (or `AI_PROVIDER=gemini`, `GEMINI_API_KEY`)
- WebSockets work on Render/Railway web services over normal TLS (`wss://`). Ensure sticky sessions or a single instance if you disable Redis; with Redis pub/sub any instance can serve any socket.
- `backend/Dockerfile` runs migrations and starts the server.

### Database migrations

Migrations live in `backend/prisma/migrations` and are applied with `npx prisma migrate deploy`. The initial migration creates all tables, enums, indexes and constraints; the boot seed is idempotent (admin account, demo match, sample upcoming/completed listings).

---

## Assumptions and limitations

- **Demo teams/players** are fictional squads defined in `backend/src/cricket/scorecard.ts` / teams data. Upcoming and completed sample matches are listing content only; the live engine runs on `demo`.
- **Prediction window:** any over in the current innings that has not started can be predicted (meeting the "locks when the over begins" rule). The UI focuses on the next over. `over` is 0-indexed and matches `Ball.over`.
- **Scoring on innings end:** if an innings ends mid-over (all out), predictions for that partial over are scored using the runs actually scored in it.
- **Demo resets:** when a completed demo match is recycled, `cycle` increments; predictions, summaries and scorecards are scoped per cycle, while `Ball.seq` keeps increasing across the whole match id so reconnect cursors stay valid. Ball history from earlier cycles remains in the database and is returned by `/balls?since=`.
- **Chat moderation without an AI key** relies on a local rule list. With a key, the AI classifier adds a second layer. If the provider is down, local rules still block abuse and clean messages are allowed so chat stays usable.
- **Socket.IO path:** `/ws` is the Socket.IO endpoint (clients use `io(url, { path: '/ws', query: { matchId, since } })`). A raw non-Socket.IO WebSocket client will not complete the Engine.IO handshake.
- **WebSocket fan-out** is done per socket through an in-process listener on the Redis-fed bus. This is correct and fast for the tested scale; for very large single-instance connection counts, switching to Socket.IO rooms/adapters would reduce per-connection overhead.
- **AI commentary/summary jobs** run in an in-process queue. If the process crashes mid-job, the ball keeps its deterministic fallback commentary (the delivery itself is already persisted and broadcast).
- **Scale:** the system is designed with horizontal scaling in mind (Redis pub/sub, row locks, indexes, stateless auth), but only 50 clients and two backend instances were measured. 100k concurrent fans is not claimed.
- **Local helper binaries** (`tools/`) are for development on Windows only and are gitignored; production uses managed PostgreSQL and Redis.

---

## License

Private project — all rights reserved.
