# -*- coding: utf-8 -*-
"""Document (generated/saved documents) model."""

from sqlalchemy import String, Text, Boolean, DateTime, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from typing import List, Optional

from ..database import Base
from datetime import datetime, timezone


class SavedDocument(Base):
    __tablename__ = 'saved_documents'
    __table_args__ = (
        Index('ix_saved_documents_owner_type', 'owner_id', 'document_type'),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    title: Mapped[str] = mapped_column(String(255))
    document_type: Mapped[str] = mapped_column(String(50))  # contract_issuance | tender | legal_agreement
    content: Mapped[str] = mapped_column(Text)
    template_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey('templates.id'), nullable=True
    )
    status: Mapped[str] = mapped_column(String(50), default='draft')  # draft | reviewed | approved
    format: Mapped[str] = mapped_column(String(10), default='docx')
    file_path: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    file_size: Mapped[Optional[int]] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    owner: Mapped['User'] = relationship(back_populates='saved_documents')
    template: Mapped[Optional['Template']] = relationship(back_populates='saved_documents')

    def __repr__(self) -> str:
        return f'<SavedDocument(id={self.id}, title={self.title})>'


class Template(Base):
    __tablename__ = 'templates'

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    name: Mapped[str] = mapped_column(String(255))
    document_type: Mapped[str] = mapped_column(String(50))
    content: Mapped[str] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(10), default='ru')
    is_public: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    owner: Mapped['User'] = relationship(back_populates='templates')
    saved_documents: Mapped[List['SavedDocument']] = relationship(back_populates='template')

    def __repr__(self) -> str:
        return f'<Template(id={self.id}, name={self.name})>'
