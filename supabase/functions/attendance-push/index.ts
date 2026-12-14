import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });

  try {
    const authorization = req.headers.get('Authorization') || '';
    const token = authorization.replace(/^Bearer\s+/i, '');
    if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: cors });

    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: { user }, error: userError } = await userClient.auth.getUser(token);
    if (userError || !user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: cors });

    const body = await req.json();
    const { subject_id, class_name, date, entries } = body;
    if (typeof subject_id !== 'string' || typeof class_name !== 'string' || !Array.isArray(entries)) {
      return Response.json({ error: 'Invalid request' }, { status: 400, headers: cors });
    }
    const { data: allowed } = await userClient.rpc('teacher_can_teach', {
      p_subject: subject_id, p_class: class_name,
    });
    if (!allowed) return Response.json({ error: 'Forbidden' }, { status: 403, headers: cors });

    const flagged = entries.filter((item: { status?: string }) => ['late', 'absent'].includes(item.status || ''));
    const studentIds = [...new Set(flagged.map((item: { student_id?: string }) => item.student_id).filter(Boolean))] as string[];
    if (studentIds.length === 0) return Response.json({ sent: 0 }, { headers: cors });

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const [{ data: members }, { data: links }] = await Promise.all([
      admin.from('class_members').select('student_id').eq('class_name', class_name).in('student_id', studentIds),
      admin.from('parent_student_links').select('student_id,parent_id').eq('status', 'approved').in('student_id', studentIds),
    ]);
    const validStudents = new Set((members || []).map((row) => row.student_id));
    const targets = new Set<string>();
    for (const item of flagged) {
      if (!validStudents.has(item.student_id)) continue;
      targets.add(item.student_id);
      for (const link of links || []) if (link.student_id === item.student_id) targets.add(link.parent_id);
    }
    const { data: subscriptions } = await admin.from('push_subscriptions')
      .select('id,user_id,endpoint,p256dh,auth').in('user_id', [...targets]);
    if (!subscriptions?.length) return Response.json({ sent: 0 }, { headers: cors });

    webpush.setVapidDetails(
      Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@165mektep.edu.kz',
      Deno.env.get('VAPID_PUBLIC_KEY')!,
      Deno.env.get('VAPID_PRIVATE_KEY')!,
    );
    const byStudent = new Map<string, string>();
    for (const item of flagged) {
      if (validStudents.has(item.student_id)) byStudent.set(item.student_id, item.status);
    }
    let sent = 0;
    await Promise.all(subscriptions.map(async (sub) => {
      const related = (links || []).filter((link) => link.parent_id === sub.user_id).map((link) => link.student_id);
      const student = byStudent.has(sub.user_id) ? sub.user_id : related.find((id) => byStudent.has(id));
      if (!student) return;
      const status = byStudent.get(student) === 'late' ? 'сабаққа кешікті' : 'сабаққа келмеді';
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({
          title: 'Сабаққа қатысу туралы',
          body: `${class_name} сыныбы · ${status} · ${date}`,
          url: '/cabinet',
        }));
        sent++;
      } catch (error) {
        const code = (error as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', sub.id);
      }
    }));
    return Response.json({ sent }, { headers: cors });
  } catch (error) {
    console.error('attendance-push error', error);
    return Response.json({ error: 'Push delivery failed' }, { status: 500, headers: cors });
  }
});
