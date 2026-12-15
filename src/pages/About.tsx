import { useState } from 'react';
import { about } from '../content/kk';
import { Empty, ErrorState, Modal, Spinner, useAsync } from '../components/ui';
import { Reveal } from '../components/Reveal';
import { ContactList } from '../components/Footer';
import { SocialLinks } from '../components/SocialLinks';
import { Icon } from '../components/Icons';
import { api } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { useRealtime } from '../lib/useRealtime';
import { useSeo } from '../lib/seo';
import { useSettings } from '../context/SettingsContext';
import { supabase } from '../lib/supabase';
import { lines, parseJson, type AboutContent } from '../lib/settings';
import type { ContentItem } from '../types';

const facebookGallery: ContentItem[] = [
  {
    id: 'facebook-school-building', kind: 'gallery', title: 'Мектеп ғимараты',
    subtitle: 'С. Сейфуллин атындағы №165 орта мектеп',
    image_url: '/images/facebook-school-building.jpg', sort_order: 1,
  },
  {
    id: 'facebook-olympiad-winners', kind: 'gallery', title: 'Олимпиада жүлдегерлері',
    subtitle: 'Республикалық олимпиаданың аудандық кезеңіндегі жетістік',
    image_url: '/images/facebook-olympiad-winners.jpg', sort_order: 2,
  },
  {
    id: 'facebook-school-event', kind: 'gallery', title: 'Мектептегі іс-шара',
    subtitle: 'Оқушылардың мектеп өміріндегі ортақ сәттері',
    image_url: '/images/facebook-school-event.jpg', sort_order: 3,
  },
];

const facebookStudentAchievements: ContentItem[] = [
  {
    id: 'facebook-district-olympiad', kind: 'student_achievement',
    title: 'Олимпиаданың аудандық кезеңіндегі жүлделі орындар',
    subtitle: 'Мектеп оқушылары республикалық олимпиаданың аудандық кезеңінде жүлдегер атанды.',
    image_url: null, sort_order: 1,
  },
];

function PersonCard({ item }: { item: ContentItem }) {
  return (
    <div className="card person">
      <div className="avatar">
        {item.image_url ? <img src={item.image_url} alt="" loading="lazy" /> : <Icon name="users" size={34} />}
      </div>
      <h4>{item.title}</h4>
      {item.subtitle && <p className="muted">{item.subtitle}</p>}
    </div>
  );
}

function AchievementGrid({ items }: { items: ContentItem[] }) {
  return (
    <div className="grid grid-3">
      {items.map((a) => (
        <div key={a.id} className="card pad achievement">
          <Icon name="trophy" size={28} />
          <h4>{a.title}</h4>
          {a.subtitle && <p className="muted">{a.subtitle}</p>}
        </div>
      ))}
    </div>
  );
}

