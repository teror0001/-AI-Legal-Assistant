# -*- coding: utf-8 -*-
"""Public routes."""

from fastapi import APIRouter

router = APIRouter(prefix='/public', tags=['public'])


@router.get('/health')
async def health():
    return {'status': 'ok', 'service': 'ai-legal-assistant'}
