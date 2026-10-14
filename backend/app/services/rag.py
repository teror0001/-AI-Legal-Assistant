# -*- coding: utf-8 -*-
"""RAG retriever over the bundled legal corpus (offline, BM25).

The retriever is deliberately dependency-free (pure-Python BM25) so that legal
search works without a running Qdrant instance — an explicit MVP requirement.
Every returned chunk carries citation metadata so answers can be grounded in at
least 2 verifiable sources.
"""

import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from ..core.text import best_snippet, normalize, tokenize
from ..data.legal_corpus import CORPUS_META, DOCUMENTS


@dataclass
class RetrievedChunk:
    """A single ranked corpus fragment with citation metadata."""

    id: str
    type: str
    title: str
    citation: str
    url: str
    text: str
    tags: List[str] = field(default_factory=list)
    score: float = 0.0
    snippet: str = ''


class BM25Retriever:
    """Okapi BM25 retriever built once at construction time.

    k1 controls term-frequency saturation, b controls length normalization.
    Standard defaults (1.5 / 0.75) work well for short legal fragments.
    """

    def __init__(
        self,
        documents: Optional[List[dict]] = None,
        k1: float = 1.5,
        b: float = 0.75,
    ) -> None:
        self.k1 = k1
        self.b = b
        self.documents = list(documents) if documents is not None else list(DOCUMENTS)
        self.corpus_meta = dict(CORPUS_META)

        self._doc_tokens: List[List[str]] = []
        self._doc_lens: List[int] = []
        self._term_freqs: List[Dict[str, int]] = []
        self._doc_freq: Dict[str, int] = {}

        for doc in self.documents:
            # Index title, tags and body; tags get a small relevance boost by
            # being repeated (they are curated keywords).
            tag_text = ' '.join(doc.get('tags', []))
            tokens = tokenize(
                ' '.join(
                    [
                        doc.get('title', ''),
                        doc.get('text', ''),
                        tag_text,
                    ]
                )
            )
            self._doc_tokens.append(tokens)
            self._doc_lens.append(len(tokens))
            freqs: Dict[str, int] = {}
            for tok in tokens:
                freqs[tok] = freqs.get(tok, 0) + 1
            self._term_freqs.append(freqs)
            for term in freqs:
                self._doc_freq[term] = self._doc_freq.get(term, 0) + 1

        self._num_docs = len(self.documents)
        self._avg_len = (
            sum(self._doc_lens) / self._num_docs if self._num_docs else 0.0
        )

    def _idf(self, term: str) -> float:
        n = self._doc_freq.get(term, 0)
        if n == 0:
            return 0.0
        # Robertson/Sparck Jones idf, floored to avoid negatives.
        return max(0.0, math.log((self._num_docs - n + 0.5) / (n + 0.5) + 1.0))

    def _score_doc(self, index: int, query_tokens: List[str]) -> float:
        freqs = self._term_freqs[index]
        doc_len = self._doc_lens[index] or 1
        denom_norm = self.k1 * (1 - self.b + self.b * doc_len / (self._avg_len or 1))
        score = 0.0
        for term in query_tokens:
            tf = freqs.get(term, 0)
            if not tf:
                continue
            idf = self._idf(term)
            score += idf * (tf * (self.k1 + 1)) / (tf + denom_norm)
        return score

    def search(self, query: str, top_k: int = 5, min_score: float = 0.0) -> List[RetrievedChunk]:
        """Return up to *top_k* ranked chunks relevant to *query*."""
        query_tokens = tokenize(query)
        if not query_tokens or not self._num_docs:
            return []

        scored: List[tuple] = []
        for i in range(self._num_docs):
            score = self._score_doc(i, query_tokens)
            if score > min_score:
                scored.append((score, i))
        scored.sort(key=lambda pair: (-pair[0], self.documents[pair[1]].get('id', '')))

        results: List[RetrievedChunk] = []
        for score, i in scored[: max(0, top_k)]:
            doc = self.documents[i]
            results.append(
                RetrievedChunk(
                    id=doc.get('id', ''),
                    type=doc.get('type', 'law'),
                    title=doc.get('title', ''),
                    citation=doc.get('citation', ''),
                    url=doc.get('url', ''),
                    text=normalize(doc.get('text', '')),
                    tags=list(doc.get('tags', [])),
                    score=round(score, 4),
                    snippet=best_snippet(doc.get('text', ''), query_tokens),
                )
            )
        return results

    def search_by_ids(self, ids: List[str]) -> List[RetrievedChunk]:
        """Fetch specific documents by id (used to re-hydrate citations)."""
        by_id = {doc.get('id'): doc for doc in self.documents}
        out: List[RetrievedChunk] = []
        for _id in ids:
            doc = by_id.get(_id)
            if not doc:
                continue
            out.append(
                RetrievedChunk(
                    id=doc.get('id', ''),
                    type=doc.get('type', 'law'),
                    title=doc.get('title', ''),
                    citation=doc.get('citation', ''),
                    url=doc.get('url', ''),
                    text=normalize(doc.get('text', '')),
                    tags=list(doc.get('tags', [])),
                )
            )
        return out


# Module-level shared instance (lazy singleton) — cheap to build, reused per request.
_retriever: Optional[BM25Retriever] = None


def get_retriever() -> BM25Retriever:
    global _retriever
    if _retriever is None:
        _retriever = BM25Retriever()
    return _retriever
