import { useEffect, useState } from 'react'
import { applyTheme, getTheme, type Theme } from '../services/theme'
import { admin, subscription } from '../services/endpoints'
import { errorMessage } from '../services/api'
import type { LlmKeyStatus, Subscription, TariffPlan } from '../services/types'

const PLAN_LABELS: Record<TariffPlan, string> = {
  individual: 'Индивидуальный',
  team: 'Командный',
}

const STATUS_LABELS: Record<string, string> = {
  trial: 'Пробный период',
  active: 'Активна',
  expired: 'Истекла',
  cancelled: 'Отменена',
}

function fmtDate(iso: string): string {
  return iso.slice(0, 10).split('-').reverse().join('.')
}

function SubscriptionBlock() {
  const [data, setData] = useState<Subscription | null | undefined>(undefined)
  const [active, setActive] = useState<boolean>(true)
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function reload() {
    try {
      const res = await subscription.status()
      setData(res.subscription)
      setActive(res.active)
      setDetail(res.detail ?? '')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  async function activate(plan: TariffPlan) {
    setBusy(true)
    setError('')
    try {
      await subscription.activate(plan)
      await reload()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h3 style={{ marginTop: 28 }}>Подписка</h3>
      {error && <p className="muted" style={{ color: 'var(--danger, #c0392b)' }}>{error}</p>}
      {data == null || data === undefined ? (
        <p className="muted">{data === undefined ? 'Загрузка…' : 'Подписка не оформлена.'}</p>
      ) : (
        <div className="panel" style={{ padding: 14, maxWidth: 560 }}>
          <p style={{ margin: '0 0 6px' }}>
            <strong>Тариф:</strong> {PLAN_LABELS[data.plan] ?? data.plan} ·{' '}
            <strong>Статус:</strong> {STATUS_LABELS[data.status] ?? data.status}
          </p>
          <p style={{ margin: '0 0 6px' }} className="muted">
            Действует до {fmtDate(data.ends_at)}
          </p>
          <p style={{ margin: '0 0 10px' }} className="muted">
            Использовано: поиск {data.used_search}/{data.search_limit}, проверки {data.used_checks}/
            {data.check_limit}
          </p>
          {!active && (
            <>
              <p className="muted" style={{ color: 'var(--danger, #c0392b)', margin: '0 0 10px' }}>
                {detail || 'Подписка истекла — функции ассистента заблокированы.'}
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" disabled={busy} onClick={() => void activate('individual')}>
                  Активировать «Индивидуальный»
                </button>
                <button type="button" disabled={busy} onClick={() => void activate('team')}>
                  Активировать «Командный»
                </button>
              </div>
              <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                Демо-режим: активация происходит без оплаты. Перед запуском подключите платёжный сервис.
              </p>
            </>
          )}
        </div>
      )}
    </>
  )
}

/** Ключ LLM: доступен любому авторизованному пользователю. Хранится в БД, а не в .env/коде. */
function LlmModelBlock() {
  const [status, setStatus] = useState<LlmKeyStatus | null>(null)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  useEffect(() => {
    admin
      .llmSettings()
      .then(setStatus)
      .catch(() => setStatus({ configured: false, masked: '', source: 'none' }))
  }, [])

  async function save(nextKey: string) {
    setBusy(true)
    setError('')
    setDone('')
    try {
      const next = await admin.saveLlmSettings(nextKey)
      setStatus(next)
      setKey('')
      setDone(
        next.configured
          ? 'Ключ сохранён и применяется сразу.'
          : 'Ключ сброшен — будет использовано значение из окружения (если задано).',
      )
    } catch (e) {
      setError(errorMessage(e, 'Не удалось сохранить ключ'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h3 style={{ marginTop: 28 }}>Модель (LLM)</h3>
      {status && (
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
          Текущий ключ:{' '}
          {status.configured ? (
            <code>{status.masked}</code>
          ) : (
            'не задан — работает офлайн-режим'
          )}
          {status.source === 'env' && status.configured && ' (из окружения)'}
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Вставьте новый ключ API"
          autoComplete="off"
          style={{ minWidth: 280 }}
        />
        <button type="button" disabled={busy || !key.trim()} onClick={() => void save(key)}>
          {busy && <span className="spinner" />} Сохранить
        </button>
        <button
          type="button"
          disabled={busy || !status?.configured || status?.source !== 'db'}
          onClick={() => void save('')}
        >
          Сбросить
        </button>
      </div>
      {error && (
        <p className="muted" style={{ color: 'var(--danger, #c0392b)', marginTop: 8 }}>
          {error}
        </p>
      )}
      {done && (
        <p className="muted" style={{ color: 'var(--ok, #1e8e3e)', marginTop: 8 }}>
          {done}
        </p>
      )}
    </>
  )
}

export default function Settings() {
  const [theme, setTheme] = useState<Theme>(getTheme())

  function choose(next: Theme) {
    setTheme(next)
    applyTheme(next)
  }

  return (
    <div className="content">
      <div className="panel">
        <h2>Настройки</h2>

        <h3 style={{ marginTop: 6 }}>Внешний вид</h3>
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
          Тема применяется мгновенно и сохраняется в этом браузере.
        </p>
        <div className="type-grid theme-grid">
          <button
            type="button"
            className={`type-card ${theme === 'light' ? 'selected' : ''}`}
            onClick={() => choose('light')}
          >
            <div className="t-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            </div>
            <div className="t-name">Светлая</div>
            <div className="t-desc">Стандартная светлая тема (по умолчанию).</div>
          </button>
          <button
            type="button"
            className={`type-card ${theme === 'dark' ? 'selected' : ''}`}
            onClick={() => choose('dark')}
          >
            <div className="t-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
              </svg>
            </div>
            <div className="t-name">Тёмная</div>
            <div className="t-desc">Приглушённые тона для работы в темноте.</div>
          </button>
        </div>

        <LlmModelBlock />

        <SubscriptionBlock />
      </div>
    </div>
  )
}
