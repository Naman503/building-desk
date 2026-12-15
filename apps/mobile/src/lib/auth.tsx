import type { User } from '@building-desk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { ApiError, onSessionChange, refreshSession, signOut } from './api';

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'signed-out'; user: null }
  | { status: 'signed-in'; user: User };

const AuthContext = createContext<(AuthState & { signOut: () => Promise<void> }) | null>(null);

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
    refreshSession().catch((err) => {
      // Offline at launch: stay signed out of the UI but keep the stored session for later.
      if (!(err instanceof ApiError && err.isNetwork)) throw err;
      setState({ status: 'signed-out', user: null });
    });
    return unsubscribe;
  }, [queryClient]);

  return <AuthContext.Provider value={{ ...state, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function useUser(): User {
  const auth = useAuth();
  if (auth.status !== 'signed-in') throw new Error('useUser needs a signed-in user');
  return auth.user;
}
