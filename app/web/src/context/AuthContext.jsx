import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [quickStartEnabled, setQuickStartEnabled] = useState(false);

  const refreshSession = useCallback(async () => {
    try {
      const data = await authApi.me();
      setUser(data?.authenticated ? data.user : null);
      setQuickStartEnabled(Boolean(data?.quickStartEnabled));
    } catch {
      setUser(null);
      setQuickStartEnabled(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (email, password) => {
    const data = await authApi.login({ email, password });
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (fullName, email, password) => {
    const data = await authApi.register({ fullName, email, password });
    setUser(data.user);
    return data.user;
  }, []);

  const quickStart = useCallback(async () => {
    const data = await authApi.quickStart();
    setUser(data.user);
    return data.user;
  }, []);

  const saveOnboarding = useCallback(async (careerStage) => {
    const data = await authApi.saveOnboarding(careerStage);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        quickStartEnabled,
        refreshSession,
        login,
        register,
        quickStart,
        saveOnboarding,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
