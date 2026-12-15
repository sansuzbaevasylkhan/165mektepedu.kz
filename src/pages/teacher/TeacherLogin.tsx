import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogoMark } from '../../components/Logo';
import { PhoneInput } from '../../components/PhoneInput';
import { Field, PasswordInput } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { isValidPhone } from '../../lib/phone';
import { friendlyError } from '../../lib/errors';
import { useSeo } from '../../lib/seo';

export default function TeacherLogin() {
  useSeo('Мұғалім кіруі', '165 MEKTEP мұғалімдер панеліне кіру.', '/mugalimder/login');
  const { signIn, signUp, signOut, profile, loading } = useAuth();
  const { settings } = useSettings();
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');

  useEffect(() => {
    if (loading || !profile) return;
    const home = profile.role === 'teacher' ? '/teacher'
      : profile.role === 'admin' ? '/admin'
        : profile.role === 'director' ? '/direktor-admin' : '/cabinet';
    nav(home, { replace: true });
  }, [loading, profile, nav]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isValidPhone(phone) || !password) {
      setError('Телефон нөмірі мен құпия сөзді толық енгізіңіз.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'register') {
        if (!firstName.trim() || !lastName.trim()) {
          setError('Аты мен тегіңізді енгізіңіз.');
          return;
        }
        if (password.length < 8) {
          setError('Құпия сөз кемінде 8 таңбадан тұруы керек.');
          return;
        }
        const result = await signUp({ role: 'teacher', firstName, lastName, phoneDigits: phone, password });
        if (!result.hasSession) {
          setError('Тіркелу аяқталмады. Телефон нөмірін тексеріп, қайта көріңіз.');
          return;
        }
        // Тіркелуден кейін профиль мен рөлдің AuthContext-ке жүктелгенін күтеміз.
        // Бұл /teacher бағытына өткенде RequireTeacher-дің кіру бетіне қайта бұруын болдырмайды.
        const registeredProfile = await signIn(phone, password);
        if (registeredProfile.role !== 'teacher') {
          await signOut();
          setError('Бұл аккаунтқа мұғалім құқығы берілмеген.');
          return;
        }
        nav('/teacher', { replace: true });
        return;
      }

      const p = await signIn(phone, password);
      if (p.role !== 'teacher') {
        await signOut();
        setError('Бұл аккаунтқа мұғалім құқығы берілмеген.');
        return;
      }
      nav('/teacher', { replace: true });
    } catch (err) {
      const message = friendlyError(err);
      setError(mode === 'login' && message === 'Телефон нөмірі немесе құпиясөз қате.'
        ? `${message} Алғаш рет кірсеңіз, төмендегі «Тіркелу» сілтемесін таңдаңыз.`
        : message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="admin-auth">
      <div className="admin-auth-card glass">
        <div className="admin-auth-brand">
          <LogoMark size={64} src={settings.logo_url?.trim() || null} />
          <span className="logo-text big">{settings.school_name?.trim() || '165 MEKTEP'}</span>
        </div>
        <span className="admin-auth-kicker">TEACHER ACCESS</span>
        <h1>{mode === 'register' ? 'Мұғалім ретінде тіркелу' : 'Мұғалімдерге кіру'}</h1>
        <p className="muted small">{mode === 'login'
          ? 'Аккаунтыңыз бар болса, телефон нөмірі мен құпиясөз арқылы кіріңіз. Бірінші рет болсаңыз, төмендегі «Тіркелу» сілтемесін таңдаңыз.'
          : 'Аты-жөніңізді, телефон нөмірін және құпиясөзді енгізіңіз. Бір телефон нөмірімен бір ғана аккаунт ашылады; тіркелген соң мұғалім кабинеті ашылады.'}</p>
        <form className="form" onSubmit={submit} noValidate>
          {mode === 'register' && <>
            <Field label="Тегі"><input className="input" value={lastName} maxLength={60} autoComplete="family-name"
              onChange={(e) => setLastName(e.target.value)} required /></Field>
            <Field label="Аты"><input className="input" value={firstName} maxLength={60} autoComplete="given-name"
              onChange={(e) => setFirstName(e.target.value)} required /></Field>
          </>}
          <PhoneInput id="teacher-phone" label="Телефон нөмірі" value={phone} onChange={setPhone} />
          <PasswordInput id="teacher-pass" label="Құпия сөз" showLabel="Құпия сөзді көрсету"
            value={password} onChange={setPassword} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <button className="btn btn-gold btn-block" disabled={busy}>{busy ? 'Тексерілуде...' : mode === 'register' ? 'Тіркелу' : 'Кіру'}</button>
        </form>
        <div className="admin-auth-footer">
          {mode === 'login'
            ? <button type="button" className="link-gold" onClick={() => { setError(null); setMode('register'); }}>Алғаш рет кіріп тұрсыз ба? Тіркелу</button>
            : <button type="button" className="link-gold" onClick={() => { setError(null); setMode('login'); }}>Аккаунтыңыз бар ма? Кіру</button>}
        </div>
        <div className="admin-auth-footer">
          <Link to="/" className="link-gold">← Сайтқа оралу</Link>
        </div>
      </div>
    </section>
  );
}
