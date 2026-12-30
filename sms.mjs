import { minor } from './engine.mjs';

const pad = n => String(n).padStart(2, '0');
const KIND_WORDS = {
  'خصم': 'purchase', 'شراء': 'purchase', 'سحب': 'cash',
  'استرداد': 'refund', 'رد': 'refund', 'إضافة': 'refund', 'اضافة': 'refund', 'إضافه': 'refund', 'اضافه': 'refund',
  'سداد': 'payment', 'دفع': 'payment'
};
const PALETTE = 'خصم|سحب|شراء|استرداد|رد|إضافة|اضافة|إضافه|اضافه|سداد|دفع';
const START_RE = new RegExp('تمت?\\s+(?:' + PALETTE + ')\\s', 'g');
const HEAD_RE = new RegExp('^تمت?\\s+(' + PALETTE + ')\\s+(?:مبلغ\\s+|بمبلغ\\s+|قيمة\\s+)?([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(?:جم|جنيه|جنية|ج\\.م|EGP)?\\s*(?:من|على|في|إلى|لـ)?\\s*بطاقة(?:(?!تمت?\\s)[\\s\\S]){0,40}?رقم\\s+(\\d{4})');
const DATE_RE = /(?:يوم|بتاريخ)\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?:\s*[-/.]\s*(\d{2,4}))?/;
const TIME_RE = /(?:الساعة|at)\s*(\d{1,2})\s*:\s*(\d{2})/;
const MERCHANT_RE = /(?:عند|لدى|at)\s+([^\n]+?)\s+يوم\s/;
const CHANNEL_RE = /(?:باستخدام|عبر|عن\s+طريق)\s+([^\n]+?)\s+(?=عند\s|يوم\s|الساعة\s|المتاح|$)/;
const AVAILABLE_RE = /المتاح\s+([0-9][0-9,]*(?:\.[0-9]+)?)/;
const CONTINUATION_RE = /يوم|الساعة|المتاح|للمزيد|باستخدام|عبر|بطاقة|اتصل/;

const normalize = value => String(value ?? '')
  .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
  .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
  .replace(/\u066B/g, '.').replace(/\u066C/g, ',')
  .replace(/\u00A0/g, ' ')
  .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');

function resolveDate(dayText, monthText, yearText, today) {
  const day = Number(dayText), month = Number(monthText);
  if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return null;
  const build = year => year + '-' + pad(month) + '-' + pad(day);
  const valid = value => {
    const parsed = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (yearText) {
    const raw = Number(yearText);
    const year = yearText.length <= 2 ? 2000 + raw : raw;
    const value = build(year);
    return valid(value) ? value : null;
  }
  const currentYear = Number(String(today).slice(0, 4));
  let value = build(currentYear);
  if (!valid(value)) return null;
  if (value > today) {
    value = build(currentYear - 1);
    if (!valid(value)) return null;
  }
  return value;
}

function parseChunk(chunk, context) {
  const head = HEAD_RE.exec(chunk);
  if (!head) return { error: 'صيغة الرسالة غير مدعومة.' };
  const kind = KIND_WORDS[head[1]] || 'purchase';
  const amountText = head[2].replace(/,/g, '');
  const last4 = head[3];
  const tail = chunk.slice(head[0].length);
  const dateMatch = DATE_RE.exec(tail);
  if (!dateMatch) return { error: 'لم أجد تاريخ العملية في الرسالة.' };
  const date = resolveDate(dateMatch[1], dateMatch[2], dateMatch[3], context.today);
  if (!date) return { error: 'تاريخ الرسالة غير صالح.' };
  const timeMatch = TIME_RE.exec(tail);
  const time = timeMatch && Number(timeMatch[1]) <= 23 && Number(timeMatch[2]) <= 59
    ? pad(Number(timeMatch[1])) + ':' + pad(Number(timeMatch[2])) : '';
  const merchant = ((MERCHANT_RE.exec(tail) || [])[1] || '').trim().replace(/[\s.,;:،؛]+$/, '');
  const channel = ((CHANNEL_RE.exec(tail) || [])[1] || '').trim();
  const available = ((AVAILABLE_RE.exec(tail) || [])[1] || '').replace(/,/g, '');
  const card = context.cards.find(c => c.last4 && c.last4 === last4) || null;
  let amountMinor = null;
  if (card) {
    try { amountMinor = minor(amountText, card.currency); }
    catch { return { error: 'مبلغ الرسالة غير مناسب لعملة البطاقة.' }; }
  } else if (!/^[0-9]+(?:\.[0-9]+)?$/.test(amountText)) {
    return { error: 'مبلغ غير صالح في الرسالة.' };
  }
  const raw = chunk.trim().replace(/\s+/g, ' ');
  const key = [kind, last4, date, time || '00:00', Number(amountText), merchant.toLowerCase()].join('|');
  return {
    kind, amountText, amountMinor, last4, cardId: card?.id || '', currency: card?.currency || 'EGP',
    date, time, merchant, channel, available, raw, key, duplicate: ''
  };
}

export function parseBankMessages(input, { cards = [], existing = [], today, dateFilter = '' } = {}) {
  if (!today) throw new Error('تاريخ اليوم مطلوب لتحليل الرسائل.');
  const text = normalize(input);
  const starts = [];
  START_RE.lastIndex = 0;
  let found;
  while ((found = START_RE.exec(text))) starts.push(found.index);
  const chunks = [];
  if (!starts.length) {
    if (text.trim()) chunks.push({ text: text.trim(), leading: true });
  } else {
    const lead = text.slice(0, starts[0]).trim();
    if (lead) chunks.push({ text: lead, leading: true });
    for (let i = 0; i < starts.length; i++) {
      chunks.push({ text: text.slice(starts[i], starts[i + 1] ?? text.length), leading: false });
    }
  }
  const context = { cards, today };
  const items = [];
  const ignored = [];
  const seen = new Set();
  for (const chunk of chunks) {
    const raw = chunk.text.trim();
    if (!raw) continue;
    if (chunk.leading) {
      if (raw.length >= 4) ignored.push({ raw: raw.slice(0, 300), reason: 'نص غير معروف' });
      continue;
    }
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
    for (const value of extras) if (value.length >= 4) ignored.push({ raw: value.slice(0, 300), reason: 'نص غير معروف' });
  }
  const matchedTotal = items.length;
  const list = dateFilter ? items.filter(item => item.date === dateFilter) : items;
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
  return { items: result, ignored, matchedTotal };
}
