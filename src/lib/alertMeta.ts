import type { AlertAudience, AlertCategory, AlertPriority, AlertStatus } from '../types';
import type { Lang } from './useLang';

interface Meta<T> { value: T; kk: string; ru: string; en: string; emoji?: string }

export const ALERT_CATEGORIES: Meta<AlertCategory>[] = [
  { value: 'emergency', kk: 'Төтенше жағдай', ru: 'Чрезвычайная ситуация', en: 'Emergency', emoji: '🚨' },
  { value: 'warning', kk: 'Маңызды ескерту', ru: 'Важное предупреждение', en: 'Warning', emoji: '⚠️' },
  { value: 'announcement', kk: 'Хабарландыру', ru: 'Объявление', en: 'Announcement', emoji: '📢' },
  { value: 'weather', kk: 'Ауа райы ескертуі', ru: 'Предупреждение о погоде', en: 'Weather alert', emoji: '🌧️' },
  { value: 'closure', kk: 'Мектеп жұмысы тоқтады', ru: 'Занятия отменены', en: 'School closure', emoji: '🏫' },
  { value: 'schedule', kk: 'Кесте өзгерісі', ru: 'Изменение расписания', en: 'Schedule change', emoji: '📅' },
  { value: 'general', kk: 'Жалпы ақпарат', ru: 'Общая информация', en: 'General', emoji: '🔔' },
];

export const ALERT_PRIORITIES: Meta<AlertPriority>[] = [
  { value: 'low', kk: 'Қалыпты', ru: 'Обычный', en: 'Low' },
  { value: 'medium', kk: 'Маңызды', ru: 'Важный', en: 'Medium' },
  { value: 'critical', kk: 'Шұғыл', ru: 'Критический', en: 'Critical' },
];

export const ALERT_AUDIENCES: Meta<AlertAudience>[] = [
  { value: 'all', kk: 'Барлық пайдаланушылар', ru: 'Все пользователи', en: 'All users' },
  { value: 'teachers', kk: 'Тек мұғалімдер', ru: 'Только учителя', en: 'Teachers only' },
  { value: 'students', kk: 'Тек оқушылар', ru: 'Только ученики', en: 'Students only' },
  { value: 'parents', kk: 'Тек ата-аналар', ru: 'Только родители', en: 'Parents only' },
  { value: 'class', kk: 'Белгілі бір сынып', ru: 'Определённый класс', en: 'Specific class' },
  { value: 'users', kk: 'Таңдалған пайдаланушылар', ru: 'Выбранные пользователи', en: 'Selected users' },
];

export const ALERT_STATUS: Record<AlertStatus, { kk: string; ru: string; en: string }> = {
  draft: { kk: 'Жоба', ru: 'Черновик', en: 'Draft' },
  scheduled: { kk: 'Жоспарланды', ru: 'Запланировано', en: 'Scheduled' },
  published: { kk: 'Жарияланды', ru: 'Опубликовано', en: 'Published' },
  closed: { kk: 'Жабылды', ru: 'Закрыто', en: 'Closed' },
};

export const PRIORITY_RANK: Record<AlertPriority, number> = { critical: 0, medium: 1, low: 2 };

export function pick<T extends { kk: string; ru: string; en: string }>(lang: Lang, m: T) {
  return lang === 'ru' ? m.ru : lang === 'en' ? m.en : m.kk;
}

export const categoryOf = (v: AlertCategory) => ALERT_CATEGORIES.find((c) => c.value === v) ?? ALERT_CATEGORIES[6];
export const priorityOf = (v: AlertPriority) => ALERT_PRIORITIES.find((c) => c.value === v) ?? ALERT_PRIORITIES[0];
export const audienceOf = (v: AlertAudience) => ALERT_AUDIENCES.find((c) => c.value === v) ?? ALERT_AUDIENCES[0];
