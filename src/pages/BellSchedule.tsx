import { useState, type FormEvent } from 'react';
import { ErrorState, Empty, Spinner, useAsync } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { useRealtime } from '../lib/useRealtime';
import { useSeo } from '../lib/seo';
import { friendlyError } from '../lib/errors';

interface Entry { id: string; grade_group: string; lesson_number: number; lesson_start: string; lesson_end: string; break_start: string; break_end: string; sort_order: number }
type Draft = Omit<Entry,'id'>;
const BLANK: Draft = { grade_group: 'Барлық сынып', lesson_number: 1, lesson_start: '', lesson_end: '', break_start: '', break_end: '', sort_order: 0 };
const hhmm = (value: string) => value.slice(0,5);

export default function BellSchedule({ manage = false }: { manage?: boolean }) {
  useSeo('Қоңырау кестесі', 'Сабақ пен үзілістің басталу және аяқталу уақыттары.', '/bell-schedule');
  const toast = useToast();
  const [draft, setDraft] = useState<(Draft & {id?:string}) | null>(null);
  const [band, setBand] = useState('all');
  const [busy, setBusy] = useState(false);
  const list = useAsync(async () => {
    const { data, error } = await supabase.from('bell_schedule_entries').select('*').order('grade_group').order('sort_order').order('lesson_number');
    if (error) throw error;
    return (data ?? []) as Entry[];
  }, []);
  useRealtime(['bell_schedule_entries'], list.reload);
  const save = async (event: FormEvent) => {
    event.preventDefault(); if (!draft) return;
    setBusy(true);
    const payload = { ...draft, lesson_start: draft.lesson_start, lesson_end: draft.lesson_end, break_start: draft.break_start, break_end: draft.break_end };
    const result = draft.id ? await supabase.from('bell_schedule_entries').update(payload).eq('id',draft.id) : await supabase.from('bell_schedule_entries').insert(payload);
    setBusy(false);
    if (result.error) { toast.show(friendlyError(result.error),'error'); return; }
    setDraft(null); toast.show('Қоңырау кестесі сақталды','success'); list.reload();
  };
  const remove = async (entry: Entry) => {
    if (!window.confirm(`${entry.grade_group} · ${entry.lesson_number}-сабақ жолын өшіресіз бе?`)) return;
    const { error } = await supabase.from('bell_schedule_entries').delete().eq('id',entry.id);
    if (error) toast.show(friendlyError(error),'error'); else list.reload();
  };
  const groups = [...new Set((list.data ?? []).map((x) => x.grade_group))];
  const visibleGroups = groups.filter((group) => {
    if (band === 'all') return true;
    if (/барлық/i.test(group)) return true;
    const numbers = group.match(/\d+/g)?.map(Number) ?? [];
    if (!numbers.length) return false;
    const first = Math.min(...numbers); const last = Math.max(...numbers);
    return band === 'primary' ? first <= 4 : last >= 5;
  });

  return <section className="container page"><header className="page-head"><span className="eyebrow">165 MEKTEP</span><h1>Қоңырау кестесі</h1><p className="muted">Сабақ пен үзілістің басталу және аяқталу уақыты.</p></header>
    {manage && <div className="section-row"><span className="muted small">Кестені жариялағаннан кейін өзгерістер осы бетте автоматты көрінеді.</span><button className="btn btn-gold" onClick={() => setDraft({...BLANK,lesson_number:(list.data?.length??0)+1})}>+ Сабақ уақытын қосу</button></div>}
    {!manage&&(list.data?.length??0)>0&&<label className="field bell-filter"><span className="field-label">Сынып санаты</span><select className="input" value={band} onChange={e=>setBand(e.target.value)}><option value="all">Барлық сынып</option><option value="primary">Бастауыш сыныптар · 1–4</option><option value="senior">Жоғары сыныптар · 5–11</option></select></label>}
    {list.loading && !list.data ? <Spinner /> : list.error ? <ErrorState message={friendlyError(list.error)} onRetry={list.reload} /> : !list.data?.length ? <Empty title="Қоңырау кестесі әзірге енгізілмеген" text={manage ? 'Сабақ пен үзіліс уақыттарын қосыңыз.' : 'Мектеп әкімшілігі кестені жариялаған соң мұнда көрсетіледі.'} /> : !visibleGroups.length ? <Empty title="Бұл сынып санатына кесте енгізілмеген" /> : visibleGroups.map((group) => <section className="card pad bell-group" key={group}><h2>{group}</h2><div className="table-wrap"><table className="table"><thead><tr><th>Сабақ</th><th>Сабақ уақыты</th><th>Үзіліс</th>{manage && <th>Әрекет</th>}</tr></thead><tbody>{list.data!.filter((entry)=>entry.grade_group===group).map((entry)=><tr key={entry.id}><td>{entry.lesson_number}-сабақ</td><td><b>{hhmm(entry.lesson_start)}</b>–{hhmm(entry.lesson_end)}</td><td>{hhmm(entry.break_start)}–{hhmm(entry.break_end)}</td>{manage&&<td className="actions"><button className="btn btn-ghost btn-sm" onClick={()=>setDraft({...entry,lesson_start:hhmm(entry.lesson_start),lesson_end:hhmm(entry.lesson_end),break_start:hhmm(entry.break_start),break_end:hhmm(entry.break_end)})}>Өңдеу</button><button className="btn btn-danger btn-sm" onClick={()=>void remove(entry)}>Өшіру</button></td>}</tr>)}</tbody></table></div></section>)}
    {manage && draft && <div className="assess-overlay" onMouseDown={(e)=>{if(e.target===e.currentTarget)setDraft(null)}}><form className="card pad bell-form stack" onSubmit={(e)=>void save(e)}><div className="section-row"><h2>{draft.id?'Сабақ уақытын өңдеу':'Сабақ уақытын қосу'}</h2><button type="button" className="icon-btn" onClick={()=>setDraft(null)}>×</button></div><label className="field"><span className="field-label">Сынып тобы</span><input className="input" maxLength={40} required value={draft.grade_group} onChange={(e)=>setDraft({...draft,grade_group:e.target.value})} placeholder="1–4 сыныптар" /></label><label className="field"><span className="field-label">Сабақ нөмірі</span><input className="input" type="number" min="1" max="15" required value={draft.lesson_number} onChange={(e)=>setDraft({...draft,lesson_number:Number(e.target.value)})} /></label><div className="grid grid-2"><label className="field"><span className="field-label">Сабақ басталады</span><input className="input" type="time" required value={draft.lesson_start} onChange={(e)=>setDraft({...draft,lesson_start:e.target.value})}/></label><label className="field"><span className="field-label">Сабақ аяқталады</span><input className="input" type="time" required value={draft.lesson_end} onChange={(e)=>setDraft({...draft,lesson_end:e.target.value})}/></label><label className="field"><span className="field-label">Үзіліс басталады</span><input className="input" type="time" required value={draft.break_start} onChange={(e)=>setDraft({...draft,break_start:e.target.value})}/></label><label className="field"><span className="field-label">Үзіліс аяқталады</span><input className="input" type="time" required value={draft.break_end} onChange={(e)=>setDraft({...draft,break_end:e.target.value})}/></label></div><button className="btn btn-gold" disabled={busy}>{busy?'Сақталуда…':'Сақтау'}</button></form></div>}
  </section>;
}
