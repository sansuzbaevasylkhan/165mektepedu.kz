import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, ErrorState, Modal, ProgressBar, Spinner, useAsync } from '../../components/ui';
import { Icon } from '../../components/Icons';
import { LangSwitch } from '../../components/LangSwitch';
import { BarList } from '../../components/Charts';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../lib/api';
import { friendlyError } from '../../lib/errors';
import { useRealtime } from '../../lib/useRealtime';
import { useLang } from '../../lib/useLang';
import { useSeo } from '../../lib/seo';
import { fmtDateTime } from '../../lib/util';
import type {
  CareerAttempt, CareerChildData, CareerMyData, CareerProfessionDetail,
  CareerProfessionRow, CareerUniversity, CareerTest as CareerTestData,
} from '../../types';

type Tab = 'overview' | 'test' | 'professions' | 'universities' | 'history' | 'plan';

function ProfessionModal({ id, canSave, onClose, onSaved }: {
  id: string;
  canSave: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { L } = useLang();
  const toast = useToast();
  const detail = useAsync(() => api.career.profession(id), [id]);
  const [saving, setSaving] = useState(false);
  const p = detail.data;

  const toggle = async () => {
    setSaving(true);
    try {
      await api.career.toggleSaved(id);
      detail.reload();
      onSaved();
    } catch (e) { toast.show(friendlyError(e), 'error'); }
    finally { setSaving(false); }
  };

  return (
    <Modal title={p?.title ?? L('Мамандық', 'Профессия', 'Profession')} onClose={onClose} wide>
      {detail.loading && !p ? <Spinner />
        : detail.error ? <ErrorState message={friendlyError(detail.error)} onRetry={detail.reload} />
        : !p ? <Empty />
        : (
          <div className="stack career-detail">
            <div className="career-tags">
              <span className="badge adm-badge-muted">{p.category_title}</span>
              {p.salary_range && <span className="badge badge-open">{p.salary_range}</span>}
              {canSave && (
                <button type="button" className={`btn btn-sm ${p.saved ? 'btn-ghost' : 'btn-gold'}`} disabled={saving} onClick={() => void toggle()}>
                  <Icon name="star" size={15} /> {p.saved ? L('Таңдаулыдан алу', 'Убрать из избранного', 'Remove from saved') : L('Таңдаулыға', 'В избранное', 'Save')}
                </button>
              )}
            </div>
            <p>{p.description}</p>

            <div className="career-detail-grid">
              <div>
                <h4 className="small-heading">{L('Қажетті қабілеттер', 'Необходимые навыки', 'Skills')}</h4>
                <ul className="career-ul">{p.skills.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
              <div>
                <h4 className="small-heading">{L('Оқуға қажет пәндер', 'Нужные предметы', 'Subjects')}</h4>
                <ul className="career-ul">{p.subjects.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            </div>

            <div>
              <h4 className="small-heading">{L('Білім бағыты', 'Направление образования', 'Education')}</h4>
              <p className="small">{p.education || '—'}</p>
            </div>

            <div className="career-detail-grid">
              <div>
                <h4 className="small-heading">{L('Университеттер', 'Университеты', 'Universities')}</h4>
                <ul className="career-ul">{p.universities.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
              <div>
                <h4 className="small-heading">{L('Жұмыс орындары', 'Места работы', 'Workplaces')}</h4>
                <ul className="career-ul">{p.workplaces.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            </div>

            <div className="career-detail-grid">
              <div>
                <h4 className="small-heading">{L('Артықшылықтары', 'Преимущества', 'Advantages')}</h4>
                <p className="small">{p.advantages || '—'}</p>
              </div>
              <div>
                <h4 className="small-heading">{L('Мансап өсуі', 'Карьерный рост', 'Career growth')}</h4>
                <p className="small">{p.growth || '—'}</p>
              </div>
            </div>
          </div>
        )}
    </Modal>
  );
}

function AdvisorModal({ latest, saved, onClose }: {
  latest: CareerAttempt | null;
  saved: { id: string; title: string }[];
  onClose: () => void;
}) {
  const { L } = useLang();
  const ids = useMemo(() => {
    const rec = (latest?.recommendations ?? []).slice(0, 3).map((r) => r.id);
    const sv = saved.slice(0, 2).map((s) => s.id);
    return Array.from(new Set([...rec, ...sv]));
  }, [latest, saved]);
  const details = useAsync<CareerProfessionDetail[]>(
    () => (ids.length ? Promise.all(ids.map((id) => api.career.profession(id))) : Promise.resolve([])),
    [ids.join(',')],
  );
  const [aId, setAId] = useState(ids[0] ?? '');
  const [bId, setBId] = useState(ids[1] ?? '');
  const a = details.data?.find((d) => d.id === aId);
  const b = details.data?.find((d) => d.id === bId);

  const subjects = useMemo(() => {
    const set = new Set<string>();
    (details.data ?? []).slice(0, 3).forEach((d) => d.subjects.forEach((s) => set.add(s)));
    return Array.from(set);
  }, [details.data]);

  return (
    <Modal title={L('AI кәсіби кеңесші', 'AI-консультант по профессиям', 'AI career advisor')} onClose={onClose} wide>
      <div className="stack">
        <p className="tch-note">
          <Icon name="spark" size={16} />
          {L('Талдау браузерде жергілікті орындалады. Оқушының жеке деректері сыртқы AI қызметіне жіберілмейді.',
            'Анализ выполняется локально в браузере. Личные данные ученика не отправляются во внешние AI-сервисы.',
            'Analysis runs locally in the browser. Personal data is never sent to an external AI service.')}
        </p>

        {!latest ? (
          <Empty title={L('Алдымен тест тапсырыңыз', 'Сначала пройдите тест', 'Take the test first')}
            text={L('Кеңес алу үшін мамандық таңдау тестінің нәтижесі қажет.', 'Для рекомендаций нужен результат теста.', 'A test result is required for recommendations.')} />
        ) : (
          <>
            <div>
              <h4 className="small-heading">{L('Басым бағыттарыңыз', 'Ваши сильные направления', 'Your strongest directions')}</h4>
              <BarList data={latest.top.map((t) => ({ label: t.title, value: t.score }))} />
            </div>

            <div>
              <h4 className="small-heading">{L('Ұсынылған мамандықтар', 'Рекомендуемые профессии', 'Recommended professions')}</h4>
              <ol className="career-ai-list">
                {latest.recommendations.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <b>{r.title}</b> — <span className="muted small">{r.category_title} · {r.score} {L('балл', 'балл', 'pts')}</span>
                    <p className="small">{r.description}</p>
                  </li>
                ))}
              </ol>
            </div>

            {subjects.length > 0 && (
              <div>
                <h4 className="small-heading">{L('Назар аударатын пәндер', 'Предметы для углубления', 'Subjects to focus on')}</h4>
                <div className="career-tags">{subjects.map((s) => <span key={s} className="badge adm-badge-muted">{s}</span>)}</div>
              </div>
            )}

            <div>
              <h4 className="small-heading">{L('Қадамдық оқу жоспары', 'Пошаговый план', 'Step-by-step plan')}</h4>
              <ol className="career-ai-list">
                <li>{L('1. Басым бағыттар бойынша пәндерді тереңдетіп оқыңыз.', '1. Углубите предметы по сильным направлениям.', '1. Deepen subjects in your strongest areas.')}</li>
                <li>{L('2. Ұсынылған университеттердің қабылдау талаптарын зерттеңіз.', '2. Изучите требования вузов из списка.', '2. Research admission requirements of the listed universities.')}</li>
                <li>{L('3. Таңдаған мамандық бойынша практикалық тәжірибе жинаңыз.', '3. Получите практический опыт по выбранной профессии.', '3. Gain practical experience in your chosen profession.')}</li>
                <li>{L('4. Нәтижені мезгіл-мезгіл қайта тексеріп, жоспарды жаңартыңыз.', '4. Периодически пересдавайте тест и обновляйте план.', '4. Retake the test periodically and update your plan.')}</li>
              </ol>
            </div>

            {details.data && details.data.length >= 2 && (
              <div>
                <h4 className="small-heading">{L('Мамандықтарды салыстыру', 'Сравнение профессий', 'Compare professions')}</h4>
                <div className="form-row">
                  <select className="input" value={aId} onChange={(e) => setAId(e.target.value)}>
                    {details.data.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </select>
                  <select className="input" value={bId} onChange={(e) => setBId(e.target.value)}>
                    {details.data.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </select>
                </div>
                {a && b && (
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>{L('Көрсеткіш', 'Показатель', 'Criteria')}</th><th>{a.title}</th><th>{b.title}</th></tr></thead>
                      <tbody>
                        <tr><td>{L('Санат', 'Категория', 'Category')}</td><td>{a.category_title}</td><td>{b.category_title}</td></tr>
                        <tr><td>{L('Жалақы', 'Зарплата', 'Salary')}</td><td>{a.salary_range || '—'}</td><td>{b.salary_range || '—'}</td></tr>
                        <tr><td>{L('Пәндер', 'Предметы', 'Subjects')}</td><td>{a.subjects.join(', ')}</td><td>{b.subjects.join(', ')}</td></tr>
                        <tr><td>{L('Мансап', 'Карьера', 'Growth')}</td><td>{a.growth || '—'}</td><td>{b.growth || '—'}</td></tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <p className="muted small">
              {L('Бұл ұсыныстар түпкілікті шешім емес — тек бағыт ретінде қарастырыңыз.',
                'Эти рекомендации не являются окончательным решением — используйте их как ориентир.',
                'These recommendations are not a final decision — treat them as guidance only.')}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

export default function CareerCenter() {
  useSeo('Мамандық таңдау орталығы', undefined, '/cabinet/career');
  const { profile, isStudent } = useAuth();
  const { lang, setLang, L } = useLang();
  const toast = useToast();
  const isParent = profile?.role === 'parent';

  const my = useAsync(() => (isStudent ? api.career.my() : Promise.resolve(null)), [isStudent]) as {
    data: CareerMyData | null; loading: boolean; error: unknown; reload: () => void;
  };
  const children = useAsync(() => (isParent ? api.parent.children() : Promise.resolve([])), [isParent]);
  const [child, setChild] = useState('');
  useEffect(() => {
    if (!child && children.data?.length) setChild(children.data[0].student_id);
  }, [children.data, child]);

  const childData = useAsync(() => (isParent && child ? api.career.child(child) : Promise.resolve(null)), [isParent, child]) as {
    data: CareerChildData | null; loading: boolean; error: unknown; reload: () => void;
  };

  const testData = useAsync(() => api.career.test(), []);
  const unis = useAsync(() => api.career.universities(), []);
  const [category, setCategory] = useState('');
  const profs = useAsync(() => api.career.professions(category), [category]);

  useRealtime(['career_test_attempts', 'saved_professions', 'student_career_profiles'], () => {
    my.reload(); childData.reload();
  }, { enabled: isStudent || isParent, debounceMs: 700 });

  const [tab, setTab] = useState<Tab>('overview');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [advisor, setAdvisor] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CareerAttempt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [goals, setGoals] = useState('');
  const [plan, setPlan] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  const career = isStudent ? my.data : childData.data;
  const latest = career?.latest ?? null;
  const saved = career?.saved ?? [];
  const attempts = isStudent ? (my.data?.attempts ?? []) : [];

  useEffect(() => {
    if (career?.profile) { setGoals(career.profile.goals ?? ''); setPlan(career.profile.plan ?? ''); }
  }, [career?.profile]);

  const questions = testData.data?.questions ?? [];
  const q = questions[step];
  const backTo = isParent ? '/cabinet' : '/cabinet';

  if (!isStudent && !isParent) {
    return (
      <section className="container page narrow-lg stack-lg tch-page">
        <div className="card pad stack">
          <h1>{L('Мамандық таңдау орталығы', 'Центр профориентации', 'Career guidance center')}</h1>
          <p className="muted">{L('Бұл бөлім оқушылар мен ата-аналарға арналған.',
            'Этот раздел предназначен для учеников и родителей.', 'This section is for students and parents.')}</p>
          <div className="tch-row-actions">
            {profile?.role === 'teacher' && <Link to="/teacher/career" className="btn btn-gold">{L('Оқушылардың нәтижелері', 'Результаты учеников', 'Student results')}</Link>}
            <Link to="/" className="btn btn-ghost">{L('Басты бет', 'Главная', 'Home')}</Link>
          </div>
        </div>
      </section>
    );
  }

  const loading = isStudent ? my.loading && !my.data : childData.loading && !childData.data;
  const error = isStudent ? my.error : childData.error;
  const reload = () => { my.reload(); childData.reload(); };

  const openTest = () => {
    setAnswers({}); setStep(0); setResult(null); setTestOpen(true);
  };

  const submitTest = async () => {
    setSubmitting(true);
    try {
      const res = await api.career.submit(answers);
      setResult(res);
      my.reload(); profs.reload();
      toast.show(L('Тест аяқталды!', 'Тест завершён!', 'Test completed!'));
    } catch (e) {
      toast.show(friendlyError(e), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const savePlan = async () => {
    setSavingPlan(true);
    try {
      await api.career.saveProfile(goals, plan);
      toast.show(L('Жоспар сақталды', 'План сохранён', 'Plan saved'));
      my.reload();
    } catch (e) { toast.show(friendlyError(e), 'error'); }
    finally { setSavingPlan(false); }
  };

  const toggleSaved = async (id: string) => {
    try {
      await api.career.toggleSaved(id);
      my.reload(); profs.reload();
    } catch (e) { toast.show(friendlyError(e), 'error'); }
  };

  return (
    <section className="container page-wide stack-lg tch-page career-page">
      <div className="section-row">
        <div>
          <span className="tch-eyebrow">{L('CAREER GUIDANCE', 'CAREER GUIDANCE', 'CAREER GUIDANCE')}</span>
          <h1>{L('Мамандық таңдау орталығы', 'Центр профориентации', 'Career guidance center')}</h1>
          <p className="muted small">
            {isParent
              ? L('Балаңыздың тест нәтижелері мен ұсынылған мамандықтары.', 'Результаты теста и рекомендации вашего ребёнка.', 'Your child’s test results and recommended professions.')
              : L('Тест тапсырыңыз, мамандықтарды зерттеңіз, университеттерді салыстырыңыз.',
                'Пройдите тест, изучите профессии, сравните университеты.',
                'Take the test, explore professions, compare universities.')}
          </p>
        </div>
        <div className="stack" style={{ alignItems: 'flex-end' }}>
          <LangSwitch lang={lang} setLang={setLang} />
          <Link to={backTo} className="btn btn-ghost"><Icon name="home" size={16} /> {L('Кабинет', 'Кабинет', 'Cabinet')}</Link>
        </div>
      </div>

      {isParent && (
        <div className="card pad career-childbar">
          <span className="muted small">{L('Баланы таңдау', 'Выбор ребёнка', 'Select child')}</span>
          <select className="input sm" value={child} onChange={(e) => setChild(e.target.value)}>
            {(children.data ?? []).map((c) => (
              <option key={c.student_id} value={c.student_id}>{c.last_name} {c.first_name} · {c.class_name ?? '—'}</option>
            ))}
          </select>
          {children.data?.length === 0 && <span className="muted small">{L('Байланысқан бала жоқ', 'Нет привязанных детей', 'No linked children')}</span>}
        </div>
      )}

      <div className="seg-tabs career-tabs">
        {([
          ['overview', L('Шолу', 'Обзор', 'Overview')],
          ...(isStudent ? [['test', L('Тест', 'Тест', 'Test')]] : []),
          ['professions', L('Мамандықтар', 'Профессии', 'Professions')],
          ['universities', L('Университеттер', 'Университеты', 'Universities')],
          ...(isStudent ? [['history', L('Тарих', 'История', 'History')]] : []),
          ['plan', L('Жоспар', 'План', 'Plan')],
        ] as [Tab, string][]).map(([v, label]) => (
          <button key={v} type="button" className={tab === v ? 'active' : ''} onClick={() => setTab(v)}>{label}</button>
        ))}
      </div>

      {loading ? <Spinner />
        : error ? <ErrorState message={friendlyError(error)} onRetry={reload} />
        : (
          <>
            {tab === 'overview' && (
              <div className="stack-lg">
                {!latest ? (
                  <div className="card pad career-hero">
                    <div>
                      <h2>{L('Болашақ мамандығыңызды табыңыз', 'Найдите будущую профессию', 'Discover your future profession')}</h2>
                      <p className="muted">{L('7 қысқа сұраққа жауап беріп, сізге сәйкес бағыттарды алыңыз.',
                        'Ответьте на 7 коротких вопросов и получите подходящие направления.',
                        'Answer 7 short questions and get matching directions.')}</p>
                      {isStudent
                        ? <button type="button" className="btn btn-gold" onClick={openTest}><Icon name="play" size={16} /> {L('Тестті бастау', 'Начать тест', 'Start test')}</button>
                        : <p className="badge adm-badge-muted">{L('Балаңыз әзірге тест тапсырмаған', 'Ребёнок ещё не прошёл тест', 'No test taken yet')}</p>}
                    </div>
                    <Icon name="cap" size={72} />
                  </div>
                ) : (
                  <>
                    <div className="career-summary">
                      <div className="card pad">
                        <span className="muted small">{L('Соңғы тест', 'Последний тест', 'Latest test')}</span>
                        <b className="tch-big-number">{latest.top[0]?.title ?? '—'}</b>
                        <span className="muted small">{fmtDateTime(latest.created_at)}</span>
                      </div>
                      <div className="card pad">
                        <span className="muted small">{L('Ұсынылған мамандықтар', 'Рекомендовано', 'Recommended')}</span>
                        <b className="tch-big-number">{latest.recommendations.length}</b>
                        <span className="muted small">{L('мамандық', 'профессий', 'professions')}</span>
                      </div>
                      <div className="card pad">
                        <span className="muted small">{L('Таңдаулылар', 'Избранное', 'Saved')}</span>
                        <b className="tch-big-number">{saved.length}</b>
                        <span className="muted small">{L('мамандық', 'профессий', 'professions')}</span>
                      </div>
                      <div className="card pad career-ai-card">
                        <span className="muted small">{L('AI кеңесші', 'AI-консультант', 'AI advisor')}</span>
                        <p className="small">{L('Нәтижеңізге негізделген жергілікті талдау.', 'Локальный анализ по вашим результатам.', 'Local analysis based on your results.')}</p>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdvisor(true)}><Icon name="spark" size={15} /> {L('Ашу', 'Открыть', 'Open')}</button>
                      </div>
                    </div>

                    <div className="stack">
                      <h2 className="section-title left">{L('Басым бағыттарыңыз', 'Ваши направления', 'Your directions')}</h2>
                      <BarList data={latest.top.map((t) => ({ label: t.title, value: t.score }))} />
                    </div>

                    <div className="stack">
                      <h2 className="section-title left">{L('Ұсынылған мамандықтар', 'Рекомендуемые профессии', 'Recommended professions')}</h2>
                      <div className="career-grid">
                        {latest.recommendations.slice(0, 6).map((r) => (
                          <article key={r.id} className="card pad career-prof">
                            <span className="badge adm-badge-muted">{r.category_title}</span>
                            <h3>{r.title}</h3>
                            <p className="small muted">{r.description}</p>
                            <div className="tch-row-actions">
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDetailId(r.id)}>{L('Толығырақ', 'Подробнее', 'Details')}</button>
                              {isStudent && <button type="button" className="icon-btn" title={L('Таңдаулыға', 'В избранное', 'Save')} onClick={() => void toggleSaved(r.id)}><Icon name="star" size={16} /></button>}
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                <div className="career-two">
                  <div className="stack">
                    <h2 className="section-title left">{L('Таңдаулы мамандықтар', 'Избранные профессии', 'Saved professions')}</h2>
                    {saved.length === 0 ? <p className="muted small">{L('Әзірге бос.', 'Пока пусто.', 'Empty for now.')}</p> : (
                      <div className="career-saved">
                        {saved.map((s) => (
                          <button key={s.id} type="button" className="career-saved-item" onClick={() => setDetailId(s.id)}>
                            <span>{s.title}</span>
                            <span className="muted small">{s.category_title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="stack">
                    <h2 className="section-title left">{L('Университеттер', 'Университеты', 'Universities')}</h2>
                    {(unis.data ?? []).slice(0, 4).map((u) => (
                      <div key={u.id} className="career-uni-mini">
                        <b>{u.name}</b>
                        <span className="muted small">{u.city}</span>
                      </div>
                    ))}
                    {(unis.data ?? []).length > 4 && (
                      <button type="button" className="link-btn" onClick={() => setTab('universities')}>{L('Барлығын көру', 'Смотреть все', 'View all')}</button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === 'test' && isStudent && (
              <div className="card pad stack">
                <h2 className="section-title left">{L('Мамандық таңдау тесті', 'Тест по выбору профессии', 'Career test')}</h2>
                <p className="muted small">{L('7 сұрақ · шамамен 3 минут. Әр жауап санаттар бойынша балл жинайды.',
                  '7 вопросов · около 3 минут. Каждый ответ добавляет баллы категориям.',
                  '7 questions · about 3 minutes. Each answer scores categories.')}</p>
                {testData.loading && !testData.data ? <Spinner />
                  : testData.error ? <ErrorState message={friendlyError(testData.error)} onRetry={testData.reload} />
                  : (
                    <div className="tch-row-actions">
                      <button type="button" className="btn btn-gold" onClick={openTest}><Icon name="play" size={16} /> {latest ? L('Қайта тапсыру', 'Пройти снова', 'Retake') : L('Тестті бастау', 'Начать тест', 'Start')}</button>
                      {latest && <button type="button" className="btn btn-ghost" onClick={() => setAdvisor(true)}><Icon name="spark" size={16} /> {L('AI кеңесші', 'AI-консультант', 'AI advisor')}</button>}
                    </div>
                  )}
              </div>
            )}

            {tab === 'professions' && (
              <div className="stack">
                <div className="career-filters">
                  <button type="button" className={`chip ${category === '' ? 'active' : ''}`} onClick={() => setCategory('')}>{L('Барлығы', 'Все', 'All')}</button>
                  {(testData.data?.categories ?? []).map((c) => (
                    <button key={c.code} type="button" className={`chip ${category === c.code ? 'active' : ''}`} onClick={() => setCategory(c.code)}>{c.title}</button>
                  ))}
                </div>
                {profs.loading && !profs.data ? <Spinner />
                  : profs.error ? <ErrorState message={friendlyError(profs.error)} onRetry={profs.reload} />
                  : (profs.data ?? []).length === 0 ? <Empty />
                  : (
                    <div className="career-grid">
                      {profs.data!.map((p: CareerProfessionRow) => (
                        <article key={p.id} className="card pad career-prof">
                          <div className="career-tags">
                            <span className="badge adm-badge-muted">{p.category_title}</span>
                            {p.saved && <span className="badge badge-open"><Icon name="star" size={13} /></span>}
                          </div>
                          <h3>{p.title}</h3>
                          <p className="small muted">{p.description}</p>
                          <div className="tch-row-actions">
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDetailId(p.id)}>{L('Толығырақ', 'Подробнее', 'Details')}</button>
                            {isStudent && (
                              <button type="button" className="icon-btn" title={p.saved ? L('Алу', 'Убрать', 'Remove') : L('Сақтау', 'Сохранить', 'Save')}
                                onClick={() => void toggleSaved(p.id)}>
                                <Icon name={p.saved ? 'close' : 'star'} size={16} />
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
              </div>
            )}

            {tab === 'universities' && (
              <div className="stack">
                {unis.loading && !unis.data ? <Spinner />
                  : unis.error ? <ErrorState message={friendlyError(unis.error)} onRetry={unis.reload} />
                  : (
                    <div className="career-grid">
                      {(unis.data ?? []).map((u: CareerUniversity) => (
                        <article key={u.id} className="card pad career-uni">
                          <h3>{u.name}</h3>
                          <span className="badge adm-badge-muted">{u.city}</span>
                          <p className="small muted">{u.description}</p>
                          {u.website && <a className="link-btn" href={u.website} target="_blank" rel="noreferrer"><Icon name="globe" size={14} /> {L('Сайт', 'Сайт', 'Website')}</a>}
                        </article>
                      ))}
                    </div>
                  )}
                <p className="muted small">{L('Университеттер тізімін әкімші өңдей алады.', 'Список вузов редактируется администратором.', 'The university list is maintained by the administration.')}</p>
              </div>
            )}

            {tab === 'history' && isStudent && (
              <div className="stack">
                {attempts.length === 0 ? <Empty title={L('Тест тапсырылмаған', 'Тест не пройден', 'No attempts')} /> : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>{L('Уақыты', 'Время', 'Date')}</th><th>{L('Үздік бағыттар', 'Сильные направления', 'Top directions')}</th></tr></thead>
                      <tbody>
                        {attempts.map((a) => (
                          <tr key={a.id}>
                            <td>{fmtDateTime(a.created_at)}</td>
                            <td><div className="career-tags">{a.top.map((t) => <span key={t.code} className="badge adm-badge-muted">{t.title} · {t.score}</span>)}</div></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tab === 'plan' && (
              <div className="card pad stack">
                <h2 className="section-title left">{L('Жеке карьера жоспары', 'Личный карьерный план', 'Personal career plan')}</h2>
                <label className="field">
                  <span className="field-label">{L('Мақсаттарым', 'Мои цели', 'My goals')}</span>
                  <textarea className="input" rows={4} maxLength={1000} value={goals} onChange={(e) => setGoals(e.target.value)} disabled={!isStudent} />
                </label>
                <label className="field">
                  <span className="field-label">{L('Болашақ мамандық жоспары', 'План будущей профессии', 'Future profession plan')}</span>
                  <textarea className="input" rows={6} maxLength={2000} value={plan} onChange={(e) => setPlan(e.target.value)} disabled={!isStudent} />
                </label>
                {isStudent && (
                  <div className="tch-row-actions">
                    <button type="button" className="btn btn-gold" disabled={savingPlan} onClick={() => void savePlan()}>
                      {savingPlan ? '…' : L('Сақтау', 'Сохранить', 'Save')}
                    </button>
                    {career?.profile.updated_at && <span className="muted small">{L('Соңғы өзгеріс', 'Обновлено', 'Updated')}: {fmtDateTime(career.profile.updated_at)}</span>}
                  </div>
                )}
              </div>
            )}
          </>
        )}

      {detailId && (
        <ProfessionModal id={detailId} canSave={isStudent} onClose={() => setDetailId(null)} onSaved={() => { my.reload(); profs.reload(); }} />
      )}
      {advisor && (
        <AdvisorModal latest={latest} saved={saved.map((s) => ({ id: s.id, title: s.title }))} onClose={() => setAdvisor(false)} />
      )}
      {testOpen && (
        <Modal title={L('Мамандық таңдау тесті', 'Тест по выбору профессии', 'Career test')} onClose={() => setTestOpen(false)} wide>
          {result ? (
            <div className="stack">
              <h3>{L('Нәтиже дайын', 'Результат готов', 'Result ready')}</h3>
              <BarList data={result.top.map((t) => ({ label: t.title, value: t.score }))} />
              <div className="career-grid">
                {result.recommendations.slice(0, 6).map((r) => (
                  <button key={r.id} type="button" className="card pad career-prof career-prof-btn" onClick={() => { setTestOpen(false); setDetailId(r.id); }}>
                    <span className="badge adm-badge-muted">{r.category_title}</span>
                    <h3>{r.title}</h3>
                    <p className="small muted">{r.description}</p>
                  </button>
                ))}
              </div>
              <div className="tch-modal-actions">
                <button type="button" className="btn btn-gold" onClick={() => { setTestOpen(false); setTab('overview'); }}>{L('Жабу', 'Закрыть', 'Close')}</button>
              </div>
            </div>
          ) : !testData.data ? <Spinner />
          : questions.length === 0 ? <Empty title={L('Сұрақтар табылмады', 'Вопросы не найдены', 'No questions')} />
          : !q ? <Empty title={L('Тест дайындалмаған', 'Тест не готов', 'Test not ready')} />
          : (
            <div className="stack career-test">
              <ProgressBar value={((step) / questions.length) * 100} label={`${step + 1} / ${questions.length}`} slim />
              <h3>{q.question}</h3>
              <div className="career-options">
                {q.options.map((o) => (
                  <label key={o.id} className={`career-option ${answers[q.id] === o.id ? 'active' : ''}`}>
                    <input type="radio" name={q.id} checked={answers[q.id] === o.id}
                      onChange={() => setAnswers((a) => ({ ...a, [q.id]: o.id }))} />
                    <span>{o.text}</span>
                  </label>
                ))}
              </div>
              <div className="tch-modal-actions">
                <button type="button" className="btn btn-ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>{L('Артқа', 'Назад', 'Back')}</button>
                {step < questions.length - 1
                  ? <button type="button" className="btn btn-gold" disabled={!answers[q.id]} onClick={() => setStep((s) => s + 1)}>{L('Келесі', 'Далее', 'Next')}</button>
                  : <button type="button" className="btn btn-gold" disabled={!answers[q.id] || submitting} onClick={() => void submitTest()}>
                      {submitting ? '…' : L('Аяқтау', 'Завершить', 'Finish')}
                    </button>}
              </div>
            </div>
          )}
        </Modal>
      )}
    </section>
  );
}
