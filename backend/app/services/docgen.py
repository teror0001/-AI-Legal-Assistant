# -*- coding: utf-8 -*-
"""Template-based document generation.

Produces structured document text (not a binary format) for the three
business document types the MVP supports:

* ``contract_issuance``  -> договор возмездного оказания услуг
* ``tender``             -> тендерная заявка
* ``legal_agreement``    -> соглашение о расторжении / мировое соглашение

Generation is deterministic and works fully offline.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional


@dataclass
class GeneratedDocument:
    """Result of the generation step."""

    document_type: str
    title: str
    clauses: List[Dict[str, str]] = field(default_factory=list)
    metadata: Dict[str, str] = field(default_factory=dict)

    def to_plain_text(self) -> str:
        """Render the document as human readable plain text."""
        lines: List[str] = [self.title.upper(), '=' * len(self.title), '']
        for clause in self.clauses:
            lines.append(clause['heading'])
            lines.append(clause['body'])
            lines.append('')
        return '\n'.join(lines).rstrip() + '\n'


def _clean(value: Optional[object]) -> str:
    """Normalise an optional user-supplied value into a safe string."""
    if value is None:
        return '—'
    text = re.sub(r'\s+', ' ', str(value).strip())
    return text or '—'


def _fmt_amount(value: Optional[object]) -> str:
    """Format an amount field: append ruble sign if purely numeric."""
    text = _clean(value)
    if re.fullmatch(r'[\d\s.,]+', text):
        return f'{text} руб.'
    return text


def _today() -> str:
    return datetime.now(timezone.utc).strftime('%d.%m.%Y')


def _generate_contract_issuance(data: Dict[str, object]) -> GeneratedDocument:
    party_a = _clean(data.get('party_a'))
    party_b = _clean(data.get('party_b'))
    subject = _clean(data.get('subject'))
    amount = _fmt_amount(data.get('amount'))
    term = _clean(data.get('term'))

    doc = GeneratedDocument(
        document_type='contract_issuance',
        title='Договор возмездного оказания услуг',
        metadata={'дата': _today(), 'тип': 'Договор'},
    )
    doc.clauses = [
        {
            'heading': '1. Стороны договора',
            'body': (
                f'Заказчик: {party_a}.\n'
                f'Исполнитель: {party_b}.\n'
                'Совместно именуемые «Стороны».'
            ),
        },
        {
            'heading': '2. Предмет договора',
            'body': (
                f'Исполнитель обязуется по заданию Заказчика оказать услуги: {subject}. '
                'Заказчик обязуется принять и оплатить оказанные услуги.'
            ),
        },
        {
            'heading': '3. Стоимость и порядок расчётов',
            'body': (
                f'Стоимость услуг составляет {amount}. '
                'Оплата производится в течение 10 (десяти) рабочих дней с момента '
                'подписания акта оказанных услуг.'
            ),
        },
        {
            'heading': '4. Срок действия',
            'body': f'Договор вступает в силу с момента подписания и действует {term}.',
        },
        {
            'heading': '5. Ответственность Сторон',
            'body': (
                'Стороны несут ответственность за неисполнение или ненадлежащее '
                'исполнение обязательств по настоящему Договору в соответствии с '
                'действующим законодательством Российской Федерации.'
            ),
        },
        {
            'heading': '6. Реквизиты и подписи Сторон',
            'body': (
                f'Дата составления: {_today()}.\n'
                f'Заказчик: {party_a} ______________________\n'
                f'Исполнитель: {party_b} ______________________'
            ),
        },
    ]
    return doc


def _generate_tender(data: Dict[str, object]) -> GeneratedDocument:
    applicant = _clean(data.get('party_a') or data.get('applicant'))
    tender_ref = _clean(data.get('tender_ref') or data.get('subject'))
    amount = _fmt_amount(data.get('amount'))
    term = _clean(data.get('term'))

    doc = GeneratedDocument(
        document_type='tender',
        title='Тендерная заявка',
        metadata={'дата': _today(), 'тип': 'Заявка'},
    )
    doc.clauses = [
        {
            'heading': '1. Сведения об участнике',
            'body': f'Участник размещения заказа: {applicant}.',
        },
        {
            'heading': '2. Предмет заявки',
            'body': (
                f'Настоящая заявка подаётся на участие в процедуре: {tender_ref}. '
                'Участник подтверждает соответствие всем требованиям извещения.'
            ),
        },
        {
            'heading': '3. Ценовое предложение',
            'body': f'Предлагаемая цена исполнения договора: {amount}.',
        },
        {
            'heading': '4. Сроки',
            'body': f'Срок исполнения обязательств: {term}.',
        },
        {
            'heading': '5. Заверение участника',
            'body': (
                'Участник подтверждает достоверность указанных сведений и согласие '
                f'с условиями договора. Дата: {_today()}.\n'
                f'{applicant} ______________________'
            ),
        },
    ]
    return doc


def _generate_legal_agreement(data: Dict[str, object]) -> GeneratedDocument:
    party_a = _clean(data.get('party_a'))
    party_b = _clean(data.get('party_b'))
    subject = _clean(data.get('subject'))
    term = _clean(data.get('term'))

    doc = GeneratedDocument(
        document_type='legal_agreement',
        title='Соглашение Сторон',
        metadata={'дата': _today(), 'тип': 'Соглашение'},
    )
    doc.clauses = [
        {
            'heading': '1. Стороны',
            'body': f'{party_a} и {party_b}, совместно именуемые «Стороны».',
        },
        {
            'heading': '2. Предмет соглашения',
            'body': (
                f'Стороны договорились урегулировать следующий вопрос: {subject}.'
            ),
        },
        {
            'heading': '3. Условия урегулирования',
            'body': (
                'Стороны пришли к соглашению о следующих условиях урегулирования '
                f'спорных отношений: {term}.'
            ),
        },
        {
            'heading': '4. Заключительные положения',
            'body': (
                'Настоящее соглашение вступает в силу с момента подписания и '
                'составлено в двух экземплярах, имеющих равную юридическую силу.\n'
                f'Дата: {_today()}.\n'
                f'{party_a} ______________________\n'
                f'{party_b} ______________________'
            ),
        },
    ]
    return doc


_GENERATORS = {
    'contract_issuance': _generate_contract_issuance,
    'tender': _generate_tender,
    'legal_agreement': _generate_legal_agreement,
}


def generate_document(document_type: str, data: Dict[str, object]) -> GeneratedDocument:
    """Generate a structured document for the given type.

    Raises ``ValueError`` for an unsupported document type.
    """
    generator = _GENERATORS.get(document_type)
    if generator is None:
        supported = ', '.join(sorted(_GENERATORS))
        raise ValueError(
            f'Неподдерживаемый тип документа: {document_type!r}. Доступно: {supported}'
        )
    return generator(data)

def parse_plain_text(text: str) -> GeneratedDocument:
    """Reconstruct a :class:`GeneratedDocument` from its ``to_plain_text`` form.

    Inverse of :meth:`GeneratedDocument.to_plain_text`; used to re-export a
    saved document (whose clauses were flattened to text on storage) back to
    DOCX/PDF without regenerating it from scratch.
    """
    lines = (text or '').splitlines()
    idx = 0
    while idx < len(lines) and not lines[idx].strip():
        idx += 1
    title = lines[idx].strip() if idx < len(lines) else 'Документ'
    idx += 1
    if idx < len(lines) and set(lines[idx].strip()) == {'='}:
        idx += 1

    clauses: List[Dict[str, str]] = []
    block: List[str] = []

    def _flush() -> None:
        nonlocal block
        if block:
            heading = block[0].strip()
            body = '\n'.join(block[1:]).strip()
            if heading:
                clauses.append({'heading': heading, 'body': body})
            block = []

    for line in lines[idx:]:
        if line.strip() == '':
            _flush()
        else:
            block.append(line)
    _flush()

    return GeneratedDocument(document_type='saved', title=title, clauses=clauses)

