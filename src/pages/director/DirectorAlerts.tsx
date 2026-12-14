import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, ErrorState, Field, Modal, Spinner, useAsync, useConfirm } from '../../components/ui';
import { Icon } from '../../components/Icons';
import { LangSwitch } from '../../components/LangSwitch';
import { useToast } from '../../context/ToastContext';
import { api } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { useRealtime } from '../../lib/useRealtime';
import { useLang } from '../../lib/useLang';
import { useSeo } from '../../lib/seo';
import { fmtDateTime } from '../../lib/util';
import {
  ALERT_AUDIENCES, ALERT_CATEGORIES, ALERT_PRIORITIES, ALERT_STATUS,
  audienceOf, categoryOf, pick, priorityOf,
} from '../../lib/alertMeta';
import type {
  AlertAckReport, AlertAudience, AlertCategory, AlertDirectoryUser,
  AlertPriority, EmergencyAlertRow,
} from '../../types';

const ROLE_LABEL: Record<string, string> = {
  student: 'Оқушы', parent: 'Ата-ана', teacher: 'Мұғалім', director: 'Директор', admin: 'Әкімші',
};

function statusBadge(s: EmergencyAlertRow['status']) {
  const cls = s === 'published' ? 'adm-badge-ok' : s === 'scheduled' ? 'adm-badge-new'
    : s === 'draft' ? 'adm-badge-muted' : 'adm-badge-done';
  return <span className={`badge ${cls}`}>{ALERT_STATUS[s].kk}</span>;
}

function alertError(e: unknown, L: (k: string, r: string, en: string) => string) {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  if (msg.includes('DUPLICATE_ALERT')) {
    return L('Соңғы 30 минутта осы тақырыппен хабарлама жарияланған. Қайталауды тексеріңіз.',
      'За последние 30 минут уже публиковалось сообщение с таким заголовком.',
      'An alert with this title was published within the last 30 minutes.');
  }
  if (msg.includes('CRITICAL_FORBIDDEN')) {
    return L('Шұғыл деңгейін тек директор немесе арнайы рұқсаты бар әкімші жариялай алады.',
      'Критический уровень может публиковать только директор или уполномоченный администратор.',
      'Only the director or an authorized admin can publish critical alerts.');
  }
  if (msg.includes('CLOSE_FIRST')) {
    return L('Алдымен хабарламаны жабыңыз.', 'Сначала закройте сообщение.', 'Close the alert first.');
  }
  return friendlyError(e);
}

function toInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fromInput(v: string) {
  return v ? new Date(v).toISOString() : new Date().toISOString();
}

interface FormState {
  id: string | null;
  title: string;
  body: string;
  category: AlertCategory;
  priority: AlertPriority;
  audience: AlertAudience;
  class_name: string;
  publish_at: string;
  expires_at: string;
  user_ids: string[];
}

function initialForm(a: EmergencyAlertRow | null): FormState {
  return {
    id: a?.id ?? null,
    title: a?.title ?? '',
    body: a?.body ?? '',
    category: a?.category ?? 'announcement',
    priority: a?.priority ?? 'low',
    audience: a?.audience ?? 'all',
    class_name: a?.class_name ?? '',
    publish_at: toInput(a?.publish_at ?? new Date().toISOString()),
    expires_at: toInput(a?.expires_at ?? null),
    user_ids: [],
  };
}

