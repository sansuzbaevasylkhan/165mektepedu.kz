import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

interface Options {
  enabled?: boolean;
  debounceMs?: number;
}

/**
 * Supabase Realtime: көрсетілген кестелер өзгергенде onChange шақырылады.
 * RLS серверде қолданылады — пайдаланушыға көрінетін өзгерістер ғана келеді.
 * Тез келетін оқиғалар бір reload-қа біріктіріледі.
 */
export function useRealtime(tables: string[], onChange: () => void, opts: Options = {}) {
  const cb = useRef(onChange);
  cb.current = onChange;
  const { enabled = true, debounceMs = 300 } = opts;
  const key = tables.join(',');

  useEffect(() => {
    if (!enabled || !key) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fallbackTimer: ReturnType<typeof setInterval> | undefined;
    let disposed = false;
    const fire = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; cb.current(); }, debounceMs);
    };
    const startFallback = () => {
      if (!fallbackTimer) fallbackTimer = setInterval(fire, 20_000);
    };
    const stopFallback = () => {
      if (fallbackTimer) clearInterval(fallbackTimer);
      fallbackTimer = undefined;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') fire();
    };

    const topic = `rt-${key.replace(/,/g, '-')}-${Math.random().toString(36).slice(2)}`;
    let channel = supabase.channel(topic);
    for (const table of key.split(',')) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, fire);
    }
    channel.subscribe((status) => {
      if (disposed) return;
      if (status === 'SUBSCRIBED') {
        stopFallback();
        // Sync once on connect/reconnect so changes made while offline are not missed.
        fire();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        startFallback();
      }
    });

    window.addEventListener('online', fire);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      stopFallback();
      window.removeEventListener('online', fire);
      document.removeEventListener('visibilitychange', onVisibility);
      void supabase.removeChannel(channel);
    };
  }, [key, enabled, debounceMs]);
}
