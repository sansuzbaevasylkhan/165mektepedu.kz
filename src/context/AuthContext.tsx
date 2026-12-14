import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, phoneToEmail } from '../lib/supabase';
import { toE164 } from '../lib/phone';
import type { Profile } from '../types';

interface RegisterInput {
  role: 'student' | 'parent' | 'teacher' | 'director';
  firstName: string;
  lastName: string;
  phoneDigits: string;
  password: string;
}

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  isDirector: boolean;
  isTeacher: boolean;
  isStudent: boolean;
  isParent: boolean;
  isStaff: boolean;
  signIn: (phoneDigits: string, password: string) => Promise<Profile>;
  signInDirector: (phoneDigits: string, password: string) => Promise<Profile>;
  signUp: (input: RegisterInput) => Promise<{ hasSession: boolean }>;
  startDirectorTelegramRegistration: (input: Pick<RegisterInput, 'firstName' | 'lastName' | 'phoneDigits'>) => Promise<{ ticket: string; telegramUrl: string }>;
  checkDirectorTelegramRegistration: (ticket: string) => Promise<'pending' | 'waiting_contact' | 'verified' | 'claimed' | 'expired'>;
  completeDirectorTelegramRegistration: (input: RegisterInput & { ticket: string }) => Promise<Profile>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

