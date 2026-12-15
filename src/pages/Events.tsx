import { useState } from 'react';
import { Empty, ErrorState, Spinner, useAsync } from '../components/ui';
import { supabase } from '../lib/supabase';
import { useRealtime } from '../lib/useRealtime';
import { useSeo } from '../lib/seo';
import type { NewsItem } from '../types';

export default function Events() {
  useSeo('Іс-шаралар күнтізбесі', '165 MEKTEP мектебінің алдағы іс-шаралары мен жаңалықтары.', '/events');
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const list = useAsync(async () => {
    const start = new Date(month.getFullYear(), month.getMonth(), 1).toISOString();
    const end = new Date(month.getFullYear(), month.getMonth() + 1, 1).toISOString();
    const { data, error } = await supabase.from('news').select('id,title,excerpt,event_at,event_location')
      .eq('published', true).not('event_at', 'is', null).gte('event_at', start).lt('event_at', end).order('event_at');
    if (error) throw error;
    return (data ?? []) as Pick<NewsItem, 'id'|'title'|'excerpt'|'event_at'|'event_location'>[];
  }, [month]);
  useRealtime(['news'], list.reload);
  const move = (by: number) => setMonth((value) => new Date(value.getFullYear(), value.getMonth() + by, 1));

  return <section className="container page">
    <header className="page-head"><span className="eyebrow">165 MEKTEP</span><h1>Іс-шаралар күнтізбесі</h1><p className="muted">Олимпиада, ата-аналар жиналысы, мектеп мерекесі және басқа алдағы шаралар.</p></header>
    <section className="card pad stack">
      <div className="section-row"><button className="btn btn-ghost" onClick={() => move(-1)} aria-label="Алдыңғы ай">←</button><h2>{month.toLocaleDateString('kk-KZ',{month:'long',year:'numeric'})}</h2><button className="btn btn-ghost" onClick={() => move(1)} aria-label="Келесі ай">→</button></div>
      {list.loading && !list.data ? <Spinner /> : list.error ? <ErrorState message="Күнтізбені жүктеу мүмкін болмады." onRetry={list.reload} /> : !list.data?.length ? <Empty title="Бұл айда жарияланған іс-шара жоқ" text="Жаңалықтар мен алдағы шараларды осы беттен қарай аласыз." /> : <div className="grid">{list.data.map((event) => <article key={event.id} className="card pad event-card"><time className="eyebrow" dateTime={event.event_at ?? undefined}>{event.event_at ? new Date(event.event_at).toLocaleString('kk-KZ',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}) : ''}</time><h3>{event.title}</h3>{event.excerpt && <p className="muted">{event.excerpt}</p>}{event.event_location && <small>Өтетін орны: {event.event_location}</small>}</article>)}</div>}
    </section>
  </section>;
}
