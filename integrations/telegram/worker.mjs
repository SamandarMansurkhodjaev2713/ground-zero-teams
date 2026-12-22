const MAX_BYTES = 12288;
const LANDING = 'https://samandarmansurkhodjaev2713.github.io/ground-zero-teams/';
const TAGS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const MINUTE = 60000;
const RETENTION = 30 * 24 * 60 * MINUTE;
const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

const reply = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', ...headers },
});

async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  let total = 0;
  const decoder = new TextDecoder();
  let body = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return new URLSearchParams(body + decoder.decode());
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    body += decoder.decode(value, { stream: true });
  }
}

function validate(params) {
  const field = name => (params.get(name) || '').trim();
  const requestId = field('requestId').toLowerCase();
  const fullName = field('fullName');
  const phone = field('phone');
  const company = field('company');
  const areaText = field('area').replace(',', '.');
  const area = Number(areaText);
  const consent = field('consent');
  if (!UUID.test(requestId) || consent !== 'yes' || field('website') ||
      !fullName || fullName.length > 150 || !company || company.length > 200 ||
      /[\u0000-\u001f\u007f]/.test(fullName + phone + company) ||
      !/^\+?[\d ().-]{7,32}$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')) ||
      !/^\d+(\.\d{1,2})?$/.test(areaText) || area <= 0 || area > 1000000) return null;
  const lead = { fullName, phone, company, area, consent };
  if (field('language') === 'uz') lead.language = 'uz';
  for (const tag of TAGS) {
    const value = field(tag).replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, ' ').trim();
    if (value) lead[tag] = Array.from(value).slice(0, 100).join('');
  }
  return { requestId, lead };
}

async function ipKey(ip, token) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(ip));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const configured = Boolean(env.INBOX && env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
    if (path === '/health' && request.method === 'GET') return reply({ ready: configured });
    if (path !== '/leads') return reply({ ok: false }, 404);
    if (!env.ALLOWED_ORIGIN || request.headers.get('Origin') !== env.ALLOWED_ORIGIN) {
      return reply({ ok: false, error: 'origin' }, 403, { Vary: 'Origin' });
    }
    const cors = { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, Vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type',
    } });
    if (request.method !== 'POST') return reply({ ok: false }, 405, { ...cors, Allow: 'POST, OPTIONS' });
    if (!configured) return reply({ ok: false, error: 'unavailable' }, 503, cors);
    const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (type !== 'application/x-www-form-urlencoded') return reply({ ok: false }, 415, cors);
    try {
      const params = await readBody(request);
      if (!params) return reply({ ok: false, error: 'body_size' }, 413, cors);
      const data = validate(params);
      if (!data) return reply({ ok: false, error: 'invalid_input' }, 400, cors);
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const key = await ipKey(ip, env.TELEGRAM_BOT_TOKEN);
      const inbox = env.INBOX.get(env.INBOX.idFromName('ground-zero-teams'));
      const result = await inbox.fetch('https://inbox.internal/accept', {
        method: 'POST', body: JSON.stringify({ ...data, key }),
      });
      return reply(await result.json(), result.status, cors);
    } catch {
      return reply({ ok: false, error: 'unavailable' }, 503, cors);
    }
  },
};

