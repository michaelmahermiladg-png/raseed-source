import { minor } from './engine.mjs';

export const SYNC_LAST4 = ['9061', '6091', '2018'];

const pad = n => String(n).padStart(2, '0');
const KIND_WORDS = {
  'خصم': 'purchase', 'شراء': 'purchase', 'سحب': 'cash',
  'استرداد': 'refund', 'رد': 'refund', 'إضافة': 'refund', 'اضافة': 'refund', 'إضافه': 'refund', 'اضافه': 'refund',
  'سداد': 'payment', 'دفع': 'payment'
};
const PALETTE = 'خصم|سحب|شراء|استرداد|رد|إضافة|اضافة|إضافه|اضافه|سداد|دفع';
const START_RE = new RegExp('تمت?\\s+(?:' + PALETTE + ')\\s', 'g');
const PAY_START_RE = /نشكركم\s+على\s+سداد/g;
const HEAD_RE = new RegExp('^تمت?\\s+(' + PALETTE + ')\\s+(?:مبلغ\\s+|بمبلغ\\s+|قيمة\\s+)?([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(?:جم|جنيه|جنية|ج\\.م|EGP)?\\s*(?:من|على|في|إلى|لـ)?\\s*بطاقة(?:(?!تمت?\\s)[\\s\\S]){0,40}?رقم\\s+(\\d{4})');
const PAY_RE = /^نشكركم\s+على\s+سداد\s+مبلغ\s+([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:جم|جنيه|جنية|ج\.م|EGP)?\s*(?:لـ|ل|على|علي)?\s*بطاقة\s*(?:رقم)?\s+(\d{4})/;
const DATE3_RE = /(?:يوم|بتاريخ|بتاريخه|نهار|في|فى)\s*(\d{1,4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,4})/;
const DATE2_RE = /(?:يوم|بتاريخ|بتاريخه|نهار)\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?:\s*[-/.]\s*(\d{2,4}))?/;
const MONTH_NAMES = {
  'يناير': 1, 'فبراير': 2, 'مارس': 3, 'ابريل': 4, 'أبريل': 4, 'مايو': 5, 'يونيو': 6, 'حزيران': 6,
  'يوليو': 7, 'تموز': 7, 'اغسطس': 8, 'أغسطس': 8, 'سبتمبر': 9, 'اكتوبر': 10, 'أكتوبر': 10,
  'نوفمبر': 11, 'ديسمبر': 12
};
const MONTH_ALT = Object.keys(MONTH_NAMES).join('|');
const DATE_NAME_RE = new RegExp('(\\d{1,2})\\s*(?:من\\s+)?(' + MONTH_ALT + ')');
const DATE_ISO_RE = /(\d{4})-(\d{1,2})-(\d{1,2})/;
const TIME_RE = /(?:الساعة|at)\s*(\d{1,2})\s*:\s*(\d{2})/;
const MERCHANT_RE = /(?:عند|لدى|at)\s+([^\n]+?)\s+يوم\s/;
const MERCHANT_ALT_RE = new RegExp('(?:عند|لدى)\\s+([^\\n،,;]+?)(?=\\s+(?:يوم|بتاريخ|بتاريخه|نهار|الساعة|المتاح|باستخدام|بسبب|للمزيد|' +
  '\\d{1,4}[-/.]\\d{1,2}|\\d{1,2}\\s*(?:' + MONTH_ALT + '))|[.,،;]|\\s*$)');
const CHANNEL_RE = /(?:باستخدام|عبر|عن\s+طريق)\s+([^\n]+?)\s+(?=عند\s|يوم\s|الساعة\s|المتاح|$)/;
const AVAILABLE_RE = /المتاح\s+([0-9][0-9,]*(?:\.[0-9]+)?)/;
const CONTINUATION_RE = /يوم|الساعة|المتاح|للمزيد|باستخدام|عبر|بطاقة|اتصل/;

const normalize = value => String(value ?? '')
  .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
  .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
  .replace(/\u066B/g, '.').replace(/\u066C/g, ',')
  .replace(/\u00A0/g, ' ')
  .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');

function findDate(tail) {
  const three = DATE3_RE.exec(tail);
  if (three) return three[1].length === 4
    ? { day: three[3], month: three[2], year: three[1] }
    : { day: three[1], month: three[2], year: three[3] };
  const two = DATE2_RE.exec(tail);
  if (two) return { day: two[1], month: two[2], year: two[3] || '' };
  const named = DATE_NAME_RE.exec(tail);
  if (named) return { day: named[1], month: String(MONTH_NAMES[named[2]]), year: '' };
  const iso = DATE_ISO_RE.exec(tail);
  if (iso) return { day: iso[3], month: iso[2], year: iso[1] };
  return null;
}