export default function About() {
  useSeo('Мектеп туралы', '165 MEKTEP: мектеп тарихы, миссиясы, мақсаты, білім беру жүйесі, мұғалімдер және жетістіктер.', '/about');
  const { settings } = useSettings();
  const saved = parseJson<AboutContent>(settings.about_content, {});
  const intro = saved.intro?.trim() || about.intro;
  const history = lines(saved.history, about.history);
  const mission = saved.mission?.trim() || about.mission;
  const goal = saved.goal?.trim() || about.goal;
  const teachers = useAsync(() => api.content('teacher'), []);
  const subjects = useAsync(async () => {
    const { data, error } = await supabase.from('subjects').select('id,title,description,image_url').order('sort_order');
    if (error) throw error;
    return data ?? [];
  }, []);
  const schoolAchievements = useAsync(() => api.content('achievement'), []);
  const studentAchievements = useAsync(() => api.content('student_achievement'), []);
  const gallery = useAsync(() => api.content('gallery'), []);
  const galleryItems = [...facebookGallery, ...(gallery.data ?? [])];
  const studentAchievementItems = [...facebookStudentAchievements, ...(studentAchievements.data ?? [])];
  useRealtime(['content_items'], () => {
    teachers.reload();
    schoolAchievements.reload();
    studentAchievements.reload();
    gallery.reload();
    subjects.reload();
  });
  const [photo, setPhoto] = useState<ContentItem | null>(null);

  return (
    <>
      <section className="container page">
        <header className="page-head">
          <span className="eyebrow">165 MEKTEP</span>
          <h1>Мектеп туралы</h1>
          <p className="lead">{intro}</p>
        </header>

        <div className="grid grid-2">
          <Reveal><article className="card pad"><h2>Мектеп тарихы</h2>{history.map((p, i) => <p key={i}>{p}</p>)}</article></Reveal>
          <Reveal delay={80}>
            <div className="stack">
              <article className="card pad accent"><h2>Миссиямыз</h2><p>{mission}</p></article>
              <article className="card pad"><h2>Мақсатымыз</h2><p>{goal}</p></article>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="section alt">
        <div className="container">
          <h2 className="section-title">Білім беру жүйесі</h2>
          <div className="grid grid-4">
            {about.system.map((s, i) => (
              <Reveal key={s.t} delay={i * 70}><div className="card pad"><h4>{s.t}</h4><p className="muted">{s.d}</p></div></Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <h2 className="section-title">Мұғалімдер</h2>
          {teachers.loading ? <Spinner />
            : teachers.error ? <ErrorState message={friendlyError(teachers.error)} onRetry={teachers.reload} />
            : !teachers.data?.length ? <Empty title="Мұғалімдер тізімі жақында толтырылады" />
            : <div className="grid grid-4">{teachers.data.map((x) => <PersonCard key={x.id} item={x} />)}</div>}
        </div>
      </section>

      <section className="section alt">
        <div className="container">
          <h2 className="section-title">Оқытылатын пәндер</h2>
          {subjects.loading ? <Spinner />
            : subjects.error ? <ErrorState message={friendlyError(subjects.error)} onRetry={subjects.reload} />
            : !subjects.data?.length ? <Empty title="Пәндер тізімі әлі жарияланбаған" />
            : <div className="grid grid-3">{subjects.data.map((subject) => <article className="card pad" key={subject.id}><h3>{subject.title}</h3>{subject.description && <p className="muted">{subject.description}</p>}</article>)}</div>}
        </div>
      </section>

      <section className="section alt">
        <div className="container">
          <h2 className="section-title">Мектеп жетістіктері</h2>
          {schoolAchievements.loading ? <Spinner />
            : schoolAchievements.error ? <ErrorState message={friendlyError(schoolAchievements.error)} onRetry={schoolAchievements.reload} />
            : !schoolAchievements.data?.length ? <Empty title="Мектеп жетістіктері жақында жарияланады" />
            : <AchievementGrid items={schoolAchievements.data} />}
        </div>
      </section>

      <section className="section">
        <div className="container">
          <h2 className="section-title">Оқушылардың жетістіктері</h2>
          {studentAchievements.loading && <Spinner />}
          {!!studentAchievements.error && <ErrorState message={friendlyError(studentAchievements.error)} onRetry={studentAchievements.reload} />}
          <AchievementGrid items={studentAchievementItems} />
        </div>
      </section>

      <section className="section alt">
        <div className="container">
          <h2 className="section-title">Фотогалерея</h2>
          <p className="muted small">Мектептің Facebook парақшасындағы жария материалдар мен фотолар.</p>
          <div className="gallery">
            {galleryItems.map((g) => (
              <button key={g.id} className="gallery-item" onClick={() => setPhoto(g)} aria-label={g.title || 'Фото'}>
                {g.image_url && <img src={g.image_url} alt={g.title} loading="lazy" />}
              </button>
            ))}
          </div>
          {gallery.loading && <Spinner />}
          {!!gallery.error && <ErrorState message={friendlyError(gallery.error)} onRetry={gallery.reload} />}
          <a className="link-gold small" href="https://www.facebook.com/p/%D0%A1%D3%99%D0%BA%D0%B5%D0%BD-%D0%A1%D0%B5%D0%B9%D1%84%D1%83%D0%BB%D0%BB%D0%B8%D0%BD-%D0%90%D1%82%D1%8B%D0%BD%D0%B4%D0%B0%D2%93%D1%8B-%D0%9C%D0%B5%D0%BA%D1%82%D0%B5%D0%BF-100023985426704/" target="_blank" rel="noopener noreferrer">Facebook парақшасына өту</a>
        </div>
      </section>

      <section className="section">
        <div className="container grid grid-2">
          <div>
            <h2 className="section-title left">Байланыс ақпараты</h2>
            <ContactList />
          </div>
          <div>
            <h2 className="section-title left">Әлеуметтік желілер</h2>
            <SocialLinks big />
          </div>
        </div>
      </section>

      {photo && (
        <Modal title={photo.title || 'Фото'} onClose={() => setPhoto(null)} wide>
          {photo.image_url && <img src={photo.image_url} alt={photo.title} className="lightbox" />}
          {photo.subtitle && <p className="muted">{photo.subtitle}</p>}
        </Modal>
      )}
    </>
  );
}
