# -*- coding: utf-8 -*-
"""Templates (saved document templates) routes."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ...database import get_db
from ...models.user import User
from ...models.document import Template
from ...schemas.document import TemplateCreate, TemplatePublic, TemplateUpdate
from ...services.auth_service import AuthService, get_current_user

router = APIRouter(prefix='/templates', tags=['templates'])


def _template_to_schema(t) -> TemplatePublic:
    return TemplatePublic(
        id=t.id,
        owner_id=t.owner_id,
        name=t.name,
        document_type=t.document_type,
        content=t.content,
        language=t.language,
        is_public=t.is_public,
        created_at=t.created_at,
        saved_documents_count=0,
    )


@router.post('', response_model=TemplatePublic, status_code=201)
async def create_template(
    payload: TemplateCreate,
    db=Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.document_type not in ('contract_issuance', 'tender', 'legal_agreement'):
        raise HTTPException(status_code=400, detail='Неизвестный тип документа')
    template = Template(
        owner_id=current_user.id,
        name=payload.name,
        document_type=payload.document_type,
        content=payload.content,
        language=payload.language,
        is_public=payload.is_public,
    )
    db.add(template)
    await db.commit()
    await db.refresh(template)
    return _template_to_schema(template)


@router.get('', response_model=list[TemplatePublic])
async def list_templates(
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    result = await db.execute(
        select(Template).where(Template.owner_id == current_user.id)
    )
    templates = result.scalars().all()
    return [_template_to_schema(t) for t in templates]


@router.get('/{template_id}', response_model=TemplatePublic)
async def get_template(
    template_id: int,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    template = await db.get(Template, template_id)
    if not template or template.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Шаблон не найден')
    return _template_to_schema(template)


@router.put('/{template_id}', response_model=TemplatePublic)
async def update_template(
    template_id: int,
    payload: TemplateUpdate,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    template = await db.get(Template, template_id)
    if not template or template.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Шаблон не найден')
    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(template, field, value)
    await db.commit()
    await db.refresh(template)
    return _template_to_schema(template)


@router.delete('/{template_id}', status_code=204)
async def delete_template(
    template_id: int,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    template = await db.get(Template, template_id)
    if not template or template.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Шаблон не найден')
    await db.delete(template)
    await db.commit()
    return
