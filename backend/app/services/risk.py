# -*- coding: utf-8 -*-
"""Rule-based risk analysis for uploaded contract text.

Scans the raw text of a contract for patterns that commonly signal legal
risk (unilateral modification, vague deadlines, missing liability cap,
auto-renewal, etc.). Fully offline and deterministic; each finding carries a
severity and an actionable recommendation.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import List

from ..core.text import normalize

# --------------------------------------------------------------------------- #
# Data classes
# --------------------------------------------------------------------------- #

SEVERITY_ORDER = {'high': 3, 'medium': 2, 'low': 1, 'info': 0}


@dataclass
class RiskFinding:
    """A single risk signal detected in the text."""

    code: str
    severity: str  # high | medium | low | info
    title: str
    recommendation: str
    excerpt: str = ''

    def to_dict(self) -> dict:
        return {
            'code': self.code,
            'severity': self.severity,
            'title': self.title,
            'recommendation': self.recommendation,
            'excerpt': self.excerpt,
        }


@dataclass
class RiskReport:
    """Aggregated analysis result."""

    findings: List[RiskFinding]
    score: int  # 0..100, higher = safer

    def to_dict(self) -> dict:
        return {
            'score': self.score,
            'findings': [f.to_dict() for f in self.findings],
            'summary': self._summary(),
        }

    def _summary(self) -> str:
        if not self.findings:
            return 'Существенных рисков не обнаружено.'
        high = sum(1 for f in self.findings if f.severity == 'high')
        medium = sum(1 for f in self.findings if f.severity == 'medium')
        low = sum(1 for f in self.findings if f.severity == 'low')
        parts = []
        if high:
            parts.append(f'высокий риск: {high}')
        if medium:
            parts.append(f'средний риск: {medium}')
        if low:
            parts.append(f'низкий риск: {low}')
        return 'Обнаружено — ' + ', '.join(parts) + '.'


# --------------------------------------------------------------------------- #
# Rule definitions
# --------------------------------------------------------------------------- #


def _rule(code, severity, title, recommendation, pattern):
    return {
        'code': code,
        'severity': severity,
        'title': title,
        'recommendation': recommendation,
        'regex': re.compile(pattern, re.IGNORECASE | re.UNICODE),
    }


RULES = [
    _rule(
        'unilateral_change', 'high',
        'Одностороннее изменение условий',
        'Прямо запретить одностороннее изменение существенных условий либо '
        'предусмотреть обязательное уведомление и согласие второй стороны.',
        r'в\s+одностороннем\s+порядке[^.]{0,40}(измен|расторг|прекращ)',
    ),
    _rule(
        'unilateral_penalty', 'high',
        'Непропорциональная неустойка только для одной стороны',
        'Сделать штрафные санкции взаимными и ограничить их разумным пределом '
        '(например, 0,1% за каждый день просрочки, но не более 10%).',
        r'(штраф|неустойк|пеня)[^.]{0,60}заказчик[^.]{0,40}(уплат|перечисл)',
    ),
    _rule(
        'auto_renewal', 'medium',
        'Автоматическая пролонгация договора',
        'Добавить условие о письменном отказе от пролонгации не позднее чем за '
        '30 дней до окончания срока.',
        r'автоматически\s+пролонг|пролонгац\w*\s+на\s+тот\s+же\s+срок',
    ),
    _rule(
        'vague_deadline', 'medium',
        'Неопределённые сроки исполнения',
        'Заменить расплывчатые формулировки («в разумный срок», «в ближайшее '
        'время») на конкретные календарные сроки.',
        r'в\s+разумн\w*\s+срок|в\s+ближайшее\s+время|по\s+мере\s+необходимости',
    ),
    _rule(
        'no_liability', 'medium',
        'Ограничение/исключение ответственности Исполнителя',
        'Ограничить полное освобождение от ответственности; сохранить '
        'ответственность за умысел и грубую неосторожность.',
        r'не\s+несёт\s+ответственност|освобожда\w+\s+от\s+ответственност',
    ),
    _rule(
        'force_majeure_broad', 'low',
        'Слишком широкая формулировка форс-мажора',
        'Сузить перечень обстоятельств непреодолимой силы и добавить '
        'обязанность уведомить в установленный срок.',
        r'форс[- ]?мажор[^.]{0,80}любые\s+другие',
    ),
    _rule(
        'confidential_unlimited', 'low',
        'Неограниченный по сроку срок конфиденциальности',
        'Ограничить срок действия обязательств о конфиденциальности (например, '
        '3–5 лет после прекращения договора).',
        r'конфиденциальн\w*[^.]{0,60}бессрочн|без\s+ограничения\s+срока',
    ),
    _rule(
        'payment_prepay', 'info',
        '100% предоплата',
        'Разбить оплату на этапы или предусмотреть гарантию возврата при '
        'неисполнении.',
        r'100\s*%?\s*предоплат|полн\w*\s+предоплат|аванс\s+100',
    ),
]


# --------------------------------------------------------------------------- #
# Analyzer
# --------------------------------------------------------------------------- #

_WEIGHT = {'high': 25, 'medium': 12, 'low': 5, 'info': 0}


def analyze_text(text: str) -> RiskReport:
    """Analyze raw contract text and return a :class:`RiskReport`.

    The score starts at 100 and decreases per finding; it never goes below 0.
    """
    normalized = normalize(text or '')
    findings: List[RiskFinding] = []

    for rule in RULES:
        match = rule['regex'].search(normalized)
        if not match:
            continue
        start = max(0, match.start() - 40)
        end = min(len(normalized), match.end() + 40)
        excerpt = normalized[start:end].strip()
        findings.append(
            RiskFinding(
                code=rule['code'],
                severity=rule['severity'],
                title=rule['title'],
                recommendation=rule['recommendation'],
                excerpt=excerpt,
            )
        )

    findings.sort(key=lambda f: SEVERITY_ORDER.get(f.severity, 0), reverse=True)

    penalty = sum(_WEIGHT.get(f.severity, 0) for f in findings)
    score = max(0, 100 - penalty)

    return RiskReport(findings=findings, score=score)


def analyze_file_bytes(data: bytes) -> RiskReport:
    """Analyze contract text from raw bytes (best-effort UTF-8 decode)."""
    try:
        text = data.decode('utf-8', errors='ignore')
    except Exception:
        text = ''
    return analyze_text(text)

