import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker, { LeadInbox } from './worker.mjs';

const origin = 'https://samandarmansurkhodjaev2713.github.io';
function harness() {
  const db = new DatabaseSync(':memory:');
  let alarm = null;
  const storage = {
    transactionSync: fn => fn(),
    sql: { exec(sql, ...bindings) {
      const rows = db.prepare(sql).all(...bindings);
      return { toArray: () => rows, one: () => { assert.equal(rows.length, 1); return rows[0]; } };
    } },
    getAlarm: async () => alarm, setAlarm: async ms => { alarm = ms; }, deleteAlarm: async () => { alarm = null; },
  };
  const env = { ALLOWED_ORIGIN: origin, TELEGRAM_BOT_TOKEN: 'dummy', TELEGRAM_CHAT_ID: 'dummy-chat' };
  const inbox = new LeadInbox({ storage }, env);
  env.INBOX = { idFromName: key => key, get: () => ({
    fetch: (url, init) => inbox.fetch(new Request(url, init)),
  }) };
  const form = { requestId: crypto.randomUUID(), fullName: 'Test Contact', phone: '+998 (00) 000-00-00',
    company: 'Test Team', area: '35.25', consent: 'yes', website: '' };
  const post = (overrides = {}, headers = {}) => worker.fetch(new Request('https://unit.invalid/leads', {
    method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1', ...headers },
    body: new URLSearchParams({ ...form, ...overrides }),
  }), env);
  return { db, storage, env, inbox, post, form };
}

test('health, unset secrets, origin, CORS and request format', async () => {
  const { env, post, db } = harness();
  const options = await worker.fetch(new Request('https://unit.invalid/leads', { method: 'OPTIONS', headers: { Origin: origin } }), env);
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal((await post({}, { Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await post({}, { 'Content-Type': 'application/json' })).status, 415);
  assert.equal((await post({ company: 'x'.repeat(12289) })).status, 413);
  delete env.TELEGRAM_CHAT_ID;
  const health = await worker.fetch(new Request('https://unit.invalid/health'), env);
  assert.deepEqual(await health.json(), { ready: false });
  assert.equal((await post()).status, 503);
  assert.equal(db.prepare('select count(*) as n from leads').get().n, 0);
});

test('validation, honeypot and consent', async () => {
  const { post, db } = harness();
  for (const change of [
    { requestId: 'abc' }, { consent: '' }, { website: 'bot' }, { phone: '+99text' },
    { area: '0' }, { area: '12.456' }, { area: '1000001' }, { company: ' ' }, { fullName: 'a\nb' },
  ]) assert.equal((await post(change)).status, 400);
  assert.equal(db.prepare('select count(*) as n from leads').get().n, 0);
});

test('concurrent replay, conflict, rate limiting, durable acceptance', async () => {
  const { post, db, form, storage } = harness();
  const responses = await Promise.all([post(), post(), post()]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200,200,201]);
  for (const r of responses) assert.deepEqual(await r.json(), { ok: true, requestId: form.requestId });
  assert.equal((await post({ company: 'Other' })).status, 409);
  assert.ok(await storage.getAlarm());
  for (let i = 0; i < 4; i++) assert.equal((await post({ requestId: crypto.randomUUID() })).status, 201);
  assert.equal((await post({ requestId: crypto.randomUUID() })).status, 429);
  assert.equal((await post()).status, 200);
  const rows = db.prepare('SELECT * FROM leads').all();
  assert.equal(rows.length, 5);
  assert.equal(rows[0].ip_key.length, 64);
  assert.equal(JSON.parse(rows[0].payload).consent, 'yes');
});

test('retry after explicit rejection, reconcile uncertain delivery, clean retained record', async t => {
  const { post, db, inbox, storage, form } = harness();
  await post();
  const tg = t.mock.method(globalThis, 'fetch', async () => Response.json({
    ok: false, error_code: 429, parameters: { retry_after: 200 },
  }, { status: 429 }));
  await inbox.alarm();
  const getRow = () => db.prepare('select * from leads').get();
  assert.ok(getRow().due > Date.now() + 190000);
  db.exec('UPDATE leads SET due = 0');
  tg.mock.mockImplementation(async () => { throw new Error('network'); });
  await inbox.alarm();
  assert.equal(getRow().attempts, 2);
  assert.equal(getRow().due, null);
  assert.equal(getRow().message_id, null);
  await inbox.alarm();
  assert.equal(tg.mock.callCount(), 2);
  // The manager checked the chat, found no matching ID and deliberately requeued the lead.
  db.exec('UPDATE leads SET due = 0');
  tg.mock.mockImplementation(async (_url, options) => {
    const data = JSON.parse(options.body);
    assert.equal(data.chat_id, 'dummy-chat');
    for (const value of [form.requestId, form.company, form.fullName, form.phone, form.area, 'Согласие на обработку данных: да']) {
      assert.ok(data.text.includes(value));
    }
    assert.equal(data.parse_mode, undefined);
    assert.match(data.text, /\(Ташкент\)/);
    return Response.json({ ok: true, result: { message_id: 42 } });
  });
  await inbox.alarm();
  assert.equal(getRow().message_id, 42);
  assert.equal(getRow().due, null);
  await inbox.alarm();
  assert.equal(tg.mock.callCount(), 3);
  db.exec('UPDATE leads SET created = 0');
  await inbox.alarm();
  assert.equal(getRow(), undefined);
  assert.equal(await storage.getAlarm(), null);
});

test('expired undelivered leads are removed before any delivery attempt', async t => {
  const { post, db, inbox } = harness();
  await post();
  await post({ requestId: crypto.randomUUID() });
  db.exec('UPDATE leads SET created = 0');
  db.exec('UPDATE leads SET due = NULL WHERE rowid = 1');
  const tg = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected call'); });
  await inbox.alarm();
  assert.equal(tg.mock.callCount(), 0);
  assert.equal(db.prepare('select count(*) as n from leads').get().n, 0);
});

test('UTM allowlist, Telegram only by default, no historical CRM export', async t => {
  const { db, env, post, inbox } = harness();
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, result: { message_id: 7 } }));
  await post({ utm_source: ' insta\ngram ', utm_term: 'a'.repeat(150), fbclid: 'private' });
  env.CRM_ENABLED = 'true';
  await inbox.alarm();
  assert.equal(calls.mock.callCount(), 1);
  const text = JSON.parse(calls.mock.calls[0].arguments[1].body).text;
  assert.match(text, /utm_source: insta gram/);
  assert.match(text, /utm_term: a{100}\n/);
  assert.ok(!text.includes('private'));
  assert.equal(db.prepare('SELECT count(*) n FROM crm_queue').get().n, 0);
});

