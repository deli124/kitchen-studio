/**
 * One file with everything: accounts, every shop's projects, prices and customers.
 *
 *   node backup.mjs <data folder> <backup folder> [how many to keep]
 *
 * Databases are copied with SQLite's own VACUUM INTO, so a backup taken while people work is whole.
 * To restore: stop the server, empty the data folder, unpack the file into it, start the server.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const [data, target, keep = '14'] = process.argv.slice(2)
if (!data || !target || !existsSync(data)) {
  console.error('node backup.mjs <data folder> <backup folder> [keep]')
  process.exit(1)
}
const work = mkdtempSync(join(tmpdir(), 'kitchen-backup-'))
try {
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const from = join(folder, entry.name)
      const to = join(work, relative(data, from))
      if (entry.isDirectory()) {
        if (entry.name.endsWith('.lock')) continue
        mkdirSync(to, { recursive: true })
        walk(from)
      } else if (entry.name.endsWith('.db')) {
        mkdirSync(dirname(to), { recursive: true })
        const database = new DatabaseSync(from)
        try {
          database.exec('PRAGMA busy_timeout = 10000')
          database.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`)
        } finally {
          database.close()
        }
      } else if (entry.isFile() && !/\.(tmp|db-wal|db-shm)$/.test(entry.name)) cpSync(from, to)
    }
  }
  walk(data)
  mkdirSync(target, { recursive: true, mode: 0o700 })
  const name = `kitchen-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.tar.gz`
  const partial = join(target, `.${name}`)
  execFileSync('tar', ['-czf', partial, '-C', work, '.'])
  chmodSync(partial, 0o600)
  renameSync(partial, join(target, name))
  const old = readdirSync(target)
    .filter((file) => /^kitchen-[\dT-]+\.tar\.gz$/.test(file))
    .sort()
    .slice(0, -Math.max(1, Number(keep)))
  for (const file of old) rmSync(join(target, file))
  console.log(`${join(target, name)} ${(statSync(join(target, name)).size / 1e6).toFixed(1)} MB`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
