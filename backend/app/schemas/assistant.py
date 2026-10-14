# -*- coding: utf-8 -*-
"""Pydantic schemas: legal Q&A (search) with citations."""

from pydantic import BaseModel, Field
from typing import List


class Citation(BaseModel):
    """A verifiable source reference attached to an answer."""

    id: str
    citation: str
    title: str
    url: str = ''
    score: float = 0.0
    snippet: str = ''


class AskRequest(BaseModel):
    question: str = Field(..., min_length=3, description='Правовой вопрос на русском языке')
    top_k: int = Field(5, ge=1, le=10, description='Сколько источников приложить')


class AskResponse(BaseModel):
    question: str
    answer: str
    citations: List[str]
    sources: List[Citation]
    grounded: bool
    provider: str = 'offline'