async function fetchProfile(uid: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

async function throwFunctionError(error: unknown): Promise<never> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    const body = await context.clone().json().catch(() => null) as { error?: string } | null;
    if (body?.error) throw new Error(body.error);
  }
  throw error;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const profileUserId = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      if (profileUserId.current !== data.session?.user.id) {
        profileUserId.current = null;
        setProfile(null);
        setLoading(Boolean(data.session));
      }
      if (!data.session) setLoading(false);
    }).catch(() => alive && setLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, s) => {
      setSession(s);
      if (profileUserId.current !== s?.user.id) {
        profileUserId.current = null;
        setProfile(null);
        setLoading(Boolean(s));
      }
      if (!s) setLoading(false);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  const uid = session?.user.id;
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    setLoading(true);
    fetchProfile(uid)
      .then(async (p) => {
        if (!alive) return;
        if (p?.is_blocked) {
          profileUserId.current = null;
          setProfile(null);
          await supabase.auth.signOut();
          return;
        }
        profileUserId.current = p?.id ?? null;
        setProfile(p);
      })
      .catch(() => { if (alive) { profileUserId.current = null; setProfile(null); } })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [uid]);

  // Белсенділік белгісі (admin dashboard "белсенді пайдаланушылар" үшін)
  useEffect(() => {
    if (!profile) return;
    const ping = () => {
      void supabase.rpc('touch_presence').then(undefined, () => { /* желі/конфиг қатесі — келесі пингте қайталанады */ });
    };
    ping();
    const id = window.setInterval(ping, 120000);
    return () => window.clearInterval(id);
  }, [profile]);

  const signIn = useCallback(async (digits: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: phoneToEmail(digits), password });
    if (error) throw error;
    const p = await fetchProfile(data.user.id);
    if (!p) { await supabase.auth.signOut(); throw new Error('Invalid login credentials'); }
    if (p.is_blocked) { await supabase.auth.signOut(); throw new Error('BLOCKED'); }
    profileUserId.current = p.id;
    setProfile(p);
    return p;
  }, []);

  const signInDirector = useCallback(async (digits: string, password: string) => {
    const emailLogin = await supabase.auth.signInWithPassword({ email: phoneToEmail(digits), password });
    let userId = emailLogin.data.user?.id;
    if (emailLogin.error || !userId) {
      const phoneLogin = await supabase.auth.signInWithPassword({ phone: toE164(digits), password });
      if (phoneLogin.error || !phoneLogin.data.user) throw emailLogin.error ?? phoneLogin.error ?? new Error('Invalid login credentials');
      userId = phoneLogin.data.user.id;
    }
    const p = await fetchProfile(userId);
    if (!p) { await supabase.auth.signOut(); throw new Error('Invalid login credentials'); }
    if (p.is_blocked) { await supabase.auth.signOut(); throw new Error('BLOCKED'); }
    profileUserId.current = p.id;
    setProfile(p);
    return p;
  }, []);

  const startDirectorTelegramRegistration = useCallback(async (
    i: Pick<RegisterInput, 'firstName' | 'lastName' | 'phoneDigits'>,
  ) => {
    const { data, error } = await supabase.functions.invoke('telegram-director-auth', {
      body: {
        action: 'start',
        firstName: i.firstName.trim(),
        lastName: i.lastName.trim(),
        phone: toE164(i.phoneDigits),
      },
    });
    if (error) await throwFunctionError(error);
    if (data?.error) throw new Error(data.error);
    if (typeof data?.ticket !== 'string' || typeof data?.telegramUrl !== 'string') {
      throw new Error('TELEGRAM_SERVICE_UNAVAILABLE');
    }
    return { ticket: data.ticket as string, telegramUrl: data.telegramUrl as string };
  }, []);

  const checkDirectorTelegramRegistration = useCallback(async (ticket: string) => {
    const { data, error } = await supabase.functions.invoke('telegram-director-auth', {
      body: { action: 'check', ticket },
    });
    if (error) await throwFunctionError(error);
    if (data?.error) throw new Error(data.error);
    const status = data?.status;
    if (!['pending', 'waiting_contact', 'verified', 'claimed', 'expired'].includes(status)) {
      throw new Error('TELEGRAM_SERVICE_UNAVAILABLE');
    }
    return status as 'pending' | 'waiting_contact' | 'verified' | 'claimed' | 'expired';
  }, []);

  const completeDirectorTelegramRegistration = useCallback(async (i: RegisterInput & { ticket: string }) => {
    const phone = toE164(i.phoneDigits);
    const { data, error } = await supabase.auth.signUp({
      email: phoneToEmail(i.phoneDigits),
      password: i.password,
      options: {
        data: {
          role: 'director',
          first_name: i.firstName.trim(),
          last_name: i.lastName.trim(),
          phone,
          telegram_registration_ticket: i.ticket,
        },
      },
    });
    if (error) throw error;

    let userId = data.user?.id;
    if (!data.session) {
      const login = await supabase.auth.signInWithPassword({ email: phoneToEmail(i.phoneDigits), password: i.password });
      if (login.error || !login.data.user) throw login.error ?? new Error('Invalid login credentials');
      userId = login.data.user.id;
    }
    if (!userId) throw new Error('DIRECTOR_REGISTRATION_NOT_COMPLETED');

    const profile = await fetchProfile(userId);
    if (!profile || profile.role !== 'director') {
      await supabase.auth.signOut();
      throw new Error('DIRECTOR_REGISTRATION_NOT_COMPLETED');
    }
    profileUserId.current = profile.id;
    setProfile(profile);
    return profile;
  }, []);

  const signUp = useCallback(async (i: RegisterInput) => {
    const { data, error } = await supabase.auth.signUp({
      email: phoneToEmail(i.phoneDigits),
      password: i.password,
      options: {
        data: {
          role: i.role,
          first_name: i.firstName.trim(),
          last_name: i.lastName.trim(),
          phone: toE164(i.phoneDigits),
        },
      },
    });
    if (error) throw error;
    let hasSession = Boolean(data.session);
    if (!hasSession) {
      const r = await supabase.auth.signInWithPassword({ email: phoneToEmail(i.phoneDigits), password: i.password });
      hasSession = !r.error;
    }
    return { hasSession };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    profileUserId.current = null;
    setProfile(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session, profile, loading,
      isAdmin: profile?.role === 'admin',
      isDirector: profile?.role === 'director',
      isTeacher: profile?.role === 'teacher',
      isStudent: profile?.role === 'student',
      isParent: profile?.role === 'parent',
      isStaff: profile?.role === 'admin' || profile?.role === 'director' || profile?.role === 'teacher',
      signIn, signInDirector, signUp, startDirectorTelegramRegistration,
      checkDirectorTelegramRegistration, completeDirectorTelegramRegistration, signOut,
    }),
    [session, profile, loading, signIn, signInDirector, signUp, startDirectorTelegramRegistration,
      checkDirectorTelegramRegistration, completeDirectorTelegramRegistration, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
