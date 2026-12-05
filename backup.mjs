import { migrateData } from './store.mjs';
import { TYPES, evaluate } from './engine.mjs';
import { states, modes, paymentKinds, sum } from './ui.mjs';

const invalid=()=>new Error('الملف ليس نسخة صالحة من رصيد أو يحتوي على سجلات غير متسقة.');
const require=(result)=>{if(!result) throw invalid();};
const string=(s,cap=1024)=>typeof s==='string'&&s.length<=cap;
const unique=values=>new Set(values).size===values.length;
const date=s=>string(s,10)&&/^\d{4}-\d\d-\d\d$/.test(s)&&new Date(s).toJSON()?.slice(0,10)===s&&s>='1901-01-01'&&s<='2199-12-31';
const bound=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const rate=(n,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max;
const amounts=(n,negative=false)=>bound(n,negative?-1e12:0,1e12);
const object=o=>o&&typeof o==='object'&&!Array.isArray(o);
const uid=x=>string(x,100)&&/^[a-zA-Z0-9-]+$/.test(x);
const reminderAt=s=>string(s,20)&&/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(s)&&Number.isFinite(Date.parse(s));

export async function readBackup(file) {
  if(!file||file.size>16*1024*1024) throw new Error('اختر ملف نسخة احتياطية لا يتجاوز 16 ميغابايت.');
  let data;
  try {data=JSON.parse(await file.text());}
  catch {throw invalid();}
  require(object(data)&&data.version===1);
  for(const group of ['cards','transactions','plans','statements','categories','audit']) {
    require(Array.isArray(data[group]));
  }
  const s=data.settings;
  require(object(s)&&Array.isArray(s.thresholds)&&s.thresholds.length===3&&s.thresholds.every(x=>bound(x,1,100))&&
    s.thresholds[0]<s.thresholds[1]&&s.thresholds[1]<s.thresholds[2]&&bound(s.horizon,1,36)&&bound(s.reminderDays,0,30)&&typeof s.notifications==='boolean');
  require(data.categories.every(x=>x&&string(x,100))&&unique(data.categories));
  if(data.reminders!==undefined) {
    require(Array.isArray(data.reminders)&&data.reminders.length<=2000&&
      data.reminders.every(r=>object(r)&&uid(r.id)&&string(r.title,200)&&r.title.trim()&&reminderAt(r.at)&&
        (!r.note||string(r.note,700))&&(r.deleted===undefined||typeof r.deleted==='boolean'))&&
      unique(data.reminders.map(r=>r.id)));
  }
  for(const card of data.cards) {
    require(object(card)&&uid(card.id)&&string(card.name,100)&&string(card.bank,100)&&
      string(card.last4,4)&&(!card.last4||/^\d{4}$/.test(card.last4))&&string(card.currency,3)&&/^[A-Z]{3}$/.test(card.currency)&&
      bound(card.closeDay,0,31)&&bound(card.dueDay,1,31)&&bound(card.dueOffset,0,2)&&rate(card.minRate,100)&&
      amounts(card.minFixed)&&amounts(card.opening,true)&&date(card.openDate)&&Array.isArray(card.limits)&&card.limits.length&&
      card.limits.every(x=>object(x)&&date(x.date)&&amounts(x.value)&&x.value>0)&&unique(card.limits.map(r=>r.date))&&
      ['principal','billed'].includes(card.reserve)&&['oldest','installments'].includes(card.allocation)&&typeof card.pendingHold==='boolean');
  }
  const cards=new Set(data.cards.map(c=>c.id));
  for(const t of data.transactions) {
    require(object(t)&&uid(t.id)&&cards.has(t.card)&&Object.hasOwn(TYPES,t.type)&&date(t.date)&&
      (!t.posting||(date(t.posting)&&t.posting>=t.date))&&Object.hasOwn(states,t.status)&&amounts(t.amount,t.type==='adjustment')&&
      t.amount!==0&&string(t.merchant,100)&&string(t.category,100)&&string(t.notes,700)&&(!t.due||date(t.due))&&
      (!t.paymentKind||Object.hasOwn(paymentKinds,t.paymentKind))&&(!t.method||string(t.method,80))&&
      (t.paymentMonth==null||(t.type==='payment'&&string(t.paymentMonth,7)&&date(t.paymentMonth+'-01'))));
    if(t.allocations) require(object(t.allocations)&&Object.entries(t.allocations).every(([key,value])=>
      /^[\da-zA-Z:-]{1,120}$/.test(key)&&amounts(value))&&sum(Object.values(t.allocations),x=>x)<=t.amount);
  }
  const tx=new Map(data.transactions.map(t=>[t.id,t]));
  for(const p of data.plans) {
    require(object(p)&&uid(p.id)&&tx.get(p.source)?.type==='installment'&&p.amount===tx.get(p.source).amount&&
      date(p.converted)&&p.converted>=(tx.get(p.source).posting||tx.get(p.source).date)&&date(p.firstDue)&&Object.hasOwn(modes,p.mode)&&
      bound(p.term,1,120)&&rate(p.rate,100)&&amounts(p.fees)&&amounts(p.actual)&&Array.isArray(p.rows)&&p.rows.length===p.term&&
      p.rows.every((r,i)=>object(r)&&date(r.due)&&r.due>=p.converted&&(!i||r.due>p.rows[i-1].due)&&amounts(r.principal)&&amounts(r.interest)&&amounts(r.fee))&&
      sum(p.rows,x=>x.principal)===p.amount&&(!p.settlement||(object(p.settlement)&&date(p.settlement.date)&&p.settlement.date>=p.converted&&amounts(p.settlement.fee))));
  }
  for(const s of data.statements) {
    require(object(s)&&cards.has(s.card)&&date(s.close)&&(!s.due||(date(s.due)&&s.due>=s.close))&&amounts(s.amount,true)&&
      (s.minimum==null||amounts(s.minimum)));
  }
  require(cards.size===data.cards.length&&tx.size===data.transactions.length&&unique(data.plans.map(p=>p.id))&&
    unique(data.plans.map(p=>p.source))&&unique(data.statements.map(s=>s.card+s.close))&&
    data.plans.length===data.transactions.filter(t=>t.type==='installment').length);
  require(data.audit.every(a=>object(a)&&uid(a.id)&&string(a.action,250)&&string(a.detail,1000)&&
    string(a.time,35)&&Number.isFinite(Date.parse(a.time))));
  const {cards:validCards,transactions,plans,statements,reminders,categories,audit,settings}=data;
  const validated=migrateData({version:data.version,schemaVersion:data.schemaVersion,cards:validCards,transactions,plans,statements,
    reminders:reminders||[],categories,audit,categoryLocale:data.categoryLocale,settings:{...settings,notifications:false}});
  // Evaluate a candidate backup before any live records are replaced.
  validCards.forEach(c=>evaluate(validated,c));
  return validated;
}