function resolveDate(dayText, monthText, yearText, today) {
  const build = (day, month, year) => {
    if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return '';
    const value = year + '-' + pad(month) + '-' + pad(day);
    const parsed = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : '';
  };
  const pick = (day, month) => {
    const d = Number(day), m = Number(month);
    if (yearText) {
      const raw = Number(yearText);
      return build(d, m, String(yearText).length <= 2 ? 2000 + raw : raw);
    }
    const currentYear = Number(String(today).slice(0, 4));
    if (!Number.isFinite(currentYear)) return '';
    const value = build(d, m, currentYear);
    if (!value) return '';
    return value > String(today) ? build(d, m, currentYear - 1) || value : value;
  };
  const day = Number(dayText), month = Number(monthText);
  return pick(day, month) || pick(month, day);
}

function ignoreReason(value) {
  if (/تم\s+الدخول/.test(value)) return 'رسالة تسجيل دخول — مش حركة بطاقة';
  if (/(?:ناسف|عتذر|لم يتم|مرفوض|مرفوضة|إتمام المعاملة|عدم كفاية الرصيد)/.test(value)) return 'معامل مرفوضة أو تنبيه من البنك — مش خصم';
  if (/كود|رمز\s+التحقق|\bOTP\b/i.test(value) && !/بطاقة/.test(value)) return 'كود تحقق — مش حركة بطاقة';
  if (/(?:تحويل|حوالة|إيداع|ايداع|لحساب)/.test(value) && !/بطاقة/.test(value)) return 'تحويل أو إيداع على الحساب — مش حركة بطاقة ائتمان';
  if (/نشكركم/.test(value) && !/بطاقة/.test(value)) return 'رسالة بنكية عامة — مش حركة بطاقة';
  if (!/بطاقة/.test(value)) return 'رسالة مش خاصة ببطاقة ائتمان';
  return 'نص غير معروف';
}

export function describeSms(item) {
  const currency = !item.currency || item.currency === 'EGP' ? 'جم' : item.currency;
  if (item.kind === 'payment') {
    return 'سداد بطاقة •••• ' + item.last4 + ' بمبلغ ' + item.amountText + ' ' + currency;
  }
  const verb = item.kind === 'refund' ? 'تم الاسترداد' : 'تم الخصم';
  return verb + ' ' + item.amountText + ' ' + currency + (item.merchant ? ' عند ' + item.merchant : '');
}

function parseChunk(chunk, context) {
  const pay = PAY_RE.exec(chunk);
  const head = pay ? null : HEAD_RE.exec(chunk);
  if (!pay && !head) return { error: ignoreReason(chunk) };
  const kind = pay ? 'payment' : (KIND_WORDS[head[1]] || 'purchase');
  const amountText = (pay ? pay[1] : head[2]).replace(/,/g, '');
  const last4 = pay ? pay[2] : head[3];
  if (!context.allowed.includes(last4)) {
    return { error: 'بطاقة •••• ' + last4 + ' خارج بطاقات المزامنة (' + context.allowed.join('، ') + ')' };
  }
  const tail = chunk.slice((pay || head)[0].length);
  const found = findDate(tail);
  let date = found ? resolveDate(found.day, found.month, found.year, context.today) : '';
  let dateNote = '';
  if (!date) {
    if (!context.fallbackDate && !context.today) return { error: 'لم أجد تاريخ العملية في الرسالة.' };
    date = context.fallbackDate || context.today;
    dateNote = context.fallbackDate ? 'sms' : 'today';
  }
  const timeMatch = pay ? null : TIME_RE.exec(tail);
  let time = timeMatch && Number(timeMatch[1]) <= 23 && Number(timeMatch[2]) <= 59
    ? pad(Number(timeMatch[1])) + ':' + pad(Number(timeMatch[2])) : '';
  if (!time && dateNote === 'sms' && context.fallbackTime) time = context.fallbackTime;
  const merchant = pay ? '' : (((MERCHANT_RE.exec(tail) || MERCHANT_ALT_RE.exec(tail) || [])[1] || '').trim().replace(/[\s.,;:،؛]+$/, ''));
  const channel = pay ? '' : ((CHANNEL_RE.exec(tail) || [])[1] || '').trim();
  const available = pay ? '' : ((AVAILABLE_RE.exec(tail) || [])[1] || '').replace(/,/g, '');
  const card = context.cards.find(c => c.last4 && c.last4 === last4) || null;
  let amountMinor = null;
  if (card) {
    try { amountMinor = minor(amountText, card.currency); }
    catch { return { error: 'مبلغ الرسالة غير مناسب لعملة البطاقة.' }; }
  } else if (!/^[0-9]+(?:\.[0-9]+)?$/.test(amountText)) {
    return { error: 'مبلغ غير صالح في الرسالة.' };
  }
  let availableMinor = null;
  if (available && card && /^[0-9]+(?:\.[0-9]+)?$/.test(available)) {
    try { availableMinor = minor(available, card.currency); } catch { availableMinor = null; }
  }
  const raw = chunk.trim().replace(/\s+/g, ' ');
  const key = [kind, last4, date, time || '00:00', Number(amountText), merchant.toLowerCase()].join('|');
  return {
    kind, amountText, amountMinor, last4, cardId: card?.id || '', currency: card?.currency || 'EGP',
    date, dateNote, time, merchant, channel, available, availableMinor, raw, key, duplicate: ''
  };
}

