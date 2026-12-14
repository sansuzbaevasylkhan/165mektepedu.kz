import { useMemo, useState } from 'react';
import { Empty, ErrorState, Spinner, useAsync } from '../../components/ui';
import { Icon } from '../../components/Icons';
import { LangSwitch } from '../../components/LangSwitch';
import { StatCard } from '../../components/admission/ui';
import { DonutChart, PercentBars, TrendChart } from '../../components/analyticsCharts';
import { useToast } from '../../context/ToastContext';
import { api } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { useRealtime } from '../../lib/useRealtime';
import { useLang } from '../../lib/useLang';
import { useSeo } from '../../lib/seo';
import { fmtDateTime } from '../../lib/util';
import type { SchoolAnalyticsData, SchoolReportFormat, SchoolReportKind } from '../../types';

type Preset = 'today' | 'week' | 'month' | 'term' | 'year';

const iso = (d: Date) => d.toISOString().slice(0, 10);

function presetRange(p: Preset): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  if (p === 'today') { /* бүгін */ }
  else if (p === 'week') from.setDate(from.getDate() - 6);
  else if (p === 'month') from.setDate(from.getDate() - 29);
  else if (p === 'term') from.setDate(from.getDate() - 89);
  else from.setMonth(0, 1);
  return { from: iso(from), to: iso(to) };
}

const ATT_LABELS: Record<string, string> = {
  present: 'Қатысты', late: 'Кешікті', absent: 'Қатыспады', excused: 'Себепті',
};

