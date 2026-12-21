import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogoMark } from '../../components/Logo';
import { PhoneInput } from '../../components/PhoneInput';
import { Field, PasswordInput } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { formatPhone, isValidPhone } from '../../lib/phone';
import { friendlyError } from '../../lib/errors';
import { useSeo } from '../../lib/seo';

type RegistrationStatus = 'pending' | 'waiting_contact' | 'verified' | 'claimed' | 'expired';

export default function DirectorLogin() {
  useSeo('Директор кіруі', '165 MEKTEP директор панеліне кіру.', '/direktor-admin/login');
  const {
    signInDirector,
    startDirectorTelegramRegistration,
    checkDirectorTelegramRegistration,
    completeDirectorTelegramRegistration,
    signOut,
    profile,
    loading,
  } = useAuth();
  const { settings } = useSettings();
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [ticket, setTicket] = useState('');
  const [telegramUrl, setTelegramUrl] = useState('');
  const [registrationStatus, setRegistrationStatus] = useState<RegistrationStatus>('pending');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [step, setStep] = useState<'details' | 'telegram'>('details');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const checking = useRef(false);
  const completing = useRef(false);

  useEffect(() => {
    if (loading || !profile || mode !== 'login') return;
    if (profile.role === 'director') nav('/direktor-admin', { replace: true });
    else if (profile.role === 'admin') nav('/admin', { replace: true });
  }, [loading, profile, mode, nav]);

  useEffect(() => {
    if (mode !== 'register' || step !== 'telegram' || !ticket || registrationStatus === 'expired' || registrationStatus === 'claimed') return;
    let active = true;
    const poll = async () => {
      if (checking.current) return;
      checking.current = true;
      try {
        const status = await checkDirectorTelegramRegistration(ticket);
        if (!active) return;
        setRegistrationStatus(status);
        setError(null);
        if (status === 'verified') {
          setNotice('Телефон расталды. Аккаунтыңыз автоматты түрде тіркеліп жатыр…');
          if (!completing.current) {
            completing.current = true;
            try {
              const p = await completeDirectorTelegramRegistration({
                role: 'director', firstName, lastName, phoneDigits: phone, password, ticket,
              });
              if (p.role !== 'director') throw new Error('DIRECTOR_REGISTRATION_NOT_COMPLETED');
              nav('/direktor-admin', { replace: true });
            } catch (err) {
              if (active) {
                setError(friendlyError(err));
                setNotice(null);
              }
              completing.current = false;
            }
          }
        }
        else if (status === 'waiting_contact') setNotice('Боттағы «Телефон нөмірімді растау» батырмасын басыңыз.');
        else if (status === 'pending') setNotice('Telegram ботты ашып, нөміріңізді растаңыз.');
        else if (status === 'expired') setError('Растау сілтемесінің мерзімі аяқталды. Қайта тіркелу сілтемесін алыңыз.');
        else if (status === 'claimed') {
          setError('Бұл тіркелу аяқталған. Кіру бетіне өтіп, аккаунтыңызбен кіріңіз.');
        }
      } catch (err) {
        if (active) setError(friendlyError(err));
      } finally {
        checking.current = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [mode, step, ticket, registrationStatus, checkDirectorTelegramRegistration,
    completeDirectorTelegramRegistration, firstName, lastName, phone, password, nav]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!isValidPhone(phone)) {
      setError('Телефон нөмірін дұрыс енгізіңіз.');
      return;
    }
    if (mode === 'login') {
      if (!password) {
        setError('Құпия сөзді енгізіңіз.');
        return;
      }
      setBusy(true);
      try {
        const p = await signInDirector(phone, password);
        if (p.role === 'director') nav('/direktor-admin', { replace: true });
        else if (p.role === 'admin') nav('/admin', { replace: true });
        else {
          await signOut();
          setError('Бұл бетке тек директор мен әкімші аккаунты кіре алады.');
        }
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (step === 'details') {
      if (!firstName.trim() || !lastName.trim()) {
        setError('Аты мен тегіңізді енгізіңіз.');
        return;
      }
      if (password.length < 8) {
        setError('Құпия сөз кемінде 8 таңбадан тұруы керек.');
        return;
      }
      setBusy(true);
      try {
        const result = await startDirectorTelegramRegistration({ firstName, lastName, phoneDigits: phone });
        setTicket(result.ticket);
        setTelegramUrl(result.telegramUrl);
        setRegistrationStatus('pending');
        setStep('telegram');
        setNotice('Telegram ботты ашып, телефон нөміріңізді контакті ретінде жіберіңіз.');
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (registrationStatus !== 'verified') {
      setError('Алдымен Telegram ботта телефон нөмірін растаңыз.');
      return;
    }
    setBusy(true);
    try {
      const p = await completeDirectorTelegramRegistration({
        role: 'director', firstName, lastName, phoneDigits: phone, password, ticket,
      });
      if (p.role !== 'director') throw new Error('DIRECTOR_REGISTRATION_NOT_COMPLETED');
      nav('/direktor-admin', { replace: true });
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setStep('details');
    setError(null);
    setNotice(null);
    setTicket('');
    setTelegramUrl('');
    setRegistrationStatus('pending');
    completing.current = false;
  };

  return (
    <section className="admin-auth">
      <div className="admin-auth-card glass">
        <div className="admin-auth-brand">
          <LogoMark size={64} src={settings.logo_url?.trim() || null} />
          <span className="logo-text big">{settings.school_name?.trim() || '165 MEKTEP'}</span>
        </div>
        <span className="admin-auth-kicker">DIRECTOR ACCESS</span>
        <h1>{mode === 'register' ? 'Директор ретінде тіркелу' : 'Директордың жеке кабинеті'}</h1>
        <p className="muted small">
          {mode === 'register'
            ? step === 'telegram'
              ? `${formatPhone(phone)} нөмірін Telegram ботта растаңыз.`
              : 'Тек алдын ала рұқсат берілген директор телефон нөмірі тіркеле алады.'
            : 'Аккаунтыңыз бар болса, телефон нөмірі мен құпиясөз арқылы кіріңіз. Бірінші рет болсаңыз, төмендегі «Тіркелу» сілтемесін таңдаңыз.'}
        </p>
        <form className="form" onSubmit={submit} noValidate>
          {mode === 'register' && step === 'details' && <>
            <Field label="Тегі"><input className="input" value={lastName} maxLength={60} autoComplete="family-name"
              onChange={(e) => setLastName(e.target.value)} required /></Field>
            <Field label="Аты"><input className="input" value={firstName} maxLength={60} autoComplete="given-name"
              onChange={(e) => setFirstName(e.target.value)} required /></Field>
          </>}
          {(mode === 'login' || step === 'details') && (
            <PhoneInput id="director-phone" label="Телефон нөмірі" value={phone} onChange={setPhone} />
          )}
          {mode === 'register' && step === 'details' && (
            <PasswordInput id="director-pass-new" label="Құпия сөз ойлап табыңыз" showLabel="Құпия сөзді көрсету"
              value={password} onChange={setPassword} autoComplete="new-password" />
          )}
          {mode === 'login' && (
            <PasswordInput id="director-pass" label="Құпия сөз" showLabel="Құпия сөзді көрсету"
              value={password} onChange={setPassword} autoComplete="current-password" />
          )}
          {mode === 'register' && step === 'telegram' && (
            <div className="form">
              <a className="btn btn-gold btn-block" href={telegramUrl} target="_blank" rel="noreferrer">
                Telegram ботты ашу
              </a>
              <p className="muted small" aria-live="polite">
                {registrationStatus === 'waiting_contact'
                  ? 'Ботта телефон жіберу батырмасын басыңыз. Бет растауды автоматты тексереді.'
                  : registrationStatus === 'verified'
                    ? 'Телефон расталды. Аккаунт автоматты түрде тіркеледі.'
                    : 'Ботта Start батырмасын басып, өз телефоныңызды контакт ретінде жіберіңіз.'}
              </p>
              {registrationStatus === 'expired' && (
                <button type="button" className="link-gold" onClick={() => switchMode('register')}>
                  Жаңа растау сілтемесін алу
                </button>
              )}
            </div>
          )}
          {notice && <div className="alert alert-success" role="status">{notice}</div>}
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {(mode === 'login' || step === 'details') && (
            <button className="btn btn-gold btn-block" disabled={busy}>
              {busy ? 'Тексерілуде...' : mode === 'login' ? 'Кіру'
                : 'Telegram арқылы растау'}
            </button>
          )}
        </form>
        {mode === 'register' && step === 'telegram' && registrationStatus !== 'verified' && (
          <div className="admin-auth-footer">
            <button type="button" className="link-gold" disabled={busy} onClick={async () => {
              if (!ticket || checking.current) return;
              setError(null);
              setBusy(true);
              try {
                setRegistrationStatus(await checkDirectorTelegramRegistration(ticket));
              } catch (err) { setError(friendlyError(err)); }
              finally { setBusy(false); }
            }}>Қазір тексеру</button>
          </div>
        )}
        <div className="admin-auth-footer">
          {mode === 'login'
            ? <button type="button" className="link-gold" onClick={() => switchMode('register')}>Алғаш рет кіріп тұрсыз ба? Тіркелу</button>
            : <button type="button" className="link-gold" onClick={() => switchMode('login')}>Аккаунтыңыз бар ма? Кіру</button>}
        </div>
        <div className="admin-auth-footer">
          <Link to="/" className="link-gold">← Сайтқа оралу</Link>
        </div>
      </div>
    </section>
  );
}