export class LeadInbox {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.env = env;
    this.sql.exec('CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, payload TEXT NOT NULL, ip_key TEXT NOT NULL, created INTEGER NOT NULL, due INTEGER, attempts INTEGER NOT NULL DEFAULT 0, message_id INTEGER)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS crm_queue (
      id TEXT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
      due INTEGER, attempts INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, http_status INTEGER
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_crm_due ON crm_queue(due)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS telegram_migrations (original TEXT PRIMARY KEY, destination TEXT NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_due ON leads(due)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_ip_created ON leads(ip_key, created)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_created ON leads(created)');
  }

  async arm(time) {
    const current = await this.storage.getAlarm();
    if (current === null || time < current) await this.storage.setAlarm(time);
  }

  async fetch(request) {
    const { requestId, lead, key } = await request.json();
    const payload = JSON.stringify(lead);
    const now = Date.now();
    // Arm before storing so a confirmed row always has a delivery opportunity.
    await this.arm(now + 1500);
    const existing = this.sql.exec('SELECT payload FROM leads WHERE id = ?', requestId).toArray()[0];
    if (existing) return existing.payload === payload
      ? reply({ ok: true, requestId }) : reply({ ok: false, error: 'conflict' }, 409);
    const count = this.sql.exec('SELECT COUNT(*) AS n FROM leads WHERE ip_key = ? AND created > ?', key, now - 10 * MINUTE).one().n;
    if (count >= 5) return reply({ ok: false, error: 'rate_limited' }, 429);
    // No await between duplicate/rate checks and insertion; SQLite calls on this object are synchronous.
    this.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO leads(id,payload,ip_key,created,due) VALUES(?,?,?,?,?)', requestId, payload, key, now, now);
      if (this.env.CRM_ENABLED === 'true' || requestId === this.env.CRM_TEST_ID) {
        this.sql.exec("INSERT INTO crm_queue(id,due,state) VALUES(?,?,'pending')", requestId, now);
      }
    });
    return reply({ ok: true, requestId }, 201);
  }

  async deliverCrm(now) {
    const rows = this.sql.exec(`SELECT q.id, q.attempts, l.payload FROM crm_queue q
      JOIN leads l ON l.id=q.id WHERE q.due <= ? AND (? = 1 OR q.id = ?)
      ORDER BY q.due LIMIT 5`, now, Number(this.env.CRM_ENABLED === 'true'), this.env.CRM_TEST_ID || '').toArray();
    for (const row of rows) {
      // A crash after dispatch must not create a second deal.
      this.sql.exec("UPDATE crm_queue SET due=NULL, state='uncertain', attempts=attempts+1 WHERE id=?", row.id);
      const { state, status, delay } = await sendCrm(row);
      this.sql.exec('UPDATE crm_queue SET state=?, http_status=?, due=? WHERE id=?',
        state, status, delay ? Date.now() + delay : null, row.id);
      if (state === 'delivered') console.info('ground_zero_crm_delivered', row.id, status);
      else console.warn('ground_zero_crm', row.id, state, status);
    }
  }

  async alarm() {
    const now = Date.now();
    // Preserve a wakeup even if this execution stops while contacting Telegram.
    await this.storage.setAlarm(now + 2 * MINUTE);
    this.sql.exec('DELETE FROM leads WHERE created <= ?', now - RETENTION);
    const enabled = this.env.CRM_ENABLED === 'true' || Boolean(this.env.CRM_TEST_ID);
    await Promise.all([this.deliverTelegram(now), enabled && this.deliverCrm(now)]);
    const next = this.sql.exec(
      `SELECT MIN(t) AS t FROM (
        SELECT MIN(due) AS t FROM leads
        UNION ALL SELECT MIN(due) FROM crm_queue WHERE ? = 1 OR id = ?
        UNION ALL SELECT MIN(created) + ? FROM leads
        UNION ALL SELECT ? WHERE EXISTS (SELECT 1 FROM leads WHERE due IS NULL AND message_id IS NULL)
      )`,
      Number(this.env.CRM_ENABLED === 'true'), this.env.CRM_TEST_ID || '', RETENTION, Date.now() + 15 * MINUTE
    ).one().t;
    if (next === null) await this.storage.deleteAlarm();
    else await this.storage.setAlarm(Math.max(Date.now() + 1000, next));
  }

  async deliverTelegram(now) {
    const rows = this.sql.exec('SELECT * FROM leads WHERE due <= ? ORDER BY due LIMIT 5', now).toArray();
    for (const row of rows) {
      // Claim before the network call. A lost response or a restart must not send a second message.
      this.sql.exec('UPDATE leads SET due = NULL, attempts = attempts + 1 WHERE id = ?', row.id);
      const original = this.env.TELEGRAM_CHAT_ID;
      const chat = this.sql.exec('SELECT destination FROM telegram_migrations WHERE original=?', original).toArray()[0]?.destination || original;
      const { messageId, retryAfter, uncertain, migrated, reason } = await sendTelegram(row, this.env, chat);
      if (migrated && migrated !== chat) {
        // Only Telegram's explicit rejection can authorize a move to the successor supergroup.
        this.storage.transactionSync(() => {
          this.sql.exec('INSERT OR REPLACE INTO telegram_migrations(original,destination) VALUES(?,?)', original, migrated);
          this.sql.exec('UPDATE leads SET due=? WHERE id=? AND message_id IS NULL', Date.now(), row.id);
        });
        continue;
      }
      if (messageId) {
        this.sql.exec('UPDATE leads SET message_id = ? WHERE id = ?', messageId, row.id);
        console.info('ground_zero_telegram_delivered', row.id, messageId);
      } else if (uncertain) {
        console.warn('ground_zero_telegram_delivery_uncertain', row.id);
      } else {
        const backoff = Math.min(360, 2 ** Math.min(row.attempts, 9)) * MINUTE;
        this.sql.exec('UPDATE leads SET due = ? WHERE id = ?',
          Date.now() + Math.max(retryAfter || 0, backoff), row.id);
        console.warn('ground_zero_telegram_delivery_pending', reason || 'retry', row.id);
      }
    }
  }
}

