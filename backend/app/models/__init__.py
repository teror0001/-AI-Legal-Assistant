# -*- coding: utf-8 -*-
"""ORM models.

Importing this package registers every table on ``Base.metadata`` (used by
``init_db`` and Alembic autogenerate), so all model modules must be imported
here.
"""

from ..database import Base
from .user import User, AuthToken
from .document import SavedDocument, Template
from .history import RequestHistory, Feedback
from .upload import UploadedContract, LegalCheck

__all__ = [
    'Base',
    'User',
    'AuthToken',
    'SavedDocument',
    'Template',
    'RequestHistory',
    'Feedback',
    'UploadedContract',
    'LegalCheck',
]

