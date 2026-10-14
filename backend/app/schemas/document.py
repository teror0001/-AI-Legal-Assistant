# -*- coding: utf-8 -*-
"""Pydantic schemas: saved documents and templates."""

from pydantic import BaseModel, Field
from typing import Optional, List, Dict
from datetime import datetime, timezone


class SavedDocumentBase(BaseModel):
    title: str
    document_type: str = Field(..., pattern='^(contract_issuance|tender|legal_agreement)$')
    content: str
    template_id: Optional[int] = None
    status: str = 'draft'
    format: str = 'docx'
    file_path: Optional[str] = None
    file_size: Optional[int] = None


class SavedDocumentCreate(SavedDocumentBase):
    # owner_id is derived from the authenticated user, not the request body.
    pass


class SavedDocumentPublic(SavedDocumentBase):
    id: int
    owner_id: int
    created_at: datetime
    updated_at: datetime

    class Config:
        from_datetime = datetime


class SavedDocumentUpdate(BaseModel):
    title: Optional[str] = None
    document_type: Optional[str] = None
    content: Optional[str] = None
    template_id: Optional[int] = None
    status: Optional[str] = None
    format: Optional[str] = None
    file_path: Optional[str] = None
    file_size: Optional[int] = None


class TemplateBase(BaseModel):
    name: str
    document_type: str
    content: str
    language: str = 'ru'
    is_public: bool = False


class TemplateCreate(TemplateBase):
    # owner_id is derived from the authenticated user, not the request body.
    pass


class TemplatePublic(TemplateBase):
    id: int
    owner_id: int
    created_at: datetime
    saved_documents_count: int = 0

    class Config:
        from_datetime = datetime


class TemplateUpdate(BaseModel):
    name: Optional[str] = None
    document_type: Optional[str] = None
    content: Optional[str] = None
    language: Optional[str] = None
    is_public: Optional[bool] = None


class GeneratedClause(BaseModel):
    heading: str
    body: str


class GenerateRequest(BaseModel):
    """Request to generate a structured legal document from parameters."""

    document_type: str = Field(
        ..., pattern='^(contract_issuance|tender|legal_agreement)$'
    )
    data: Dict[str, object] = Field(default_factory=dict)
    title: Optional[str] = None
    save: bool = False


class GenerateResponse(BaseModel):
    document_type: str
    title: str
    content: str
    clauses: List[GeneratedClause]
    saved_id: Optional[int] = None

