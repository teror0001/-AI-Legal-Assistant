# -*- coding: utf-8 -*-
"""Question-answering service: RAG retrieval + LLM composition + citations.

Guarantees the README requirement that every answer is accompanied by a minimum
of two verifiable source references. If the corpus yields fewer than two
relevant fragments, the answer explicitly states that grounding is insufficient
rather than fabricating citations.
"""

import asyncio
from dataclasses import dataclass
from typing import List, Optional

from .llm import (
    OfflineProvider,
    build_context_block,
    citations_block,
    get_llm_provider,
)
from .rag import BM25Retriever, RetrievedChunk, get_retriever

MIN_CITATIONS = 2

SYSTEM_PROMPT = (
    'Ты — юридический ассистент по законодательству РФ. Отвечай строго на основе '
    'предоставленного контекста из правовых норм и судебной практики. Не додумывай '
    'факты. Всегда ссылайся на конкретные нормы. Если контекста недостаточно — '
    'честно об этом скажи. Отвечай на русском языке.'
)


@dataclass
class QAResult:
    question: str
    answer: str
    citations: List[str]
    sources: List[RetrievedChunk]
    grounded: bool
    provider: str = 'offline'


class QAService:
    def __init__(self, retriever: Optional[BM25Retriever] = None) -> None:
        self.retriever = retriever or get_retriever()

    async def answer(self, question: str, top_k: int = 5) -> QAResult:
        question = (question or '').strip()
        if not question:
            raise ValueError('Вопрос не может быть пустым')

        chunks = self.retriever.search(question, top_k=top_k)
        grounded = len(chunks) >= MIN_CITATIONS

        context = build_context_block(chunks)
        user_prompt = (
            f'Вопрос пользователя:\n{question}\n\n'
            f'Контекст (правовые нормы и практика):\n{context}\n\n'
            'Сформулируй ответ со ссылками на нормы из контекста.'
        )

        provider = get_llm_provider(chunks)
        if isinstance(provider, OfflineProvider):
            # offline provider already carries the chunks
            answer = provider.complete(SYSTEM_PROMPT, user_prompt)
        else:
            # Run the blocking HTTP call in a worker thread to not block the loop.
            answer = await asyncio.to_thread(provider.complete, SYSTEM_PROMPT, user_prompt)

        citations = [c.citation for c in chunks[:top_k]]
        if not grounded:
            answer = (
                'Недостаточно релевантных источников в корпусе для надёжного ответа. '
                'Ниже приведено то, что удалось найти.\n\n' + answer
            )

        # Always append the verifiable source list to the answer body.
        source_lines = citations_block(chunks)
        full_answer = answer if not source_lines else f'{answer}\n\nИсточники:\n{source_lines}'

        return QAResult(
            question=question,
            answer=full_answer,
            citations=citations,
            sources=chunks[:top_k],
            grounded=grounded,
            provider=provider.name,
        )
