import { useState, type FormEvent } from 'react';
import { ContactList } from '../components/Footer';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { useSeo } from '../lib/seo';

export default function Contact() {
  useSeo('Кері байланыс', '165 MEKTEP мектебіне сұрақ немесе ұсыныс жіберіңіз.', '/contact');
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', topic: '', message: '', website: '' });
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (form.website) { toast.show('Хабарлама қабылданды.', 'success'); return; }
    if (!form.phone.trim() && !form.email.trim()) { toast.show('Телефон немесе email енгізіңіз.', 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('contact_messages').insert({ name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim(), topic: form.topic.trim(), message: form.message.trim() });
    setBusy(false);
    if (error) { toast.show('Хабарламаны жіберу мүмкін болмады. Кейінірек қайталап көріңіз.', 'error'); return; }
    setForm({ name: '', phone: '', email: '', topic: '', message: '', website: '' });
    toast.show('Хабарламаңыз мектепке жіберілді. Рақмет!', 'success');
  };

  return <section className="container page"><header className="page-head"><span className="eyebrow">165 MEKTEP</span><h1>Кері байланыс</h1><p className="muted">Сұрақ немесе ұсынысыңызды қалдырыңыз. Мектеп қызметкерлері хабарламаңызды қарап, көрсеткен байланыс жолыңыз арқылы жауап береді.</p></header>
    <div className="grid grid-2 contact-page-grid"><form className="card pad form" onSubmit={submit}>
      <label className="field"><span className="field-label">Аты-жөніңіз</span><input className="input" autoComplete="name" maxLength={100} required value={form.name} onChange={(e) => update('name',e.target.value)} /></label>
      <div className="grid grid-2 tight"><label className="field"><span className="field-label">Телефон</span><input className="input" type="tel" autoComplete="tel" maxLength={32} value={form.phone} onChange={(e) => update('phone',e.target.value)} /></label><label className="field"><span className="field-label">Email</span><input className="input" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={(e) => update('email',e.target.value)} /></label></div>
      <label className="field"><span className="field-label">Тақырып</span><input className="input" maxLength={120} required value={form.topic} onChange={(e) => update('topic',e.target.value)} /></label>
      <label className="field"><span className="field-label">Сұрақ немесе ұсыныс</span><textarea className="input" rows={6} minLength={10} maxLength={3000} required value={form.message} onChange={(e) => update('message',e.target.value)} /></label>
      <label className="contact-honeypot" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => update('website',e.target.value)} /></label>
      <button className="btn btn-gold" disabled={busy}>{busy ? 'Жіберілуде…' : 'Хабарлама жіберу'}</button>
      <small className="muted">Жіберілген хабарлама мектеп әкімшілігіне ғана көрінеді.</small>
    </form><aside className="card pad"><h2>Байланыс ақпараты</h2><ContactList /></aside></div>
  </section>;
}