function csvCell(v: unknown): string {
  const s = String(v ?? '').replace(/"/g, '""');
  return /[",;\n]/.test(s) ? `"${s}"` : s;
}

function download(name: string, mime: string, content: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
}

interface Section { title: string; head: string[]; rows: (string | number)[][] }

function buildSections(d: SchoolAnalyticsData): Section[] {
  const k = d.kpi;
  return [
    {
      title: 'Негізгі көрсеткіштер',
      head: ['Көрсеткіш', 'Мән'],
      rows: [
        ['Оқушылар', k.students], ['Мұғалімдер', k.teachers], ['Сыныптар', k.classes],
        ['Бүгінгі сабақтар', k.lessons_today],
        ['Оқушы қатысуы, %', k.student_attendance], ['Мұғалім қатысуы, %', k.teacher_attendance],
        ['Орташа GPA', k.gpa ?? '—'], ['Орташа пайыз, %', k.avg_percent ?? '—'],
        ['UNT орташа, %', k.unt_avg ?? '—'], ['UNT әрекеттері', k.unt_attempts],
      ],
    },
    { title: 'Сыныптар', head: ['Сынып', 'Оқушы', 'Орташа %', 'GPA', 'Қатысу %'],
      rows: d.classes.map((c) => [c.class_name, c.students, c.avg_percent ?? '—', c.gpa ?? '—', c.attendance ?? '—']) },
    { title: 'Пәндер', head: ['Пән', 'Орташа %', 'Жазбалар'],
      rows: d.subjects.map((s) => [s.subject, s.avg_percent ?? '—', s.entries]) },
    { title: 'Үздік оқушылар', head: ['Оқушы', 'Сынып', 'Орташа %', 'Жазбалар'],
      rows: d.top_students.map((s) => [s.name, s.class_name, s.avg_percent, s.entries]) },
    { title: 'Назар қажет оқушылар', head: ['Оқушы', 'Сынып', 'Орташа %', 'Қатысу %'],
      rows: d.at_risk.map((s) => [s.name, s.class_name, s.avg_percent ?? '—', s.attendance ?? '—']) },
    { title: 'Мұғалімдер', head: ['Мұғалім', 'Сабақ', 'Тапсырма', 'Тексерілді', 'Күтілуде', 'Қатысу %'],
      rows: d.teachers_detail.map((t) => [t.name, t.lessons, t.assignments, t.checked, t.pending, t.attendance ?? '—']) },
    { title: 'UNT дайындық тесттері', head: ['Пән', 'Орташа %', 'Үздік %', 'Әрекеттер'],
      rows: d.unt.by_subject.map((s) => [s.subject, s.avg_percent ?? '—', s.best_percent, s.attempts]) },
  ];
}

export default function DirectorAnalytics() {
  useSeo('Мектеп аналитикасы');
  const { lang, setLang, L } = useLang();
  const toast = useToast();
  const [preset, setPreset] = useState<Preset>('month');
  const initial = presetRange('month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [klass, setKlass] = useState('');
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState<SchoolReportFormat | null>(null);
  const [tab, setTab] = useState<'overview' | 'reports' | 'audit'>('overview');

  const data = useAsync(() => api.schoolAnalytics.data({ from, to, klass, subject }), [from, to, klass, subject]);
  const reports = useAsync(() => api.schoolAnalytics.reports(), []);
  const audit = useAsync(() => api.schoolAnalytics.audit(60), []);
  const classes = useAsync(() => api.academics.classes.catalog(), []);
  const subjects = useAsync(() => api.academics.subjects.list(), []);
  useRealtime(['journal_entries', 'lesson_attendance', 'teacher_attendance', 'test_attempts', 'assignments'], () => data.reload());

  const d = data.data;
  const sections = useMemo(() => (d ? buildSections(d) : []), [d]);

  const applyPreset = (p: Preset) => {
    const r = presetRange(p);
    setPreset(p);
    setFrom(r.from);
    setTo(r.to);
  };

  const periodTitle = d
    ? `${d.period.from} — ${d.period.to}${d.filter.class_name ? ` · ${d.filter.class_name}` : ''}${d.filter.subject ? ` · ${d.filter.subject}` : ''}`
    : '';

  const record = async (format: SchoolReportFormat, kind: SchoolReportKind, title: string) => {
    try {
      await api.schoolAnalytics.saveReport({
        kind, format, title, from, to, klass, subject: subject || null,
        payload: { generated_at: d?.generated_at, kpi: d?.kpi, period: d?.period, filter: d?.filter },
      });
      reports.reload();
      audit.reload();
    } catch (e) { toast.show(friendlyError(e), 'error'); }
  };

  const exportCsv = async () => {
    if (!d) return;
    setBusy('csv');
    try {
      const lines: string[] = [`Аналитика;${periodTitle};${d.generated_at}`];
      for (const s of sections) {
        lines.push('', csvCell(s.title));
        lines.push(s.head.map(csvCell).join(';'));
        for (const r of s.rows) lines.push(r.map(csvCell).join(';'));
      }
      download(`analytics-${from}-${to}.csv`, 'text/csv;charset=utf-8', `\uFEFF${lines.join('\r\n')}`);
      await record('csv', 'overview', `Аналитика: ${periodTitle}`);
    } finally { setBusy(null); }
  };

  const exportExcel = async () => {
    if (!d) return;
    setBusy('excel');
    try {
      const body = sections.map((s) => (
        `<h3>${esc(s.title)}</h3><table><thead><tr>${s.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>` +
        `<tbody>${s.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      )).join('');
      const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"><style>table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 6px;text-align:left}h1{font-family:sans-serif}</style></head><body><h1>№165 МЕКТЕП — Аналитика</h1><p>${esc(periodTitle)} · ${esc(d.generated_at)}</p>${body}</body></html>`;
      download(`analytics-${from}-${to}.xls`, 'application/vnd.ms-excel;charset=utf-8', `\uFEFF${html}`);
      await record('excel', 'overview', `Аналитика: ${periodTitle}`);
    } finally { setBusy(null); }
  };

  const exportPdf = async () => {
    if (!d) return;
    setBusy('pdf');
    try {
      const body = sections.map((s) => (
        `<h3>${esc(s.title)}</h3><table><thead><tr>${s.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>` +
        `<tbody>${s.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      )).join('');
      const w = window.open('', '_blank', 'width=900,height=700');
      if (!w) { toast.show('Браузер басып шығару терезесін бұғаттады. Рұқсат беріп қайталаңыз.', 'error'); return; }
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Аналитика ${esc(periodTitle)}</title>` +
        `<style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{font-size:20px}h3{font-size:14px;margin:18px 0 6px}table{border-collapse:collapse;width:100%;font-size:11px}td,th{border:1px solid #bbb;padding:4px 6px;text-align:left}th{background:#f2f2f2}</style></head>` +
        `<body><h1>№165 МЕКТЕП — Аналитика</h1><p>Кезең: ${esc(periodTitle)}<br>Жаңартылды: ${esc(d.generated_at)}</p>${body}</body></html>`);
      w.document.close();
      w.focus();
      w.print();
      await record('pdf', 'overview', `Аналитика: ${periodTitle}`);
    } finally { setBusy(null); }
  };

  const trendLabels = d?.trend.map((t) => t.month) ?? [];
  const attendanceItems = d
    ? Object.entries(d.attendance_breakdown).map(([k, v]) => ({ label: ATT_LABELS[k] ?? k, value: v }))
    : [];

  return (
    <section className="container page stack-lg tch-page">
      <div className="section-row">
        <div>
          <span className="tch-eyebrow">{L('Директор панелі', 'Панель директора', 'Director panel')}</span>
          <h1>{L('Мектеп аналитикасы', 'Аналитика школы', 'School analytics')}</h1>
          <p className="muted small">
            {L('Тек Supabase деректерінен есептелген нақты көрсеткіштер: журнал, қатысу, тесттер және тапсырмалар.',
              'Только реальные показатели из Supabase: журнал, посещаемость, тесты и задания.',
              'Real metrics computed from Supabase data: journal, attendance, tests and assignments.')}
          </p>
        </div>
        <div className="stack" style={{ justifyItems: 'flex-end' }}>
          <div className="tch-row-actions">
            <button className="btn btn-ghost btn-sm" disabled={!d || busy !== null} onClick={() => void exportCsv()}>
              <Icon name="file" size={15} /> {busy === 'csv' ? '…' : 'CSV'}
            </button>
            <button className="btn btn-ghost btn-sm" disabled={!d || busy !== null} onClick={() => void exportExcel()}>
              <Icon name="file" size={15} /> {busy === 'excel' ? '…' : 'Excel'}
            </button>
            <button className="btn btn-gold btn-sm" disabled={!d || busy !== null} onClick={() => void exportPdf()}>
              <Icon name="file" size={15} /> {busy === 'pdf' ? '…' : 'PDF'}
            </button>
          </div>
          <LangSwitch lang={lang} setLang={setLang} />
        </div>
      </div>

      <div className="card pad stack">
        <div className="seg-tabs">
          {(['today', 'week', 'month', 'term', 'year'] as Preset[]).map((p) => (
            <button key={p} className={preset === p ? 'active' : ''} onClick={() => applyPreset(p)}>
              {p === 'today' ? L('Бүгін', 'Сегодня', 'Today')
                : p === 'week' ? L('Апта', 'Неделя', 'Week')
                : p === 'month' ? L('Ай', 'Месяц', 'Month')
                : p === 'term' ? L('Тоқсан', 'Четверть', 'Term')
                : L('Жыл', 'Год', 'Year')}
            </button>
          ))}
        </div>
        <div className="alert-toolbar">
          <input className="input sm" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreset('month'); }} aria-label="Басталуы" />
          <input className="input sm" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPreset('month'); }} aria-label="Аяқталуы" />
          <select className="input sm" value={klass} onChange={(e) => setKlass(e.target.value)} aria-label="Сынып">
            <option value="">{L('Барлық сынып', 'Все классы', 'All classes')}</option>
            {(classes.data ?? []).map((c) => <option key={c.class_name} value={c.class_name}>{c.class_name}</option>)}
          </select>
          <select className="input sm" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Пән">
            <option value="">{L('Барлық пән', 'Все предметы', 'All subjects')}</option>
            {(subjects.data ?? []).filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
          {d && <span className="muted small">{L('Жаңартылды', 'Обновлено', 'Updated')}: {fmtDateTime(d.generated_at)}</span>}
        </div>
      </div>

      <div className="seg-tabs">
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>{L('Шолу', 'Обзор', 'Overview')}</button>
        <button className={tab === 'reports' ? 'active' : ''} onClick={() => setTab('reports')}>{L('Есептер', 'Отчёты', 'Reports')} ({reports.data?.length ?? 0})</button>
        <button className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>{L('Әрекеттер журналы', 'Журнал действий', 'Audit log')}</button>
      </div>

      {tab === 'overview' && (
        data.loading && !d ? <Spinner />
          : data.error ? <ErrorState message={friendlyError(data.error)} onRetry={data.reload} />
          : !d ? <Empty title={L('Деректер жоқ', 'Нет данных', 'No data')} />
          : (
            <div className="stack-lg">
              <div className="adm-stats four">
                <StatCard icon="users" label={L('Оқушылар', 'Ученики', 'Students')} value={d.kpi.students} accent />
                <StatCard icon="cap" label={L('Мұғалімдер', 'Учителя', 'Teachers')} value={d.kpi.teachers} />
                <StatCard icon="grid" label={L('Сыныптар', 'Классы', 'Classes')} value={d.kpi.classes} />
                <StatCard icon="clock" label={L('Бүгінгі сабақ', 'Уроков сегодня', 'Lessons today')} value={d.kpi.lessons_today} />
                <StatCard icon="check" label={L('Оқушы қатысуы', 'Посещаемость учеников', 'Student attendance')} value={`${d.kpi.student_attendance}%`} hint={`${d.kpi.student_attendance_ok}/${d.kpi.student_attendance_total}`} />
                <StatCard icon="shield" label={L('Мұғалім қатысуы', 'Посещаемость учителей', 'Teacher attendance')} value={`${d.kpi.teacher_attendance}%`} hint={`${d.kpi.teacher_attendance_ok}/${d.kpi.teacher_attendance_total}`} />
                <StatCard icon="trophy" label={L('Орташа GPA', 'Средний GPA', 'Average GPA')} value={d.kpi.gpa ?? '—'} hint={d.kpi.avg_percent !== null ? `${L('Орташа', 'Средний', 'Avg')} ${d.kpi.avg_percent}%` : undefined} />
                <StatCard icon="chart" label={L('UNT орташа', 'UNT средний', 'UNT average')} value={d.kpi.unt_avg !== null ? `${d.kpi.unt_avg}%` : '—'} hint={L(`${d.kpi.unt_attempts} әрекет`, `${d.kpi.unt_attempts} попыток`, `${d.kpi.unt_attempts} attempts`)} />
              </div>

              <div className="analytics-grid">
                <div className="card pad stack">
                  <h2 className="section-title left">{L('Айлар бойынша динамика', 'Динамика по месяцам', 'Monthly trend')}</h2>
                  {d.trend.length === 0 ? <p className="muted small">{L('Деректер жеткіліксіз.', 'Недостаточно данных.', 'Not enough data.')}</p>
                    : <TrendChart labels={trendLabels}
                      series={[
                        { name: L('Орташа %', 'Средний %', 'Avg %'), color: 'var(--gold)', values: d.trend.map((t) => t.avg_percent) },
                        { name: L('Қатысу %', 'Посещаемость %', 'Attendance %'), color: 'var(--ok)', values: d.trend.map((t) => t.attendance) },
                      ]} suffix="%" />}
                </div>
                <div className="card pad stack">
                  <h2 className="section-title left">{L('Қатысу құрылымы', 'Структура посещаемости', 'Attendance breakdown')}</h2>
                  {attendanceItems.every((i) => i.value === 0) ? <p className="muted small">{L('Деректер жоқ.', 'Нет данных.', 'No data.')}</p>
                    : <DonutChart items={attendanceItems.map((i, idx) => ({ ...i, color: ['var(--gold)', '#f5a524', 'var(--danger)', '#5b8def'][idx % 4] }))} />}
                </div>
              </div>

              <div className="analytics-grid">
                <div className="card pad stack">
                  <h2 className="section-title left">{L('Пәндер бойынша орташа пайыз', 'Средний процент по предметам', 'Average by subject')}</h2>
                  {d.subjects.length === 0 ? <p className="muted small">{L('Деректер жоқ.', 'Нет данных.', 'No data.')}</p>
                    : <PercentBars items={d.subjects.map((s) => ({ label: s.subject, value: s.avg_percent ?? 0 }))} suffix="%" />}
                </div>
                <div className="card pad stack">
                  <h2 className="section-title left">{L('Үздік оқушылар', 'Лучшие ученики', 'Top students')}</h2>
                  {d.top_students.length === 0 ? <p className="muted small">{L('Деректер жоқ.', 'Нет данных.', 'No data.')}</p>
                    : <PercentBars items={d.top_students.map((s) => ({ label: `${s.name} · ${s.class_name}`, value: s.avg_percent }))} suffix="%" color="var(--ok)" />}
                </div>
              </div>

              <div className="card pad stack">
                <h2 className="section-title left">Сыныптарды пайызбен салыстыру</h2>
                {d.classes.filter((c) => c.avg_percent !== null).length === 0
                  ? <p className="muted small">Салыстыруға дерек жоқ.</p>
                  : <PercentBars items={d.classes.filter((c) => c.avg_percent !== null)
                    .map((c) => ({ label: c.class_name, value: c.avg_percent ?? 0 }))} suffix="%" color="var(--ok)" />}
              </div>

              <div className="card pad stack">
                <h2 className="section-title left">{L('Сыныптар', 'Классы', 'Classes')}</h2>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr>
                      <th>{L('Сынып', 'Класс', 'Class')}</th><th>{L('Оқушы', 'Ученики', 'Students')}</th>
                      <th>{L('Орташа %', 'Средний %', 'Avg %')}</th><th>GPA</th><th>{L('Қатысу %', 'Посещаемость %', 'Attendance %')}</th>
                    </tr></thead>
                    <tbody>
                      {d.classes.length === 0 && <tr><td colSpan={5} className="muted small">{L('Деректер жоқ.', 'Нет данных.', 'No data.')}</td></tr>}
                      {d.classes.map((c) => (
                        <tr key={c.class_name}>
                          <td><b>{c.class_name}</b></td><td>{c.students}</td>
                          <td>{c.avg_percent ?? '—'}</td><td>{c.gpa ?? '—'}</td><td>{c.attendance !== null ? `${c.attendance}%` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="analytics-grid">
                <div className="card pad stack">
                  <h2 className="section-title left">{L('Назар қажет оқушылар', 'Ученики в зоне риска', 'Students at risk')}</h2>
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>{L('Оқушы', 'Ученик', 'Student')}</th><th>{L('Сынып', 'Класс', 'Class')}</th><th>%</th><th>{L('Қатысу', 'Посещ.', 'Att.')}</th></tr></thead>
                      <tbody>
                        {d.at_risk.length === 0 && <tr><td colSpan={4} className="muted small">{L('Тәуекел тобы жоқ.', 'Группа риска отсутствует.', 'No at-risk students.')}</td></tr>}
                        {d.at_risk.map((s) => (
                          <tr key={s.student_id}>
                            <td>{s.name}</td><td>{s.class_name}</td>
                            <td>{s.avg_percent ?? '—'}</td><td>{s.attendance !== null ? `${s.attendance}%` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="card pad stack">
                  <h2 className="section-title left">{L('Мұғалімдер белсенділігі', 'Активность учителей', 'Teacher activity')}</h2>
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>{L('Мұғалім', 'Учитель', 'Teacher')}</th><th>{L('Сабақ', 'Уроки', 'Lessons')}</th><th>{L('Тапсырма', 'Задания', 'Assign.')}</th><th>{L('Күтілуде', 'Ожидает', 'Pending')}</th></tr></thead>
                      <tbody>
                        {d.teachers_detail.length === 0 && <tr><td colSpan={4} className="muted small">{L('Деректер жоқ.', 'Нет данных.', 'No data.')}</td></tr>}
                        {d.teachers_detail.map((t) => (
                          <tr key={t.teacher_id}>
                            <td>{t.name}</td><td>{t.lessons}</td><td>{t.checked}/{t.assignments}</td><td>{t.pending}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="card pad stack">
                <div className="section-row">
                  <h2 className="section-title left">{L('UNT дайындық тесттері', 'Подготовка к UNT', 'UNT prep tests')}</h2>
                  <span className="muted small">
                    {L('Орташа', 'Средний', 'Avg')}: <b>{d.unt.avg !== null ? `${d.unt.avg}%` : '—'}</b> · {L('Үздік', 'Лучший', 'Best')}: <b>{d.unt.max !== null ? `${d.unt.max}%` : '—'}</b> · {d.unt.attempts} {L('әрекет', 'попыток', 'attempts')}
                  </span>
                </div>
                <div className="analytics-grid">
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>{L('Пән', 'Предмет', 'Subject')}</th><th>{L('Орташа %', 'Средний %', 'Avg %')}</th><th>{L('Үздік %', 'Лучший %', 'Best %')}</th><th>{L('Әрекет', 'Попыток', 'Attempts')}</th></tr></thead>
                      <tbody>
                        {d.unt.by_subject.length === 0 && <tr><td colSpan={4} className="muted small">{L('Деректер жоқ.', 'Нет данных.', 'No data.')}</td></tr>}
                        {d.unt.by_subject.map((s) => (
                          <tr key={s.subject}><td>{s.subject}</td><td>{s.avg_percent ?? '—'}</td><td>{s.best_percent}</td><td>{s.attempts}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>{L('Оқушы', 'Ученик', 'Student')}</th><th>{L('Пән', 'Предмет', 'Subject')}</th><th>%</th><th>{L('Уақыт', 'Время', 'Time')}</th></tr></thead>
                      <tbody>
                        {d.unt.recent.length === 0 && <tr><td colSpan={4} className="muted small">{L('Деректер жоқ.', 'Нет данных.', 'No data.')}</td></tr>}
                        {d.unt.recent.map((r, i) => (
                          <tr key={`${r.student}-${r.created_at}-${i}`}>
                            <td>{r.student}</td><td>{r.subject}</td><td>{r.percent}</td><td className="muted small">{fmtDateTime(r.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <p className="tch-note">
                <Icon name="shield" size={16} />
                {L('Барлық көрсеткіштер нақты журнал, қатысу және тест деректерінен есептелді. Экспорт әрекеттері audit_logs журналына жазылады.',
                  'Все показатели рассчитаны из реальных данных журнала, посещаемости и тестов. Экспорты фиксируются в audit_logs.',
                  'All metrics are computed from real journal, attendance and test data. Exports are recorded in audit_logs.')}
              </p>
            </div>
          )
      )}

      {tab === 'reports' && (
        <div className="card pad stack">
          <h2 className="section-title left">{L('Жасалған есептер', 'Созданные отчёты', 'Generated reports')}</h2>
          {reports.loading && !reports.data ? <Spinner />
            : reports.data && reports.data.length === 0 ? <p className="muted small">{L('Әзірге есеп жасалмаған.', 'Отчётов пока нет.', 'No reports yet.')}</p>
            : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr>
                    <th>{L('Атауы', 'Название', 'Title')}</th><th>{L('Формат', 'Формат', 'Format')}</th>
                    <th>{L('Кезең', 'Период', 'Period')}</th><th>{L('Автор', 'Автор', 'Author')}</th><th>{L('Уақыт', 'Время', 'Time')}</th>
                  </tr></thead>
                  <tbody>
                    {(reports.data ?? []).map((r) => (
                      <tr key={r.id}>
                        <td>{r.title}</td>
                        <td><span className="badge adm-badge-muted">{r.format.toUpperCase()}</span></td>
                        <td className="small">{r.period_from} — {r.period_to}{r.class_name ? ` · ${r.class_name}` : ''}{r.subject ? ` · ${r.subject}` : ''}</td>
                        <td>{r.author || '—'}</td>
                        <td className="muted small">{fmtDateTime(r.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="card pad stack">
          <h2 className="section-title left">{L('Соңғы әрекеттер', 'Последние действия', 'Recent actions')}</h2>
          {audit.loading && !audit.data ? <Spinner />
            : audit.error ? <ErrorState message={friendlyError(audit.error)} onRetry={audit.reload} />
            : (audit.data?.length ?? 0) === 0 ? <p className="muted small">{L('Жазба жоқ.', 'Записей нет.', 'No entries.')}</p>
            : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>{L('Уақыт', 'Время', 'Time')}</th><th>{L('Әрекет', 'Действие', 'Action')}</th><th>{L('Нысан', 'Объект', 'Entity')}</th><th>{L('Автор', 'Автор', 'Actor')}</th></tr></thead>
                  <tbody>
                    {(audit.data ?? []).map((a) => (
                      <tr key={a.id}>
                        <td className="muted small">{fmtDateTime(a.created_at)}</td>
                        <td><b>{a.action}</b></td>
                        <td className="small">{a.entity}{a.entity_id ? ` · ${a.entity_id.slice(0, 8)}` : ''}</td>
                        <td>{a.actor_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </div>
      )}
    </section>
  );
}
