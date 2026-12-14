# Директорды Telegram арқылы тіркеу

Тіркеу Telegram боттағы request_contact батырмасынан жіберілген телефон нөмірін тексереді. Браузер Telegram-ға пароль жібермейді; пароль тек Supabase Auth арқылы жіберіліп, тіркелген аккаунтқа байланыстырылады.

## Бір реттік баптау

1. Telegram-да @BotFather арқылы бот жасаңыз да, оның username-і мен токенін алыңыз.
2. Supabase Dashboard → Edge Functions → Secrets бөліміне мына құпияларды қосыңыз: TELEGRAM_BOT_TOKEN (BotFather берген токен), TELEGRAM_BOT_USERNAME (@ белгісінсіз), TELEGRAM_WEBHOOK_SECRET (кездейсоқ, кемінде 32 таңбалы [A-Za-z0-9_-] мән).
3. 20261212153000_telegram_director_registration.sql миграциясын Supabase SQL Editor-де орындаңыз.
4. Репозиторий түбірінен мына команданы орындаңыз: supabase functions deploy telegram-director-auth --project-ref jxbpdyrybalgqjyqkreg --no-verify-jwt
5. Алдын ала рұқсат етілген директор нөмірлерін SQL Editor-де +7XXXXXXXXXX түрінде қосыңыз: insert into public.director_signup_allowlist(phone) values ('+7XXXXXXXXXX');
6. Бірінші тіркелу сұрауында функция Telegram webhook-ты өзі орнатады. Бот /start командасымен ашылып, телефон контактісін сұратады.

TELEGRAM_BOT_TOKEN мәнін frontend .env файлына, репозиторийге немесе чатқа қоспаңыз. Supabase Auth-та телефон/SMS провайдерін қосудың қажеті жоқ.
