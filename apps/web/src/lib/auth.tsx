import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthResponse, Me } from '@shipcheck/shared/auth';
import { api, onSession, refreshSession, setAccessToken } from './api';

type Status = 'loading' | 'signedIn' | 'signedOut';

interface AuthState {
  status: Status;
  me: Me | null;
  accept: (r: AuthResponse) => void;
  setMe: (me: Me) => void;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMeState] = useState<Me | null>(null);

  const accept = useCallback((r: AuthResponse) => {
    setAccessToken(r.accessToken);
    setMeState(r.user);
    setStatus('signedIn');
  }, []);

  useEffect(() => {
    const off = onSession((r) => {
      setMeState(r?.user ?? null);
      setStatus(r ? 'signedIn' : 'signedOut');
    });
    // Only try when the readable session hint exists, so visitors see no failed request.
    if (document.cookie.split('; ').includes('sc_s=1')) void refreshSession();
    else void Promise.resolve().then(() => setStatus('signedOut'));
    return () => {
      off();
    };
  }, []);

  useEffect(() => {
    if (status !== 'signedIn') return;
    const id = window.setInterval(() => void refreshSession(), 12 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const reload = useCallback(async () => {
    setMeState(await api<Me>('/me'));
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', noRetry: true }).catch(() => undefined);
    setAccessToken(null);
    setMeState(null);
    setStatus('signedOut');
  }, []);

  const value = useMemo(() => ({ status, me, accept, setMe: setMeState, reload, logout }), [status, me, accept, reload, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
