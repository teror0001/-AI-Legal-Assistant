import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { auth } from '../services/endpoints'
import { errorMessage } from '../services/api'

/**
 * Подтверждение email по коду (SRS FR-01).
 * После регистрации пользователь вводит код из письма; аккаунт активируется.
 */
export default function VerifyEmail() {
  const navigate = useNavigate()
  const location = useLocation()
  const emailFromState = (location.state as { email?: string } | null)?.email ?? ''
  const [email, setEmail] = useState(emailFromState)
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      await auth.verifyEmail(email, code)
      navigate('/login', {
        state: { notice: 'Email подтверждён. Войдите с паролем.' },
      })
    } catch (err) {
      setError(errorMessage(err, 'Неверный или просроченный код'))
    } finally {
      setBusy(false)
    }
  }

  async function onResend() {
    setError('')
    setMessage('')
    if (!email) {
      setError('Укажите email')
      return
    }
    setBusy(true)
    try {
      await auth.resendVerification(email)
      setMessage('Код отправлен повторно. Проверьте почту.')
    } catch (err) {
      setError(errorMessage(err, 'Не удалось отправить код'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={onSubmit}>
        <h1>Подтверждение email</h1>
        <p className="sub">
          Мы отправили код подтверждения на вашу почту. Введите его ниже, чтобы
          активировать аккаунт.
        </p>
        {error && <div className="alert alert-error">{error}</div>}
        {message && <div className="alert alert-success">{message}</div>}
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
          <label htmlFor="code">Код подтверждения</label>
          <input
            id="code"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            autoComplete="one-time-code"
          />
        </div>
        <button type="submit" disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>
          {busy && <span className="spinner" />} Подтвердить
        </button>
        <div className="auth-switch">
          <button type="button" className="link" onClick={onResend} disabled={busy}>
            Отправить код повторно
          </button>
        </div>
        <div className="auth-switch">
          Уже подтвердили? <Link to="/login">Войти</Link>
        </div>
      </form>
    </div>
  )
}