function AlertEditor({ initial, classes, directory, onClose, onSaved }: {
  initial: EmergencyAlertRow | null;
  classes: string[];
  directory: AlertDirectoryUser[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { L } = useLang();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => initialForm(initial));
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const selected = new Set(form.user_ids);
  const users = useMemo(() => {
    const q = search.trim().toLowerCase();
    return directory.filter((u) => !q
      || u.name.toLowerCase().includes(q)
      || u.phone.includes(q)
      || u.class_name.toLowerCase().includes(q));
  }, [directory, search]);

  const submit = async () => {
    if (form.title.trim().length < 3) { toast.show(L('Тақырып кемінде 3 таңба', 'Заголовок минимум 3 символа', 'Title needs 3+ characters'), 'error'); return; }
    if (form.body.trim().length < 3) { toast.show(L('Мәтін кемінде 3 таңба', 'Текст минимум 3 символа', 'Body needs 3+ characters'), 'error'); return; }
    if (form.audience === 'class' && !form.class_name) { toast.show(L('Сыныпты таңдаңыз', 'Выберите класс', 'Choose a class'), 'error'); return; }
    if (form.audience === 'users' && form.user_ids.length === 0) { toast.show(L('Кемінде бір пайдаланушыны таңдаңыз', 'Выберите хотя бы одного пользователя', 'Select at least one user'), 'error'); return; }
    if (form.expires_at && new Date(fromInput(form.expires_at)) <= new Date(fromInput(form.publish_at))) {
      toast.show(L('Аяқталу уақыты жариялау уақытынан кейін болуы керек', 'Время окончания должно быть позже публикации', 'Expiry must be after publish time'), 'error');
      return;
    }
    setSaving(true);
    try {
      await api.alerts.save({
        id: form.id, title: form.title.trim(), body: form.body.trim(),
        category: form.category, priority: form.priority, audience: form.audience,
        class_name: form.audience === 'class' ? form.class_name : '',
        publish_at: fromInput(form.publish_at),
        expires_at: form.expires_at ? fromInput(form.expires_at) : null,
        user_ids: form.audience === 'users' ? form.user_ids : [],
      });
      toast.show(L('Сақталды', 'Сохранено', 'Saved'));
      onSaved();
      onClose();
    } catch (e) {
      toast.show(alertError(e, L), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={initial ? L('Хабарламаны өңдеу', 'Редактировать сообщение', 'Edit alert') : L('Жаңа хабарландыру', 'Новое оповещение', 'New alert')} onClose={onClose} wide>
      <div className="stack">
        <Field label={L('Тақырып', 'Заголовок', 'Title')}>
          <input className="input" maxLength={160} value={form.title} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label={L('Толық ақпарат', 'Полная информация', 'Full message')}>
          <textarea className="input" rows={5} maxLength={4000} value={form.body} onChange={(e) => set('body', e.target.value)} />
        </Field>

        <div className="form-row">
          <Field label={L('Санат', 'Категория', 'Category')}>
            <select className="input" value={form.category} onChange={(e) => set('category', e.target.value as AlertCategory)}>
              {ALERT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.emoji} {pick('kk', c)}</option>)}
            </select>
          </Field>
          <Field label={L('Маңыздылық деңгейі', 'Уровень важности', 'Priority')}>
            <select className="input" value={form.priority} onChange={(e) => set('priority', e.target.value as AlertPriority)}>
              {ALERT_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{pick('kk', p)}</option>)}
            </select>
          </Field>
        </div>

        <Field label={L('Аудитория', 'Аудитория', 'Audience')}>
          <select className="input" value={form.audience} onChange={(e) => set('audience', e.target.value as AlertAudience)}>
            {ALERT_AUDIENCES.map((a) => <option key={a.value} value={a.value}>{pick('kk', a)}</option>)}
          </select>
        </Field>

        {form.audience === 'class' && (
          <Field label={L('Сынып', 'Класс', 'Class')}>
            <select className="input" value={form.class_name} onChange={(e) => set('class_name', e.target.value)}>
              <option value="">{L('Таңдаңыз', 'Выберите', 'Select')}</option>
              {classes.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        )}

        {form.audience === 'users' && (
          <Field label={`${L('Пайдаланушыларды таңдау', 'Выбор пользователей', 'Select users')} (${form.user_ids.length})`}>
            <input className="input" placeholder={L('Аты, телефон немесе сынып', 'Имя, телефон или класс', 'Name, phone or class')}
              value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="alert-user-pick">
              {users.length === 0 && <p className="muted small">{L('Табылмады', 'Не найдено', 'Nothing found')}</p>}
              {users.map((u) => {
                const on = selected.has(u.id);
                return (
                  <label key={u.id} className={`alert-user-row ${on ? 'on' : ''}`}>
                    <input type="checkbox" checked={on} onChange={() => {
                      set('user_ids', on ? form.user_ids.filter((x) => x !== u.id) : [...form.user_ids, u.id]);
                    }} />
                    <span className="grow">
                      <b>{u.name}</b>
                      <span className="muted small"> {ROLE_LABEL[u.role] ?? u.role}{u.class_name ? ` · ${u.class_name}` : ''}</span>
                    </span>
                    <span className="muted small">{u.phone}</span>
                  </label>
                );
              })}
            </div>
          </Field>
        )}

        <div className="form-row">
          <Field label={L('Жариялау уақыты', 'Время публикации', 'Publish time')} hint={L('Болашақ уақыт — жоспарланған хабарлама', 'Будущее время — отложенная публикация', 'Future time — scheduled')}>
            <input type="datetime-local" className="input" value={form.publish_at} onChange={(e) => set('publish_at', e.target.value)} />
          </Field>
          <Field label={L('Аяқталуы (міндетті емес)', 'Окончание (необязательно)', 'Expires (optional)')}>
            <input type="datetime-local" className="input" value={form.expires_at} onChange={(e) => set('expires_at', e.target.value)} />
          </Field>
        </div>

        {form.priority === 'critical' && (
          <p className="tch-note">
            <Icon name="bell" size={16} />
            {L('Шұғыл хабарлама экранның жоғарғы жағында пайдаланушы танысқанша тұрады.',
              'Критическое сообщение остаётся вверху экрана, пока пользователь не подтвердит ознакомление.',
              'A critical alert stays pinned until the user acknowledges it.')}
          </p>
        )}

        <div className="tch-modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{L('Болдырмау', 'Отмена', 'Cancel')}</button>
          <button type="button" className="btn btn-gold" disabled={saving} onClick={() => void submit()}>
            {saving ? '…' : L('Жоба ретінде сақтау', 'Сохранить черновик', 'Save draft')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ReportModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { L } = useLang();
  const report = useAsync<AlertAckReport>(() => api.alerts.report(id), [id]);
  const r = report.data;
  return (
    <Modal title={L('Танысу есебі', 'Отчёт об ознакомлении', 'Acknowledgement report')} onClose={onClose} wide>
      {report.loading && !r ? <Spinner />
        : report.error ? <ErrorState message={friendlyError(report.error)} onRetry={report.reload} />
        : !r ? <Empty />
        : (
          <div className="stack">
            <div>
              <h3>{r.alert.title}</h3>
              <p className="muted small">{categoryOf(r.alert.category).emoji} {pick('kk', categoryOf(r.alert.category))} · {fmtDateTime(r.alert.published_at ?? r.alert.publish_at)}</p>
            </div>

            <div className="stack">
              <h4 className="small-heading">{L('Сыныптар бойынша', 'По классам', 'By class')}</h4>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>{L('Сынып', 'Класс', 'Class')}</th><th>{L('Алды', 'Получили', 'Recipients')}</th><th>{L('Танысты', 'Ознакомились', 'Acknowledged')}</th><th>%</th></tr></thead>
                  <tbody>
                    {r.classes.map((c) => (
                      <tr key={c.class_name}>
                        <td>{c.class_name}</td>
                        <td>{c.total}</td>
                        <td>{c.acked}</td>
                        <td>{c.total ? Math.round((c.acked / c.total) * 100) : 0}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="stack">
              <h4 className="small-heading">{L('Пайдаланушылар', 'Пользователи', 'Users')} ({r.users.length})</h4>
              <div className="table-wrap alert-report-users">
                <table className="table">
                  <thead><tr><th>{L('Аты', 'Имя', 'Name')}</th><th>{L('Рөл', 'Роль', 'Role')}</th><th>{L('Сынып', 'Класс', 'Class')}</th><th>{L('Күйі', 'Статус', 'Status')}</th><th>{L('Уақыты', 'Время', 'Time')}</th></tr></thead>
                  <tbody>
                    {r.users.map((u) => (
                      <tr key={u.user_id}>
                        <td>{u.name}</td>
                        <td>{ROLE_LABEL[u.role] ?? u.role}</td>
                        <td>{u.class_name || '—'}</td>
                        <td>{u.acked ? <span className="badge adm-badge-ok">{L('Танысты', 'Ознакомлен', 'Acknowledged')}</span>
                          : u.read ? <span className="badge adm-badge-muted">{L('Оқылды', 'Прочитано', 'Read')}</span>
                          : <span className="badge adm-badge-bad">{L('Таныспады', 'Не ознакомлен', 'Not acknowledged')}</span>}</td>
                        <td className="muted small">{u.acked_at ? fmtDateTime(u.acked_at) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
    </Modal>
  );
}

export default function DirectorAlerts() {
  useSeo('Шұғыл хабарламалар — директор', undefined, '/direktor-admin/alerts');
  const { lang, setLang, L } = useLang();
  const toast = useToast();
  const confirm = useConfirm();
  const manage = useAsync(() => api.alerts.manage(), []);
  const classes = useAsync(() => api.academics.classes.catalog(), []);
  const directory = useAsync(() => api.alerts.directory(), []);
  const audit = useAsync(() => api.schoolAnalytics.audit(40), []);
  useRealtime(['emergency_alerts', 'emergency_alert_recipients', 'emergency_alert_acknowledgements', 'audit_logs'],
    () => { manage.reload(); audit.reload(); }, { debounceMs: 500 });

  const [editor, setEditor] = useState<{ open: boolean; row: EmergencyAlertRow | null }>({ open: false, row: null });
  const [reportId, setReportId] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const rows = manage.data ?? [];
  const list = rows.filter((r) => {
    if (status && r.status !== status) return false;
    if (priority && r.priority !== priority) return false;
    const q = search.trim().toLowerCase();
    if (q && !r.title.toLowerCase().includes(q) && !r.author.toLowerCase().includes(q)) return false;
    return true;
  });

  const stats = {
    total: rows.length,
    drafts: rows.filter((r) => r.status === 'draft' || r.status === 'scheduled').length,
    published: rows.filter((r) => r.status === 'published').length,
    critical: rows.filter((r) => r.status === 'published' && r.priority === 'critical').length,
  };

  const publish = async (r: EmergencyAlertRow) => {
    if (!confirm(L(`«${r.title}» хабарламасын жариялау керек пе?`, `Опубликовать «${r.title}»?`, `Publish “${r.title}”?`))) return;
    setBusy(r.id);
    try {
      const res = await api.alerts.publish(r.id);
      toast.show(res.status === 'scheduled'
        ? L('Жоспарланған уақытқа қойылды', 'Запланировано', 'Scheduled')
        : L('Жарияланды', 'Опубликовано', 'Published'));
      manage.reload(); audit.reload();
    } catch (e) { toast.show(alertError(e, L), 'error'); }
    finally { setBusy(null); }
  };

  const close = async (r: EmergencyAlertRow) => {
    if (!confirm(L('Хабарламаны жабу керек пе? Пайдаланушылардан баннер алынады.',
      'Закрыть сообщение? Баннер исчезнет у пользователей.', 'Close the alert? The banner will be removed.'))) return;
    setBusy(r.id);
    try { await api.alerts.close(r.id); toast.show(L('Жабылды', 'Закрыто', 'Closed')); manage.reload(); audit.reload(); }
    catch (e) { toast.show(alertError(e, L), 'error'); }
    finally { setBusy(null); }
  };

  const remove = async (r: EmergencyAlertRow) => {
    if (!confirm(L('Хабарламаны толық жою керек пе?', 'Удалить сообщение навсегда?', 'Delete the alert permanently?'))) return;
    setBusy(r.id);
    try { await api.alerts.remove(r.id); toast.show(L('Жойылды', 'Удалено', 'Deleted')); manage.reload(); audit.reload(); }
    catch (e) { toast.show(alertError(e, L), 'error'); }
    finally { setBusy(null); }
  };

  return (
    <div className="stack-lg">
      <div className="section-row">
        <div>
          <span className="tch-eyebrow">EMERGENCY MANAGEMENT</span>
          <h1>{L('Шұғыл хабарландырулар', 'Срочные оповещения', 'Emergency alerts')}</h1>
          <p className="muted small">
            {L('Хабарлама жасау, аудиторияны таңдау, жариялау және танысу есебін бақылау.',
              'Создание сообщений, выбор аудитории, публикация и контроль ознакомления.',
              'Create alerts, target audiences, publish and track acknowledgements.')}
          </p>
        </div>
        <div className="alert-head-actions">
          <LangSwitch lang={lang} setLang={setLang} />
          <Link to="/alerts" className="btn btn-ghost btn-sm"><Icon name="bell" size={16} /> {L('Пайдаланушы көрінісі', 'Вид пользователя', 'User view')}</Link>
          <button type="button" className="btn btn-gold" onClick={() => setEditor({ open: true, row: null })}>
            <Icon name="plus" size={16} /> {L('Жаңа хабарландыру', 'Новое оповещение', 'New alert')}
          </button>
        </div>
      </div>

      <div className="adm-stats alert-stats">
        <div className="adm-stat accent"><span className="adm-stat-icon"><Icon name="bell" size={20} /></span><div><span className="adm-stat-value">{stats.total}</span><span className="adm-stat-label">{L('Барлығы', 'Всего', 'Total')}</span></div></div>
        <div className="adm-stat"><span className="adm-stat-icon"><Icon name="edit" size={20} /></span><div><span className="adm-stat-value">{stats.drafts}</span><span className="adm-stat-label">{L('Жоба/жоспар', 'Черновики/план', 'Drafts/scheduled')}</span></div></div>
        <div className="adm-stat"><span className="adm-stat-icon"><Icon name="check" size={20} /></span><div><span className="adm-stat-value">{stats.published}</span><span className="adm-stat-label">{L('Белсенді', 'Активные', 'Active')}</span></div></div>
        <div className="adm-stat"><span className="adm-stat-icon"><Icon name="shield" size={20} /></span><div><span className="adm-stat-value">{stats.critical}</span><span className="adm-stat-label">{L('Шұғыл', 'Критические', 'Critical')}</span></div></div>
      </div>

      <div className="alert-toolbar">
        <input className="input search" placeholder={L('Тақырып бойынша іздеу', 'Поиск по заголовку', 'Search by title')}
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={L('Күйі', 'Статус', 'Status')}>
          <option value="">{L('Барлық күй', 'Все статусы', 'All statuses')}</option>
          {(Object.keys(ALERT_STATUS) as EmergencyAlertRow['status'][]).map((s) => (
            <option key={s} value={s}>{ALERT_STATUS[s].kk}</option>
          ))}
        </select>
        <select className="input sm" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label={L('Деңгей', 'Уровень', 'Priority')}>
          <option value="">{L('Барлық деңгей', 'Все уровни', 'All priorities')}</option>
          {ALERT_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{pick('kk', p)}</option>)}
        </select>
      </div>

      {manage.loading && !manage.data ? <Spinner />
        : manage.error ? <ErrorState message={alertError(manage.error, L)} onRetry={manage.reload} />
        : list.length === 0 ? <Empty title={L('Хабарлама жоқ', 'Сообщений нет', 'No alerts')}
            text={L('«Жаңа хабарландыру» батырмасымен бастаңыз.', 'Начните с кнопки «Новое оповещение».', 'Start with “New alert”.')} />
        : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{L('Хабарлама', 'Сообщение', 'Alert')}</th>
                  <th>{L('Санат', 'Категория', 'Category')}</th>
                  <th>{L('Деңгей', 'Уровень', 'Priority')}</th>
                  <th>{L('Аудитория', 'Аудитория', 'Audience')}</th>
                  <th>{L('Күйі', 'Статус', 'Status')}</th>
                  <th>{L('Алды/танысты', 'Получ./ознак.', 'Sent/acked')}</th>
                  <th>{L('Уақыты', 'Время', 'Time')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <b>{r.title}</b>
                      <div className="muted small">{r.author || '—'}{r.class_name ? ` · ${r.class_name}` : ''}</div>
                    </td>
                    <td>{categoryOf(r.category).emoji} {pick('kk', categoryOf(r.category))}</td>
                    <td><span className={`badge alert-prio-${r.priority}`}>{pick('kk', priorityOf(r.priority))}</span></td>
                    <td className="small">{pick('kk', audienceOf(r.audience))}</td>
                    <td>{statusBadge(r.status)}</td>
                    <td>{r.recipients} / {r.acked}</td>
                    <td className="muted small">{fmtDateTime(r.published_at ?? r.publish_at)}</td>
                    <td>
                      <div className="actions">
                        {(r.status === 'draft' || r.status === 'scheduled') && (
                          <button type="button" className="btn btn-gold btn-sm" disabled={busy === r.id} onClick={() => void publish(r)}>
                            {L('Жариялау', 'Опубликовать', 'Publish')}
                          </button>
                        )}
                        <button type="button" className="icon-btn" title={L('Өңдеу', 'Редактировать', 'Edit')} onClick={() => setEditor({ open: true, row: r })}><Icon name="edit" size={16} /></button>
                        {r.status !== 'draft' && (
                          <button type="button" className="icon-btn" title={L('Танысу есебі', 'Отчёт', 'Report')} onClick={() => setReportId(r.id)}><Icon name="chart" size={16} /></button>
                        )}
                        {(r.status === 'published' || r.status === 'scheduled') && (
                          <button type="button" className="icon-btn" title={L('Жабу', 'Закрыть', 'Close')} disabled={busy === r.id} onClick={() => void close(r)}><Icon name="lock" size={16} /></button>
                        )}
                        {(r.status === 'draft' || r.status === 'closed') && (
                          <button type="button" className="icon-btn" title={L('Жою', 'Удалить', 'Delete')} disabled={busy === r.id} onClick={() => void remove(r)}><Icon name="trash" size={16} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      <div className="card pad">
        <h2 className="section-title left">{L('Аудит журналы', 'Журнал аудита', 'Audit log')}</h2>
        <p className="muted small">{L('Хабарламалар бойынша соңғы өзгерістер.',
          'Последние изменения по сообщениям.', 'Recent changes on alerts.')}</p>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{L('Әрекет', 'Действие', 'Action')}</th><th>{L('Автор', 'Автор', 'Actor')}</th><th>{L('Уақыты', 'Время', 'Time')}</th><th>{L('Мәлімет', 'Детали', 'Details')}</th></tr></thead>
            <tbody>
              {(audit.data ?? []).filter((a) => a.entity === 'emergency_alert').slice(0, 20).map((a) => (
                <tr key={a.id}>
                  <td><code className="small">{a.action}</code></td>
                  <td>{a.actor_name || '—'}</td>
                  <td className="muted small">{fmtDateTime(a.created_at)}</td>
                  <td className="muted small">{typeof a.meta?.title === 'string' ? a.meta.title : a.entity_id}</td>
                </tr>
              ))}
              {audit.data?.filter((a) => a.entity === 'emergency_alert').length === 0 && (
                <tr><td colSpan={4} className="muted">{L('Жазба жоқ', 'Записей нет', 'No entries')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="tch-note">
        <Icon name="shield" size={16} />
        {L('Бұл жүйе ресми төтенше қызметтерді алмастырмайды. Нақты төтенше жағдайда 112 нөміріне хабарласыңыз.',
          'Система не заменяет официальные экстренные службы. При реальной ЧС звоните 112.',
          'This system does not replace official emergency services. In a real emergency, call 112.')}
      </p>

      {editor.open && (
        <AlertEditor
          initial={editor.row}
          classes={(classes.data ?? []).map((c) => c.class_name)}
          directory={directory.data ?? []}
          onClose={() => setEditor({ open: false, row: null })}
          onSaved={() => { manage.reload(); audit.reload(); }}
        />
      )}
      {reportId && <ReportModal id={reportId} onClose={() => setReportId(null)} />}
    </div>
  );
}
