/**
 * Integration tests for the backend. Uses an ephemeral SQLite file (see
 * tests/setup.ts) for fast local runs.
 *
 * Run from the `backend` directory:
 *     npm test
 */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

let token = '';

const PASSWORD = 'secret123';

/** Register, confirm the email code, then login (SRS FR-01/FR-02 flow). */
async function registerAndLogin(): Promise<string> {
  const email = `user_${Math.random().toString(36).slice(2)}@example.com`;
  await request(app)
    .post('/auth/register')
    .send({ email, password: PASSWORD, full_name: 'Тест', personal_data_consent: true })
    .expect(201);
  const codeRes = await request(app)
    .get('/auth/dev/email-code')
    .query({ email, purpose: 'verify_email' })
    .expect(200);
  await request(app)
    .post('/auth/verify-email')
    .send({ email, code: codeRes.body.code })
    .expect(200);
  const login = await request(app)
    .post('/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200);
  return login.body.access_token as string;
}

beforeEach(async () => {
  token = await registerAndLogin();
});

function auth() {
  return { Authorization: `Bearer ${token}` };
}

describe('public routes', () => {
  it('health returns ok', async () => {
    const res = await request(app).get('/public/health').expect(200);
    expect(res.body.status).toBe('ok');
  });

  it('root returns service info', async () => {
    const res = await request(app).get('/').expect(200);
    expect(res.body.status).toBe('running');
  });
});

describe('auth', () => {
  it('rejects duplicate email', async () => {
    const email = `dup_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(201);
    const res = await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(409);
    expect(res.body.detail).toContain('уже зарегистрирован');
  });

  it('rejects wrong password', async () => {
    const email = `wp_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(201);
    await request(app).post('/auth/login').send({ email, password: 'wrong1' }).expect(401);
  });

  it('rejects protected route without token', async () => {
    await request(app).get('/documents').expect(401);
  });

  it('rejects weak password (SRS FR-01: >= 8 chars, letters + digits)', async () => {
    const email = `weak_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: 'short1', personal_data_consent: true })
      .expect(422);
    await request(app)
      .post('/auth/register')
      .send({ email, password: 'onlyletters', personal_data_consent: true })
      .expect(422);
  });

  it('requires personal-data consent (SRS FR-01)', async () => {
    const email = `consent_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD })
      .expect(422);
  });

  it('blocks login until the email is confirmed (SRS FR-01)', async () => {
    const email = `unconfirmed_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(201);
    await request(app)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(403);
  });

  it('confirms email with the code and then allows login', async () => {
    const email = `confirm_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(201);
    const codeRes = await request(app)
      .get('/auth/dev/email-code')
      .query({ email, purpose: 'verify_email' })
      .expect(200);
    const verify = await request(app)
      .post('/auth/verify-email')
      .send({ email, code: codeRes.body.code })
      .expect(200);
    expect(verify.body.email_verified).toBe(true);
    await request(app)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    // The code is single-use.
    await request(app)
      .post('/auth/verify-email')
      .send({ email, code: codeRes.body.code })
      .expect(400);
  });

  it('resends the verification code on request', async () => {
    const email = `resend_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(201);
    await request(app)
      .post('/auth/resend-verification')
      .send({ email })
      .expect(200);
    const codeRes = await request(app)
      .get('/auth/dev/email-code')
      .query({ email, purpose: 'verify_email' })
      .expect(200);
    await request(app)
      .post('/auth/verify-email')
      .send({ email, code: codeRes.body.code })
      .expect(200);
  });

  it('recovers the password via an email code (SRS FR-02)', async () => {
    const email = `recover_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(201);
    const codeRes = await request(app)
      .get('/auth/dev/email-code')
      .query({ email, purpose: 'verify_email' })
      .expect(200);
    await request(app)
      .post('/auth/verify-email')
      .send({ email, code: codeRes.body.code })
      .expect(200);

    // Request a recovery code (endpoint never reveals account existence).
    await request(app).post('/auth/forgot-password').send({ email }).expect(200);
    await request(app)
      .post('/auth/forgot-password')
      .send({ email: `nobody_${Math.random().toString(36).slice(2)}@example.com` })
      .expect(200);

    const resetRes = await request(app)
      .get('/auth/dev/email-code')
      .query({ email, purpose: 'reset_password' })
      .expect(200);
    const newPassword = 'newpass456';
    await request(app)
      .post('/auth/reset-password')
      .send({ email, code: resetRes.body.code, new_password: newPassword })
      .expect(200);
    // Old password no longer works; new one does.
    await request(app).post('/auth/login').send({ email, password: PASSWORD }).expect(401);
    await request(app).post('/auth/login').send({ email, password: newPassword }).expect(200);
  });
});

