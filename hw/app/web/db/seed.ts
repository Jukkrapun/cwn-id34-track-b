import bcrypt from 'bcryptjs'
import { Client, type ClientBase } from 'pg'

const accounts = [
  ['staff1', 'submitter', 'U1'],
  ['staff2', 'submitter', 'U2'],
  ['reviewer1', 'reviewer', null],
  ['admin1', 'admin', null],
] as const

export async function seed(client: ClientBase) {
  await client.query(`INSERT INTO units(code, name) VALUES ('U1','ทีมอีเมล'), ('U2','ทีมแชต')
                      ON CONFLICT (code) DO NOTHING`)
  if (process.env.AI_MODE !== 'mock') return

  const { rows } = await client.query<{ username: string }>(
    'SELECT username FROM users WHERE username = ANY($1::text[])',
    [accounts.map(([username]) => username)],
  )
  const existing = new Set(rows.map(row => row.username))
  for (const [username, role, unit] of accounts) {
    if (existing.has(username)) continue
    const hash = await bcrypt.hash('Hw-test-pass', 10)
    await client.query(
      `INSERT INTO users(username, password_hash, role, unit)
       VALUES ($1,$2,$3,$4) ON CONFLICT (username) DO NOTHING`,
      [username, hash, role, unit],
    )
  }
}

if (process.argv[1]?.endsWith('/db/seed.ts')) {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  client.connect().then(() => seed(client)).finally(() => client.end()).catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
