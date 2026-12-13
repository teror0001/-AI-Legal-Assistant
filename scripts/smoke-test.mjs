// Сквозной smoke-тект MVP: register → login → ask (RAG) → generate → export →
// upload → analyze → history. Запускать при работающем бэкенде на BASE.

const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:8000'

let failures = 0

async function step(name, fn) {
  try {
    await fn()
    console.log(`ok   ${name}`)
  } catch (err) {
    failures++
    console.error(`FAIL ${name}: ${err.message}`)
  }
}

async function api(path, { method = 'GET', token, body, raw } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (raw) return res
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(data)?.slice(0, 200)}`)
  return data
}

const stamp = Date.now()
const email = `smoke${stamp}@test.ru`
let token

await step('register', async () => {
  const user = await api('/auth/register', {
    method: 'POST',
    body: { email, password: 'password123', full_name: 'Smoke Test' },
  })
  if (!user.email) throw new Error('нет email в ответе')
})

await step('login', async () => {
  const res = await api('/auth/login', {
    method: 'POST',
    body: { email, password: 'password123' },
  })
  if (!res.access_token) throw new Error('нет токена')
  token = res.access_token
})

await step('ask (RAG + цитаты)', async () => {
  const res = await api('/assistant/ask', {
    method: 'POST',
    token,
    body: { question: 'Можно ли расторгнуть договор в одностороннем порядке?', top_k: 5 },
  })
  if (!res.answer) throw new Error('пустой ответ')
  if (!res.grounded) throw new Error('ответ не подкреплён источниками')
  if (res.sources.length < 2) throw new Error(`источников меньше 2: ${res.sources.length}`)
})

let savedId
await step('documents/generate', async () => {
  const res = await api('/documents/generate', {
    method: 'POST',
    token,
    body: {
      document_type: 'contract_issuance',
      data: {
        party_a: 'ООО Ромашка',
        party_b: 'ИП Иванов',
        subject: 'разработка лендинга',
        amount: '150 000',
        term: 'до 31.12.2026',
      },
      save: true,
    },
  })
  if (!res.saved_id) throw new Error('документ не сохранился')
  savedId = res.saved_id
})

await step('export docx', async () => {
  const res = await api(`/documents/${savedId}/export?format=docx`, { token, raw: true })
  if (res.status !== 200) throw new Error(`статус ${res.status}`)
  const buf = await res.arrayBuffer()
  if (buf.byteLength < 1000) throw new Error(`подозрительно маленький файл: ${buf.byteLength}`)
})

let uploadId
await step('upload договора', async () => {
  const text =
    'Договор поставки. Поставщик вправе в одностороннем порядке изменить условия договора. ' +
    'Договор автоматически пролонгируется на тот же срок. Оплата — 100% предоплата. ' +
    'Исполнитель не несёт ответственности за убытки. Выполнить в разумный срок.'
  const form = new FormData()
  form.append('title', 'Договор поставки (smoke)')
  form.append('file', new Blob([text], { type: 'text/plain' }), 'contract.txt')
  const res = await fetch(`${BASE}/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  const data = await res.json()
  if (!res.ok || !data.id) throw new Error(`${res.status} ${JSON.stringify(data)}`)
  uploadId = data.id
})

await step('analyze (отчёт по рискам)', async () => {
  const res = await api(`/upload/check/${uploadId}`, { token })
  if (typeof res.score !== 'number') throw new Error('нет score')
  if (res.findings.length < 3) throw new Error(`ожидалось >=3 находок, получено ${res.findings.length}`)
  if (!['low', 'medium', 'high'].includes(res.risk_level)) throw new Error('нет risk_level')
})

await step('history', async () => {
  const res = await api('/history', { token })
  if (!Array.isArray(res) || res.length < 3) throw new Error(`записей: ${res?.length}`)
})

console.log(failures ? `\nПровалено шагов: ${failures}` : '\nВсе шаги smoke-теста пройдены')
process.exit(failures ? 1 : 0)
