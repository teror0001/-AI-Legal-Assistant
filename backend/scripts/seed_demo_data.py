# -*- coding: utf-8 -*-
"""Demo-data seeding entry point.

Thin wrapper around :mod:`scripts.seed` so the documented command
``python -m scripts.seed_demo_data`` (see Makefile / README) works while the
implementation lives in a single place.
"""

from .seed import main, seed, DEMO_EMAIL, DEMO_PASSWORD  # noqa: F401

__all__ = ['main', 'seed', 'DEMO_EMAIL', 'DEMO_PASSWORD']


if __name__ == '__main__':
    main()
