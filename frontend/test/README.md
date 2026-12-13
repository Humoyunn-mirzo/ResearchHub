# Frontend tests

Vitest + Testing Library. Config: `vitest.config.ts` (jsdom, `test.env` sets
`NEXT_PUBLIC_API_URL=/api`), setup: `vitest.setup.ts`, shared helpers and
fixtures: `test/utils.tsx`, `test/fixtures.ts`.

```bash
npm test            # watch mode
npm run test:run    # single run (CI)
npm run test:coverage
```

Test types used here:

- **Unit / domain** — pure functions and zod schemas (`test/policies`, `test/domain`).
  No React, no auth store.
- **Service** — `core/services/*` with `@/lib/api` and `@/lib/auth` mocked
  (`vi.mock` + `vi.hoisted`). Asserts what we send to the backend and what we
  return to the UI.
- **Integration-ish** — `lib/api/client.ts` driven through a fake axios adapter:
  interceptors, 401 refresh + replay, error → `DomainError` mapping. No network,
  no msw.
- **Store** — the Zustand auth store (singleton reset in `beforeEach`, real
  `localStorage` via jsdom).
- **Component** — `renderWithProviders` from `test/utils.tsx` (QueryClient with
  retries off, English locale).

Notes:

- Playwright specs live in `e2e/*.spec.ts` and are intentionally excluded from
  Vitest (`include: ['**/*.test.{ts,tsx}']`).
- Coverage thresholds live in `vitest.config.ts`; bump them as suites are added
  (`lib/**` hooks, pages and `core/services/*` not covered yet).
- `client.ts` intentionally leaves `Content-Type` unset for `FormData` uploads;
  axios may add a placeholder for POST/PUT/PATCH at the adapter boundary, so
  assert "not application/json" rather than "undefined".
