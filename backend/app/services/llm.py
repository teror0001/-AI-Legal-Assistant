# -*- coding: utf-8 -*-
"""LLM abstraction with an offline fallback.

The assistant must produce grounded answers with citations. When no LLM API key
is configured (the common MVP/local-dev case), the `OfflineProvider` composes a
deterministic answer purely from retrieved context — no network required. When a
key is present, `HttpProvider` talks to an OpenAI-compatible chat endpoint
(YandexGPT/GigaChat/OpenAI all expose such an interface), keeping the code
provider-agnostic.
"""

from typing import List, Optional, Protocol

from ..config import get_settings
from .rag import RetrievedChunk


class LLMProvider(Protocol):
    """Minimal contract for a completion backend."""

    name: str

    def complete(self, system_prompt: str, user_prompt: str) -> str:  # pragma: no cover - protocol
        ...


def build_context_block(chunks: List[RetrievedChunk], max_chunks: int = 5) -> str:
    """Render retrieved chunks into a compact context block for the prompt."""
    lines: List[str] = []
    for i, chunk in enumerate(chunks[:max_chunks], start=1):
        lines.append(
            f'[{i}] {chunk.citation} — {chunk.title}\n'
            f'{chunk.snippet or chunk.text}'
        )
    return '\n\n'.join(lines)


def citations_block(chunks: List[RetrievedChunk], max_chunks: int = 5) -> str:
    """Render the human-facing list of verifiable sources."""
    lines: List[str] = []
    for chunk in chunks[:max_chunks]:
        lines.append(f'{chunk.citation} — {chunk.title} ({chunk.url})')
    return '\n'.join(lines)


class OfflineProvider:
    """Deterministic, network-free provider that grounds on retrieved context.

    It never fabricates sources: the answer body is assembled from the retrieved
    chunks themselves and the citation list is taken verbatim from them. This
    guarantees the README requirement of >= 2 verifiable references whenever the
    corpus has at least 2 relevant fragments.
    """

    name = 'offline'

    def __init__(self, chunks: List[RetrievedChunk]) -> None:
        self.chunks = chunks

    def complete(self, system_prompt: str, user_prompt: str) -> str:
        if not self.chunks:
            return (
                'В загруженном корпусе не найдено релевантных норм по вашему запросу. '
                'Уточните формулировку или добавьте источники в корпус.'
            )
        intro = 'На основе найденных в корпусе правовых норм и практики:\n'
        body_parts: List[str] = []
        for i, chunk in enumerate(self.chunks[:5], start=1):
            body_parts.append(f'{i}. {chunk.citation}: {chunk.snippet or chunk.text}')
        body = '\n'.join(body_parts)
        return f'{intro}\n{body}\n\nИсточники приведены ниже.'


class HttpProvider:
    """OpenAI-compatible chat-completions provider.

    Kept intentionally small. Uses httpx synchronously inside a thread via the
    caller, or can be awaited; here we expose a blocking `complete` and the
    service runs it in a thread pool to avoid blocking the event loop.
    """

    name = 'http'

    def __init__(
        self,
        api_key: str,
        model: str,
        base_url: str,
        timeout: float = 30.0,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip('/')
        self.timeout = timeout

    def complete(self, system_prompt: str, user_prompt: str) -> str:
        import httpx

        headers = {
            'Authorization': f'Bearer {self.api_key}',
            'Content-Type': 'application/json',
        }
        payload = {
            'model': self.model,
            'messages': [
                {'role': 'system', 'content': system_prompt},
                {'role': 'user', 'content': user_prompt},
            ],
            'temperature': 0.2,
        }
        resp = httpx.post(
            f'{self.base_url}/chat/completions',
            headers=headers,
            json=payload,
            timeout=self.timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        return data['choices'][0]['message']['content'].strip()


def get_llm_provider(chunks: Optional[List[RetrievedChunk]] = None) -> LLMProvider:
    """Return the configured provider, or the offline one when unconfigured."""
    settings = get_settings()
    if settings.llm_api_key:
        return HttpProvider(
            api_key=settings.llm_api_key,
            model=settings.llm_model,
            base_url=settings.llm_base_url,
        )
    return OfflineProvider(chunks or [])
