import type { User } from '@building-desk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { login as apiLogin, logout as apiLogout, onSessionChange, refreshSession } from './api';

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'signed-out'; user: null }
  | { status: 'signed-in'; user: User };

type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null });
  const queryClient = useQueryClient();

  useEffect(() => {
    const unsubscribe = onSessionChange((session) => {
      if (session) setState({ status: 'signed-in', user: session.user });
      else {
        setState({ status: 'signed-out', user: null });
        queryClient.clear();
      }
    });
    // Restore the session from the refresh cookie, if there is one.
    refreshSession().then((session) => {
      if (!session) setState({ status: 'signed-out', user: null });
    });
    return () => {
      unsubscribe();
    };
  }, [queryClient]);

  const value: AuthContextValue = {
    ...state,
    login: async (email, password) => (await apiLogin(email, password)).user,
    logout: apiLogout,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** For screens that only render when signed in. */
export function useUser(): User {
  const auth = useAuth();
  if (auth.status !== 'signed-in') throw new Error('useUser needs a signed-in user');
  return auth.user;
}
