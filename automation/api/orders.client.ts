export type Mode = 'hidden' | 'corrected' | 'defect'
export type Connection = {
  scenario: Mode
  account: 'A' | 'B'
  reference: 'A17' | 'B17'
  run: string
  token: string
}
export type Ticket = {
  reference: string
  side: string
  instrument: string
  quantity: number
  kind: string
}
export type Row = Ticket & {
  id: number
  filled: number
  accepted_at: string
  cancelled: number
  outstanding: number
  state: string
}
export type Snapshot = {
  revision: number
  run: string
  account: string
  orders: Row[]
  position: { gross: string; open: string; net: string }
}

export async function createExercise(
  mode: Mode,
  account: 'A' | 'B' = 'A',
  shared = false,
) {
  const base = 'http://127.0.0.1:4194/api/'
  const response = await fetch(base + 'exercises', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, scenario: mode, shared }),
    signal: AbortSignal.timeout(5000),
  })
  if (response.status !== 201)
    throw Error('Fixture setup failed: ' + response.status)
  const conn: Connection = await response.json()
  if (
    conn.scenario !== mode ||
    conn.account !== account ||
    conn.reference !== (shared ? 'A17' : account + '17') ||
    !conn.token ||
    !/^[a-f0-9-]{36}$/.test(conn.run)
  )
    throw Error('Invalid fixture identity')
  const path = '/api/' + mode + '/runs/' + conn.run + '/'
  async function snapshot(): Promise<Snapshot> {
    const r = await fetch(new URL(path + 'snapshot', base), {
      headers: { 'X-Demo-Session': conn.token },
      signal: AbortSignal.timeout(5000),
    })
    if (!r.ok) throw Error('Snapshot unavailable: ' + r.status)
    const d: Snapshot = await r.json()
    if (d.run !== conn.run || d.account !== conn.account)
      throw Error('Wrong API scope')
    return d
  }
  return { conn, path, snapshot }
}

export function apiPrecision(rows: Row[]) {
  return rows.map((row) => ({
    ...row,
    accepted_at: new Date(row.accepted_at).toISOString(),
  }))
}