test('independent CRM queue, 429, delivery, replay and expiry', async t => {
  const { db, env, post, inbox, form } = harness();
  env.CRM_ENABLED = 'true';
  const tags = { utm_source: 'instagram', utm_campaign: 'Офисы', utm_content: 'ad01', utm_medium: 'paid', utm_term: 'rent' };
  const sent = [];
  const calls = t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.startsWith('https://api.telegram.org/')) return Response.json({ ok: true, result: { message_id: 8 } });
    sent.push([url, JSON.parse(init.body)]);
    return Response.json({ ok: sent.length > 1 }, { status: sent.length === 1 ? 429 : 201 });
  });
  await post(tags);
  await post(tags);
  const row = () => db.prepare('SELECT * FROM crm_queue').get();
  await inbox.alarm();
  assert.equal(row().state, 'pending');
  assert.ok(row().due > Date.now());
  db.exec('UPDATE crm_queue SET due=0');
  await inbox.alarm();
  await inbox.alarm();
  assert.equal(calls.mock.callCount(), 3);
  assert.equal(row().state, 'delivered');
  assert.equal(sent[0][0], 'https://g0.uic-erp.uz/api/v1/leads');
  const body = sent[0][1];
  assert.equal(body.name, form.fullName);
  assert.equal(body.phone, '+998000000000');
  assert.equal(body.utm_source, tags.utm_source);
  assert.equal(body.utm_campaign, tags.utm_campaign);
  assert.deepEqual(body, {
    ...tags, name: form.fullName, phone: '+998000000000', type: 'Лендинг GroundZero Teams',
    page_url: origin + '/ground-zero-teams/',
    message: 'Компания: Test Team; Площадь: 35.25 м²; Согласие: да; Источник: metaads',
  });
  db.exec('UPDATE leads SET created=0');
  await inbox.alarm();
  assert.equal(row(), undefined);
});

