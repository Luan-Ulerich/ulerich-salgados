import { useCallback } from 'react'
import { AuthContext } from './useAuth.js'

export function AuthProvider({ children }) {
  const login = useCallback(async () => {
    return { accessToken: 'local-offline-token', expiresIn: 315360000 }
  }, [])

  const logout = useCallback(() => {}, [])

  return (
    <AuthContext.Provider value={{ login, logout, isAuthenticated: true }}>
      {children}
    </AuthContext.Provider>
  )
}
