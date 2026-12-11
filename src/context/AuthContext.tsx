import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

const SESSION_TIMEOUT_MS = 8000;
const SIGN_IN_TIMEOUT_MS = 10000;
const NETWORK_ERROR_MESSAGE =
  'Servidor indisponível no momento. Verifique se o banco Supabase está ativo ou sua conexão e tente novamente.';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function isNetworkFailure(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err ?? '');
  return /failed to fetch|network|enotfound|timeout|load failed|fetch/i.test(message);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Auth request timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    withTimeout(supabase.auth.getSession(), SESSION_TIMEOUT_MS)
      .then(({ data, error }) => {
        if (!isMounted) return;
        if (error) {
          console.error('[Auth] getSession error:', error);
          setSession(null);
          if (isNetworkFailure(error)) {
            setAuthError(NETWORK_ERROR_MESSAGE);
          }
          return;
        }
        setSession(data.session);
        setAuthError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        console.error('[Auth] Failed to restore session:', err);
        setSession(null);
        setAuthError(NETWORK_ERROR_MESSAGE);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!isMounted) return;
      setSession(newSession);
      if (newSession) setAuthError(null);
      setLoading(false);
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    setAuthError(null);
    try {
      const { error } = await withTimeout(
        supabase.auth.signInWithPassword({ email, password }),
        SIGN_IN_TIMEOUT_MS
      );
      if (error) {
        return { error: isNetworkFailure(error) ? NETWORK_ERROR_MESSAGE : error.message };
      }
      return { error: null };
    } catch (err) {
      console.error('[Auth] signIn failed:', err);
      return { error: isNetworkFailure(err) ? NETWORK_ERROR_MESSAGE : 'Erro inesperado ao entrar.' };
    }
  };

  const signOut = async () => {
    try {
      await withTimeout(supabase.auth.signOut(), SESSION_TIMEOUT_MS);
    } catch (err) {
      console.error('[Auth] signOut failed:', err);
    } finally {
      setSession(null);
    }
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading, authError, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
