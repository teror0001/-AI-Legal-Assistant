# -*- coding: utf-8 -*-
"""Integration tests for the backend. Uses SQLite (in-memory) for fast local runs.

Run from the `backend` directory:
    python -m pytest tests -v
"""
import asyncio
from contextlib import contextmanager
from typing import AsyncGenerator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker

from app.database import get_db
from app.main import app
from app.models import Base

# SQLite in-memory engine for tests (no PostgreSQL required locally).
TEST_DATABASE_URL = 'sqlite+aiosqlite:///:memory:'
engine = create_async_engine(TEST_DATABASE_URL, echo=False)
async_session = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


@contextmanager
def run_async(coro):
    loop = asyncio.new_event_loop()
    try:
        yield loop.run_until_complete(coro)
    finally:
        loop.close()


@pytest.fixture()
def client():
    async def _setup():
        async def _override_get_db():
            async with async_session() as session:
                yield session

        app.dependency_overrides[get_db] = _override_get_db

        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

        return TestClient(app)

    async def _teardown():
        app.dependency_overrides.clear()
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
        await engine.dispose()

    test_client = asyncio.run(_setup())
    yield test_client
    asyncio.run(_teardown())


class TestAuth:
    async def test_register_and_login(self, client):
        resp = client.post('/auth/register', json={
            'email': 'test@example.com',
            'password': 'SecurePass123!',
            'full_name': 'Тест Тестовый',
        })
        assert resp.status_code == 201, resp.text
        data = resp.json()
        assert data['email'] == 'test@example.com'
        user_id = data['id']

        resp = client.post('/auth/login', json={
            'email': 'test@example.com',
            'password': 'SecurePass123!',
        })
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert 'access_token' in data
        assert 'refresh_token' in data
        assert data['user']['id'] == user_id

    async def test_login_wrong_password(self, client):
        resp = client.post('/auth/register', json={
            'email': 'wrong@example.com',
            'password': 'SecurePass123!',
        })
        assert resp.status_code == 201
        resp = client.post('/auth/login', json={
            'email': 'wrong@example.com',
            'password': 'WrongPassword!',
        })
        assert resp.status_code == 401

    async def test_register_duplicate_email(self, client):
        client.post('/auth/register', json={
            'email': 'dup@example.com',
            'password': 'SecurePass123!',
        })
        resp = client.post('/auth/register', json={
            'email': 'dup@example.com',
            'password': 'AnotherPass123!',
        })

class TestDocuments:
    async def test_create_list_documents(self, client):
        client.post('/auth/register', json={
            'email': 'doc@example.com',
            'password': 'SecurePass123!',
        })
        token = client.post('/auth/login', json={
            'email': 'doc@example.com',
            'password': 'SecurePass123!',
        }).json()['access_token']
        headers = {'Authorization': f'Bearer {token}'}
        resp = client.post('/documents', json={
            'title': 'Договор поставки',
            'document_type': 'contract_issuance',
            'content': 'Текст договора...',
        }, headers=headers)
        assert resp.status_code == 201, resp.text
        doc = resp.json()
        assert doc['title'] == 'Договор поставки'
        assert doc['document_type'] == 'contract_issuance'

        resp = client.get('/documents', headers=headers)
        assert resp.status_code == 200
        assert len(resp.json()) == 1

    async def test_update_document(self, client):
        client.post('/auth/register', json={
            'email': 'upd@example.com',
            'password': 'SecurePass123!',
        })
        token = client.post('/auth/login', json={
            'email': 'upd@example.com',
            'password': 'SecurePass123!',
        }).json()['access_token']
        headers = {'Authorization': f'Bearer {token}'}
        created = client.post('/documents', json={
            'title': 'Old title',
            'document_type': 'tender',
            'content': 'Content',
        }, headers=headers).json()
        doc_id = created['id']
        resp = client.put(f'/documents/{doc_id}', json={'title': 'New title'}, headers=headers)
        assert resp.status_code == 200, resp.text
        assert resp.json()['title'] == 'New title'

    async def test_delete_document(self, client):
        client.post('/auth/register', json={
            'email': 'del@example.com',
            'password': 'SecurePass123!',
        })
        token = client.post('/auth/login', json={
            'email': 'del@example.com',
            'password': 'SecurePass123!',
        }).json()['access_token']
        headers = {'Authorization': f'Bearer {token}'}
        created = client.post('/documents', json={
            'title': 'To delete',
            'document_type': 'legal_agreement',
            'content': 'x',
        }, headers=headers).json()
        doc_id = created['id']
        resp = client.delete(f'/documents/{doc_id}', headers=headers)
        assert resp.status_code == 204, resp.text
        assert client.get('/documents', headers=headers).json() == []


