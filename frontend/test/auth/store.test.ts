/**
 * Zustand auth store: token/session transitions and persistence.
 * The store is a module-level singleton, so every test starts from a clean
 * localStorage + reset state instead of relying on test order.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/lib/auth'
import { makeUser } from '../fixtures'

function resetStore() {
  useAuthStore.setState({
    user: null,
    accessToken: null,
    refreshToken: null,
    isAuthenticated: false,
  })
}

beforeEach(() => {
  localStorage.clear()
  resetStore()
})

describe('useAuthStore', () => {
  it('setAuth stores the user, tokens and authenticated flag', () => {
    const user = makeUser()

    useAuthStore.getState().setAuth(user, 'access-token', 'refresh-token')

    expect(useAuthStore.getState()).toMatchObject({
      user,
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      isAuthenticated: true,
    })
  })

  it('setTokens replaces only the tokens', () => {
    const user = makeUser()
    useAuthStore.getState().setAuth(user, 'old-access', 'old-refresh')

    useAuthStore.getState().setTokens('new-access', 'new-refresh')

    expect(useAuthStore.getState()).toMatchObject({
      user,
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      isAuthenticated: true,
    })
  })

  it('setAuthFromCookies keeps the user but clears stale tokens from storage', () => {
    useAuthStore.getState().setAuthFromCookies(makeUser())

    expect(useAuthStore.getState()).toMatchObject({
      accessToken: null,
      refreshToken: null,
      isAuthenticated: true,
    })
  })

  it('clearAuth resets everything', () => {
    useAuthStore.getState().setAuth(makeUser(), 'a', 'r')

    useAuthStore.getState().clearAuth()

    expect(useAuthStore.getState()).toMatchObject({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
    })
  })

  it('updateUser merges a partial user', () => {
    useAuthStore.getState().setAuth(makeUser({ name: 'Old Name' }), 'a', 'r')

    useAuthStore.getState().updateUser({ name: 'New Name', professorStatus: 'CONFIRMED' })

    expect(useAuthStore.getState().user).toMatchObject({
      name: 'New Name',
      professorStatus: 'CONFIRMED',
    })
  })

  it('updateUser is a no-op when nobody is signed in', () => {
    useAuthStore.getState().updateUser({ name: 'Ghost' })

    expect(useAuthStore.getState().user).toBeNull()
  })

  it('persists the session under the auth-storage key', () => {
    const user = makeUser()

    useAuthStore.getState().setAuth(user, 'access-token', 'refresh-token')

    const raw = localStorage.getItem('auth-storage')
    expect(raw).toBeTruthy()

    // Persisted shape is { state, version } — the key name is part of the contract.
    const persisted = JSON.parse(raw ?? '{}')
    expect(persisted).toMatchObject({
      state: {
        user: { email: user.email },
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        isAuthenticated: true,
      },
    })
  })
})
