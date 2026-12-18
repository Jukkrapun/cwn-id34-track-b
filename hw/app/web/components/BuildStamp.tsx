// build-stamp ท้ายทุกหน้า (DESIGN 9.4): STUDENT_TAG · AI_MODE · รหัส commit แบบสั้น · เวลา UTC ของเซิร์ฟเวอร์
// โหมด GPU เพิ่ม VAST_INSTANCE_ID · อ่าน commit จากไฟล์ HEAD และ ref ของ .git โดยตรง (ไม่ต้องมีคำสั่ง git ใน image)

import fs from 'node:fs'
import path from 'node:path'

function gitDirs(): string[] {
  const cwd = process.cwd()
  return [
    process.env.GIT_DIR,
    '/app/.git', // docker-compose mount ../../.git:/app/.git:ro
    path.join(cwd, '.git'),
    path.join(cwd, '..', '.git'),
    path.join(cwd, '..', '..', '.git'),
  ].filter((d): d is string => !!d)
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8').trim()
  } catch {
    return null
  }
}

/** .git อาจเป็นไฟล์ `gitdir: <path>` (worktree/submodule) */
function resolveGitDir(dir: string): string | null {
  try {
    const st = fs.statSync(dir)
    if (st.isDirectory()) return dir
    const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dir, 'utf8'))
    return m ? path.resolve(path.dirname(dir), m[1].trim()) : null
  } catch {
    return null
  }
}

function commonDir(gitDir: string): string {
  const c = readText(path.join(gitDir, 'commondir'))
  return c ? path.resolve(gitDir, c) : gitDir
}

function readRef(gitDir: string, ref: string): string | null {
  for (const dir of [gitDir, commonDir(gitDir)]) {
    const loose = readText(path.join(dir, ref))
    if (loose && /^[0-9a-f]{40,64}$/i.test(loose)) return loose
    const packed = readText(path.join(dir, 'packed-refs'))
    if (packed) {
      for (const line of packed.split('\n')) {
        const [sha, name] = line.trim().split(' ')
        if (name === ref && /^[0-9a-f]{40,64}$/i.test(sha)) return sha
      }
    }
  }
  return null
}

export function shortCommit(): string {
  const fromEnv = process.env.GIT_COMMIT?.trim()
  if (fromEnv) return fromEnv.slice(0, 7)
  for (const candidate of gitDirs()) {
    const gitDir = resolveGitDir(candidate)
    if (!gitDir) continue
    const head = readText(path.join(gitDir, 'HEAD'))
    if (!head) continue
    const m = /^ref:\s*(.+)$/.exec(head)
    const sha = m ? readRef(gitDir, m[1].trim()) : head
    if (sha && /^[0-9a-f]{7,}$/i.test(sha)) return sha.slice(0, 7)
  }
  return 'nogit'
}

export default function BuildStamp() {
  const tag = process.env.STUDENT_TAG || 'hw-34b-cy2t4i'
  const mode = process.env.AI_MODE === 'gpu' ? 'gpu' : 'mock'
  const commit = shortCommit()
  const utc = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const vast = mode === 'gpu' ? process.env.VAST_INSTANCE_ID?.trim() || '' : ''
  const parts = [tag, mode, commit, utc]
  if (mode === 'gpu') parts.push(`vast:${vast || '-'}`)
  return (
    <footer
      data-testid="build-stamp"
      className="build-stamp"
      data-student-tag={tag}
      data-ai-mode={mode}
      data-commit={commit}
      data-utc={utc}
      {...(mode === 'gpu' ? { 'data-vast-instance-id': vast } : {})}
    >
      {parts.join(' · ')}
    </footer>
  )
}
