# -*- coding: utf-8 -*-
"""Token hash helper (SHA-256)."""

import hashlib


def generate_token_hash(token: str) -> str:
    return hashlib.sha256(token.encode('utf-8')).hexdigest()