class TestTemplates:
    async def test_template_crud(self, client):
        client.post('/auth/register', json={
            'email': 'tpl@example.com',
            'password': 'SecurePass123!',
        })
        token = client.post('/auth/login', json={
            'email': 'tpl@example.com',
            'password': 'SecurePass123!',
        }).json()['access_token']
        headers = {'Authorization': f'Bearer {token}'}
        created = client.post('/templates', json={
            'name': 'Шаблон договора',
            'document_type': 'contract_issuance',
            'content': 'Шаблон...',
        }, headers=headers)
        assert created.status_code == 201, created.text
        tid = created.json()['id']
        got = client.get(f'/templates/{tid}', headers=headers).json()
        assert got['name'] == 'Шаблон договора'
        client.put(f'/templates/{tid}', json={'name': 'Обновлённый шаблон'}, headers=headers)
        updated = client.get(f'/templates/{tid}', headers=headers).json()
        assert updated['name'] == 'Обновлённый шаблон'
        assert client.delete(f'/templates/{tid}', headers=headers).status_code == 204
        assert client.get('/templates', headers=headers).json() == []


def _register_and_auth(client, email):
    client.post('/auth/register', json={'email': email, 'password': 'SecurePass123!'})
    token = client.post('/auth/login', json={
        'email': email, 'password': 'SecurePass123!',
    }).json()['access_token']
    return {'Authorization': f'Bearer {token}'}


class TestAssistant:
    async def test_ask_returns_grounded_answer_with_citations(self, client):
        headers = _register_and_auth(client, 'ask@example.com')
        resp = client.post('/assistant/ask', json={
            'question': 'Как расторгнуть договор аренды?',
            'top_k': 5,
        }, headers=headers)
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data['grounded'] is True
        assert data['answer']
        assert len(data['citations']) >= 2
        assert len(data['sources']) >= 2
        # README requirement: at least 2 verifiable references.
        assert data['provider'] in ('offline', 'http')
        for src in data['sources']:
            assert src['citation']
            assert src['title']

    async def test_ask_unrelated_question_not_grounded(self, client):
        headers = _register_and_auth(client, 'ask2@example.com')
        resp = client.post('/assistant/ask', json={
            'question': 'квантовая физика фотосинтез водорослей',
            'top_k': 5,
        }, headers=headers)
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data['grounded'] is False

    async def test_ask_requires_auth(self, client):
        resp = client.post('/assistant/ask', json={'question': 'Какой-то вопрос?'})
        assert resp.status_code == 401

    async def test_ask_records_history(self, client):
        headers = _register_and_auth(client, 'askhist@example.com')
        client.post('/assistant/ask', json={'question': 'Как расторгнуть договор?'}, headers=headers)
        hist = client.get('/history', headers=headers).json()
        search_items = [h for h in hist if h['module'] == 'search']
        assert len(search_items) >= 1