function balanceGaps(items) {
  const groups = new Map();
  for (const item of items) {
    if (!item.cardId || item.availableMinor == null || item.amountMinor == null || item.duplicate === 'repeated') continue;
    if (!groups.has(item.cardId)) groups.set(item.cardId, []);
    groups.get(item.cardId).push(item);
  }
  const gaps = [];
  for (const list of groups.values()) {
    list.sort((a, b) => (a.date + ' ' + (a.time || '99:99')).localeCompare(b.date + ' ' + (b.time || '99:99')));
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1], item = list[i];
      const direction = item.kind === 'payment' || item.kind === 'refund' ? 1 : -1;
      const expected = prev.availableMinor + direction * item.amountMinor;
      if (expected === item.availableMinor) continue;
      gaps.push({
        cardId: item.cardId, last4: item.last4, currency: item.currency,
        date: item.date, time: item.time, prevDate: prev.date, prevTime: prev.time,
        actual: item.availableMinor, expected, diff: item.availableMinor - expected,
        kind: item.kind, label: describeSms(item)
      });
    }
  }
  return gaps;
}

export function parseBankMessages(input, { cards = [], existing = [], today, dateFilter = '', allowedLast4 = SYNC_LAST4, messages = null } = {}) {
  if (!today) throw new Error('تاريخ اليوم مطلوب لتحليل الرسائل.');
  const ranges = [];
  let text = '';
  if (Array.isArray(messages) && messages.length) {
    const parts = [];
    let offset = 0;
    for (const entry of messages) {
      const body = normalize(entry?.body);
      if (!body.trim()) continue;
      parts.push(body);
      ranges.push({ start: offset, end: offset + body.length, date: entry.date || '', time: entry.time || '' });
      offset += body.length + 1;
    }
    text = parts.join('\n');
  } else {
    text = normalize(input);
  }
  const positions = [];
  for (const re of [START_RE, PAY_START_RE]) {
    re.lastIndex = 0;
    let found;
    while ((found = re.exec(text))) positions.push(found.index);
  }
  const starts = [...new Set(positions)].sort((a, b) => a - b);
  const chunks = [];
  if (!starts.length) {
    if (text.trim()) chunks.push({ text: text.trim(), from: 0, leading: true });
  } else {
    const lead = text.slice(0, starts[0]).trim();
    if (lead) chunks.push({ text: lead, from: 0, leading: true });
    for (let i = 0; i < starts.length; i++) {
      chunks.push({ text: text.slice(starts[i], starts[i + 1] ?? text.length), from: starts[i], leading: false });
    }
  }
  const items = [];
  const ignored = [];
  const seen = new Set();
  let scanned = 0;
  for (const chunk of chunks) {
    const raw = chunk.text.trim();
    if (!raw) continue;
    if (chunk.leading) {
      if (raw.length >= 4) ignored.push({ raw: raw.slice(0, 300), reason: ignoreReason(raw) });
      continue;
    }
    scanned += 1;
    const range = ranges.find(r => chunk.from >= r.start && chunk.from < r.end);
    const context = {
      cards, today, allowed: allowedLast4,
      fallbackDate: range?.date || '', fallbackTime: range?.time || ''
    };
    const [first, ...rest] = raw.split('\n');
    let body = first;
    const extras = [];
    for (const line of rest) {
      const value = line.trim();
      if (!value) continue;
      if (CONTINUATION_RE.test(value)) body += ' ' + value;
      else extras.push(value);
    }
    const parsed = parseChunk(body, context);
    if (parsed.error) ignored.push({ raw: body.slice(0, 300), reason: parsed.error });
    else {
      if (seen.has(parsed.key)) parsed.duplicate = 'repeated';
      seen.add(parsed.key);
      items.push(parsed);
    }
    for (const value of extras) if (value.length >= 4) ignored.push({ raw: value.slice(0, 300), reason: ignoreReason(value) });
  }
  const matchedTotal = items.length;
  const allGaps = balanceGaps(items);
  const list = dateFilter ? items.filter(item => item.date === dateFilter) : items;
  const gaps = dateFilter ? allGaps.filter(gap => gap.date === dateFilter) : allGaps;
  const live = existing.filter(record => !record.deleted);
  const imported = new Map();
  for (const record of live) if (record.smsKey) imported.set(record.smsKey, record);
  const result = list.map((item, index) => {
    if (!item.duplicate) {
      if (imported.has(item.key)) item.duplicate = 'imported';
      else if (item.cardId && item.amountMinor !== null && live.some(record => record.card === item.cardId &&
        record.date === item.date && record.amount === item.amountMinor && record.type === item.kind &&
        String(record.merchant || '').trim().toLowerCase() === item.merchant.toLowerCase())) item.duplicate = 'existing';
    }
    return { ...item, index };
  });
  return { items: result, ignored, matchedTotal, scanned: scanned || items.length, read: ranges.length, gaps };
}
