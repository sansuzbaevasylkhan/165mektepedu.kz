import { useState } from 'react';
import { Empty, ErrorState, Spinner, useAsync } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { useRealtime } from '../../lib/useRealtime';
import { supabase } from '../../lib/supabase';
import { friendlyError } from '../../lib/errors';
import { fmtDateTime } from '../../lib/util';

interface Message { id: string; name: string; phone: string; email: string; topic: string; message: string; status: 'new'|'answered'|'archived'; created_at: string }
const STATUS: Record<Message['status'], string> = { new: 'Жаңа', answered: 'Жауап берілді', archived: 'Мұрағат' };

export default function ContactInbox() {
  const toast = useToast();
  const list = useAsync(async () => {
    const { data, error } = await supabase.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    return (data ?? []) as Message[];
  }, []);
  useRealtime(['contact_messages'], list.reload);
  const [busyId, setBusyId] = useState('');
  const updateStatus = async (id: string, status: Message['status']) => {
    setBusyId(id);
    const { error } = await supabase.from('contact_messages').update({ status }).eq('id', id);
    setBusyId('');
    if (error) toast.show(friendlyError(error), 'error'); else { toast.show('Мәртебе сақталды', 'success'); list.reload(); }
  };

  return <div className="stack-lg"><header><h1>Кері байланыс өтінімдері</h1><p className="muted">Сайттан келген сұрақтар мен ұсыныстар. Бұл тізімді тек әкімші рөлі көреді.</p></header>
    {list.loading && !list.data ? <Spinner /> : list.error ? <ErrorState message={friendlyError(list.error)} onRetry={list.reload} /> : !list.data?.length ? <Empty title="Әзірге хабарлама жоқ" /> : <div className="grid">{list.data.map((item) => <article className="card pad stack" key={item.id}><div className="section-row"><div><span className={`badge ${item.status === 'new' ? 'badge-open' : 'badge-done'}`}>{STATUS[item.status]}</span><h3 style={{marginTop:10}}>{item.topic}</h3><small className="muted">{fmtDateTime(item.created_at)}</small></div><select className="input" aria-label="Өтінім мәртебесі" value={item.status} disabled={busyId === item.id} onChange={(e) => void updateStatus(item.id,e.target.value as Message['status'])}><option value="new">Жаңа</option><option value="answered">Жауап берілді</option><option value="archived">Мұрағат</option></select></div><p style={{whiteSpace:'pre-wrap'}}>{item.message}</p><div className="row muted small"><b>{item.name}</b>{item.phone && <a href={`tel:${item.phone}`}>{item.phone}</a>}{item.email && <a href={`mailto:${item.email}`}>{item.email}</a>}</div></article>)}</div>}
  </div>;
}
