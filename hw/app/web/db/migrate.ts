// Run with Node 22.18+ from web/ using node db/migrate.ts.
import { readFile } from 'node:fs/promises'
import { Client } from 'pg'

async function migrate() {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    await client.query(sql)
  } finally {
    await client.end()
  }
}

migrate().catch(error => {
  console.error(error)
  process.exitCode = 1
})
