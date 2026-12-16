import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const sha = (x) => createHash('sha256').update(x).digest('hex')
const git = (...args) => execFileSync('git', args)
const output = { version: 1, runs: [] }
for (const folder of process.argv.slice(2)) {
  const meta = JSON.parse(readFileSync(join(folder, 'run.json')))
  const commit = meta.commit || process.env.VERIFIED_REVISION
  assert(/^[a-f0-9]{40}$/.test(commit))
  assert(['Local', 'CI'].includes(meta.source || 'Local'))
  assert(/^paata-retry-[a-f0-9-]{12}$/.test(meta.project))
  assert(['hidden', 'corrected', 'extended', 'matrix'].includes(meta.mode))
  const id = meta.project.slice(-12)
  const rawSpec = git('show', commit + ':automation/tests/order-retry.spec.ts')
  assert.equal(sha(rawSpec), meta.specSha256)
  assert.equal(
    sha(readFileSync(join(folder, 'order-retry.spec.ts'))),
    meta.specSha256,
  )
  const run = {
    id,
    commit,
    source: meta.source || 'Local',
    started: new Date(meta.started).toISOString(),
    mode: meta.mode,
    checks: [],
    missing: [],
    reports: [],
  }
  for (const report of meta.mode === 'extended'
    ? ['pair1', 'pair2', 'pair3', 'lifecycle', 'smoke']
    : ['result']) {
    const p = join(folder, report + '.json')
    if (!existsSync(p)) {
      run.missing.push(report)
      continue
    }
    const data = readFileSync(p)
    const json = JSON.parse(data)
    run.reports.push({ report, digest: sha(data) })
    const seen = new Map()
    for (const suite of json.suites)
      for (const spec of suite.specs)
        for (const t of spec.tests) {
          const project = t.projectName
          assert(
            [
              'chromium',
              'webkit',
              'firefox',
              'corrected',
              'hidden',
              'defect',
            ].includes(project),
          )
          assert(
            /^(pair|lifecycle|smoke|order-retry)\.spec\.ts$/.test(spec.file),
          )
          const file = 'automation/tests/' + spec.file
          const lines = git('show', commit + ':' + file)
            .toString()
            .split('\n')
          assert(/^[\w •-]{1,100}$/.test(spec.title))
          const browser = report === 'result' ? 'chromium' : project
          const key = sha(file + '|' + spec.title + '|' + project).slice(0, 12)
          const repetition = (seen.get(key) || 0) + 1
          seen.set(key, repetition)
          const attempts = t.results.map((r) => ({
            status: r.status,
            worker: r.workerIndex,
            retry: r.retry,
            duration: r.duration,
            start: new Date(r.startTime).toISOString(),
          }))
          const r = t.results.at(-1)
          const trace = false
          const attachment = (name) =>
            r?.attachments.find((x) => x.name === name && x.body)?.body
          const decode = (name) =>
            attachment(name)
              ? JSON.parse(Buffer.from(attachment(name), 'base64'))
              : null
          const e = decode('retry-evidence')
          const log = decode('timing')
          const isolation = decode('isolation')
          const ledger = decode('ledger')
          const demo = ['hidden', 'defect'].includes(project)
          const timing = e?.timing || log?.timing
          const duplicate =
            demo &&
            r?.status === 'failed' &&
            r.errorLocation?.line === 27 &&
            timing?.valid &&
            e.ids.length === 2 &&
            new Set(e.ids).size === 2 &&
            e.after.orders.length === 2 &&
            e.browser.calls.length === 2
          const outcome = !r
            ? 'Missing'
            : r.status === 'skipped'
              ? 'Skipped'
              : r.status === 'passed'
                ? attempts[0].status === 'passed'
                  ? 'Passed'
                  : 'Recovered'
                : timing?.valid === false
                  ? 'Inconclusive'
                  : duplicate
                    ? 'Duplicate'
                    : 'Failed'
          const line = e ? 27 : spec.line
          const sql =
            e?.after ||
            ledger?.sql ||
            ledger?.after ||
            ledger?.final ||
            isolation?.sql ||
            ledger
          const facts = sql?.orders
            ? {
                ids: sql.orders.map((o) => o.id),
                net: sql.net,
                open: sql.orders.reduce((a, o) => a + o.outstanding, 0),
                cancelled: sql.orders.reduce((a, o) => a + o.cancelled || a, 0),
                filled: sql.orders.reduce((a, o) => a + o.filled, 0),
                requests: sql.requests.length,
              }
            : null
          const observed = timing?.observedMs ?? null,
            abort = timing?.timeoutMs ?? null
          if (timing?.valid)
            assert(
              observed !== null &&
                observed >= 0 &&
                observed < 3000 &&
                observed < abort,
            )
          if (e) {
            assert.deepEqual(facts.ids, e.ids)
            assert.equal(facts.open, e.open)
            assert.equal(facts.net, Number(e.api.position.net))
          }
          const numbers = [
            observed,
            abort,
            isolation?.overlap ?? null,
            e?.browser.calls[1]?.status ?? null,
            ...(facts
              ? [
                  ...facts.ids,
                  facts.net,
                  facts.open,
                  facts.filled,
                  facts.cancelled,
                  facts.requests,
                ]
              : []),
          ]
          assert(numbers.every((n) => n === null || Number.isFinite(n)))
          run.checks.push({
            key,
            file,
            line,
            excerpt: lines[line - 1].trim(),
            title: spec.title,
            browser,
            project,
            report,
            repetition,
            demo,
            attempts,
            first: attempts[0]?.status || 'missing',
            final: r?.status || 'missing',
            outcome,
            trace,
            observed,
            abort,
            http: e?.browser.calls[1]?.status ?? null,
            overlap: isolation?.overlap ?? null,
            facts,
          })
        }
  }
  output.runs.push(run)
}
assert(
  output.runs.length &&
    new Set(output.runs.map((r) => r.id)).size === output.runs.length,
)
const safe = JSON.stringify(output, null, 2)
assert(
  !/authorization|session_id|token|localhost|127\.0\.0\.1|[a-z]:[\\/]|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/i.test(
    safe,
  ),
)
console.log(safe)
