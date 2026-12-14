import { useSettings } from '../context/SettingsContext';
import { Icon } from './Icons';
import { useT } from '../i18n';

const PLATFORMS = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'telegram', label: 'Telegram' },
] as const;

const DEFAULT_SOCIAL_URLS: Partial<Record<(typeof PLATFORMS)[number]['id'], string>> = {
  facebook: 'https://www.facebook.com/p/%D0%A1%D3%99%D0%BA%D0%B5%D0%BD-%D0%A1%D0%B5%D0%B9%D1%84%D1%83%D0%BB%D0%BB%D0%B8%D0%BD-%D0%90%D1%82%D1%8B%D0%BD%D0%B4%D0%B0%D2%93%D1%8B-%D0%9C%D0%B5%D0%BA%D1%82%D0%B5%D0%BF-100023985426704',
};

export function SocialLinks({ big = false }: { big?: boolean }) {
  const { social } = useSettings();
  const t = useT();
  return (
    <ul className={`socials ${big ? 'big' : ''}`}>
      {PLATFORMS.map((p) => {
        const row = social.find((s) => s.platform === p.id);
        const url = row && !row.is_active ? '' : row?.url.trim() || DEFAULT_SOCIAL_URLS[p.id] || '';
        return (
          <li key={p.id}>
            {url ? (
              <a href={url} target="_blank" rel="noopener noreferrer" className="social" aria-label={p.label}>
                <Icon name={p.id} size={big ? 26 : 22} />
                {big && <span>{p.label}</span>}
              </a>
            ) : (
              <span className="social disabled" aria-label={`${p.label} — ${t('footer.soon')}`} title={t('footer.soon')}>
                <Icon name={p.id} size={big ? 26 : 22} />
                {big && <span>{p.label}</span>}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
