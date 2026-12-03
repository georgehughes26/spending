import { healthReport } from '../../src/lib/health/report.js'

// A Claude connector with one tool, which reads the Health numbers. It can't
// change anything. The key in the link is checked by health_read() in the
// database, so there are no secrets here.
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const TOOL = {
  name: 'get_health_numbers',
  title: 'Get health numbers',
  description: "Reads the latest numbers from George's Health app: weight, calories, protein, carbs, fat, water, sleep, HRV, resting heart rate, Body Battery, stress, steps, workouts, and lifts with next-time targets. Covers today, this week, last week and the last 14 days. Read only.",
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

async function readHealth(key) {
  const url = process.env.VITE_SUPABASE_URL
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !anonKey) throw new Error("The app's Supabase settings are missing in Vercel.")
  const res = await fetch(`${url}/rest/v1/rpc/health_read`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: key }),
    signal: AbortSignal.timeout(8000),
  })
  const data = await res.json().catch(() => null)
  if (res.ok && data) return data
  throw new Error(data?.message === 'Not allowed' ? 'This link has been switched off or replaced.' : `The database didn't answer properly (${res.status}).`)
}

async function callTool(key, name) {
  if (name !== TOOL.name) return { content: [{ type: 'text', text: 'There is no tool with that name.' }], isError: true }
  try {
    return { content: [{ type: 'text', text: healthReport(await readHealth(key)) }] }
  } catch (err) {
    return { content: [{ type: 'text', text: `Couldn't read the health numbers. ${err.message}` }], isError: true }
  }
}

async function answer(key, { id, method, params }) {
  const ok = (result) => ({ jsonrpc: '2.0', id, result })
  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'george-health', title: 'My Health', version: '1.0.0' },
      })
    }
    case 'ping': return ok({})
    case 'tools/list': return ok({ tools: [TOOL] })
    case 'tools/call': return ok(await callTool(key, params?.name))
    default: return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const { key } = req.query
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return res.status(404).json({ error: 'Not found' })
  if (req.method !== 'POST') return res.status(405).setHeader('Allow', 'POST').json({ error: 'Method not allowed' })

  let body
  try {
    body = req.body
  } catch {
    body = null
  }
  const wrong = { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.jsonrpc !== '2.0') return res.status(400).json(wrong)
  // Messages with no id, or with no method, don't expect an answer.
  if (body.id == null || typeof body.method !== 'string') return res.status(202).end()
  return res.status(200).json(await answer(key, body))
}
