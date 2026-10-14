# -*- coding: utf-8 -*-
"""Seed the database with a demo user, templates and a sample document.

Idempotent: safe to run repeatedly — it only inserts data that is missing.

Usage (from the ``backend`` directory)::

    python -m scripts.seed

Reads the same settings/DB as the app, so it honours ``DATABASE_URL_OVERRIDE``.
"""

import asyncio
import json

from sqlalchemy import select

from app.database import async_session, init_db
from app.core.security import hash_password
from app.models.user import User
from app.models.document import Template, SavedDocument

DEMO_EMAIL = 'demo@example.com'
DEMO_PASSWORD = 'demo12345'

DEMO_TEMPLATES = [
    {
        'name': 'Договор поставки (базовый)',
        'document_type': 'contract_issuance',
        'language': 'ru',
        'is_public': True,
        'content': (
            'Договор поставки\n\n'
            '1. Предмет договора. Поставщик обязуется передать Товар, '
            'а Покупатель — принять и оплатить его.\n'
            '2. Срок поставки. Указан в Спецификации (Приложение №1).\n'
            '3. Цена и порядок расчётов. Оплата производится в течение '
            '30 (тридцати) календарных дней с даты поставки.\n'
        ),
    },
    {
        'name': 'Заявка на участие в закупке (44-ФЗ)',
        'document_type': 'tender',
        'language': 'ru',
        'is_public': True,
        'content': (
            'Заявка на участие в закупке\n\n'
            '1. Сведения об участнике. Наименование, ИНН, адрес.\n'
            '2. Соответствие требованиям. Участник подтверждает отсутствие '
            'в РНП сведений о нём (ст. 31 44-ФЗ).\n'
            '3. Обеспечение заявки. Размер и реквизиты для перечисления.\n'
        ),
    },
]

SAMPLE_DOCUMENT = {
    'title': 'Договор аренды помещения (пример)',
    'document_type': 'legal_agreement',
    'content': (
        'Договор аренды нежилого помещения\n\n'
        '1. Предмет. Арендодатель передаёт Во временное влание помещение.\n'
        '2. Срок аренды — 11 (одиннадцать) месяцев.\n'
        '3. Арендная плата — согласно Приложению №1; изменяется по '
        'соглашению сторон (ст. 614 ГК РФ).\n'
        '4. Риски случайной гибели имущества несёт собственник '
        '(ст. 669 ГК РФ).\n'
    ),
    'status': 'draft',
    'format': 'docx',
}


async def seed() -> None:
    # Make sure the schema exists (handy when running without Alembic first).
    await init_db()

    async with async_session() as db:
        # --- demo user ---
        result = await db.execute(select(User).where(User.email == DEMO_EMAIL))
        user = result.scalar_one_or_none()
        if user is None:
            user = User(
                email=DEMO_EMAIL,
                password_hash=hash_password(DEMO_PASSWORD),
                full_name='Демо Пользователь',
                company_name='ООО «Пример»',
                is_active=True,
            )
            db.add(user)
            await db.flush()
            print(f'[seed] создан пользователь {DEMO_EMAIL} (пароль: {DEMO_PASSWORD})')
        else:
            print(f'[seed] пользователь {DEMO_EMAIL} уже существует')

        # --- templates ---
        for tpl in DEMO_TEMPLATES:
            existing = await db.execute(
                select(Template).where(
                    Template.name == tpl['name'],
                    Template.owner_id == user.id,
                )
            )
            if existing.scalar_one_or_none() is None:
                db.add(
                    Template(
                        owner_id=user.id,
                        name=tpl['name'],
                        document_type=tpl['document_type'],
                        language=tpl['language'],
                        is_public=tpl['is_public'],
                        content=tpl['content'],
                    )
                )
                print(f"[seed] добавлен шаблон «{tpl['name']}»")
            else:
                print(f"[seed] шаблон «{tpl['name']}» уже существует")

        # --- sample saved document ---
        existing_doc = await db.execute(
            select(SavedDocument).where(
                SavedDocument.title == SAMPLE_DOCUMENT['title'],
                SavedDocument.owner_id == user.id,
            )
        )
        if existing_doc.scalar_one_or_none() is None:
            db.add(
                SavedDocument(
                    owner_id=user.id,
                    title=SAMPLE_DOCUMENT['title'],
                    document_type=SAMPLE_DOCUMENT['document_type'],
                    content=SAMPLE_DOCUMENT['content'],
                    status=SAMPLE_DOCUMENT['status'],
                    format=SAMPLE_DOCUMENT['format'],
                )
            )
            print(f"[seed] добавлен документ «{SAMPLE_DOCUMENT['title']}»")
        else:
            print(f"[seed] документ «{SAMPLE_DOCUMENT['title']}» уже существует")

        await db.commit()

    print('[seed] готово.')


def main() -> None:
    asyncio.run(seed())


if __name__ == '__main__':
    main()
