// خادم مزامنة أبو قمري — Vercel Function + Supabase (بدون مكتبات)
// يكتشف الرابط والمفتاح بقيمتهما (وليس باسم المتغير فقط) فيعمل مع أي بادئة يضيفها Vercel
const ENV = process.env;
const names = Object.keys(ENV);

const jwtRole = (t) => {
  try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString('utf8')).role || ''; } catch (e) { return ''; }
};
const isUrl = (v) => /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(String(v || '').trim());
const isSecret = (v) => { v = String(v || '').trim(); return /^sb_secret_/.test(v) || (v.startsWith('eyJ') && jwtRole(v) === 'service_role'); };

function detect() {
  let url = '', key = '', urlName = '', keyName = '';
  for (const n of names) { const v = (ENV[n] || '').trim(); if (!url && isUrl(v)) { url = v; urlName = n; } }
  for (const n of names) { const v = (ENV[n] || '').trim(); if (!key && isSecret(v)) { key = v; keyName = n; } }
  return { url: url.replace(/\/+$/, ''), key, urlName, keyName };
}
const MAX = 3.5 * 1024 * 1024;

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const { url: SB_URL, key: SB_KEY, urlName, keyName } = detect();
  const H = { apikey: SB_KEY, 'Content-Type': 'application/json' };
  if (SB_KEY.startsWith('eyJ')) H.Authorization = 'Bearer ' + SB_KEY;
  const T = SB_URL + '/rest/v1/abq_backups';

  // فحص سريع: افتح  /api/sync  في المتصفح لترى حالة الربط (لا يُظهر أي قيمة سرّية)
  if (req.method === 'GET') {
    const out = {
      url_found: !!SB_URL, url_var: urlName || null,
      key_found: !!SB_KEY, key_var: keyName || null,
      supabase_vars: names.filter(n => /SUPABASE|POSTGRES|STORAGE/i.test(n)),
      table_ok: null, note: ''
    };
    if (!SB_URL) out.note = 'لا يوجد متغير قيمته رابط مشروع Supabase (https://xxxx.supabase.co)';
    else if (!SB_KEY) out.note = 'لا يوجد مفتاح service_role أو sb_secret_ — الموجود غالباً anon/publishable وهو لا يصلح هنا';
    else {
      try {
        const r = await fetch(T + '?select=email&limit=1', { headers: H });
        out.table_ok = r.ok;
        if (!r.ok) { const j = await r.json().catch(() => ({})); out.note = (j.message || 'db') + ' — إن كان الجدول غير موجود شغّل supabase.sql'; }
        else out.note = 'كل شيء سليم';
      } catch (e) { out.note = 'تعذر الوصول إلى Supabase: ' + e.message; }
    }
    return res.status(200).json(out);
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'طلب غير مسموح' });
  if (!SB_URL || !SB_KEY) {
    const found = names.filter(n => /SUPABASE/i.test(n)).join(', ') || 'لا يوجد';
    const miss = (!SB_URL ? 'رابط المشروع ' : '') + (!SB_KEY ? 'مفتاح service_role/secret ' : '');
    return res.status(500).json({ error: 'قاعدة البيانات غير مربوطة: ينقص ' + miss.trim() + ' — المتغيرات الموجودة: ' + found + ' — افتح /api/sync في المتصفح للتشخيص' });
  }

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  b = b || {};
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'بريد غير صالح' });
  const q = '?email=eq.' + encodeURIComponent(email);

  try {
    if (b.action === 'check' || b.action === 'login') {
      const r = await fetch(T + q + '&select=updated_at', { headers: H });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || 'db');
      return res.json({ hasData: j.length > 0 });
    }
    if (b.action === 'pull') {
      const r = await fetch(T + q + '&select=data,updated_at', { headers: H });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || 'db');
      return res.json({ data: j[0] ? j[0].data : null, ts: j[0] ? Date.parse(j[0].updated_at) : null });
    }
    if (b.action === 'push') {
      const data = typeof b.data === 'string' ? b.data : '';
      if (!data) return res.status(400).json({ error: 'لا توجد بيانات' });
      if (data.length > MAX) return res.status(413).json({ error: 'حجم البيانات كبير جداً' });
      const now = new Date().toISOString();
      const r = await fetch(T + '?on_conflict=email', {
        method: 'POST',
        headers: { ...H, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ email, data, updated_at: now })
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || 'db'); }
      return res.json({ ok: true, ts: Date.parse(now) });
    }
    return res.status(400).json({ error: 'إجراء غير معروف' });
  } catch (e) {
    const m = String(e.message || '');
    const hint = /abq_backups|relation|schema cache/i.test(m) ? ' (الجدول غير موجود: شغّل ملف supabase.sql في Supabase → SQL Editor)' : /api key|jwt|invalid/i.test(m) ? ' (المفتاح غير صحيح: استخدم service_role أو secret وليس anon/publishable)' : '';
    return res.status(500).json({ error: 'تعذر الحفظ في قاعدة البيانات: ' + m + hint });
  }
};
