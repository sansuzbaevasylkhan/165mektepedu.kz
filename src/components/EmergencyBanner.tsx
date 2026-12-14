import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../lib/useRealtime';
import { PRIORITY_RANK, categoryOf } from '../lib/alertMeta';
import type { MyAlert } from '../types';
import { Icon } from './Icons';

/**
 * Шұғыл хабарламалар баннері. Оқылғанға (расталғанға) дейін жоғарыда тұрады.
 * CRITICAL хабарламалар бірінші көрсетіледі.
 */
export function EmergencyBanner() {
  const { profile } = useAuth();
  const [alerts, setAlerts] = useState<MyAlert[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const seen = useRef<Set<string>>(new Set());

  const load = useCallback(() => {
    if (!profile) { setAlerts([]); return; }
    api.alerts.mine()
      .then((list) => {
        list.forEach((a) => {
          if (!seen.current.has(a.id)) {
            seen.current.add(a.id);
            if (a.priority === 'critical' && !a.ack
              && typeof window !== 'undefined' && 'Notification' in window
              && Notification.permission === 'granted') {
              try {
                new Notification(`${categoryOf(a.category).emoji} ${a.title}`, {
                  body: a.body.slice(0, 160), tag: a.id,
                });
              } catch { /* браузер қолдамайды */ }
            }
          }
        });
        setAlerts(list);
      })
      .catch(() => { /* желі қатесі — realtime кезінде қайта жүктеледі */ });
  }, [profile]);

  useEffect(() => { load(); }, [load]);
  useRealtime(['emergency_alerts', 'emergency_alert_recipients'], load, {
    enabled: !!profile, debounceMs: 500,
  });

  if (!profile) return null;

  const visible = alerts
    .filter((a) => !a.ack && !dismissed.includes(a.id))
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
      || b.published_at.localeCompare(a.published_at));

  if (!visible.length) return null;

  const top = visible[0];
  const meta = categoryOf(top.category);

  const ack = async () => {
    setDismissed((d) => [...d, top.id]);
    await api.alerts.ack(top.id, 'ack').catch(() => { /* кейін қайталанады */ });
    load();
  };

  return (
    <div className={`emergency-banner ${top.priority}`} role="alert" aria-live="assertive">
      <span className="emergency-emoji" aria-hidden="true">{meta.emoji}</span>
      <div className="emergency-body">
        <b>{top.title}</b>
        <span className="emergency-text">{top.body}</span>
      </div>
      {visible.length > 1 && (
        <Link to="/alerts" className="emergency-more">+{visible.length - 1}</Link>
      )}
      <Link to="/alerts" className="btn btn-ghost btn-sm emergency-link">
        <Icon name="bell" size={15} /> Толық
      </Link>
      <button type="button" className="btn btn-gold btn-sm" onClick={() => void ack()}>Таныстым</button>
    </div>
  );
}
