import type { Lang } from '../lib/useLang';

const LABELS: Record<Lang, string> = { kk: 'ҚАЗ', ru: 'РУС', en: 'ENG' };

export function LangSwitch({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div className="lang-switch" role="group" aria-label="Тіл / Язык / Language">
      {(['kk', 'ru', 'en'] as Lang[]).map((l) => (
        <button
          key={l}
          type="button"
          className={lang === l ? 'active' : ''}
          aria-pressed={lang === l}
          onClick={() => setLang(l)}
        >
          {LABELS[l]}
        </button>
      ))}
    </div>
  );
}
