import { useState } from 'react';
import { Empty, ErrorState, Spinner, useAsync } from '../../components/ui';
import { api } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { useRealtime } from '../../lib/useRealtime';

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export default function TeacherClassStatistics() {
  const today = new Date();
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(iso(today));
  const data = useAsync(() => api.teacher.classStatistics(from, to), [from, to]);
  useRealtime(['journal_entries', 'lesson_attendance', 'teacher_assignments', 'class_members'], data.reload);

  return (
    <section className="card pad stack">
      <div className="section-row">
        <div>
          <span className="tch-eyebrow">Тек бекітілген сыныптарыңыз</span>
          <h2 className="tch-card-title">Сынып пайыздары</h2>
        </div>
        <div className="row">
          <label className="small">Басталуы <input className="input sm" type="date" value={from}
            onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="small">Аяқталуы <input className="input sm" type="date" value={to}
            onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
      </div>
      {data.loading && !data.data ? <Spinner />
        : data.error ? <ErrorState message={friendlyError(data.error)} onRetry={data.reload} />
        : !data.data?.classes.length ? <Empty title="Бекітілген сынып жоқ" text="Сынып статистикасы сізге тағайындалған сыныптар бойынша ғана көрсетіледі." />
        : (
          <div className="stack">
            {data.data.classes.map((c) => (
              <details className="card pad" key={c.class_name}>
                <summary className="section-row" style={{ cursor: 'pointer' }}>
                  <b>{c.class_name} сыныбы · {c.students} оқушы</b>
                  <span className="row">
                    <span className="badge badge-open">Орташа: {c.avg_percent == null ? '—' : `${c.avg_percent}%`}</span>
                    <span className="badge adm-badge-ok">Қатысу: {c.attendance}%</span>
                  </span>
                </summary>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="table">
                    <thead><tr><th>Оқушы</th><th>Орташа пайыз</th><th>Қатысу пайызы</th></tr></thead>
                    <tbody>
                      {c.students_detail.map((student) => (
                        <tr key={student.student_id}>
                          <td>{student.name}</td>
                          <td>{student.avg_percent == null ? '—' : `${student.avg_percent}%`}</td>
                          <td>{student.attendance}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </div>
        )}
    </section>
  );
}
