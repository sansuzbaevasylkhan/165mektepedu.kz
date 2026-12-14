import { useMemo, useState } from 'react';
import { ErrorState, Spinner, useAsync } from '../ui';
import { Icon } from '../Icons';
import { useToast } from '../../context/ToastContext';
import { api } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import type { AttendanceReportRow } from '../../types';

function monthValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function dateRange(period: 'month' | 'quarter', value: string): [string, string] {
  const [year, part] = value.split('-');
  const y = Number(year);
  const month = period === 'month' ? Number(part) - 1 : (Number(part.replace('Q', '')) - 1) * 3;
  const endMonth = period === 'month' ? month : month + 2;
  return [
    `${y}-${String(month + 1).padStart(2, '0')}-01`,
    `${y}-${String(endMonth + 1).padStart(2, '0')}-${new Date(y, endMonth + 1, 0).getDate()}`,
  ];
}

export function AttendanceReport({ studentId, canSubmitExcuse = false }: {
  studentId: string; canSubmitExcuse?: boolean;
}) {
  const toast = useToast();
  const now = new Date();
  const [period, setPeriod] = useState<'month' | 'quarter'>('month');
  const [month, setMonth] = useState(monthValue(now));
  const [quarter, setQuarter] = useState(`${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`);
  const value = period === 'month' ? month : quarter;
  const [from, to] = useMemo(() => dateRange(period, value), [period, value]);
  const report = useAsync(() => api.journal.attendanceReport(studentId, from, to), [studentId, from, to]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const submitExcuse = async (row: AttendanceReportRow) => {
    const note = notes[row.id]?.trim() ?? '';
    if (note.length < 2) { toast.show('Себебін жазыңыз', 'error'); return; }
    setBusy(row.id);
    try {
      const file = files[row.id];
      const path = file ? await api.journal.uploadAttendanceDocument(studentId, file) : '';
      await api.journal.excuseAttendance(row.id, note, path);
      toast.show('Себеп жіберілді', 'success');
      report.reload();
    } catch (err) { toast.show(friendlyError(err), 'error'); }
    finally { setBusy(null); }
  };

  const openDocument = async (path: string) => {
    try { window.open(await api.journal.attendanceDocumentUrl(path), '_blank', 'noopener'); }
    catch (err) { toast.show(friendlyError(err), 'error'); }
  };

  const current = report.data;
  return (
    <section className="card pad stack" aria-label="Қатысу есебі">
      <div className="section-row">
        <div>
          <span className="tch-eyebrow">Оқушы үлгерімі</span>
          <h3>Қатысу есебі</h3>
        </div>
        <div className="row">
          <select className="input sm" value={period} onChange={(e) => setPeriod(e.target.value as 'month' | 'quarter')}>
            <option value="month">Ай</option><option value="quarter">Күнтізбелік тоқсан</option>
          </select>
          {period === 'month' ? (
            <input className="input sm" type="month" value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} />
          ) : (
            <select className="input sm" value={quarter} onChange={(e) => setQuarter(e.target.value)}>
              {[1, 2, 3, 4].flatMap((q) => [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]
                .map((year) => <option key={`${year}-Q${q}`} value={`${year}-Q${q}`}>{year} · {q}-тоқсан</option>))}
            </select>
          )}
        </div>
      </div>

      {report.loading && !current ? <Spinner />
        : report.error ? <ErrorState message={friendlyError(report.error)} onRetry={report.reload} />
        : current && (
          <>
            <div className="tch-mini-stats">
              <div className="tch-mini-stat accent"><b>{current.percent}%</b><span>Қатысу</span></div>
              <div className="tch-mini-stat"><b>{current.present}</b><span>Келді</span></div>
              <div className="tch-mini-stat"><b>{current.late}</b><span>Кешікті</span></div>
              <div className="tch-mini-stat"><b>{current.absent}</b><span>Себепсіз қалды</span></div>
              <div className="tch-mini-stat"><b>{current.excused}</b><span>Себепті қалды</span></div>
            </div>
            {!current.rows.length ? <p className="muted small">Бұл кезеңде қатысу жазбасы жоқ.</p> : (
              <div className="stack">
                {current.rows.map((row) => (
                  <AttendanceRow key={row.id} row={row} canSubmitExcuse={canSubmitExcuse}
                    note={notes[row.id] ?? ''} file={files[row.id]} busy={busy === row.id}
                    onNote={(value) => setNotes((prev) => ({ ...prev, [row.id]: value }))}
                    onFile={(file) => setFiles((prev) => ({ ...prev, [row.id]: file }))}
                    onSubmit={() => void submitExcuse(row)} onOpen={() => void openDocument(row.attachment_path)} />
                ))}
              </div>
            )}
          </>
        )}
    </section>
  );
}

function AttendanceRow({ row, canSubmitExcuse, note, file, busy, onNote, onFile, onSubmit, onOpen }: {
  row: AttendanceReportRow; canSubmitExcuse: boolean; note: string; file?: File; busy: boolean;
  onNote: (value: string) => void; onFile: (file?: File) => void; onSubmit: () => void; onOpen: () => void;
}) {
  const status = row.status === 'present' ? 'Келді' : row.status === 'late' ? 'Кешікті'
    : row.status === 'excused' ? 'Себепті' : 'Келмеді';
  return (
    <article className="line" style={{ alignItems: 'flex-start' }}>
      <div className="stack" style={{ flex: 1 }}>
        <div className="section-row">
          <b>{new Date(`${row.date}T12:00:00`).toLocaleDateString('kk-KZ')} · {row.subject_title}</b>
          <span className={`badge ${row.status === 'present' ? 'adm-badge-ok' : row.status === 'absent' ? 'adm-badge-bad' : row.status === 'late' ? 'adm-badge-warn' : 'adm-badge-muted'}`}>{status}</span>
        </div>
        {row.note && <span className="muted small">Себебі: {row.note}</span>}
        {row.attachment_path && <button className="link-btn" type="button" onClick={onOpen}><Icon name="file" size={14} /> Анықтаманы ашу</button>}
        {canSubmitExcuse && ['absent', 'late'].includes(row.status) && (
          <div className="stack">
            <input className="input" maxLength={300} placeholder="Келмеу себебі" value={note} onChange={(e) => onNote(e.target.value)} />
            <div className="row">
              <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                {file?.name ?? 'Анықтама қосу'}
                <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden
                  onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              <button className="btn btn-gold btn-sm" disabled={busy} type="button" onClick={onSubmit}>
                {busy ? 'Жіберілуде…' : 'Себеп жіберу'}
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
