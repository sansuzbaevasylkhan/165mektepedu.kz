import { useCallback, useState } from 'react';

export type Lang = 'kk' | 'ru' | 'en';

const KEY = '165.mektap.lang';

export function useLang() {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const v = localStorage.getItem(KEY);
      return v === 'ru' || v === 'en' ? v : 'kk';
    } catch {
      return 'kk';
    }
  });

  const setLang = useCallback((l: Lang) => {
    try { localStorage.setItem(KEY, l); } catch { /* private mode */ }
    setLangState(l);
  }, []);

  const L = useCallback(
    (kk: string, ru: string, en: string) => (lang === 'ru' ? ru : lang === 'en' ? en : kk),
    [lang],
  );

  return { lang, setLang, L };
}

export type Translate = ReturnType<typeof useLang>['L'];