test('CRM failures do not repeat Telegram or blindly retry ambiguous results', async t => {
  const { db, env, post, inbox } = harness();
  env.CRM_ENABLED = 'true';
  const statuses = [201, 500, 401, 0];
  const calls = t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('telegram.org')) return Response.json({ ok: true, result: { message_id: 9 } });
    const status = statuses.shift();
    if (!status) throw new Error('offline');
    return Response.json({ ok: false }, { status });
  });
  for (let i = 0; i < 4; i++) await post({ requestId: crypto.randomUUID() });
  await inbox.alarm();
  await inbox.alarm();
  assert.equal(calls.mock.callCount(), 8);
  assert.equal(db.prepare("SELECT count(*) n FROM crm_queue WHERE state='uncertain'").get().n, 3);
  assert.equal(db.prepare("SELECT count(*) n FROM crm_queue WHERE state='rejected'").get().n, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM leads WHERE message_id=9').get().n, 4);
});

test('explicit Telegram migration keeps UUID and UTM, delivers exactly once to successor', async t => {
  const { db, post, inbox, form } = harness();
  await post({utm_source:'instagram',utm_medium:'paid',utm_term:'term',utm_campaign:'campaign',utm_content:'content'});
  const calls = t.mock.method(globalThis, 'fetch', async (_, init) =>
    JSON.parse(init.body).chat_id === 'dummy-chat'
      ? Response.json({ok:false,error_code:400,parameters:{migrate_to_chat_id:-1001234567890}}, {status:400})
      : Response.json({ok:true,result:{message_id:17}}));
  await inbox.alarm();
  await inbox.alarm();
  await inbox.alarm();
  const [before, after] = calls.mock.calls.map(call => JSON.parse(call.arguments[1].body));
  assert.equal(calls.mock.callCount(), 2);
  assert.equal(after.chat_id, '-1001234567890');
  assert.equal(before.text, after.text);
  for (const key of ['source','medium','campaign','content','term']) assert.ok(after.text.includes('utm_'+key+':'));
  assert.ok(after.text.includes(form.requestId));
  assert.equal(db.prepare('select message_id from leads').get().message_id,17);
});

test('single-ID pilot excludes other leads and uses canonical UZ URL and metaads fallback', async t => {
  const { db, env, post, inbox, form } = harness();
  env.CRM_TEST_ID = form.requestId;
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.includes('telegram.org')) return Response.json({ok:true,result:{message_id:7}});
    sent.push(JSON.parse(init.body));
    return Response.json({ok:true,message:'Заявка принята'}, {status:201});
  });
  await post({requestId:crypto.randomUUID()});
  const data = {language:'uz',page_url:'https://example.invalid/'};
  await post(data);
  await inbox.alarm();
  await post(data);
  await inbox.alarm();
  assert.equal(sent.length,1);
  assert.equal(sent[0].page_url, origin + '/ground-zero-teams/uz/');
  assert.equal(sent[0].utm_source,'metaads');
  assert.equal(sent[0].message,'Компания: Test Team; Площадь: 35.25 м²; Согласие: да');
  assert.deepEqual(db.prepare('SELECT id FROM crm_queue').all().map(r=>r.id),[form.requestId]);
});

test('Odoo timeout stays uncertain even after replay and another lead', async t => {
  const { env, post, inbox, db, form } = harness();
  env.CRM_ENABLED = 'true';
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('telegram.org')) return Response.json({ok:true,result:{message_id:8}});
    if (++attempts === 1) throw new DOMException('Timed out', 'TimeoutError');
    return Response.json({ok:true}, {status:201});
  });
  await post();
  await inbox.alarm();
  await post();
  await post({requestId:crypto.randomUUID()});
  await inbox.alarm();
  await inbox.alarm();
  assert.equal(attempts, 2);
  const row = db.prepare('SELECT * FROM crm_queue WHERE id=?').get(form.requestId);
  assert.equal(row.state, 'uncertain');
  assert.equal(row.due, null);
  assert.equal(row.attempts, 1);
});
