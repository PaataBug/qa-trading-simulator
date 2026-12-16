// Runs through stdin inside the throwaway exercise container. No HTTP fill route.
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { scoped, accept, applyFill } from '../../lab/store'
const db = new Pool({
  host: '/db/corrected',
  user: 'order_desk',
  database: 'order_lab',
  connectionTimeoutMillis: 3000,
  statement_timeout: 5000,
})
async function stage() {
  const [, , run, action, id] = process.argv
  const scope = { run, account: 'A' as const }
  await scoped(
    scope,
    true,
    async (client) => {
      if (action === 'pending') {
        const result = await accept(
          client,
          scope,
          {
            reference: 'A18',
            side: 'Buy',
            quantity: 100,
            kind: 'Market',
            instrument: 'SIM-A',
          },
          'pending',
        )
        assert.equal(result.status, 201)
      } else {
        assert(['40', '60'].includes(action))
        assert.equal(
          await applyFill(
            client,
            scope,
            'part-' + action,
            Number(id),
            Number(action),
          ),
          true,
        )
      }
    },
    db,
  )
}
stage()
  .catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
  .finally(() => db.end())