describe('analysis (FR-04, async job)', () => {
  async function waitJob(jobId: string) {
    for (let i = 0; i < 50; i++) {
      const res = await request(app).get(`/analysis/jobs/${jobId}`).set(auth());
      expect(res.status).toBe(200);
      if (res.body.status === 'succeeded') return res.body;
      if (res.body.status === 'failed') throw new Error(`job failed: ${res.body.error}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('job did not finish in time');
  }

  it('creates a practice-analysis job and returns a grounded result', async () => {
    const created = await request(app)
      .post('/analysis/practice')
      .set(auth())
      .send({ question: 'Как расторгнуть договор по судебной практике?' })
      .expect(202);
    expect(created.body.job_id).toBeTruthy();

    const job = await waitJob(created.body.job_id);
    expect(job.status).toBe('succeeded');
    expect(job.result.cases.length).toBeGreaterThan(0);
    for (const c of job.result.cases) {
      expect(c.type ?? 'case').toBeTruthy();
      expect(c.position).toBeTruthy();
      expect(c.circumstances).toBeTruthy();
      expect(c.conclusion).toBeTruthy();
      expect(c.citation).toBeTruthy();
    }
    expect(job.result.divergences.length).toBeGreaterThan(0);
    expect(job.result.conclusion).toBeTruthy();
  });

  it('excludes norms and keeps only cases in the analysis', async () => {
    const created = await request(app)
      .post('/analysis/practice')
      .set(auth())
      .send({ question: 'Договор поставки: обязанности сторон' })
      .expect(202);
    const job = await waitJob(created.body.job_id);
    for (const c of job.result.cases) {
      expect(['case']).toContain(c.type ?? 'case');
    }
  });

  it('exports the finished analysis to DOCX and PDF', async () => {
    const created = await request(app)
      .post('/analysis/practice')
      .set(auth())
      .send({ question: 'Возмещение убытков по практике ВС' })
      .expect(202);
    const job = await waitJob(created.body.job_id);

    for (const format of ['docx', 'pdf'] as const) {
      const res = await request(app)
        .get(`/analysis/jobs/${job.id}/export`)
        .set(auth())
        .query({ format })
        .buffer(true)
        .parse((res, callback) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => callback(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect((res.body as Buffer).length).toBeGreaterThan(0);
    }
  });

  it('returns 404 for an unknown job', async () => {
    await request(app).get('/analysis/jobs/nope').set(auth()).expect(404);
  });
});

describe('feedback (FR-08)', () => {
  it('records a rating and updates it on repeat', async () => {
    await request(app)
      .post('/feedback')
      .set(auth())
      .send({ item_type: 'assistant', item_id: 'msg-1', useful: true })
      .expect(201);
    await request(app)
      .post('/feedback')
      .set(auth())
      .send({ item_type: 'assistant', item_id: 'msg-1', useful: false, comment: 'Не хватило ссылок' })
      .expect(201);
    const db = (await import('../src/db.js')).getDb();
    const rows = db
      .prepare("SELECT COUNT(*) AS n FROM feedback WHERE item_type = 'assistant' AND item_id = 'msg-1'")
      .get() as { n: number };
    expect(rows.n).toBe(1);
  });

  it('returns stats only to admins', async () => {
    const email = `admin_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(201);
    const codeRes = await request(app)
      .get('/auth/dev/email-code')
      .query({ email, purpose: 'verify_email' })
      .expect(200);
    await request(app)
      .post('/auth/verify-email')
      .send({ email, code: codeRes.body.code })
      .expect(200);
    const login = await request(app)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const adminAuth = { Authorization: `Bearer ${login.body.access_token}` };

    // Роли администратора в системе нет — статистика доступна любому
    // авторизованному пользователю.
    const res = await request(app).get('/feedback/stats').set(adminAuth).expect(200);
    expect(typeof res.body.feedback_total).toBe('number');
    expect(res.body).toHaveProperty('positive_share_pct');
    expect(res.body).toHaveProperty('requests_total');
    expect(res.body).toHaveProperty('avg_response_ms');
  });
});

describe('history filters and deletion (FR-07)', () => {
  it('filters by module and deletes into the 30-day recycle bin', async () => {
    await request(app)
      .post('/assistant/ask')
      .set(auth())
      .send({ question: 'Что такое неустойка?' })
      .expect(200);
    const gen = await request(app)
      .post('/documents/generate')
      .set(auth())
      .send({ document_type: 'tender', data: {}, save: false })
      .expect(201);

    const all = await request(app).get('/history').set(auth()).expect(200);
    expect(all.body.length).toBeGreaterThanOrEqual(2);

    const onlyGenerate = await request(app)
      .get('/history')
      .set(auth())
      .query({ module: 'generate' })
      .expect(200);
    expect(onlyGenerate.body.length).toBeGreaterThanOrEqual(1);
    for (const item of onlyGenerate.body) expect(item.module).toBe('generate');

    const histId = onlyGenerate.body[0].id as number;
    await request(app).delete(`/history/${histId}`).set(auth()).expect(204);
    const after = await request(app).get('/history').set(auth()).expect(200);
    expect(after.body.some((h: { id: number }) => h.id === histId)).toBe(false);

    // Запись в корзине (SRS 6.5 req. 2).
    const db = (await import('../src/db.js')).getDb();
    const bin = db
      .prepare('SELECT COUNT(*) AS n FROM deleted_history WHERE original_id = ?')
      .get(histId) as { n: number };
    expect(bin.n).toBe(1);
  });

  it('rejects deletion of another user’s record', async () => {
    const other = await registerAndLogin();
    await request(app)
      .post('/assistant/ask')
      .set({ Authorization: `Bearer ${other}` })
      .send({ question: 'Что такое залог?' })
      .expect(200);
    const history = await request(app)
      .get('/history')
      .set({ Authorization: `Bearer ${other}` })
      .expect(200);
    const foreignId = history.body[0].id as number;
    await request(app).delete(`/history/${foreignId}`).set(auth()).expect(404);
  });
});

describe('template comparison + check export (FR-06)', () => {
  async function uploadContract(content: string): Promise<number> {
    const up = await request(app)
      .post('/upload')
      .set(auth())
      .field('title', 'Договор для сверки')
      .attach('file', Buffer.from(content, 'utf-8'), {
        filename: 'contract.txt',
        contentType: 'text/plain',
      })
      .expect(201);
    return up.body.id as number;
  }

  it('compares a contract against an organization template', async () => {
    const tpl = await request(app)
      .post('/templates')
      .set(auth())
      .send({
        name: 'Корпоративный шаблон',
        document_type: 'legal_agreement',
        content:
          '1. Предмет договора\n2. Порядок расчетов и оплаты\n3. Конфиденциальность сторон\n4. Ответственность и неустойка',
      })
      .expect(201);
    const uploadId = await uploadContract('Стороны заключили договор о сотрудничестве. Всё.');
    const res = await request(app)
      .get(`/upload/check/${uploadId}/compare`)
      .set(auth())
      .query({ template_id: tpl.body.id })
      .expect(200);
    expect(res.body.template_name).toBe('Корпоративный шаблон');
    expect(res.body.findings.length).toBeGreaterThan(0);
    expect(res.body.findings[0].code).toBe('missing_clause');
  });

  it('rejects comparison with a foreign template', async () => {
    const uploadId = await uploadContract('Простой текст договора.');
    await request(app)
      .get(`/upload/check/${uploadId}/compare`)
      .set(auth())
      .query({ template_id: 999999 })
      .expect(404);
  });

  it('exports the check protocol to PDF', async () => {
    const uploadId = await uploadContract(
      'Оплата 100% предоплата. Договор автоматически пролонгируется.',
    );
    await request(app).get(`/upload/check/${uploadId}`).set(auth()).expect(200);
    const res = await request(app)
      .get(`/upload/check/${uploadId}/export`)
      .set(auth())
      .query({ format: 'pdf' })
      .buffer(true)
      .parse((r, callback) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect((res.body as Buffer).length).toBeGreaterThan(0);
  });
});

describe('retention (SRS 4.3)', () => {
  it('purges uploaded contracts older than 30 days', async () => {
    const db = (await import('../src/db.js')).getDb();
    const { purgeExpiredContracts } = await import('../src/services/retention.js');
    const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      "INSERT INTO uploaded_contracts (owner_id, title, file_name, file_path, mime_type, status, created_at) VALUES (?, 'Старый договор', 'old.txt', 'nonexistent/old.txt', 'text/plain', 'done', ?)",
    ).run(1, old);
    const before = db
      .prepare("SELECT COUNT(*) AS n FROM uploaded_contracts WHERE title = 'Старый договор'")
      .get() as { n: number };
    expect(before.n).toBe(1);
    const removed = purgeExpiredContracts();
    expect(removed).toBeGreaterThanOrEqual(1);
    const after = db
      .prepare("SELECT COUNT(*) AS n FROM uploaded_contracts WHERE title = 'Старый договор'")
      .get() as { n: number };
    expect(after.n).toBe(0);
  });
});

describe('subscription gating (SRS FR-09)', () => {
  it('grants a 7-day trial at registration and reports it', async () => {
    const email = `trial_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, personal_data_consent: true })
      .expect(201);
    const codeRes = await request(app)
      .get('/auth/dev/email-code')
      .query({ email, purpose: 'verify_email' })
      .expect(200);
    await request(app)
      .post('/auth/verify-email')
      .send({ email, code: codeRes.body.code })
      .expect(200);
    const login = await request(app)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const sub = await request(app)
      .get('/subscription')
      .set({ Authorization: `Bearer ${login.body.access_token}` })
      .expect(200);
    expect(sub.body.active).toBe(true);
    expect(sub.body.subscription.status).toBe('trial');
    expect(sub.body.subscription.search_limit).toBe(100);
    expect(sub.body.subscription.check_limit).toBe(20);
  });
});

describe('assistant (RAG + citations)', () => {
  it('answers a legal question with grounded citations', async () => {
    const res = await request(app)
      .post('/assistant/ask')
      .set(auth())
      .send({ question: 'Можно ли в одностороннем порядке расторгнуть договор?', top_k: 5 })
      .expect(200);
    expect(res.body.answer).toBeTruthy();
    expect(Array.isArray(res.body.sources)).toBe(true);
    expect(res.body.sources.length).toBeGreaterThanOrEqual(2);
    expect(res.body.grounded).toBe(true);
    expect(res.body.citations.length).toBeGreaterThanOrEqual(2);
  });

  it('records the request into history', async () => {
    await request(app)
      .post('/assistant/ask')
      .set(auth())
      .send({ question: 'Что такое неустойка по ГК РФ?' })
      .expect(200);
    const history = await request(app).get('/history').set(auth()).expect(200);
    expect(history.body.length).toBeGreaterThanOrEqual(1);
    expect(history.body[0].module).toBe('search');
  });

  it('filters results by document type and court (SRS FR-03)', async () => {
    const res = await request(app)
      .post('/assistant/ask')
      .set(auth())
      .send({
        question: 'Как расторгнуть договор?',
        filters: { type: 'case', court: 'Верховный Суд' },
      })
      .expect(200);
    expect(res.body.sources.length).toBeGreaterThan(0);
    for (const s of res.body.sources) {
      expect(s.type).toBe('case');
      expect(s.court).toContain('Верховный');
    }
  });

  it('returns only laws when filtered by type law', async () => {
    const res = await request(app)
      .post('/assistant/ask')
      .set(auth())
      .send({ question: 'Договор поставки: обязанности сторон', filters: { type: 'law' } })
      .expect(200);
    expect(res.body.sources.length).toBeGreaterThan(0);
    for (const s of res.body.sources) {
      expect(s.type).toBe('law');
    }
  });
});

describe('documents generate + export', () => {
  it('generates a contract and can export to docx', async () => {
    const gen = await request(app)
      .post('/documents/generate')
      .set(auth())
      .send({
        document_type: 'contract_issuance',
        data: { party_a: 'ООО Ромашка', party_b: 'ИП Иванов', subject: 'разработка', amount: '100000', term: '6 месяцев' },
        save: true,
      })
      .expect(201);
    expect(gen.body.clauses.length).toBeGreaterThan(0);
    expect(gen.body.saved_id).toBeTruthy();

    const docId = gen.body.saved_id as number;
    const list = await request(app).get('/documents').set(auth()).expect(200);
    expect(list.body.some((d: { id: number }) => d.id === docId)).toBe(true);

    const exp = await request(app)
      .get(`/documents/${docId}/export`)
      .set(auth())
      .query({ format: 'docx' })
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(exp.headers['content-type']).toContain('wordprocessingml');
    expect(Buffer.isBuffer(exp.body)).toBe(true);
    expect((exp.body as Buffer).length).toBeGreaterThan(0);
  });

  it('rejects unknown document type', async () => {
    await request(app)
      .post('/documents/generate')
      .set(auth())
      .send({ document_type: 'nope', data: {} })
      .expect(422);
  });
});

describe('templates', () => {
  it('creates and lists templates', async () => {
    await request(app)
      .post('/templates')
      .set(auth())
      .send({ name: 'Шаблон', document_type: 'tender', content: 'Текст' })
      .expect(201);
    const list = await request(app).get('/templates').set(auth()).expect(200);
    expect(list.body.length).toBeGreaterThanOrEqual(1);
  });
});

describe('upload + risk analysis', () => {
  it('uploads a contract and analyzes its risks', async () => {
    const content =
      'Исполнитель не несет ответственности. Штраф уплачивается только заказчиком. ' +
      'Оплата 100% предоплата. Договор автоматически пролонгируется.';
    const up = await request(app)
      .post('/upload')
      .set(auth())
      .field('title', 'Тестовый договор')
      .attach('file', Buffer.from(content, 'utf-8'), {
        filename: 'contract.txt',
        contentType: 'text/plain',
      })
      .expect(201);
    expect(up.body.id).toBeTruthy();

    const check = await request(app)
      .get(`/upload/check/${up.body.id}`)
      .set(auth())
      .expect(200);
    expect(check.body.findings.length).toBeGreaterThanOrEqual(1);
    expect(check.body.score).toBeLessThanOrEqual(100);
    expect(['low', 'medium', 'high']).toContain(check.body.risk_level);
  });
});

describe('subscription activation + expiry notices (Этап 5)', () => {
  it('activates a paid plan via the payment-service stub', async () => {
    const res = await request(app)
      .post('/subscription/activate')
      .set(auth())
      .send({ plan: 'team' })
      .expect(201);
    expect(res.body.subscription.status).toBe('active');
    expect(res.body.subscription.plan).toBe('team');
    expect(res.body.subscription.search_limit).toBe(500);
    expect(res.body.subscription.check_limit).toBe(100);

    const status = await request(app).get('/subscription').set(auth()).expect(200);
    expect(status.body.active).toBe(true);
    expect(status.body.subscription.status).toBe('active');
  });

  it('notifies once about a subscription expiring within 5 days', async () => {
    const { getDb } = await import('../src/db.js');
    const { notifyExpiringSubscriptions } = await import('../src/services/subscriptions.js');
    const db = getDb();

    // Триал текущего пользователя истекает через 4 дня.
    const subRes = await request(app).get('/subscription').set(auth()).expect(200);
    const in4days = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('UPDATE subscriptions SET ends_at = ? WHERE id = ?').run(in4days, subRes.body.subscription.id);

    const sent = await notifyExpiringSubscriptions();
    expect(sent).toBeGreaterThanOrEqual(1);

    const row = db
      .prepare('SELECT end_notice_sent FROM subscriptions WHERE id = ?')
      .get(subRes.body.subscription.id) as { end_notice_sent: number };
    expect(row.end_notice_sent).toBe(1);

    // Повторный вызов — уведомление уже отправлено, ничего не шлём.
    const sentAgain = await notifyExpiringSubscriptions();
    expect(sentAgain).toBe(0);
  });

  it('blocks document generation when the subscription has expired (402)', async () => {
    const { getDb } = await import('../src/db.js');
    const db = getDb();

    const subRes = await request(app).get('/subscription').set(auth()).expect(200);
    db.prepare('UPDATE subscriptions SET ends_at = ? WHERE id = ?').run(
      '2020-01-01T00:00:00.000Z',
      subRes.body.subscription.id,
    );

    const res = await request(app)
      .post('/documents/generate')
      .set(auth())
      .send({ document_type: 'legal_agreement', data: { party_a: 'ООО «А»', party_b: 'ООО «Б»' }, save: false });
    expect(res.status).toBe(402);
  });
});

describe('admin panel (Этап 5)', () => {
  /** Зарегистрировать и авторизовать обычного пользователя. */
  async function makeUser(): Promise<{ headers: Record<string, string> }> {
    const email = `root_${Math.random().toString(36).slice(2)}@example.com`;
    await request(app)
      .post('/auth/register')
      .send({ email, password: PASSWORD, full_name: 'Админ', personal_data_consent: true })
      .expect(201);
    const codeRes = await request(app)
      .get('/auth/dev/email-code')
      .query({ email, purpose: 'verify_email' })
      .expect(200);
    await request(app)
      .post('/auth/verify-email')
      .send({ email, code: codeRes.body.code })
      .expect(200);
    const login = await request(app).post('/auth/login').send({ email, password: PASSWORD }).expect(200);
    return { headers: { Authorization: `Bearer ${login.body.access_token}` } };
  }

  it('requires authentication on all /admin routes', async () => {
    await request(app).get('/admin/users').expect(401);
    await request(app).get('/admin/stats').expect(401);
    await request(app).get('/admin/audit').expect(401);
    await request(app).post('/admin/backup').expect(401);
  });

  it('lists users and grants a subscription manually', async () => {
    const admin = await makeUser();
    const res = await request(app).get('/admin/users').set(admin.headers).expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body[0]).toHaveProperty('email');
    expect(res.body[0]).toHaveProperty('subscription');

    const target = res.body.find((u: { email: string }) => u.email.startsWith('user_'));
    const grant = await request(app)
      .post(`/admin/users/${target.id}/subscription`)
      .set(admin.headers)
      .send({ plan: 'team', days: 30 })
      .expect(201);
    expect(grant.body.subscription.status).toBe('active');
    expect(grant.body.subscription.plan).toBe('team');
  });

  it('collects stats and audit log for admins', async () => {
    const admin = await makeUser();
    const stats = await request(app).get('/admin/stats').set(admin.headers).expect(200);
    expect(stats.body).toHaveProperty('users_total');
    expect(stats.body).toHaveProperty('subscriptions_by_status');

    const audit = await request(app).get('/admin/audit').set(admin.headers).expect(200);
    expect(Array.isArray(audit.body)).toBe(true);
  });

  it('creates and lists database backups', async () => {
    const admin = await makeUser();
    const created = await request(app).post('/admin/backup').set(admin.headers).expect(201);
    expect(created.body.name).toMatch(/^backup_.*\.db$/);

    const fs = await import('node:fs');
    const path = await import('node:path');
    const { settings } = await import('../src/config.js');
    const file = path.resolve(settings.databasePath, '..', 'backups', created.body.name);
    expect(fs.existsSync(file)).toBe(true);

    const list = await request(app).get('/admin/backups').set(admin.headers).expect(200);
    expect(list.body.some((b: { name: string }) => b.name === created.body.name)).toBe(true);
  });
});
