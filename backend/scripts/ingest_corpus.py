# -*- coding: utf-8 -*-
"""Ingest/validate the bundled legal corpus and warm up the RAG retriever.

This is an operational sanity check: it verifies that every corpus entry has
the mandatory citation metadata required by the product spec (each answer must
carry >= 2 verifiable sources) and that the BM25 retriever returns grounded
results for a set of representative questions.

Usage (from the ``backend`` directory)::

    python -m scripts.ingest_corpus
"""

from app.data.legal_corpus import CORPUS_META, DOCUMENTS
from app.services.rag import get_retriever

REQUIRED_FIELDS = ('id', 'type', 'citation', 'title', 'text')

# Representative questions covering different legal areas of the corpus.
SAMPLE_QUESTIONS = [
    'Можно ли отказаться от исполнения договора в одностороннем порядке?',
    'Какой размер процентов за просрочку платежа?',
    'Что такое неустойка и зачем она нужна?',
    'Как определяется арендная плата?',
    'Каковы требования к заявке на участие в закупке по 44-ФЗ?',
]


def validate_corpus() -> int:
    """Return the number of validation errors found (0 == corpus is healthy)."""
    errors = 0
    seen_ids = set()
    for i, doc in enumerate(DOCUMENTS):
        for field in REQUIRED_FIELDS:
            if not str(doc.get(field, '')).strip():
                print(f"[ingest] ОШИБКА: документ #{i} без поля {field!r}")
                errors += 1
        doc_id = doc.get('id')
        if doc_id in seen_ids:
            print(f"[ingest] ОШИБКА: дублирующийся id {doc_id!r}")
            errors += 1
        seen_ids.add(doc_id)
        if doc.get('type') not in ('law', 'case'):
            print(f"[ingest] ОШИБКА: неизвестный type {doc.get('type')!r} у {doc_id}")
            errors += 1
    return errors


def main() -> None:
    print(f"[ingest] версия корпуса: {CORPUS_META.get('version')}, "
          f"записей: {len(DOCUMENTS)}")

    errors = validate_corpus()
    if errors:
        print(f"[ingest] корпус невалиден: {errors} ошибок.")
        raise SystemExit(1)
    print("[ingest] валидация корпуса: OK")

    retriever = get_retriever()
    total = 0
    for question in SAMPLE_QUESTIONS:
        hits = retriever.search(question, top_k=2)
        if len(hits) >= 2:
            total += 1
            print(f"[ingest] OK ({len(hits)} источника): {question}")
            for h in hits:
                print(f"         - {h.citation} (score={h.score})")
        else:
            print(f"[ingest] СЛАБО ({len(hits)} источника): {question}")

    print(f"[ingest] вопросов с >=2 источниками: {total}/{len(SAMPLE_QUESTIONS)}")
    print("[ingest] готово.")


if __name__ == '__main__':
    main()
