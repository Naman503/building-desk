# Performance and scaling

How Building Desk behaves under load, what was changed after measuring, and what would be
next. All numbers come from the k6 scenarios in [`load/`](../load/README.md), run on one
laptop (Apple M4, Docker with 10 CPUs). k6, Postgres, the gateway and every API instance
share that machine, so the ceilings below are the laptop's as much as the code's.

## Summary

|                                                        | Result                                                                                                                                 |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Busy hour (200 tenants, 12 staff, about 40 requests/s) | 0 errors. One instance: reads p95 15 ms, writes p95 21 ms. Three behind the gateway: 31 ms and 38 ms (one extra hop).                  |
| Capacity, lists                                        | One instance saturates near **490 requests/s**. Three instances serve **600/s** with a 52 ms median, where the laptop runs out of CPU. |
| Photo uploads during browsing                          | Upload p95 **3.5 s → 0.74 s**, browsing p95 **366 → 279 ms** after moving photo processing to a queue.                                 |
| Portal, 300 openings/s, empty cache                    | p95 **992 ms → 3 ms** after compressing files once at build time.                                                                      |
| Data per screen                                        | A 50-item request list is 11.5 KB as JSON, **1.7 KB** gzipped, and **0 bytes** when unchanged (304).                                   |

For scale: 5,000 tenants opening the app three times a day, five requests each, is about
75,000 requests a day, under 1 request/s on average and perhaps 20/s at the busiest
moment. One instance has more than 20 times that in headroom. Several instances are there
so that one can fail or be redeployed without anyone noticing, not for capacity.

## Architecture under load

```
phones, browsers ──► gateway (nginx) ──► API instance × N ──► Postgres
                                                               ▲
                                    photo worker × M ──────────┘ (queue, LISTEN/NOTIFY)
                                    S3-compatible storage (photos)
```

- **Stateless API instances.** Everything shared lives in Postgres: data, live updates
  (LISTEN/NOTIFY), rate limits (`rate_limits` table) and the photo queue. Any instance can
  serve any request, including a live-update stream, and one can stop at any time.
- **Gateway** (`gateway/nginx.conf`, `docker-compose.scale.yml`): sends each request to
  the instance with the fewest open requests, keeps connections to the instances open,
  finds instances through Docker DNS (a new one gets traffic within seconds), tries a read
  on another instance if one fails, rate-limits floods per client IP (300 requests/s,
  generous for phones sharing a carrier IP; the API keeps tighter per-user limits), keeps
  live-update streams unbuffered, and accepts 8 MB bodies only on the upload route. The
  portal's API calls go through it too, on an internal listener that keeps the browser's
  address as the client IP.
  In production a managed load balancer (AWS ALB, Cloud Run, a Kubernetes ingress) takes
  this role with the same rules.
- **Start-up**: migrations and the demo seed take a Postgres advisory lock, so instances
  starting together do not race.
- **Photo queue**: uploads check only the image header while the tenant waits, store the
  original privately and return at once with the photo "processing". Workers claim a job in
  a short transaction (`FOR UPDATE SKIP LOCKED`, so any number can run and none takes the
  same photo) that leases it for 5 minutes, and do the slow work outside any transaction.
  A worker that dies loses its lease and another takes the job; a failed attempt is retried
  after 15 s, doubling up to 30 minutes, and the photo is removed after 8 attempts. An hourly
  sweep deletes private originals left behind by a crash. Workers run inside the API by
  default (one command for development) or as their own processes (`PHOTO_WORKER=off` plus
  `src/worker.ts`, which need S3 and refuse to start without it).
  The portal and app show a "Preparing…" tile until the photo is ready.

## Measurements

### Busy hour (`load/api.js`)

200 tenants (ramping up over 30 s, 2 minutes at peak) list, open, comment on and report
requests; 12 staff use filtered lists and the dashboard. Thresholds: under 1% failed,
reads p95 under 300 ms, writes p95 under 500 ms.

| Setup                     | Requests | Failed | Reads p95 | Writes p95 |
| ------------------------- | -------- | ------ | --------- | ---------- |
| One instance              | 7,081    | 0      | 15.3 ms   | 21.1 ms    |
| Three instances + gateway | 7,203    | 0      | 31.0 ms   | 37.7 ms    |

