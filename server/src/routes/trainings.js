// Školení — admin kampaně + veřejný formulář pro účastníky.
//
// Admin (requireAuth + requireRole 'admin'):
//   GET    /api/trainings                       seznam kampaní + počet účastníků
//   POST   /api/trainings                       nová kampaň (slug, title, task1/2 deadline)
//   GET    /api/trainings/:id                   detail + účastníci (metadata, ne odpovědi)
//   PATCH  /api/trainings/:id                   update deadlines / status
//   DELETE /api/trainings/:id                   smazat kampaň
//   GET    /api/trainings/:id/participants/:pid  odpovědi konkrétního účastníka
//   POST   /api/trainings/:id/invite             rozeslat pozvánky (emails + userIds)
//
// Veřejné (bez requireAuth, URL přes slug + access_token):
//   POST   /api/trainings/public/:slug/start                    {email} → access_token + mail
//   GET    /api/trainings/public/:slug/me/:token                stav účastníka + kampaně
//   POST   /api/trainings/public/:slug/me/:token/password       {password}
//   POST   /api/trainings/public/:slug/me/:token/login          {password}
//   PATCH  /api/trainings/public/:slug/me/:token                {answers} — autosave
//   POST   /api/trainings/public/:slug/me/:token/submit/:task   zamkne task1/task2
//
// Autentizace veřejného flow: cookie `tr_sess_<pid>` s JWT (pid+slug+tokPrefix).
// Platnost 30 dní. Password hash přes bcrypt. Po deadlinu BE odmítá PATCH i submit.

import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { requireAuth, requireRole } from '../auth.js';
import { query } from '../db.js';
import { sendMail } from '../mailer.js';

const router = express.Router();
const publicRouter = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const EMAIL_DOMAIN = '@vitom.cz';
// Whitelist klíčů v `answers.self` a `answers.swot`. Cokoliv jiného se zahazuje,
// aby nešlo přes PATCH zasunout do JSONB cizí data.
const SELF_KEYS = ['role', 'strengths', 'weaknesses', 'opportunity', 'workingOn'];
const SWOT_KEYS = ['s', 'w', 'o', 't'];

// ─── Helpers ─────────────────────────────────────────────────────────────

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

// Striktnější než endsWith — zakazuje čárku/středník/mezeru (víc příjemců v jednom
// stringu), uhlové závorky a uvozovky (injekce do mail hlavičky), víc zavináčů.
// Max 64 znaků v localpart (RFC 5321).
function isAllowedEmail(email) {
  return typeof email === 'string'
    && email.length <= 80
    && /^[a-z0-9._+-]{1,64}@vitom\.cz$/.test(email);
}

function generateAccessToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function sanitizeText(v, max = 5000) {
  if (typeof v !== 'string') return '';
  return v.slice(0, max);
}

function sanitizeSelf(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const out = {};
  for (const k of SELF_KEYS) if (k in obj) out[k] = sanitizeText(obj[k]);
  return out;
}

function sanitizeSwot(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const out = {};
  for (const k of SWOT_KEYS) if (k in obj) out[k] = sanitizeText(obj[k], 8000);
  return out;
}

function sanitizePlan(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, 50).map(row => ({
    what: sanitizeText(row?.what, 2000),
    due:  sanitizeText(row?.due, 20),
  }));
}

// Jednoduchý in-memory rate limiter. Pro případ, kdy appka běží ve více instancích,
// to nestačí — v produkci je ale jeden Node proces per VPS, takže OK.
const rlBuckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const bucket = (rlBuckets.get(key) || []).filter(t => now - t < windowMs);
  if (bucket.length >= max) {
    return { ok: false, retryAfterSec: Math.ceil((windowMs - (now - bucket[0])) / 1000) };
  }
  bucket.push(now);
  rlBuckets.set(key, bucket);
  // Jednorázový GC, ať nám buckety nenakynou do nekonečna.
  if (rlBuckets.size > 2000) {
    for (const [k, v] of rlBuckets) if (v[v.length - 1] < now - windowMs) rlBuckets.delete(k);
  }
  return { ok: true };
}

