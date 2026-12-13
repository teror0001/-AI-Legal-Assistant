import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { auth } from '../services/endpoints'
import { errorMessage } from '../services/api'

/**
 * Восстановление пароля по коду из письма (SRS FR-02).
 * Шаг 1: запрос кода. Шаг 2: ввод кода и нового пароля.
 */
export default function ForgotPassword() {
  const navigate = useNavigate()
  const [step, setStep] = useState<1 | 2>(1)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onRequestCode(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      await auth.forgotPassword(email)
      setMessage('Если указанная почта зарегистрирована, код восстановления отправлен.')
      setStep(2)
    } catch (err) {
      setError(errorMessage(err, 'Не удалось отправить код'))
    } finally {
      setBusy(false)
    }
  }

  async function onReset(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      await auth.resetPassword(email, code, newPassword)
      navigate('/login', { state: { notice: 'Пароль изменён. Войдите с новым паролем.' } })
    } catch (err) {
      setError(errorMessage(err, 'Не удалось изменить пароль'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-wrap">
      {step === 1 ? (
        <form className="auth-card" onSubmit={onRequestCode}>
          <h1>Восстановление пароля</h1>
          <p className="sub">Укажите email — мы отправим код восстановления.</p>
          {error && <div className="alert alert-error">{error}</div>}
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
          <button type="submit" disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>
            {busy && <span className="spinner" />} Отправить код
          </button>
          <div className="auth-switch">
            Вспомнили пароль? <Link to="/login">Войти</Link>
          </div>
        </form>
      ) : (
        <form className="auth-card" onSubmit={onReset}>
          <h1>Новый пароль</h1>
          <p className="sub">Введите код из письма и придумайте новый пароль.</p>
          {error && <div className="alert alert-error">{error}</div>}
          {message && <div className="alert alert-success">{message}</div>}
          <div className="field">
            <label htmlFor="code">Код восстановления</label>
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
          <div className="field">
            <label htmlFor="newPassword">Новый пароль</label>
            <input
              id="newPassword"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              pattern="(?=.*[A-Za-zА-Яа-яЁё])(?=.*[0-9]).{8,}"
              title="Не менее 8 символов, включая буквы и цифры"
              autoComplete="new-password"
            />
            <small className="hint">Не менее 8 символов, буквы и цифры</small>
          </div>
          <button type="submit" disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>
            {busy && <span className="spinner" />} Изменить пароль
          </button>
          <div className="auth-switch">
            <button type="button" className="link" onClick={() => setStep(1)} disabled={busy}>
              Назад
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
