# -*- coding: utf-8 -*-
"""Pydantic schemas: request history + feedback."""

from pydantic import BaseModel, Field
from typing import Optional, List, Any
from datetime import datetime, timezone


class RequestHistoryBase(BaseModel):
    module: str
    request_payload: Any
    response_preview: Optional[str] = None
    status: str = 'success'
    error_message: Optional[str] = None


class RequestHistoryCreate(RequestHistoryBase):
    user_id: int


class RequestHistoryPublic(RequestHistoryBase):
    id: int
    user_id: int
    created_at: datetime

    class Config:
        from_datetime = datetime


class FeedbackBase(BaseModel):
    item_type: str = Field(..., pattern='^(answer|document)$')
    item_id: str
    rating: Optional[int] = Field(None, ge=-1, le=1)
    comment: Optional[str] = None


class FeedbackCreate(FeedbackBase):
    user_id: int


class FeedbackPublic(FeedbackBase):
    id: int
    user_id: int
    item_type: str
    created_at: datetime

    class Config:
        from_datetime = datetime
