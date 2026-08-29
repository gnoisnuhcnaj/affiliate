/**
 * Mock Hermes agent: simulates one full polling cycle against the dashboard API.
 * Usage: pnpm dev (in one terminal) then `pnpm agent:mock` in another.
 * Reads .env for AGENT_API_KEY; override target with BASE_URL env var.
 */
import fs from 'node:fs'
import path from 'node:path'

const envPath = path.join(process.cwd(), '.env')
const envVars: Record<string, string> = {}
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z_0-9]+)=(.*)$/)
    if (match) envVars[match[1]] = match[2].trim()
  }
}

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000'
const API_KEY = envVars.AGENT_API_KEY
if (!API_KEY) {
  console.error('AGENT_API_KEY tidak ditemukan di .env')
  process.exit(1)
}

const headers = { authorization: `Bearer ${API_KEY}`, 'content-type': 'application/json' }

async function call(method: string, urlPath: string, body?: unknown): Promise<unknown> {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  console.log(`[${method}] ${urlPath} -> ${res.status} ${text}`)
  if (!res.ok) throw new Error(`Request gagal: ${method} ${urlPath}`)
  return text ? JSON.parse(text) : null
}

async function main() {
  // 0. Heartbeat
  await call('POST', '/api/agent/heartbeat', {})

  // 1. Report a hunted post (with metrics)
  const huntUrl = `https://www.threads.net/@mockuser/post/MOCK${Date.now()}`
  await call('POST', '/api/agent/hunts', {
    postUrl: huntUrl,
    authorUsername: 'mockuser',
    postText: 'OOTD hari ini, lucu banget kan? 🔥',
    metrics: { likes: 1500, replies: 420, reposts: 120, quotes: 18 },
  })

  // 2. Fetch assigned tasks
  const data = (await call('GET', '/api/agent/tasks?limit=5')) as {
    tasks: Array<{
      taskId: string
      postUrl: string
      accountUsername: string
      photos: Array<{ url: string; affiliateLink: string }>
      affiliateLink: string
    }>
  }
  if (data.tasks.length === 0) {
    console.log('Tidak ada task — upload Content (single photo/carousel) dengan produk dulu di dashboard agar hunt dibuatkan task.')
    return
  }

  for (const task of data.tasks) {
    // 3. Claim
    await call('POST', `/api/agent/tasks/${task.taskId}/claim`, {})

    // 4. Simulate posting the comment, then report success (or failure)
    const succeed = Math.random() > 0.2
    if (succeed) {
      await call('POST', '/api/agent/postings', {
        taskId: task.taskId,
        commentPermalink: `${BASE_URL}/mock-comment/${task.taskId}`,
        captionUsed: `Lucu banget! Cek di sini: ${task.affiliateLink}`,
        postedAt: new Date().toISOString(),
        // Target-post snapshot, as the agent reads it from the browser when the comment lands
        targetSnapshot: {
          authorUsername: 'mockuser',
          postText: 'OOTD hari ini, lucu banget kan? 🔥',
          metrics: { likes: 1500, replies: 420, reposts: 120, quotes: 18 },
        },
      })
    } else {
      await call('POST', `/api/agent/tasks/${task.taskId}/failed`, { reason: 'postingan target sudah dihapus' })
    }
  }

  console.log('Siklus mock selesai. Cek halaman Tracker, Hunting, dan Overview di browser.')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