function signSession(pid, slug) {
  return jwt.sign({ pid, slug, kind: 'training' }, JWT_SECRET, { expiresIn: '30d' });
}

function verifySession(req, pid, slug) {
  const token = req.cookies?.[`tr_sess_${pid}`];
  if (!token) return false;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    return payload.kind === 'training' && payload.pid === pid && payload.slug === slug;
  } catch { return false; }
}

function setSessionCookie(res, pid, slug) {
  res.cookie(`tr_sess_${pid}`, signSession(pid, slug), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 24 * 3600 * 1000,
    path: '/',
  });
}

// Odpověď o stavu účastníka — používá /me/:token + login + password + patch.
function participantPayload(p, training, authed) {
  const now = Date.now();
  const d1 = new Date(training.task1_deadline).getTime();
  const d2 = new Date(training.task2_deadline).getTime();
  return {
    training: {
      slug: training.slug,
      title: training.title,
      task1_deadline: training.task1_deadline,
      task2_deadline: training.task2_deadline,
      task1_locked: now > d1 || !!p.task1_submitted_at,
      task2_locked: now > d2 || !!p.task2_submitted_at,
    },
    participant: {
      id: p.id,
      email: p.email,
      has_password: !!p.password_hash,
      authed: !!authed,
      answers: authed ? (p.answers || {}) : {},
      task1_submitted_at: p.task1_submitted_at,
      task2_submitted_at: p.task2_submitted_at,
    },
  };
}

// Vlastní HTML šablona pozvánky — původní .replace nad Nápadníkem nefungoval
// (regex míjel CTA tag) a vedl uživatele na /napadnik.
function buildTrainingInviteHtml({ training, url }) {
  return `<!DOCTYPE html>
<html><body style="font-family: -apple-system, Segoe UI, Helvetica, Arial, sans-serif; background: #eee9e4; padding: 24px; color: #1f3a40;">
  <div style="max-width: 560px; margin: 0 auto; background: white; border-radius: 12px; padding: 24px; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
    <div style="font-size: 11px; letter-spacing: 0.18em; text-transform: uppercase; color: #e72b78; font-weight: bold;">VITOM Školení</div>
    <h2 style="margin: 12px 0 8px; color: #0c363e; font-size: 20px;">${escapeHtml(training.title)}</h2>
    <p style="font-size: 14px; line-height: 1.5; color: #1f3a40; margin: 0 0 12px;">
      Dostali jste pozvánku k vyplnění zpětné vazby a úkolů po školení.
      Odkaz je <strong>osobní</strong> — nikomu ho neposílejte dál. Po prvním otevření
      si nastavíš heslo, aby se k tvým odpovědím nikdo jiný nedostal.
    </p>
    <p style="font-size: 14px; line-height: 1.5; color: #1f3a40; margin: 0 0 20px;">
      <strong>Termíny:</strong><br />
      Sebehodnocení: ${formatCzDate(training.task1_deadline)}<br />
      SWOT analýza: ${formatCzDate(training.task2_deadline)}
    </p>
    <a href="${url}" style="display: inline-block; background: #0c363e; color: white; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px;">Otevřít formulář →</a>
    <div style="margin-top: 24px; padding-top: 12px; border-top: 1px solid #e2dcd3; font-size: 11px; color: #8a9b9f;">
      Odkaz: <a href="${url}" style="color: #0c363e;">${url}</a>
    </div>
  </div>
</body></html>`;
}

// Pošle účastníkovi mail s osobním odkazem (fire-and-forget).
function sendInvite(email, training, token) {
  const base = process.env.APP_BASE_URL || process.env.CLIENT_URL || 'http://localhost:5173';
  const url = `${base}/skoleni/${training.slug}/me/${token}`;
  const html = buildTrainingInviteHtml({ training, url });
  sendMail({ to: email, subject: `Školení: ${training.title}`, html })
    .catch(err => console.warn('[mail/training-invite]', err.message));
}

