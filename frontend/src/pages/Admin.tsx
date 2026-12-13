import { useCallback, useEffect, useState } from 'react'
import { admin } from '../services/endpoints'
import type { AdminStats, AdminUser, AuditEntry, BackupInfo, FeedbackEntry, TariffPlan } from '../services/types'

type Tab = 'users' | 'feedback' | 'stats' | 'backups'

const PLAN_LABELS: Record<TariffPlan, string> = {
  individual: 'Индивидуальный',
  team: 'Командный',
}

const STATUS_LABELS: Record<string, string> = {
  trial: 'Пробный',
  active: 'Активна',
  expired: 'Истекла',
  cancelled: 'Отменена',
}

function fmtDate(iso: string): string {
  return iso.slice(0, 10).split('-').reverse().join('.')
}

export default function Admin() {
  const [tab, setTab] = useState<Tab>('users')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [feedback, setFeedback] = useState<FeedbackEntry[]>([])
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      if (tab === 'users') setUsers(await admin.users())
      if (tab === 'feedback') setFeedback(await admin.feedback())
      if (tab === 'stats') {
        const [s, a] = await Promise.all([admin.stats(), admin.audit()])
        setStats(s)
        setAudit(a)
      }
      if (tab === 'backups') setBackups(await admin.backups())
    } catch (e) {
      setError((e as Error).message)
    }
  }, [tab])

  useEffect(() => {
    void load()
  }, [load])

  async function grant(userId: number, plan: TariffPlan) {
    setError('')
    try {
      await admin.grantSubscription(userId, plan)
      setNotice(`Пользователю #${userId} выдан тариф «${PLAN_LABELS[plan]}»`)
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function makeBackup() {
    setError('')
    try {
      const res = await admin.createBackup()
      setBackups(res.backups)
      setNotice(`Создана копия ${res.name}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function restore(name: string) {
    if (!window.confirm(`Восстановить базу из копии «${name}»? Текущие данные будут заменены.`)) return
    setError('')
    try {
      const res = await admin.restoreBackup(name)
      setNotice(res.detail)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="content">
      <div className="panel">
        <h2>Панель администратора</h2>
        <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
          {(
            [
              ['users', 'Пользователи'],
              ['feedback', 'Оценки'],
              ['stats', 'Статистика и аудит'],
              ['backups', 'Резервные копии'],
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={tab === key ? 'primary' : ''}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {error && <p className="muted" style={{ color: 'var(--danger, #c0392b)' }}>{error}</p>}
        {notice && <p className="muted" style={{ color: 'var(--ok, #1e8e3e)' }}>{notice}</p>}

        {tab === 'users' && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: 'left' }}>
                <th>ID</th>
                <th>Email</th>
                <th>Подписка</th>
                <th>До</th>
                <th style={{ width: 260 }}>Действия</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ borderTop: '1px solid var(--border, #ddd)' }}>
                  <td>{u.id}</td>
                  <td>{u.email}</td>
                  <td>
                    {u.subscription
                      ? `${PLAN_LABELS[u.subscription.plan] ?? u.subscription.plan} · ${STATUS_LABELS[u.subscription.status] ?? u.subscription.status}`
                      : '—'}
                  </td>
                  <td>{u.subscription ? fmtDate(u.subscription.ends_at) : '—'}</td>
                  <td>
                    <button type="button" style={{ marginRight: 6 }} onClick={() => void grant(u.id, 'individual')}>
                      Выдать «Индивидуальный»
                    </button>
                    <button type="button" onClick={() => void grant(u.id, 'team')}>
                      «Командный»
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'feedback' && (
          feedback.length === 0 ? (
            <p className="muted">Оценок пока нет.</p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: 'left' }}>
                  <th>Оценка</th>
                  <th>Пользователь</th>
                  <th>Объект</th>
                  <th>Комментарий</th>
                  <th>Дата</th>
                </tr>
              </thead>
              <tbody>
                {feedback.map((f) => (
                  <tr key={f.id} style={{ borderTop: '1px solid var(--border, #ddd)' }}>
                    <td>{f.rating > 0 ? '👍' : '👎'}</td>
                    <td>{f.email}</td>
                    <td className="muted">
                      {f.item_type} #{f.item_id}
                    </td>
                    <td>{f.comment ?? '—'}</td>
                    <td>{fmtDate(f.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'stats' && stats && (
          <>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 16 }}>
              <div>
                <div className="muted">Пользователей</div>
                <strong style={{ fontSize: 22 }}>{stats.users_total}</strong>
              </div>
              <div>
                <div className="muted">Обращений</div>
                <strong style={{ fontSize: 22 }}>{stats.requests_total}</strong>
              </div>
              <div>
                <div className="muted">Удовлетворённость (цель ≥ 70%)</div>
                <strong style={{ fontSize: 22 }}>
                  {stats.positive_share_pct === null ? '—' : `${stats.positive_share_pct}%`}
                  {stats.target_met === true && ' ✓'}
                  {stats.target_met === false && ' ✗'}
                </strong>
              </div>
              <div>
                <div className="muted">Среднее время ответа</div>
                <strong style={{ fontSize: 22 }}>
                  {stats.avg_response_ms === null ? '—' : `${stats.avg_response_ms} мс`}
                </strong>
              </div>
            </div>
            <p className="muted">
              Оценок: {stats.feedback_total} (положительных {stats.feedback_positive}, отрицательных{' '}
              {stats.feedback_negative}). Подписки:{' '}
              {Object.entries(stats.subscriptions_by_status)
                .map(([s, c]) => `${STATUS_LABELS[s] ?? s}: ${c}`)
                .join(', ')}
              .
            </p>
            <h3 style={{ marginTop: 20 }}>Журнал аудита (последние 200)</h3>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left' }}>
                  <th>Дата</th>
                  <th>Пользователь</th>
                  <th>Действие</th>
                  <th>Сущность</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id} style={{ borderTop: '1px solid var(--border, #ddd)' }}>
                    <td>{a.created_at.slice(0, 19).replace('T', ' ')}</td>
                    <td>{a.user_id ?? '—'}</td>
                    <td>{a.action}</td>
                    <td className="muted">
                      {a.entity ?? ''} {a.entity_id ?? ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {tab === 'backups' && (
          <>
            <button type="button" className="primary" style={{ marginBottom: 12 }} onClick={() => void makeBackup()}>
              Создать резервную копию
            </button>
            {backups.length === 0 ? (
              <p className="muted">Копий пока нет.</p>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr style={{ textAlign: 'left' }}>
                    <th>Копия</th>
                    <th>Размер</th>
                    <th>Создана</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {backups.map((b) => (
                    <tr key={b.name} style={{ borderTop: '1px solid var(--border, #ddd)' }}>
                      <td>{b.name}</td>
                      <td>{(b.size / 1024).toFixed(1)} КБ</td>
                      <td>{b.created_at.slice(0, 19).replace('T', ' ')}</td>
                      <td>
                        <button type="button" onClick={() => void restore(b.name)}>
                          Восстановить
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </div>
  )
}
