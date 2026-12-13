/**
 * Integration tests for chat sessions (/chats).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

let token = '';
const PASSWORD = 'secret123';

async function registerAndLogin(): Promise<string> {
  const email = `chats_${Math.random().toString(36).slice(2)}@example.com`;
  await request(app)
    .post('/auth/register')
    .send({ email, password: PASSWORD, full_name: 'Тест', personal_data_consent: true })
    .expect(201);
  const codeRes = await request(app)
    .get('/auth/dev/email-code')
    .query({ email, purpose: 'verify_email' })
    .expect(200);
  await request(app).post('/auth/verify-email').send({ email, code: codeRes.body.code }).expect(200);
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

describe('chats', () => {
  it('requires auth', async () => {
    await request(app).get('/chats').expect(401);
  });

  it('creates, lists, renames and deletes a chat', async () => {
    const created = await request(app)
      .post('/chats')
      .set(auth())
      .send({ title: 'Проверка договора' })
      .expect(201);
    expect(created.body.title).toBe('Проверка договора');

    const list = await request(app).get('/chats').set(auth()).expect(200);
    expect(list.body.map((c: { id: number }) => c.id)).toContain(created.body.id);

    const renamed = await request(app)
      .patch(`/chats/${created.body.id}`)
      .set(auth())
      .send({ title: 'Новое имя' })
      .expect(200);
    expect(renamed.body.title).toBe('Новое имя');

    await request(app).delete(`/chats/${created.body.id}`).set(auth()).expect(204);
    const after = await request(app).get('/chats').set(auth()).expect(200);
    expect(after.body.map((c: { id: number }) => c.id)).not.toContain(created.body.id);
  });

  it('stores and returns messages', async () => {
    const chat = await request(app).post('/chats').set(auth()).send({}).expect(201);

    await request(app)
      .post(`/chats/${chat.body.id}/messages`)
      .set(auth())
      .send({ role: 'user', text: 'Вопрос' })
      .expect(201);
    await request(app)
      .post(`/chats/${chat.body.id}/messages`)
      .set(auth())
      .send({ role: 'assistant', text: 'Ответ', result: '{"answer":"Ответ"}' })
      .expect(201);

    const full = await request(app).get(`/chats/${chat.body.id}`).set(auth()).expect(200);
    expect(full.body.chat.id).toBe(chat.body.id);
    expect(full.body.messages).toHaveLength(2);
    expect(full.body.messages[0].role).toBe('user');
    expect(full.body.messages[1].result).toContain('Ответ');
  });

  it('hides other users chats', async () => {
    const chat = await request(app).post('/chats').set(auth()).send({ title: 'Личный' }).expect(201);
    const otherToken = await registerAndLogin();
    await request(app)
      .get(`/chats/${chat.body.id}`)
      .set({ Authorization: `Bearer ${otherToken}` })
      .expect(404);
    await request(app)
      .delete(`/chats/${chat.body.id}`)
      .set({ Authorization: `Bearer ${otherToken}` })
      .expect(404);
  });

  it('validates empty title on rename', async () => {
    const chat = await request(app).post('/chats').set(auth()).send({}).expect(201);
    await request(app)
      .patch(`/chats/${chat.body.id}`)
      .set(auth())
      .send({ title: '   ' })
      .expect(422);
  });
});
