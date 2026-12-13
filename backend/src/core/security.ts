/**
 * Password hashing and JWT token handling.
 *
 * bcrypt for passwords, HS256 JWT with distinct access/refresh token types.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt, { type Algorithm } from 'jsonwebtoken';
import { settings } from '../config.js';

const ROUNDS = 12;
const ALG = settings.jwtAlgorithm as Algorithm;

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, ROUNDS);
}

export function verifyPassword(plain: string, hashed: string): boolean {
  try {
    return bcrypt.compareSync(plain, hashed);
  } catch {
    return false;
  }
}

interface TokenPayload {
  sub: string;
  type: 'access' | 'refresh';
  jti: string;
  exp: number;
}

function sign(subject: number, type: 'access' | 'refresh', expiresIn: number): string {
  const payload = {
    sub: String(subject),
    type,
    jti: crypto.randomBytes(16).toString('hex'),
  };
  return jwt.sign(payload, settings.jwtSecretKey, {
    algorithm: ALG,
    expiresIn,
  });
}

export function createAccessToken(subject: number, expiresMinutes?: number): string {
  const minutes = expiresMinutes ?? settings.jwtAccessTokenExpireMinutes;
  return sign(subject, 'access', minutes * 60);
}

export function createRefreshToken(subject: number, expiresDays?: number): string {
  const days = expiresDays ?? settings.jwtRefreshTokenExpireDays;
  return sign(subject, 'refresh', days * 24 * 60 * 60);
}

export function decodeToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, settings.jwtSecretKey, {
      algorithms: [ALG],
    }) as unknown as TokenPayload;
  } catch {
    return null;
  }
}

/** SHA-256 token hash used to store refresh tokens at rest. */
export function generateTokenHash(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
