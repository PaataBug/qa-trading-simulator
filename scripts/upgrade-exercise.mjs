import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
// Existing local volumes predate the inspection view. Apply only the additive DDL.
const ddl = readFileSync('lab/exercise/setup.sql', 'utf8').split(
  '-- Exercise only. Keep browser identifiers separate from order terms.',
)[1]
for (const name of ['defect', 'corrected', 'hidden']) {
  execFileSync(
    'docker',
    [
      '--context',
      'desktop-linux',
      'compose',
      '-p',
      'portfolio-repro-exercise',
      '-f',
      'compose.exercise.yaml',
      'exec',
      '-T',
      '-u',
      'postgres',
      name,
      'psql',
      '-X',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-d',
      'order_lab',
    ],
    { input: ddl },
  )
}
