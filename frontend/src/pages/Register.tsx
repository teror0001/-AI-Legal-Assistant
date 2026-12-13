import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { errorMessage } from '../services/api'
import type { TariffPlan } from '../services/types'

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [tariff, setTariff] = useState<TariffPlan>('individual')
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!consent) {
      setError('Необходимо согласие на обработку персональных данных')
      return
    }
    setBusy(true)
    try {
      await register(email, password, fullName, tariff)
      navigate('/verify-email', { state: { email } })
    } catch (err) {
      setError(errorMessage(err, 'Не удалось зарегистрироваться'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={onSubmit}>
        <h1>Регистрация</h1>
        <p className="sub">Создайте аккаунт юридического ассистента</p>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="field">
          <label htmlFor="fullName">Имя</label>
          <input
            id="fullName"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            autoComplete="name"
          />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </div>
        <div className="field">
          <label htmlFor="password">Пароль</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            pattern="(?=.*[A-Za-zА-Яа-яЁё])(?=.*[0-9]).{8,}"
            title="Не менее 8 символов, включая буквы и цифры"
            autoComplete="new-password"
          />
          <small className="hint">Не менее 8 символов, буквы и цифры</small>
        </div>
        <div className="field">
          <label htmlFor="tariff">Тариф</label>
          <select
            id="tariff"
            value={tariff}
            onChange={(e) => setTariff(e.target.value as TariffPlan)}
          >
            <option value="individual">Индивидуальный — 7 дней бесплатно</option>
            <option value="team">Командный (до 5 аккаунтов) — 7 дней бесплатно</option>
          </select>
        </div>
        <div className="field field-consent">
          <label className="consent">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              required
            />
            <span>
              Согласен(на) на обработку персональных данных в соответствии с
              152-ФЗ «О персональных данных»
            </span>
          </label>
        </div>
        <button type="submit" disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>
          {busy && <span className="spinner" />} Зарегистрироваться
        </button>
        <div className="auth-switch">
          Уже есть аккаунт? <Link to="/login">Войти</Link>
        </div>
      </form>
    </div>
  )
}
