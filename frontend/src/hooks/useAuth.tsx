// Authentication context: tracks the current user and exposes login/logout.

import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { TariffPlan, User } from '../services/types'
import { auth } from '../services/endpoints'

interface AuthState {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, fullName: string, tariffPlan?: TariffPlan) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

function readStoredUser(): User | null {
  const raw = localStorage.getItem('ala_user')
  const token = localStorage.getItem('ala_access_token')
  if (!raw || !token) return null
  try {
    return JSON.parse(raw) as User
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => readStoredUser())
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setUser(readStoredUser())
  }, [])

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      async login(email, password) {
        setLoading(true)
        try {
          const res = await auth.login(email, password)
          setUser(res.user)
        } finally {
          setLoading(false)
        }
      },
      async register(email, password, fullName, tariffPlan) {
        setLoading(true)
        try {
          // Registration does not log in (email confirmation required, SRS FR-01).
          await auth.register(email, password, fullName, tariffPlan)
        } finally {
          setLoading(false)
        }
      },
      async logout() {
        await auth.logout()
        setUser(null)
      },
    }),
    [user, loading],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