// Prague timezone — v produkci (Docker/VPS) jede Node často v UTC a toLocaleString
// by jinak posunul termíny o 1–2 h.
function formatCzDate(iso) {
  try {
    return new Date(iso).toLocaleString('cs-CZ', {
      timeZone: 'Europe/Prague',
      weekday: 'short',
      day: 'numeric',
      month: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch { return String(iso || ''); }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Admin ───────────────────────────────────────────────────────────────

router.use(requireAuth, requireRole('admin'));

router.get('/', async (req, res) => {
  const r = await query(`
    SELECT t.id, t.slug, t.title, t.task1_deadline, t.task2_deadline, t.status, t.created_at,
      (SELECT COUNT(*) FROM training_participants WHERE training_id = t.id)::int AS participants_count,
      (SELECT COUNT(*) FROM training_participants
         WHERE training_id = t.id
           AND task1_submitted_at IS NOT NULL
           AND task2_submitted_at IS NOT NULL)::int AS completed_count
    FROM trainings t
    ORDER BY t.created_at DESC
  `);
  res.json({ trainings: r.rows });
});

router.post('/', async (req, res) => {
  const { slug, title, task1_deadline, task2_deadline } = req.body || {};
  const errors = {};
  const cleanSlug = String(slug || '').trim().toLowerCase().replace(/\s+/g, '-');
  if (!/^[a-z0-9-]{3,80}$/.test(cleanSlug)) errors.slug = 'Slug musí být 3–80 znaků: písmena, čísla, pomlčka.';
  const cleanTitle = String(title || '').trim();
  if (cleanTitle.length < 3) errors.title = 'Zadej název.';
  const d1 = new Date(task1_deadline);
  const d2 = new Date(task2_deadline);
  if (isNaN(d1.getTime())) errors.task1_deadline = 'Neplatný termín úkolu 1.';
  if (isNaN(d2.getTime())) errors.task2_deadline = 'Neplatný termín úkolu 2.';
  if (Object.keys(errors).length) return res.status(400).json({ error: 'validation', fields: errors });

  try {
    const r = await query(`
      INSERT INTO trainings (slug, title, created_by, task1_deadline, task2_deadline)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [cleanSlug, cleanTitle, req.user.id, d1, d2]);
    res.json({ training: r.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'duplicate_slug', message: 'Slug už existuje.' });
    throw err;
  }
});

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'not_found' });
  const t = await query('SELECT * FROM trainings WHERE id = $1', [id]);
  if (!t.rows[0]) return res.status(404).json({ error: 'not_found' });
  const p = await query(`
    SELECT id, email, (password_hash IS NOT NULL) AS has_password,
      task1_submitted_at, task2_submitted_at, created_at, updated_at,
      ((answers->'self' IS NOT NULL) OR (answers->'intro' IS NOT NULL)) AS task1_started,
      (answers->'swot' IS NOT NULL) AS task2_started
    FROM training_participants
    WHERE training_id = $1
    ORDER BY created_at ASC
  `, [id]);
  res.json({ training: t.rows[0], participants: p.rows });
});

router.patch('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'not_found' });
  const { task1_deadline, task2_deadline, status } = req.body || {};
  const sets = [];
  const params = [];
  if (task1_deadline) {
    const d = new Date(task1_deadline);
    if (isNaN(d.getTime())) return res.status(400).json({ error: 'validation', fields: { task1_deadline: 'Neplatný termín.' } });
    params.push(d); sets.push(`task1_deadline = $${params.length}`);
  }
  if (task2_deadline) {
    const d = new Date(task2_deadline);
    if (isNaN(d.getTime())) return res.status(400).json({ error: 'validation', fields: { task2_deadline: 'Neplatný termín.' } });
    params.push(d); sets.push(`task2_deadline = $${params.length}`);
  }
  if (status && ['active', 'closed'].includes(status)) { params.push(status); sets.push(`status = $${params.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'nothing_to_update' });
  params.push(id);
  const r = await query(`UPDATE trainings SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  if (!r.rows[0]) return res.status(404).json({ error: 'not_found' });
  res.json({ training: r.rows[0] });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'not_found' });
  const r = await query('DELETE FROM trainings WHERE id = $1', [id]);
  if (!r.rowCount) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

router.get('/:id/participants/:pid', async (req, res) => {
  const id = Number(req.params.id);
  const pid = Number(req.params.pid);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(pid) || pid <= 0) {
    return res.status(404).json({ error: 'not_found' });
  }
  const r = await query(`
    SELECT p.*, t.title AS training_title, t.slug AS training_slug,
      t.task1_deadline, t.task2_deadline
    FROM training_participants p
    JOIN trainings t ON t.id = p.training_id
    WHERE p.training_id = $1 AND p.id = $2
  `, [id, pid]);
  if (!r.rows[0]) return res.status(404).json({ error: 'not_found' });
  const p = r.rows[0];
  res.json({
    participant: {
      id: p.id, email: p.email,
      answers: p.answers,
      task1_submitted_at: p.task1_submitted_at,
      task2_submitted_at: p.task2_submitted_at,
      created_at: p.created_at, updated_at: p.updated_at,
    },
    training: {
      id: p.training_id, slug: p.training_slug, title: p.training_title,
      task1_deadline: p.task1_deadline, task2_deadline: p.task2_deadline,
    },
  });
});

router.post('/:id/invite', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'not_found' });
  const t = await query('SELECT * FROM trainings WHERE id = $1 AND status = $2', [id, 'active']);
  if (!t.rows[0]) return res.status(404).json({ error: 'not_found' });
  const training = t.rows[0];

  const emails = Array.isArray(req.body?.emails) ? req.body.emails.slice(0, 200) : [];
  const userIds = Array.isArray(req.body?.userIds) ? req.body.userIds.slice(0, 200).map(Number).filter(Number.isInteger) : [];
  const rawEmails = new Set();
  for (const e of emails) {
    const norm = normalizeEmail(e);
    if (isAllowedEmail(norm)) rawEmails.add(norm);
  }
  if (userIds.length) {
    const u = await query('SELECT email FROM users WHERE id = ANY($1::int[])', [userIds]);
    for (const row of u.rows) {
      const norm = normalizeEmail(row.email);
      if (isAllowedEmail(norm)) rawEmails.add(norm);
    }
  }

  const invited = [];
  const skipped = [];
  for (const email of rawEmails) {
    try {
      // Opakovaná pozvánka použije existující token (nikdy ho nepřegenerovává),
      // aby se účastníkovi nerozbil link, co má v mailboxu. Mail ale pošleme znovu.
      let token = generateAccessToken();
      const existing = await query(
        'SELECT id, access_token FROM training_participants WHERE training_id = $1 AND email = $2',
        [id, email]
      );
      if (existing.rows[0]) {
        token = existing.rows[0].access_token;
      } else {
        await query(
          'INSERT INTO training_participants (training_id, email, access_token) VALUES ($1, $2, $3)',
          [id, email, token]
        );
      }
      sendInvite(email, training, token);
      invited.push(email);
    } catch (err) {
      console.warn('[training/invite]', email, err.message);
      skipped.push({ email, reason: 'insert_failed' });
    }
  }
  res.json({ invited, skipped });
});

// ─── Veřejné endpointy (bez requireAuth) ─────────────────────────────────

// POST /start — účastník zadal mail, vytvoříme/získáme záznam, pošleme mail s odkazem.
publicRouter.post('/:slug/start', async (req, res) => {
  const slug = String(req.params.slug || '').toLowerCase();
  const email = normalizeEmail(req.body?.email);
  if (!isAllowedEmail(email)) {
    return res.status(400).json({ error: 'invalid_email', message: `Email musí být z domény ${EMAIL_DOMAIN}.` });
  }
  // Rate-limit: max 5 pokusů za hodinu na IP+slug, ať nám někdo nespamuje mailboxy.
  const rl = rateLimit(`start:${req.ip}:${slug}`, 5, 60 * 60 * 1000);
  if (!rl.ok) return res.status(429).json({ error: 'rate_limited', message: `Zkus to prosím za ${rl.retryAfterSec} s.` });

  const t = await query('SELECT * FROM trainings WHERE slug = $1 AND status = $2', [slug, 'active']);
  if (!t.rows[0]) return res.status(404).json({ error: 'not_found' });
  const training = t.rows[0];

  const existing = await query(
    'SELECT id, access_token FROM training_participants WHERE training_id = $1 AND email = $2',
    [training.id, email]
  );
  let token;
  if (existing.rows[0]) {
    token = existing.rows[0].access_token;
  } else {
    token = generateAccessToken();
    await query(
      'INSERT INTO training_participants (training_id, email, access_token) VALUES ($1, $2, $3)',
      [training.id, email, token]
    );
  }
  sendInvite(email, training, token);
  res.json({ ok: true, message: 'Odkaz jsme ti poslali na email.' });
});

// Helper — ověří slug + token, vrátí participanta + trainings. 404 jinak.
async function loadParticipant(slug, token) {
  const r = await query(`
    SELECT p.*, t.slug AS training_slug, t.title AS training_title, t.status AS training_status,
      t.task1_deadline, t.task2_deadline, t.id AS trid
    FROM training_participants p
    JOIN trainings t ON t.id = p.training_id
    WHERE t.slug = $1 AND p.access_token = $2
  `, [slug, token]);
  if (!r.rows[0]) return null;
  const row = r.rows[0];
  return {
    participant: {
      id: row.id, email: row.email, password_hash: row.password_hash,
      answers: row.answers || {},
      task1_submitted_at: row.task1_submitted_at,
      task2_submitted_at: row.task2_submitted_at,
    },
    training: {
      id: row.trid, slug: row.training_slug, title: row.training_title,
      status: row.training_status,
      task1_deadline: row.task1_deadline, task2_deadline: row.task2_deadline,
    },
  };
}

publicRouter.get('/:slug/me/:token', async (req, res) => {
  const ctx = await loadParticipant(req.params.slug, req.params.token);
  if (!ctx) return res.status(404).json({ error: 'not_found' });
  const authed = verifySession(req, ctx.participant.id, ctx.training.slug);
  res.json(participantPayload(ctx.participant, ctx.training, authed));
});

publicRouter.post('/:slug/me/:token/password', async (req, res) => {
  const ctx = await loadParticipant(req.params.slug, req.params.token);
  if (!ctx) return res.status(404).json({ error: 'not_found' });
  if (ctx.training.status === 'closed') {
    return res.status(423).json({ error: 'training_closed', message: 'Kampaň je uzavřená.' });
  }
  if (ctx.participant.password_hash) {
    return res.status(400).json({ error: 'password_already_set', message: 'Heslo už je nastavené, použij přihlášení.' });
  }
  const pw = String(req.body?.password || '');
  if (pw.length < 8) return res.status(400).json({ error: 'weak_password', message: 'Heslo musí mít alespoň 8 znaků.' });
  const hash = await bcrypt.hash(pw, 10);
  await query('UPDATE training_participants SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, ctx.participant.id]);
  setSessionCookie(res, ctx.participant.id, ctx.training.slug);
  ctx.participant.password_hash = hash;
  res.json(participantPayload(ctx.participant, ctx.training, true));
});

publicRouter.post('/:slug/me/:token/login', async (req, res) => {
  // Rate-limit proti brute-force hesla při znalosti odkazu. 10 pokusů za 5 minut.
  const rl = rateLimit(`login:${req.params.token}`, 10, 5 * 60 * 1000);
  if (!rl.ok) return res.status(429).json({ error: 'rate_limited', message: `Příliš mnoho pokusů. Zkus to za ${rl.retryAfterSec} s.` });

  const ctx = await loadParticipant(req.params.slug, req.params.token);
  if (!ctx) return res.status(404).json({ error: 'not_found' });
  if (ctx.training.status === 'closed') {
    return res.status(423).json({ error: 'training_closed', message: 'Kampaň je uzavřená.' });
  }
  if (!ctx.participant.password_hash) {
    return res.status(400).json({ error: 'no_password', message: 'Nejdřív si nastav heslo.' });
  }
  const pw = String(req.body?.password || '');
  const ok = await bcrypt.compare(pw, ctx.participant.password_hash);
  if (!ok) return res.status(401).json({ error: 'bad_password', message: 'Heslo nesedí.' });
  setSessionCookie(res, ctx.participant.id, ctx.training.slug);
  res.json(participantPayload(ctx.participant, ctx.training, true));
});

publicRouter.patch('/:slug/me/:token', async (req, res) => {
  const ctx = await loadParticipant(req.params.slug, req.params.token);
  if (!ctx) return res.status(404).json({ error: 'not_found' });
  if (!verifySession(req, ctx.participant.id, ctx.training.slug)) {
    return res.status(401).json({ error: 'unauthenticated' });
  }
  if (ctx.training.status === 'closed') {
    return res.status(423).json({ error: 'training_closed', message: 'Kampaň je uzavřená.' });
  }
  const now = Date.now();
  const d1Locked = now > new Date(ctx.training.task1_deadline).getTime() || !!ctx.participant.task1_submitted_at;
  const d2Locked = now > new Date(ctx.training.task2_deadline).getTime() || !!ctx.participant.task2_submitted_at;

  // Merge: klient posílá částečný patch. Whitelist klíčů + typ string. Části, které
  // jsou po deadline uzamčené, nejdou přepsat.
  const incoming = req.body?.answers;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return res.status(400).json({ error: 'invalid_answers' });
  }
  const current = ctx.participant.answers || {};
  const next = { ...current };
  if (!d1Locked) {
    if ('intro' in incoming) next.intro = sanitizeText(incoming.intro);
    if ('self' in incoming) {
      const s = sanitizeSelf(incoming.self);
      if (s) next.self = { ...(current.self || {}), ...s };
    }
  }
  if (!d2Locked) {
    if ('swot' in incoming) {
      const s = sanitizeSwot(incoming.swot);
      if (s) next.swot = { ...(current.swot || {}), ...s };
    }
    if ('plan' in incoming) next.plan = sanitizePlan(incoming.plan);
  }
  await query('UPDATE training_participants SET answers = $1, updated_at = NOW() WHERE id = $2', [JSON.stringify(next), ctx.participant.id]);
  ctx.participant.answers = next;
  res.json(participantPayload(ctx.participant, ctx.training, true));
});

publicRouter.post('/:slug/me/:token/submit/:task', async (req, res) => {
  const ctx = await loadParticipant(req.params.slug, req.params.token);
  if (!ctx) return res.status(404).json({ error: 'not_found' });
  if (!verifySession(req, ctx.participant.id, ctx.training.slug)) {
    return res.status(401).json({ error: 'unauthenticated' });
  }
  if (ctx.training.status === 'closed') {
    return res.status(423).json({ error: 'training_closed', message: 'Kampaň je uzavřená.' });
  }
  const task = req.params.task;
  if (task !== '1' && task !== '2') return res.status(400).json({ error: 'invalid_task' });
  const col = task === '1' ? 'task1_submitted_at' : 'task2_submitted_at';
  const deadline = task === '1' ? ctx.training.task1_deadline : ctx.training.task2_deadline;
  if (Date.now() > new Date(deadline).getTime()) {
    return res.status(423).json({ error: 'deadline_passed', message: 'Termín už uplynul.' });
  }
  // Atomický lock: WHERE col IS NULL. Dva souběžné requesty → jeden projde, druhý 409.
  // RETURNING dá timestamp přímo z DB, ne z JS Date.now (clock drift).
  const r = await query(
    `UPDATE training_participants SET ${col} = NOW(), updated_at = NOW()
     WHERE id = $1 AND ${col} IS NULL
     RETURNING ${col} AS submitted_at`,
    [ctx.participant.id]
  );
  if (!r.rowCount) return res.status(409).json({ error: 'already_submitted', message: 'Tento úkol jsi už odeslal.' });
  if (task === '1') ctx.participant.task1_submitted_at = r.rows[0].submitted_at;
  else ctx.participant.task2_submitted_at = r.rows[0].submitted_at;
  res.json(participantPayload(ctx.participant, ctx.training, true));
});

export { publicRouter };
export default router;