function tashkentTime(timestamp) {
  // Uzbekistan uses UTC+05:00 year-round.
  const local = new Date(timestamp + 5 * 60 * MINUTE).toISOString();
  return local.slice(0, 10).split('-').reverse().join('.') + ' ' + local.slice(11, 16);
}

async function sendTelegram(row, env, chat) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return {};
  const lead = JSON.parse(row.payload);
  const text = [
    'GroundZero · Корпоративная заявка', '',
    'Имя и фамилия: ' + lead.fullName, 'Телефон: ' + lead.phone, 'Компания: ' + lead.company,
    'Желаемая площадь: ' + lead.area + ' м²', 'Согласие на обработку данных: да',
    ...TAGS.filter(tag => lead[tag]).map(tag => tag + ': ' + lead[tag]),
    'Получена: ' + tashkentTime(row.created) + ' (Ташкент)', 'ID: ' + row.id,
  ].join('\n');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
      method: 'POST', redirect: 'manual', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }),
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.ok && Number.isSafeInteger(data.result?.message_id)) return { messageId: data.result.message_id };
    const successor = data?.parameters?.migrate_to_chat_id;
    if (response.status === 400 && data?.ok === false && data.error_code === 400 &&
        Number.isSafeInteger(successor) && successor < 0) return { migrated: String(successor) };
    if (data?.error_code === 429 && Number.isSafeInteger(data.parameters?.retry_after)) {
      return { retryAfter: data.parameters.retry_after * 1000 };
    }
    if (data?.ok === false && [400, 401, 403, 404, 429].includes(data.error_code)) {
      const reason = /kicked/i.test(data.description) ? 'kicked' :
        /not a member/i.test(data.description) ? 'not_member' :
        /rights|forbidden to send/i.test(data.description) ? 'permissions' : String(data.error_code);
      return { reason };
    }
    console.warn('ground_zero_telegram_unexpected_response', response.status);
  } catch (error) {
    // Transport error messages may contain the bot URL. Log only a fixed diagnostic category.
    console.warn('ground_zero_telegram_transport_failure', controller.signal.aborted ? 'timeout' : error.name);
  } finally {
    clearTimeout(timeout);
  }
  return { uncertain: true };
}

async function sendCrm(row) {
  const lead = JSON.parse(row.payload);
  const details = ['Компания: ' + lead.company, 'Площадь: ' + lead.area + ' м²', 'Согласие: да'];
  if (lead.utm_source && lead.utm_source !== 'metaads') details.push('Источник: metaads');
  const body = {
    type: 'Лендинг GroundZero Teams',
    name: lead.fullName,
    phone: lead.phone.replace(/[ ().-]/g, ''),
    message: details.join('; '),
    page_url: LANDING + (lead.language === 'uz' ? 'uz/' : ''),
    utm_source: lead.utm_source || 'metaads',
  };
  for (const tag of TAGS) if (lead[tag]) body[tag] = lead[tag];
  const headers = { 'Content-Type': 'application/json' };
  try {
    const response = await fetch('https://g0.uic-erp.uz/api/v1/leads', {
      method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(8000),
    });
    const status = response.status;
    if (status === 201 && (await response.json().catch(() => null))?.ok === true) {
      return { state: 'delivered', status };
    }
    if (status === 429 && row.attempts < 5) {
      const hint = response.headers.get('retry-after');
      const wait = Number.isFinite(Number(hint)) ? Number(hint) * 1000 : Date.parse(hint) - Date.now();
      return { state: 'pending', status, delay: Math.max(wait || 0, MINUTE * 2 ** row.attempts) };
    }
    return { state: status >= 400 && status < 500 && status !== 408 ? 'rejected' : 'uncertain', status };
  } catch {
    return { state: 'uncertain', status: null };
  }
}
