import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, ErrorState, Spinner, useAsync } from '../components/ui';
import { Icon } from '../components/Icons';
import { LangSwitch } from '../components/LangSwitch';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { useRealtime } from '../lib/useRealtime';
import { useLang } from '../lib/useLang';
import { useSeo } from '../lib/seo';
import { fmtDateTime } from '../lib/util';
import {
  ALERT_CATEGORIES, ALERT_PRIORITIES, audienceOf, categoryOf, pick, priorityOf,
} from '../lib/alertMeta';
import type { MyAlert } from '../types';

export default function AlertCenter() {
  useSeo('Шұғыл хабарламалар', undefined, '/alerts');
  const { profile } = useAuth();
  const { lang, setLang, L } = useLang();
  const toast = useToast();
  const mine = useAsync(() => api.alerts.mine(), []);
  useRealtime(['emergency_alerts', 'emergency_alert_recipients'], mine.reload, { debounceMs: 400 });

  const [tab, setTab] = useState<'active' | 'acked' | 'all'>('active');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [permission, setPermission] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );

  const backTo = profile?.role === 'student' || profile?.role === 'parent' ? '/cabinet'
    : profile?.role === 'teacher' ? '/teacher'
    : profile?.role === 'director' ? '/direktor-admin' : '/admin';

  const all = mine.data ?? [];
  const list = all.filter((a) => {
    if (category && a.category !== category) return false;
    if (tab === 'active') return !a.ack;
    if (tab === 'acked') return a.ack;
    return true;
  });

  const ack = async (a: MyAlert) => {
    setBusy(a.id);
    try {
      await api.alerts.ack(a.id, 'ack');
      mine.reload();
      toast.show(L('Расталды', 'Подтверждено', 'Acknowledged'));
    } catch (e) {
      toast.show(friendlyError(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const askPermission = async () => {
    if (!('Notification' in window)) return;
    try { setPermission(await Notification.requestPermission()); }
    catch { /* рұқсат сұрау қолданылмайды */ }
  };

  return (
    <section className="container page narrow-lg stack-lg tch-page">
      <div className="section-row">
        <div>
          <span className="tch-eyebrow">{L('Мектеп хабарламалары', 'Школьные оповещения', 'School alerts')}</span>
          <h1>{L('Шұғыл хабарламалар', 'Срочные оповещения', 'Emergency alerts')}</h1>
          <p className="muted small">
            {L('Директор жариялаған маңызды хабарламалар. Оқығаныңызды «Таныстым» батырмасымен растаңыз.',
              'Важные сообщения от директора. Подтвердите прочтение кнопкой «Ознакомлен».',
              'Important messages from the director. Confirm reading with “Acknowledge”.')}
          </p>
        </div>
        <div className="stack" style={{ alignItems: 'flex-end' }}>
          <LangSwitch lang={lang} setLang={setLang} />
          <Link to={backTo} className="btn btn-ghost"><Icon name="home" size={16} /> {L('Артқа', 'Назад', 'Back')}</Link>
        </div>
      </div>

      <div className="alert-disclaimer">
        <Icon name="shield" size={18} />
        <span>
          {L('Бұл жүйе ресми төтенше қызметтерді алмастырмайды. Нақты төтенше жағдайда 112 нөміріне хабарласыңыз.',
            'Система не заменяет официальные экстренные службы. При реальной чрезвычайной ситуации звоните 112.',
            'This system does not replace official emergency services. In a real emergency, call 112.')}
        </span>
        <a href="tel:112" className="btn btn-gold btn-sm">112</a>
      </div>

      {permission === 'default' && (
        <div className="card pad alert-perm">
          <div>
            <b>{L('Браузер хабарламалары', 'Уведомления браузера', 'Browser notifications')}</b>
            <p className="muted small">
              {L('Шұғыл хабарламаларды браузер арқылы алу үшін рұқсат беріңіз.',
                'Разрешите уведомления, чтобы получать срочные сообщения в браузере.',
                'Allow notifications to receive urgent messages in your browser.')}
            </p>
          </div>
          <button type="button" className="btn btn-gold btn-sm" onClick={() => void askPermission()}>
            {L('Рұқсат беру', 'Разрешить', 'Allow')}
          </button>
        </div>
      )}

      <div className="alert-toolbar">
        <div className="seg-tabs">
          {([['active', L('Белсенді', 'Активные', 'Active')],
             ['acked', L('Расталған', 'Подтверждённые', 'Acknowledged')],
             ['all', L('Барлығы', 'Все', 'All')]] as const).map(([v, label]) => (
            <button key={v} type="button" className={tab === v ? 'active' : ''} onClick={() => setTab(v)}>
              {label}
            </button>
          ))}
        </div>
        <select className="input sm" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Санат">
          <option value="">{L('Барлық санат', 'Все категории', 'All categories')}</option>
          {ALERT_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>{c.emoji} {pick(lang, c)}</option>
          ))}
        </select>
      </div>

      {mine.loading && !mine.data ? <Spinner />
        : mine.error ? <ErrorState message={friendlyError(mine.error)} onRetry={mine.reload} />
        : list.length === 0 ? (
          <Empty title={L('Хабарлама жоқ', 'Сообщений нет', 'No alerts')}
            text={L('Жаңа хабарламалар осында пайда болады.', 'Новые сообщения появятся здесь.', 'New alerts will appear here.')} />
        ) : (
          <div className="alert-list">
            {list.map((a) => {
              const cat = categoryOf(a.category);
              const prio = priorityOf(a.priority);
              return (
                <article key={a.id} className={`card pad alert-card ${a.priority} ${a.ack ? 'acked' : ''}`}>
                  <div className="alert-card-head">
                    <span className="alert-cat">{cat.emoji}</span>
                    <div className="grow">
                      <h3>{a.title}</h3>
                      <div className="alert-meta">
                        <span className={`badge alert-prio-${a.priority}`}>{pick(lang, prio)}</span>
                        <span className="badge adm-badge-muted">{pick(lang, cat)}</span>
                        <span className="muted small">{audienceOf(a.audience).kk === 'Белгілі бір сынып' ? `${L('Сынып', 'Класс', 'Class')}: ${a.class_name}` : pick(lang, audienceOf(a.audience))}</span>
                      </div>
                    </div>
                    {a.ack
                      ? <span className="badge adm-badge-ok"><Icon name="check" size={14} /> {L('Расталды', 'Подтверждено', 'Acknowledged')}</span>
                      : <button type="button" className="btn btn-gold btn-sm" disabled={busy === a.id} onClick={() => void ack(a)}>
                          {busy === a.id ? '…' : L('Таныстым', 'Ознакомлен', 'Acknowledge')}
                        </button>}
                  </div>
                  <p className="alert-body">{a.body}</p>
                  <div className="alert-foot muted small">
                    <span><Icon name="clock" size={14} /> {fmtDateTime(a.published_at)}</span>
                    {a.author && <span><Icon name="user" size={14} /> {a.author}</span>}
                    {a.expires_at && <span><Icon name="calendar" size={14} /> {L('Дейін', 'До', 'Until')}: {fmtDateTime(a.expires_at)}</span>}
                  </div>
                </article>
              );
            })}
          </div>
        )}

      <p className="muted small">
        {L('Барлық хабарламалардың авторы мен уақыты сақталады, өзгерістер аудит журналына жазылады.',
          'Автор и время всех сообщений сохраняются, изменения фиксируются в журнале аудита.',
          'Author and time are stored for every alert; changes are recorded in the audit log.')}
      </p>
    </section>
  );
}
