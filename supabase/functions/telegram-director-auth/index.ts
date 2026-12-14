import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-telegram-bot-api-secret-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type TelegramUpdate = {
  message?: {
    text?: string;
    from?: { id: number; is_bot?: boolean };
    chat?: { id: number };
    contact?: { phone_number?: string; user_id?: number };
  };
};

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });

function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) digits = digits.slice(1);
  return digits.length === 10 ? `+7${digits}` : null;
}

function tokenHash(value: string): Promise<string> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)).then((digest) =>
    [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join(''));
}

function newTicket(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function serviceClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SERVER_NOT_CONFIGURED');
  return createClient(url, key, { auth: { persistSession: false } });
}

async function telegram(method: string, payload: Record<string, unknown>) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('TELEGRAM_BOT_NOT_CONFIGURED');
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new Error(`TELEGRAM_API_${response.status}`);
  return result.result;
}

async function ensureWebhook() {
  const username = Deno.env.get('TELEGRAM_BOT_USERNAME')?.replace(/^@/, '');
  const secret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET');
  const url = Deno.env.get('SUPABASE_URL');
  if (!username || !secret || !url) throw new Error('TELEGRAM_BOT_NOT_CONFIGURED');
  const bot = await telegram('getMe', {});
  if (String(bot.username || '').toLowerCase() !== username.toLowerCase()) {
    throw new Error('TELEGRAM_BOT_USERNAME_MISMATCH');
  }
  await telegram('setWebhook', {
    url: `${url}/functions/v1/telegram-director-auth`,
    secret_token: secret,
    allowed_updates: ['message'],
  });
  return username;
}

