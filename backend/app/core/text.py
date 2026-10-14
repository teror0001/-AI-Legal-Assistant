# -*- coding: utf-8 -*-
"""Text utilities: tokenization and snippet extraction for RAG.

Russian-friendly tokenizer: lowercases, splits on non-word characters, drops a
small set of stopwords. No external dependencies so the retriever works fully
offline (MVP requirement: no network needed to search the bundled corpus).
"""

import re
from typing import Iterable, List

# Лёгкий список стоп-слов для русского языка (достаточно для лексического скоринга).
STOPWORDS = frozenset(
    {
        'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а',
        'то', 'все', 'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'у', 'же',
        'вы', 'за', 'бы', 'по', 'только', 'ее', 'мне', 'было', 'вот', 'от',
        'меня', 'еще', 'нет', 'о', 'из', 'ему', 'теперь', 'когда', 'даже',
        'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни', 'быть', 'был',
        'него', 'до', 'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь', 'там',
        'потом', 'себя', 'ничего', 'ей', 'может', 'они', 'тут', 'где', 'есть',
        'надо', 'ней', 'для', 'мы', 'тебя', 'их', 'чем', 'была', 'сам', 'чтоб',
        'без', 'будто', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет', 'ж',
        'тогда', 'кто', 'этот', 'того', 'потому', 'этого', 'какой', 'совсем',
        'ним', 'здесь', 'этом', 'один', 'почти', 'мой', 'тем', 'чтобы', 'нее',
        'какие', 'самого', 'нам', 'кроме', 'буду', 'ваш', 'данный', 'либо',
    }
)

_TOKEN_RE = re.compile(r'[a-zA-Zа-яА-ЯёЁ0-9]+')


def tokenize(text: str, remove_stopwords: bool = True) -> List[str]:
    """Split text into lowercase word tokens (Cyrillic + Latin + digits)."""
    if not text:
        return []
    tokens = _TOKEN_RE.findall(text.lower())
    if remove_stopwords:
        tokens = [t for t in tokens if t not in STOPWORDS]
    return tokens


def normalize(text: str) -> str:
    """Collapse whitespace — used for clean snippets in citations."""
    return re.sub(r'\s+', ' ', (text or '')).strip()


def best_snippet(text: str, query_tokens: Iterable[str], max_len: int = 240) -> str:
    """Return the sentence window from *text* with the most query-token hits.

    Falls back to the beginning of the text when nothing matches or the text is
    very short. Kept deterministic so tests are stable.
    """
    text = normalize(text)
    if not text:
        return ''
    # Split into rough sentences on ., !, ? and ; while keeping it simple.
    sentences = re.split(r'(?<=[.!?;])\s+', text)
    if not sentences:
        return text[:max_len]

    query = set(query_tokens)
    best_idx, best_score = 0, -1
    for idx, sentence in enumerate(sentences):
        s_tokens = set(tokenize(sentence, remove_stopwords=False))
        score = len(s_tokens & query)
        if score > best_score:
            best_score, best_idx = score, idx

    # Build a window of up to 2 consecutive sentences around the best one.
    start = max(0, best_idx - 1)
    end = min(len(sentences), best_idx + 2)
    snippet = ' '.join(sentences[start:end])
    if len(snippet) > max_len:
        snippet = snippet[:max_len].rsplit(' ', 1)[0] + '…'
    return snippet
