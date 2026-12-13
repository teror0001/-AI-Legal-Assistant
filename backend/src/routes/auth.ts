/** Authentication routes. */
import { Router } from 'express';
import {
  AuthError,
  devGetEmailCode,
  forgotPassword,
  loginUser,
  logoutUser,
  refreshTokens,
  registerUser,
  resendVerification,
  resetPassword,
  verifyEmail,
} from '../services/auth.js';
import { requireAuth } from '../middleware/auth.js';
import {
  ForgotPasswordSchema,
  LoginSchema,
  LogoutSchema,
  RefreshSchema,
  ResendVerificationSchema,
  ResetPasswordSchema,
  UserCreateSchema,
  VerifyEmailSchema,
} from '../types.js';

export const authRouter = Router();

function handleAuthError(res: import('express').Response, err: unknown): void {
  if (err instanceof AuthError) {
    res.status(err.status).json({ detail: err.message });
    return;
  }
  res.status(400).json({ detail: (err as Error).message });
}

// POST /auth/register -> UserPublic (201)
authRouter.post('/register', (req, res) => {
  const parsed = UserCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  try {
    const { user } = registerUser(parsed.data);
    res.status(201).json(user);
  } catch (err) {
    handleAuthError(res, err);
  }
});

// POST /auth/login -> { user, access_token, refresh_token }
authRouter.post('/login', (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  try {
    const { user, tokens } = loginUser(parsed.data);
    res.json({
      user,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    });
  } catch (err) {
    handleAuthError(res, err);
  }
});

// POST /auth/refresh -> { user, access_token, refresh_token }
authRouter.post('/refresh', (req, res) => {
  const parsed = RefreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  try {
    const { user, tokens } = refreshTokens(parsed.data.refresh_token);
    res.json({
      user,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    });
  } catch (err) {
    handleAuthError(res, err);
  }
});

// POST /auth/verify-email -> UserPublic (activates the account)
authRouter.post('/verify-email', (req, res) => {
  const parsed = VerifyEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  try {
    const user = verifyEmail(parsed.data.email, parsed.data.code);
    res.json(user);
  } catch (err) {
    handleAuthError(res, err);
  }
});

// POST /auth/resend-verification -> { detail }
authRouter.post('/resend-verification', async (req, res) => {
  const parsed = ResendVerificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  await resendVerification(parsed.data.email);
  res.json({ detail: 'Если указанная почта зарегистрирована, код отправлен повторно.' });
});

// POST /auth/forgot-password -> { detail } (always 200; no user enumeration)
authRouter.post('/forgot-password', async (req, res) => {
  const parsed = ForgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  await forgotPassword(parsed.data.email);
  res.json({ detail: 'Если указанная почта зарегистрирована, код восстановления отправлен.' });
});

// POST /auth/reset-password -> { detail }
authRouter.post('/reset-password', (req, res) => {
  const parsed = ResetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  try {
    resetPassword(parsed.data.email, parsed.data.code, parsed.data.new_password);
    res.json({ detail: 'Пароль изменён. Войдите с новым паролем.' });
  } catch (err) {
    handleAuthError(res, err);
  }
});

// GET /auth/dev/email-code?email=...&purpose=... — DEV ONLY, disabled in production
authRouter.get('/dev/email-code', (req, res) => {
  const email = typeof req.query.email === 'string' ? req.query.email : '';
  const purpose = typeof req.query.purpose === 'string' ? req.query.purpose : 'verify_email';
  const code = devGetEmailCode(email, purpose);
  if (code === null) {
    res.status(404).json({ detail: 'Код не найден' });
    return;
  }
  res.json({ email, purpose, code });
});

// POST /auth/logout -> { detail }
authRouter.post('/logout', requireAuth, (req, res) => {
  const parsed = LogoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  logoutUser(parsed.data.refresh_token);
  res.json({ detail: 'Успешно выход' });
});