class TestDocumentGeneration:
    def _params(self):
        return {
            'party_a': 'ООО Ромашка',
            'party_b': 'ИП Иванов',
            'subject': 'Поставка оборудования',
            'amount': '1 000 000 руб.',
            'term': '12 месяцев',
            'date': '14.10.2026',
        }

    async def test_generate_contract_returns_clauses(self, client):
        headers = _register_and_auth(client, 'gen@example.com')
        resp = client.post('/documents/generate', json={
            'document_type': 'contract_issuance',
            'data': self._params(),
            'title': 'Договор поставки',
            'save': True,
        }, headers=headers)
        assert resp.status_code == 201, resp.text
        data = resp.json()
        assert data['title'] == 'Договор поставки'
        assert data['content']
        assert len(data['clauses']) >= 3
        # Values from parameters must appear in the generated content.
        assert 'ООО Ромашка' in data['content']
        assert data['saved_id'] is not None

    async def test_generate_unknown_type_is_rejected(self, client):
        headers = _register_and_auth(client, 'genbad@example.com')
        resp = client.post('/documents/generate', json={
            'document_type': 'not_a_real_type',
            'data': {},
        }, headers=headers)
        # The schema's regex pattern rejects unknown types at validation (422);
        # the service would return 400 if it ever reached that layer.
        assert resp.status_code in (400, 422)

    async def test_export_docx_and_pdf(self, client, tmp_path, monkeypatch):
        from app.database import settings
        monkeypatch.setattr(settings, 'upload_dir', tmp_path)

        headers = _register_and_auth(client, 'exp@example.com')
        gen = client.post('/documents/generate', json={
            'document_type': 'legal_agreement',
            'data': self._params(),
            'save': True,
        }, headers=headers)
        doc_id = gen.json()['saved_id']

        for fmt, media in (
            ('docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
            ('pdf', 'application/pdf'),
        ):
            resp = client.get(f'/documents/{doc_id}/export?fmt={fmt}', headers=headers)
            assert resp.status_code == 200, resp.text
            assert resp.headers['content-type'] == media
            assert len(resp.content) > 1000  # a real, non-empty document


class TestUploadAnalyze:
    _RISKY = (
        'Исполнитель вправе в одностороннем порядке изменять условия договора. '
        'Договор автоматически пролонгируется на тот же срок. '
        'Результаты будут готовы в разумный срок.'
    )

    async def test_upload_persists_and_analyze_finds_risks(self, client, tmp_path, monkeypatch):
        from app.database import settings
        monkeypatch.setattr(settings, 'upload_dir', tmp_path)

        headers = _register_and_auth(client, 'risk@example.com')
        up = client.post(
            '/upload',
            data={'title': 'Рискованный договор'},
            files={'file': ('contract.txt', self._RISKY.encode('utf-8'), 'text/plain')},
            headers=headers,
        )
        assert up.status_code == 201, up.text
        contract_id = up.json()['id']

        resp = client.post(f'/upload/{contract_id}/analyze', headers=headers)
        assert resp.status_code == 200, resp.text
        report = resp.json()
        assert report['upload_id'] == contract_id
        assert report['risk_level'] in ('low', 'medium', 'high')
        assert len(report['findings']) >= 2
        # High-risk unilateral-change clause must be detected.
        codes = [f['code'] for f in report['findings']]
        assert 'unilateral_change' in codes
        assert report['summary']

    async def test_analyze_persists_legal_check(self, client, tmp_path, monkeypatch):
        from app.database import settings
        monkeypatch.setattr(settings, 'upload_dir', tmp_path)

        headers = _register_and_auth(client, 'riskcheck@example.com')
        up = client.post(
            '/upload',
            data={'title': 'Договор'},
            files={'file': ('c.txt', self._RISKY.encode('utf-8'), 'text/plain')},
            headers=headers,
        )
        contract_id = up.json()['id']
        rep = client.post(f'/upload/{contract_id}/analyze', headers=headers).json()
        check_id = rep['check_id']

        # The persisted check must be retrievable via /upload/check/{id}.
        got = client.get(f'/upload/check/{check_id}', headers=headers)
        assert got.status_code == 200
        assert got.json()['check_type'] == 'auto'

    async def test_analyze_unknown_contract_is_404(self, client):
        headers = _register_and_auth(client, 'risk404@example.com')
        resp = client.post('/upload/999999/analyze', headers=headers)
        assert resp.status_code == 404

