import { spawnSync } from 'node:child_process'

const cli = process.env.ORCA_CLI_COMMAND || (process.platform === 'linux' ? 'orca-ide' : 'orca')
for (const task of ['validate', 'test', 'check']) {
  const result = spawnSync(cli, ['plugin', task, '.', '--json'], { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
