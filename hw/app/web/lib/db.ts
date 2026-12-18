import { Pool, type PoolClient, type QueryResultRow } from 'pg'
import { seed } from '../db/seed'

const shared = globalThis as typeof globalThis & { triagePool?: Pool }
let ready: Promise<void> | undefined

// Compose installs schema.sql before web starts. Await mock fixtures even
// when the first requests arrive concurrently or use pool.connect directly.
export const pool = shared.triagePool ??= new Pool({
  connectionString: process.env.DATABASE_URL,
  options: '-c timezone=Asia/Bangkok',
  async onConnect(client) {
    if (process.env.AI_MODE !== 'mock') return
    ready ??= seed(client).catch(error => {
      ready = undefined
      throw error
    })
    await ready
  },
})

export function query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) {
  return pool.query<T>(sql, values)
}

export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export { transaction as tx, pool as db }
