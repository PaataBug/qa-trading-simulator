# One confirmation, two orders?

[Compare the two runs](https://paatabug.dev/#compare) · [Read the investigation](https://paatabug.dev/investigation/) · [Open the failing assertion](automation/tests/order-retry.spec.ts#L27) · [Follow the evidence](automation/assertions/order-integrity.ts)

I submitted one instruction to buy 100 units in a fictional trading simulator. The server accepted it. The browser timed out before it received confirmation, and a retry created a second order. The position showed **+100**. Another **100 units** were still open.

I would hold this retry path until the same instruction reliably returns the first accepted order ID. Checking the position alone would have missed the defect.

| After the retry | Corrected | Defective |
| --- | ---: | ---: |
| Distinct accepted order IDs for A17 | 1 | 2 |
| Units filled | 100 | 100 |
| Units still open | 0 | 100 |
| Net position | +100 | +100 |

## Reproduce the case

Use a clean Git clone, Node.js 24 with npm, and a local Docker engine running Linux containers with Compose v2. Leave `127.0.0.1:4194` free. The runner uses the `desktop-linux` Docker context by default. If your local engine uses a different name, set `LAB_CONTEXT` to that name. The first run may need to pull the pinned images.

```sh
git clone https://github.com/PaataBug/qa-trading-simulator.git
cd qa-trading-simulator
npm ci
npx playwright install chromium
```

### 1. Check the corrected behavior

```sh
npm run test:retry
```

Expect **two passes**. Both attempts resolve to the same order ID. The retry returns the original order, one fill is recorded and nothing remains open.

### 2. Demonstrate the defect

This command deliberately **fails twice and exits with code 1**. Run it separately after the first command finishes.

```sh
npm run demo:retry
```

Look for `A17 must resolve to one distinct accepted order` at [line 27](automation/tests/order-retry.spec.ts#L27). Each run should report **expected 1, received 2**. An earlier failure, a missing observation or a timeout during setup leaves the result inconclusive.

## How I know the first order was accepted

1. The [browser steps](automation/pages/trading-desk.ts) submit A17 once and retry once.
2. An [independent PostgreSQL read](automation/database/order-evidence.ts) checks for the first accepted order before both the 3,000 ms deadline and the observed browser timeout.
3. The [fixture](automation/fixtures/trading.fixture.ts) collects the browser, API and ledger records. The [assertion helper](automation/assertions/order-integrity.ts) checks timing, request details, orders and fills before the test counts distinct IDs.

Each command creates a disposable Compose project and removes its containers and volumes on completion. Local evidence stays under `review/retry/` in a separate directory per command. Start with `console.txt`, then open `run.json` for the revision and `result.json` for the Playwright results and attached evidence. These files are ignored by Git.

## Explore the portfolio

- [Release decision](docs/Release-decision.pdf) covers the risk, retest and limits of rollback.
- [Recorded runs](src/recordings.json) preserve the original timings and order IDs. Compare the relationships between records when you run the tests locally. IDs and timings can change.
- [Investigation A and B](https://paatabug.dev/investigation/) show how my conclusion changes when order history is unavailable. The two reviewed examples use the same simulated incident. All model output is recorded. No model credentials or live model calls are needed.

## Rebuild the archived website

This repository contains the public simulator, tests and recorded evidence. The website build below reproduces the original four-file snapshot. I maintain the current [portfolio](https://paatabug.dev/) and its [dedicated case study](https://paatabug.dev/work/duplicate-orders/) separately.

The replay, release memo and test history come from different executions. Earlier commit IDs identify private recording revisions. Use the public [retry test](automation/tests/order-retry.spec.ts#L27) and the commands above to reproduce the behavior. Order IDs and timings can vary between runs.

After `npm ci`, run the following from the repository root. Docker is only needed for the simulator exercises.

```sh
npx playwright install chromium firefox webkit
npm run build:site
npm run build:desk
npm test
npm run test:candidate
npm run test:appearance
node scripts/audit-history.mjs
node scripts/audit-release.mjs
```

The site build produces the homepage, standalone investigation and two reviewed covers in `review/featured/site/`. It checks all four files against the [release hashes](docs/release-files.json). The PNGs are pinned so differences in installed fonts cannot change the cover images. Use `npm start` to preview the single-file homepage locally.

## Scope and reuse

I built this independent portfolio with fictional data. It has no connection to a broker or live trading account. This repository starts with a clean publication snapshot. Earlier revision IDs in recorded evidence identify private development runs and are outside this Git history.

© 2026 Paata Bugianishvili. I have not granted an open-source license for this repository. Third-party dependencies retain their own licenses.
