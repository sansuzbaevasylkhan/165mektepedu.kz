import { useMemo, useState } from 'react';
import { Empty, ErrorState, Spinner, useAsync } from '../../components/ui';
import { Icon } from '../../components/Icons';
import { LangSwitch } from '../../components/LangSwitch';
import { StatCard } from '../../components/admission/ui';
import { api } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { useRealtime } from '../../lib/useRealtime';
import { useLang } from '../../lib/useLang';
import { useSeo } from '../../lib/seo';
import { fmtDateTime } from '../../lib/util';

export default function TeacherCareer() {
  useSeo('Кәсіби бағдарлау — мұғалім');
  const { lang, setLang, L } = useLang();
  const students = useAsync(() => api.career.teacherStudents(), []);
  useRealtime(['career_test_attempts'], () => students.reload());
  const [q, setQ] = useState('');

  const rows = students.data ?? [];
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) => `${r.last_name} ${r.first_name} ${r.class_name}`.toLowerCase().includes(s));
  }, [rows, q]);

  const tested = rows.filter((r) => r.attempt_id).length;
  const coverage = rows.length ? Math.round((tested / rows.length) * 100) : 0;
  const topCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const top = r.top?.[0];
      if (top) counts.set(top.title, (counts.get(top.title) ?? 0) + 1);
    }
    let best = '';
    let max = 0;
    counts.forEach((v, k) => { if (v > max) { max = v; best = k; } });
    return best;
  }, [rows]);

  return (
    <section className="container page narrow-lg stack-lg tch-page">
      <div className="section-row">
        <div>
          <span className="tch-eyebrow">{L('Мұғалім кабинеті', 'Кабинет учителя', 'Teacher cabinet')}</span>
          <h1>{L('Кәсіби бағдарлау', 'Профориентация', 'Career guidance')}</h1>
          <p className="muted small">
            {L('Сізге бекітілген сынып оқушыларының кәсіби тест нәтижелері. Басқа сынып оқушыларының деректері жабық (RLS).',
              'Результаты профтеста учеников ваших классов. Данные других классов закрыты (RLS).',
              'Career test results for students in your classes. Other classes are hidden by RLS.')}
          </p>
        </div>
        <LangSwitch lang={lang} setLang={setLang} />
      </div>

      {students.loading && !students.data ? <Spinner />
        : students.error ? <ErrorState message={friendlyError(students.error)} onRetry={students.reload} />
        : rows.length === 0 ? (
          <Empty
            title={L('Оқушылар табылмады', 'Ученики не найдены', 'No students found')}
            text={L('Сізге сынып бекітілгеннен кейін оқушылар осында көрінеді.', 'Ученики появятся после закрепления класса.', 'Students appear here once a class is assigned.')}
          />
        ) : (
          <>
            <div className="adm-stats four">
              <StatCard icon="users" label={L('Оқушылар', 'Ученики', 'Students')} value={rows.length} accent />
              <StatCard icon="check" label={L('Тест тапсырған', 'Прошли тест', 'Tested')} value={tested} />
              <StatCard icon="chart" label={L('Қамту', 'Охват', 'Coverage')} value={`${coverage}%`} />
              <StatCard icon="spark" label={L('Жетекші бағыт', 'Ведущее направление', 'Top field')} value={topCategory || '—'} />
            </div>

            <div className="alert-toolbar">
              <input className="input search" placeholder={L('Оқушы іздеу…', 'Поиск ученика…', 'Search student…')}
                value={q} onChange={(e) => setQ(e.target.value)} />
              <span className="muted small">{filtered.length} / {rows.length}</span>
            </div>

            <div className="card pad stack">
              {filtered.length === 0 ? <p className="muted small">{L('Сәйкес оқушы жоқ.', 'Нет подходящих учеников.', 'No matching students.')}</p>
                : filtered.map((r) => (
                  <div className="career-student-row" key={r.student_id}>
                    <div className="grow">
                      <b>{r.last_name} {r.first_name}</b>
                      <div className="muted small">{r.class_name}</div>
                    </div>
                    {r.attempt_id ? (
                      <div className="stack career-tags" style={{ alignItems: 'flex-end' }}>
                        <div className="career-tags">
                          {r.top.slice(0, 3).map((t) => (
                            <span className="badge adm-badge-muted" key={t.code} title={`${t.score}`}>{t.title}</span>
                          ))}
                        </div>
                        <span className="muted small">{fmtDateTime(r.created_at!)}</span>
                      </div>
                    ) : (
                      <span className="badge adm-badge-bad">{L('Тест тапсырмаған', 'Тест не пройден', 'Not tested')}</span>
                    )}
                  </div>
                ))}
            </div>

            <p className="tch-note">
              <Icon name="shield" size={16} />
              {L('Нәтижелер — бағдар ғана, бірақ шешім емес. Оқушының жеке деректері сыртқы AI қызметтеріне жіберілмейді.',
                'Результаты — это ориентир, а не решение. Личные данные ученика не отправляются во внешние AI-сервисы.',
                'Results are guidance, not a decision. Student personal data is never sent to external AI services.')}
            </p>
          </>
        )}
    </section>
  );
}
