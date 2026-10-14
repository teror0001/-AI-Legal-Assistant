# -*- coding: utf-8 -*-
"""Pydantic schemas: uploaded contracts."""

from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime, timezone


class UploadedContractBase(BaseModel):
    title: str
    file_name: str
    file_path: str
    mime_type: str = 'text/plain'
    file_size: Optional[int] = None
    status: str = 'pending'


class UploadedContractCreate(UploadedContractBase):
    owner_id: int


class UploadedContractPublic(UploadedContractBase):
    id: int
    owner_id: int
    created_at: datetime

    class Config:
        from_datetime = datetime


class UploadedContractUpdate(BaseModel):
    title: Optional[str] = None
    status: Optional[str] = None
    summary: Optional[str] = None


class LegalCheckBase(BaseModel):
    risk_level: str = 'low'
    sections: str = '[]'
    recommendations: Optional[str] = None
    check_type: str = 'basic'


class LegalCheckCreate(LegalCheckBase):
    upload_id: int


class LegalCheckPublic(LegalCheckBase):
    id: int
    upload_id: int
    created_at: datetime

    class Config:
        from_datetime = datetime


class RiskFindingPublic(BaseModel):
    code: str
    severity: str
    title: str
    recommendation: str
    excerpt: str = ''


class RiskReportPublic(BaseModel):
    upload_id: int
    check_id: int
    score: int
    risk_level: str
    summary: str
    findings: List[RiskFindingPublic]
    created_at: datetime

    class Config:
        from_datetime = datetime
