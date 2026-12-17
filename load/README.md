# Load tests

[k6](https://k6.io) scenarios, run in Docker against the compose stack. Results and what
they mean are in [docs/performance.md](../docs/performance.md).

| Scenario    | What it does                                                                                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api.js`    | A normal busy hour: 200 tenants listing, opening, commenting on and reporting requests, plus 12 staff on lists and the dashboard. Fails if more than 1% of requests fail, reads p95 ≥ 300 ms or writes p95 ≥ 500 ms. |
| `stress.js` | Raises the request rate from 50 to 1,600 a second, to find where the API slows down.                                                                                                                                 |
| `photos.js` | 30 tenants uploading 600 KB photos while 150 browse: shows whether photo processing slows everyone else down.                                                                                                        |

## Running

1. Start the stack: `docker compose up -d --build` (one API instance), or
   `docker compose -f docker-compose.yml -f docker-compose.scale.yml up -d --build`
   (three instances behind the gateway, plus two photo workers).
2. Create load test accounts (500 tenants, 2,000 requests, 6 staff, in their own building).
   This writes signed sessions to `load/.tokens.json`, which is git-ignored:

   ```bash
   DATABASE_URL=postgres://building_desk:building_desk@localhost:5432/building_desk \
   JWT_SECRET=local-demo-secret-change-me-0123456789abcdef DEMO_MODE=true \
   ACCESS_TOKEN_TTL_SECONDS=7200 pnpm --filter @building-desk/api load:seed
   ```

3. Run a scenario: `load/run.sh api` (one instance) or `load/run.sh api http://gateway:3000`.
   Summaries go to `load/results/`.
4. Remove the load test data: add `--reset` to the command in step 2.

The seed only runs with `DEMO_MODE=true`, so it cannot be pointed at a real deployment by
mistake. The test accounts have no password and cannot sign in.