The gateway spread that run evenly: 2,462 / 2,417 / 2,415 requests per instance.

### Capacity (request list at a fixed rate)

| Rate  | One instance                           | Three instances + gateway                                 |
| ----- | -------------------------------------- | --------------------------------------------------------- |
| 200/s | median 4 ms, p95 25 ms                 | median 5 ms, p95 25 ms                                    |
| 400/s | median 6 ms, p95 331 ms                | median 7–11 ms, p95 231 ms to 1.1 s (varies between runs) |
| 600/s | saturated: 490/s served, median 916 ms | 593/s served, median 52 ms, p95 385 ms                    |
| 800/s | —                                      | saturated at about 600/s                                  |

At 800/s Postgres used about 3 CPUs, each instance about 1.25, k6 and the gateway about 1
more: the laptop was full. On separate machines the next limit would be Postgres CPU.

### Photo uploads while browsing (`load/photos.js`)

30 tenants upload 600 KB photos (the size the app sends) every few seconds while 150
tenants browse.

| Setup                                         | Browsing p95 | Upload p95 |
| --------------------------------------------- | ------------ | ---------- |
| Processing inside the upload request (before) | 366 ms       | 3.52 s     |
| Queue, worker inside the one API process      | 517 ms       | 0.73 s     |
| Queue, two separate workers, three instances  | **279 ms**   | **0.74 s** |

The queue makes uploads fast on its own. Taking processing out of the API processes is
what keeps browsing fast. The queue was empty a few seconds after the run.

### Portal (`load/portal.js`)

300 staff a second open the portal with an empty cache (the page, then its script and
styles).

|                                       | p95    | Requests/s |
| ------------------------------------- | ------ | ---------- |
| nginx compressing on the fly (before) | 992 ms | 1,050      |
| Files compressed once at build time   | 3 ms   | 1,200      |

First load is 160 KB of gzipped script. The six pages load on first visit (1–17 KB each),
and hashed files are cached for a year, so returning staff download only the page itself.

## What was changed after measuring

| Finding                                                                          | Change                                                                                                                                      |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Rate limits lived in each process: three instances allowed three times the limit | Shared counts in Postgres                                                                                                                   |
| Photo processing (about 150 ms of CPU) ran inside the upload request             | Background queue with separate workers                                                                                                      |
| Every request ran three queries just to check the session                        | One query, still uncached: a disabled account or a signed-out session stops working on the next request. 400/s p95 fell from 522 to 231 ms. |
| nginx compressed the portal script for every visitor                             | Compressed once at build time                                                                                                               |
| JSON sent uncompressed, unchanged data sent again                                | gzip, ETags and 304 responses                                                                                                               |

## Slow and offline connections

The tenant app is built to keep working on a poor connection:

- **The interface and the 3D building cost no data.** Screens, icons and the building
  drawing ship inside the app and are drawn on the phone (react-native-svg). Only request
  data and photos come over the network.
- **Data saver** (Profile → Data saver: Auto, On or Off). Auto turns on for 2G/3G, or when
  recent responses are slow (median over 1.5 s). Then photos show as "Tap to load" tiles
  instead of downloading, new photos are sent at 1280 px instead of 2048 px, they go after
  the report itself, and data already on screen is reused for 75 s instead of 15 s before it is fetched
  again. A banner says why.
- **Offline reports**: a report made offline waits in an outbox and is sent when the
  connection returns. Its idempotency key makes sure a retry never creates a second one.
- **Small responses**: gzip and 304s, as above.

## What would come next

None of this is needed at 5,000 tenants. In the order it would become worth doing:

1. **A connection pooler** (PgBouncer) once there are more than about ten instances: each
   instance holds up to 10 Postgres connections.
2. **A bigger Postgres, then a read replica** for lists and the dashboard. Writes are a
   small share of traffic.
3. **Partitioning `request_events` by month**, the table that grows fastest, so old
   timelines stay cheap to keep.
4. **Sharding by building.** Every query is already scoped to one building, so
   `building_id` is a natural shard key (for example with Citus). That point is millions
   of tenants away: 5,000 tenants make about 30,000 requests and 300,000 timeline events a
   year, which one Postgres holds easily.
5. **A CDN in front of the portal and photo thumbnails.** Thumbnails would need signed,
   short-lived URLs, because photos are served only to people who may see the request.
