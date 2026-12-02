const TAB = 'Корпоративные заявки';
const COLUMNS = [
  'ID заявки', 'Получена', 'Имя и фамилия', 'Телефон', 'Компания', 'Площадь, м²',
  'Согласие на обработку данных', 'Email-уведомление', 'Контрольная сумма'
];

// Run once as the owner. Re-running preserves leads and the existing trigger.
function setup() {
  const config = settings();
  const book = SpreadsheetApp.openById(config.sheetId);
  const sheet = book.getSheetByName(TAB) || book.insertSheet(TAB);
  if (!sheet.getLastRow()) {
    sheet.appendRow(COLUMNS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, COLUMNS.length).setFontWeight('bold');
    sheet.getRange('B:B').setNumberFormat('dd.mm.yyyy hh:mm');
    sheet.getRange('D:D').setNumberFormat('@');
    sheet.hideColumns(9);
  }
  const headers = sheet.getRange(1, 1, 1, COLUMNS.length).getValues()[0];
  if (!COLUMNS.every((name, i) => headers[i] === name)) {
    throw new Error('Проверьте заголовки листа «' + TAB + '».');
  }
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'notifyManagers')) {
    ScriptApp.newTrigger('notifyManagers').timeBased().everyMinutes(5).create();
  }
}

function settings() {
  const props = PropertiesService.getScriptProperties();
  const sheetId = props.getProperty('SPREADSHEET_ID');
  const recipient = props.getProperty('NOTIFY_TO');
  if (!sheetId || !recipient || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(recipient)) {
    throw new Error('Задайте SPREADSHEET_ID и рабочий адрес NOTIFY_TO в свойствах скрипта.');
  }
  return { sheetId, recipient };
}

function readLead(event) {
  if (!event || !event.postData || event.postData.length > 8192) return null;
  const p = event.parameter;
  const clean = x => String(x || '').trim();
  const requestId = clean(p.requestId).toLowerCase();
  const fullName = clean(p.fullName);
  const phone = clean(p.phone);
  const company = clean(p.company);
  const areaText = clean(p.area).replace(',', '.');
  const area = Number(areaText);
  if (p.website || p.consent !== 'yes' ||
      !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(requestId) ||
      !fullName || fullName.length > 150 || !company || company.length > 200 ||
      /[\u0000-\u001f\u007f]/.test(fullName + company) ||
      !/^\+?[\d\s().-]{7,32}$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')) ||
      !/^\d+(\.\d{1,2})?$/.test(areaText) || !Number.isFinite(area) || area <= 0 || area > 1000000) {
    return null;
  }
  return { requestId, fullName, phone, company, area };
}

function json(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

// Prefix user-entered text so Sheets treats formulas and international phones as text.
function asCell(value) {
  return "'" + value;
}

function doPost(event) {
  const lead = readLead(event);
  if (!lead) return json({ ok: false, error: 'invalid_input' });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json({ ok: false, error: 'busy' });
  try {
    const sheet = SpreadsheetApp.openById(settings().sheetId).getSheetByName(TAB);
    if (!sheet) throw new Error('Run setup first.');
    const fingerprint = Utilities.base64Encode(Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      JSON.stringify([lead.fullName, lead.phone, lead.company, lead.area]),
      Utilities.Charset.UTF_8
    ));
    const last = sheet.getLastRow();
    const existing = last > 1 && sheet.getRange(2, 1, last - 1, 1).createTextFinder(lead.requestId)
      .matchEntireCell(true).findNext();
    if (existing) {
      const same = sheet.getRange(existing.getRow(), 9).getValue() === fingerprint;
      return json(same ? { ok: true, requestId: lead.requestId } : { ok: false, error: 'conflict' });
    }
    sheet.appendRow([
      lead.requestId, new Date(), asCell(lead.fullName), asCell(lead.phone), asCell(lead.company),
      lead.area, 'Да', 'Ожидает', fingerprint
    ]);
    SpreadsheetApp.flush();
    return json({ ok: true, requestId: lead.requestId });
  } catch (error) {
    console.error('Lead storage failed: ' + error.name);
    return json({ ok: false, error: 'unavailable' });
  } finally {
    lock.releaseLock();
  }
}

// Independent of the HTTP response. A mail quota or temporary error leaves the lead queued.
function notifyManagers() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return;
  try {
    const config = settings();
    const book = SpreadsheetApp.openById(config.sheetId);
    const sheet = book.getSheetByName(TAB);
    const last = sheet.getLastRow();
    if (last < 2) return;
    const pending = sheet.getRange(2, 8, last - 1, 1).createTextFinder('Ожидает')
      .matchEntireCell(true).findAll();
    const budget = Math.min(10, MailApp.getRemainingDailyQuota());
    for (const cell of pending.slice(0, budget)) {
      const row = cell.getRow();
      const link = book.getUrl() + '#gid=' + sheet.getSheetId() + '&range=A' + row + ':H' + row;
      MailApp.sendEmail(config.recipient, 'Ground Zero — новая заявка на аренду',
        'Получена корпоративная заявка. Открыть в таблице:\n' + link);
      cell.setValue('Отправлено');
      SpreadsheetApp.flush();
    }
  } finally {
    lock.releaseLock();
  }
}
