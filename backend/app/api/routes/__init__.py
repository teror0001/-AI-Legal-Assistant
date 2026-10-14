# -*- coding: utf-8 -*-
"""Common imports for routers."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ...database import get_db
from ...models.user import User
from ...models.document import SavedDocument, Template
from ...models.history import RequestHistory
from ...models.upload import UploadedContract, LegalCheck
from ...services.auth_service import AuthService
