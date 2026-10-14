# -*- coding: utf-8 -*-
"""Uploaded contract routes (upload and check reports)."""

import json
import time
from pathlib import Path

from fastapi import APIRouter, Body, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ...database import get_db, create_upload_dir, get_upload_path
from ...models.user import User
from ...models.upload import UploadedContract, LegalCheck
from ...schemas.upload import (
    LegalCheckCreate,
    LegalCheckPublic,
    RiskFindingPublic,
    RiskReportPublic,
    UploadedContractCreate,
    UploadedContractPublic,
    UploadedContractUpdate,
)
from ...services.auth_service import AuthService, get_current_user
from ...services.risk import analyze_text, SEVERITY_ORDER

router = APIRouter(prefix='/upload', tags=['upload'])

ALLOWED_MIME = ('text/plain', 'application/pdf', 'text/xml', 'text/csv', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')


def _score_to_risk(score: int) -> str:
    """Map a safety score (0..100, higher = safer) to a risk level."""
    if score >= 75:
        return 'low'
    if score >= 40:
        return 'medium'
    return 'high'


def _contract_to_schema(item) -> UploadedContractPublic:
    return UploadedContractPublic(
        id=item.id,
        owner_id=item.owner_id,
        title=item.title,
        file_name=item.file_name,
        file_path=item.file_path,
        mime_type=item.mime_type,
        file_size=item.file_size,
        status=item.status,
        created_at=item.created_at,
    )


@router.post('', response_model=UploadedContractPublic, status_code=201)
async def upload_contract(
    title: str = Body(...),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if file.content_type not in ALLOWED_MIME:
        raise HTTPException(status_code=400, detail='Недопустимый тип файла')
    content = await file.read()
    relative_path = f'{current_user.id}/{int(time.time())}_{file.filename}'
    # Persist the bytes so risk analysis can re-read the file later.
    create_upload_dir()
    abs_path: Path = get_upload_path(relative_path)
    abs_path.parent.mkdir(parents=True, exist_ok=True)
    abs_path.write_bytes(content)

    contract = UploadedContract(
        owner_id=current_user.id,
        title=title,
        file_name=file.filename,
        file_path=relative_path,
        mime_type=file.content_type,
        file_size=len(content),
        status='pending',
    )
    db.add(contract)
    await db.commit()
    await db.refresh(contract)
    return _contract_to_schema(contract)


@router.get('', response_model=list[UploadedContractPublic])
async def list_contracts(
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    result = await db.execute(
        select(UploadedContract).where(UploadedContract.owner_id == current_user.id)
    )
    return [_contract_to_schema(c) for c in result.scalars().all()]


@router.get('/{contract_id}', response_model=UploadedContractPublic)
async def get_contract(
    contract_id: int,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    contract = await db.get(UploadedContract, contract_id)
    if not contract or contract.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Контракт не найден')
    return _contract_to_schema(contract)


@router.post('/{contract_id}/analyze', response_model=RiskReportPublic)
async def analyze_contract(
    contract_id: int,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    """Run offline risk analysis on an uploaded contract.

    Reads the stored file, extracts its text (txt/docx/pdf), runs the rule-based
    analyzer and persists the result as the contract's ``LegalCheck``. Re-running
    on the same contract updates the existing report.
    """
    from ...core.extract import extract_text

    contract = await db.get(UploadedContract, contract_id)
    if not contract or contract.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Контракт не найден')

    abs_path = get_upload_path(contract.file_path)
    if not abs_path.exists():
        raise HTTPException(status_code=409, detail='Файл контракта не найден на сервере')
    data = abs_path.read_bytes()

    text = extract_text(contract.file_name, contract.mime_type, data)
    report = analyze_text(text)
    risk_level = _score_to_risk(report.score)
    findings_json = json.dumps(
        [f.to_dict() for f in report.findings], ensure_ascii=False
    )
    summary = report.to_dict().get('summary', '')

    # One check per contract (upload_id is unique): update or create.
    existing = (
        await db.execute(
            select(LegalCheck).where(LegalCheck.upload_id == contract.id)
        )
    ).scalar_one_or_none()

    if existing:
        existing.risk_level = risk_level
        existing.sections = findings_json
        existing.recommendations = summary
        existing.check_type = 'auto'
        check = existing
    else:
        check = LegalCheck(
            upload_id=contract.id,
            risk_level=risk_level,
            sections=findings_json,
            recommendations=summary,
            check_type='auto',
        )
        db.add(check)

    contract.status = 'done'
    contract.summary = summary
    await db.commit()
    await db.refresh(check)

    return RiskReportPublic(
        upload_id=contract.id,
        check_id=check.id,
        score=report.score,
        risk_level=risk_level,
        summary=summary,
        findings=[
            RiskFindingPublic(
                code=f.code,
                severity=f.severity,
                title=f.title,
                recommendation=f.recommendation,
                excerpt=f.excerpt,
            )
            for f in report.findings
        ],
        created_at=check.created_at,
    )


@router.post('/check', response_model=LegalCheckPublic, status_code=201)
async def run_check(
    payload: LegalCheckCreate,
    db=Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.upload_id is None:
        raise HTTPException(status_code=400, detail='upload_id обязателен')
    check = LegalCheck(
        upload_id=payload.upload_id,
        risk_level=payload.risk_level,
        sections=payload.sections,
        recommendations=payload.recommendations,
        check_type=payload.check_type,
    )
    db.add(check)
    await db.commit()
    await db.refresh(check)
    return LegalCheckPublic(
        id=check.id,
        upload_id=check.upload_id,
        risk_level=check.risk_level,
        sections=check.sections,
        recommendations=check.recommendations,
        check_type=check.check_type,
        created_at=check.created_at,
    )


@router.get('/check/{check_id}', response_model=LegalCheckPublic)
async def get_check(
    check_id: int,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    result = await db.execute(
        select(LegalCheck).where(LegalCheck.id == check_id)
    )
    check = result.scalar_one_or_none()
    if not check:
        raise HTTPException(status_code=404, detail='Отчёт проверки не найден')
    return LegalCheckPublic(
        id=check.id,
        upload_id=check.upload_id,
        risk_level=check.risk_level,
        sections=check.sections,
        recommendations=check.recommendations,
        check_type=check.check_type,
        created_at=check.created_at,
    )
