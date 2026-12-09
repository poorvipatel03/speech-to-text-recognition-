import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, ApiError, setMemoryAccessToken } from '@/src/lib/api';
import type { User } from '@/src/types';

interface AuthResponse {
  user: User;
  token?: string;
}

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  dbUnavailable: boolean;
  dbMessage: string | null;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateLocalUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [dbUnavailable, setDbUnavailable] = useState(false);
  const [dbMessage, setDbMessage] = useState<string | null>(null);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: User; token?: string }>('/api/auth/me');
      if (data.token) {
        setMemoryAccessToken(data.token);
      }
      setUser(data.user);
      setDbUnavailable(false);
      setDbMessage(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setDbUnavailable(true);
        setDbMessage(err.message);
      } else {
        setDbUnavailable(false);
        setDbMessage(null);
      }
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (data.token) {
      setMemoryAccessToken(data.token);
    }
    setUser(data.user);
    setDbUnavailable(false);
    setDbMessage(null);
    return data.user;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const data = await apiRequest<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
    if (data.token) {
      setMemoryAccessToken(data.token);
    }
    setUser(data.user);
    setDbUnavailable(false);
    setDbMessage(null);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setMemoryAccessToken(null);
      setUser(null);
    }
  }, []);

  const updateLocalUser = useCallback((nextUser: User) => {
    setUser(nextUser);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        dbUnavailable,
        dbMessage,
        login,
        register,
        logout,
        refreshUser,
        updateLocalUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
