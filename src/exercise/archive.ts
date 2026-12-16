import { journal } from './observations'
export const labels = {
  defect: 'With defect',
  corrected: 'Corrected',
  hidden: 'Hidden duplicate',
}
export type Scenario = keyof typeof labels
export type Connection = {
  scenario: Scenario
  run: string
  reference: string
  token: string
}

export type SavedRun = { conn: Connection; log: ReturnType<typeof journal> }
const key = 'exercise.previous'
export function previousRuns(): SavedRun[] {
  return JSON.parse(sessionStorage.getItem(key) || '[]')
}
export function archive(conn: Connection) {
  const log = journal(conn)
  if (!log.attempts.length) return
  const runs = previousRuns().filter((r) => r.conn.run !== conn.run)
  sessionStorage.setItem(
    key,
    JSON.stringify([{ conn, log }, ...runs].slice(0, 8)),
  )
}