async function sendMessage(chatId: number, text: string, keyboard?: Record<string, unknown>) {
  await telegram('sendMessage', {
    chat_id: chatId,
    text,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
}

async function handleStart(admin: ReturnType<typeof serviceClient>, body: Record<string, unknown>) {
  const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
  const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';
  const phone = normalizePhone(body.phone);
  if (!phone || !/^\p{L}[\p{L}\s'’-]{0,59}$/u.test(firstName) || !/^\p{L}[\p{L}\s'’-]{0,59}$/u.test(lastName)) {
    return json({ error: 'INVALID_REGISTRATION_DATA' }, 400);
  }

  const { data: approved, error: allowlistError } = await admin
    .from('director_signup_allowlist').select('phone,claimed_user_id').eq('phone', phone).maybeSingle();
  if (allowlistError) throw new Error('ALLOWLIST_LOOKUP_FAILED');
  if (!approved) return json({ error: 'DIRECTOR_NOT_APPROVED' }, 403);
  if (approved.claimed_user_id) return json({ error: 'DIRECTOR_PHONE_ALREADY_REGISTERED' }, 409);

  const { data: previous, error: previousError } = await admin
    .from('director_telegram_registrations')
    .select('id,created_at,status')
    .eq('phone', phone)
    .in('status', ['pending', 'waiting_contact', 'verified'])
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (previousError) throw new Error('REGISTRATION_LOOKUP_FAILED');
  if (previous && Date.now() - new Date(previous.created_at).getTime() < 60_000) {
    return json({ error: 'TELEGRAM_RETRY_LATER' }, 429);
  }
  if (previous) {
    await admin.from('director_telegram_registrations')
      .update({ status: 'expired' }).eq('phone', phone).in('status', ['pending', 'waiting_contact', 'verified']);
  }

  const username = await ensureWebhook();
  const ticket = newTicket();
  const { error: insertError } = await admin.from('director_telegram_registrations').insert({
    phone,
    first_name: firstName,
    last_name: lastName,
    ticket_hash: await tokenHash(ticket),
  });
  if (insertError) {
    if (insertError.code === '23505') return json({ error: 'TELEGRAM_RETRY_LATER' }, 429);
    throw new Error('REGISTRATION_CREATE_FAILED');
  }

  return json({
    ticket,
    telegramUrl: `https://t.me/${username}?start=${ticket}`,
    expiresInSeconds: 900,
  });
}

async function handleCheck(admin: ReturnType<typeof serviceClient>, body: Record<string, unknown>) {
  const ticket = typeof body.ticket === 'string' ? body.ticket : '';
  if (!/^[a-f0-9]{64}$/.test(ticket)) return json({ error: 'INVALID_TELEGRAM_TICKET' }, 400);
  const { data, error } = await admin.from('director_telegram_registrations')
    .select('status,expires_at').eq('ticket_hash', await tokenHash(ticket)).maybeSingle();
  if (error) throw new Error('REGISTRATION_LOOKUP_FAILED');
  if (!data) return json({ error: 'INVALID_TELEGRAM_TICKET' }, 404);
  if (data.status !== 'claimed' && new Date(data.expires_at).getTime() <= Date.now() && data.status !== 'expired') {
    await admin.from('director_telegram_registrations').update({ status: 'expired' })
      .eq('ticket_hash', await tokenHash(ticket)).in('status', ['pending', 'waiting_contact', 'verified']);
    return json({ status: 'expired' });
  }
  return json({ status: data.status });
}

async function handleTelegramUpdate(admin: ReturnType<typeof serviceClient>, update: TelegramUpdate) {
  const message = update.message;
  const sender = message?.from;
  const chatId = message?.chat?.id;
  if (!message || !sender || sender.is_bot || !chatId) return;

  const start = message.text?.match(/^\/start(?:@\w+)?(?:\s+([a-f0-9]{64}))?$/i);
  if (start) {
    const ticket = start[1]?.toLowerCase();
    if (!ticket) {
      await sendMessage(chatId, '165 MEKTEP директор тіркелуінен ашылған сілтемені пайдаланыңыз.');
      return;
    }
    const { data: registration } = await admin.from('director_telegram_registrations')
      .select('id,status,expires_at,telegram_user_id')
      .eq('ticket_hash', await tokenHash(ticket)).maybeSingle();
    if (!registration || registration.status === 'expired' || registration.status === 'claimed' ||
        new Date(registration.expires_at).getTime() <= Date.now()) {
      await sendMessage(chatId, 'Бұл растау сілтемесінің мерзімі өткен. Сайттан жаңа сілтеме алыңыз.');
      return;
    }
    if (registration.telegram_user_id && registration.telegram_user_id !== sender.id) {
      await sendMessage(chatId, 'Бұл сілтеме басқа Telegram аккаунтына байланыстырылған.');
      return;
    }
    await admin.from('director_telegram_registrations').update({
      status: registration.status === 'verified' ? 'verified' : 'waiting_contact',
      telegram_user_id: sender.id,
      telegram_chat_id: chatId,
    }).eq('id', registration.id);
    await sendMessage(chatId, 'Телефон иесін тексеру үшін төмендегі батырманы басып, өз нөміріңізді контакті ретінде жіберіңіз.', {
      keyboard: [[{ text: '📲 Телефон нөмірімді растау', request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    });
    return;
  }

  if (!message.contact) return;
  if (message.contact.user_id !== sender.id) {
    await sendMessage(chatId, 'Қауіпсіздік үшін тек өз Telegram аккаунтыңыздың телефон контактісін жіберіңіз.', {
      remove_keyboard: true,
    });
    return;
  }

  const { data: registration } = await admin.from('director_telegram_registrations')
    .select('id,phone,status,expires_at')
    .eq('telegram_user_id', sender.id).eq('telegram_chat_id', chatId)
    .eq('status', 'waiting_contact').order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!registration || new Date(registration.expires_at).getTime() <= Date.now()) {
    await sendMessage(chatId, 'Белсенді растау сұрауы табылмады. Сайттан жаңа сілтеме алыңыз.', { remove_keyboard: true });
    return;
  }

  if (normalizePhone(message.contact.phone_number) !== registration.phone) {
    await sendMessage(chatId, 'Жіберілген телефон рұқсат етілген нөмірмен сәйкес емес. Директор телефонының контактісін жіберіңіз.');
    return;
  }

  const { error } = await admin.from('director_telegram_registrations').update({
    status: 'verified',
    verified_at: new Date().toISOString(),
  }).eq('id', registration.id).eq('status', 'waiting_contact');
  if (error) throw new Error('REGISTRATION_VERIFY_FAILED');
  await sendMessage(chatId, 'Телефон нөмірі расталды. Сайтқа оралып, тіркелуді аяқтаңыз.', { remove_keyboard: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);

  const webhookSecret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET');
  const suppliedSecret = req.headers.get('x-telegram-bot-api-secret-token');
  if (suppliedSecret !== null) {
    if (!webhookSecret || suppliedSecret !== webhookSecret) return json({ error: 'FORBIDDEN' }, 403);
    try {
      await handleTelegramUpdate(serviceClient(), await req.json() as TelegramUpdate);
      return json({ ok: true });
    } catch {
      return json({ error: 'TELEGRAM_UPDATE_FAILED' }, 500);
    }
  }

  try {
    const admin = serviceClient();
    const body = await req.json() as Record<string, unknown>;
    if (body.action === 'start') return await handleStart(admin, body);
    if (body.action === 'check') return await handleCheck(admin, body);
    return json({ error: 'INVALID_ACTION' }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'TELEGRAM_BOT_NOT_CONFIGURED') return json({ error: message }, 503);
    if (message === 'TELEGRAM_BOT_USERNAME_MISMATCH') return json({ error: message }, 503);
    return json({ error: 'TELEGRAM_SERVICE_UNAVAILABLE' }, 500);
  }
});
