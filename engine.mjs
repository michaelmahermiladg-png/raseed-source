const legacyCategories = new Map([
  ['groceries','سوبر ماركت'],['restaurants','مطاعم'],['fuel','بنزين'],
  ['car expenses','مصاريف السيارة'],['medical','صحة وأدوية'],['shopping','تسوق'],
  ['electronics','إلكترونيات'],['education','تعليم'],['subscriptions','اشتراكات'],['others','أخرى']
]);
export const EXTRA_CATEGORIES = ['خضار وفاكهة','مواصلات','فواتير ومرافق'];
export const CATEGORIES = ['بنزين','خضار وفاكهة','سوبر ماركت',
  ...[...legacyCategories.values()].filter(name=>name!=='بنزين'&&name!=='سوبر ماركت'),
  ...EXTRA_CATEGORIES.slice(1)];
export const arabicCategory = name => legacyCategories.get(name.trim().toLowerCase()) ?? name.trim();
export const TYPES = {
  purchase:'شراء عادي', installment:'شراء بالتقسيط', cash:'سحب نقدي', payment:'سداد البطاقة',
  refund:'استرداد', cashback:'استرداد نقدي', fee:'رسوم بنكية', interest:'فوائد', adjustment:'تسوية الرصيد'
};
const spend = new Set(['purchase','installment','cash','fee','interest','refund','cashback']);
const purchasing = new Set(['purchase','installment']);
const credit = new Set(['refund','cashback','payment']);
const days = 86400000;
const iso = d => d.toISOString().slice(0,10);
const byDate = (a,b) => a.localeCompare(b);

export function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
}
export function dayInMonth(date, offset, day) {
  const [year, month] = date.split('-').map(Number);
  const start = new Date(Date.UTC(year, month-1+offset,1));
  const end = new Date(Date.UTC(year, month+offset,0)).getUTCDate();
  start.setUTCDate(Math.min(day || end,end));
  return iso(start);
}
export const distance = (a,b) => Math.round((Date.parse(b)-Date.parse(a))/days);
export const nextDay = date => iso(new Date(Date.parse(date)+days));
export function cycle(date, card) {
  const close = dayInMonth(date,0,card.closeDay);
  const closing = date <= close ? close : dayInMonth(date,1,card.closeDay);
  return { close:closing, due:dayInMonth(closing,card.dueOffset,card.dueDay) };
}

export function formatMoney(amount, currency) {
  const fmt = new Intl.NumberFormat('ar-EG-u-nu-latn', {
    style:'currency', currency, currencyDisplay:'code', minimumFractionDigits:0,
    maximumFractionDigits: digits(currency)
  });
  return fmt.format(amount / 10**digits(currency));
}
export function digits(currency) {
  // Use the ISO fraction digits selected by the formatter.
  return new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits;
}
export function minor(value, currency, { signed=false }={}) {
  const input = String(value ?? '').trim().replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15)).replace('٫','.');
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(input);
  const places = digits(currency);
  if (!match || (match[1] && !signed) || (match[3]?.length || 0) > places) {
    throw new Error('أدخل مبلغًا صحيحًا حسب عدد الخانات العشرية للعملة.');
  }
  const result = Number(match[2] + (match[3] || '').padEnd(places,'0')) * (match[1] ? -1 : 1);
  if (!Number.isSafeInteger(result) || Math.abs(result) > 1e12) throw new Error('المبلغ خارج النطاق المدعوم.');
  return result;
}
export const major = (n,currency) => (n / 10**digits(currency)).toFixed(digits(currency));

export function schedule({ amount, term, firstDue, mode, rate, fees, actual }) {
  const rows = [];
  const flatInterest = mode === 'flat' ? Math.round(amount*rate*term/1200) : 0;
  const monthlyRate = rate/1200;
  const annuity = mode==='reducing' && monthlyRate
    ? Math.round(amount*monthlyRate / -Math.expm1(-term*Math.log1p(monthlyRate))) : 0;
  let outstanding = amount;
  for (let i=0;i<term;i++) {
    const part = total => Math.floor(total*(i+1)/term)-Math.floor(total*i/term);
    const interest = mode==='reducing' ? Math.round(outstanding*monthlyRate) : part(flatInterest);
    const fee = part(fees);
    const proposed = actual ? actual-interest-fee : (annuity ? Math.max(0,annuity-interest) : part(amount));
    if (actual && proposed<0) throw new Error('قيمة القسط الفعلية أقل من فوائد أو رسوم أحد الأقساط.');
    const principal = i===term-1 ? outstanding : Math.min(outstanding,proposed);
    const total = principal+interest+fee;
    if (actual && ((i<term-1 && total!==actual) || (i===term-1 && Math.abs(total-actual)>term))) {
      throw new Error('القسط الفعلي لا يطابق أصل المبلغ والفائدة والرسوم. استخدم جدول البنك عند وجود فرق أكبر من فروق التقريب.');
    }
    outstanding -= principal;
    rows.push({due:dayInMonth(firstDue,i,Number(firstDue.slice(-2))),principal,interest,fee});
  }
  return rows;
}

export const effective = t => t.posting || t.date;
export const signedAmount = t => credit.has(t.type) ? -t.amount : t.amount;
export function transactionState(t, asOf=today()) {
  if (t.status==='cancelled') return 'cancelled';
  if (t.date>asOf) return 'scheduled';
  if (t.status==='pending' || effective(t)>asOf || (t.type==='payment' && !t.posting)) return 'pending';
  return 'posted';
}
export const holdsCredit = (t,card,asOf=today()) =>
  card.pendingHold && transactionState(t,asOf)==='pending' && signedAmount(t)>0;
export const active = t => !t.deleted && t.status!=='cancelled';
export const isSpending = t => active(t) && spend.has(t.type) && signedAmount(t)>0;
export const getPlan = (data,t) => data.plans.find(p=>p.source===t.id);
export const planRowAmount = r => r.principal+r.interest+r.fee;
function installmentClose(due, card, converted) {
  const close = dayInMonth(due,-card.dueOffset,card.closeDay);
  if (close >= converted && close < due) return close;
  const conversionClose = cycle(converted,card).close;
  return conversionClose < due ? conversionClose : due;
}

export function evaluate(data, card, asOf=today()) {
  const transactions = data.transactions.filter(t=>t.card===card.id && active(t));
  const events = [];
  const pending = [];
  let pendingHold = 0;
  let futurePrincipal = 0;
  const add = (time, order, entry) => events.push({time,order,...entry});
  const charge = (id, amount, time, close, due, details={}) => {
    if (amount) add(time,1,{kind:'charge',item:{id,time,close,due,amount,remaining:amount,...details}});
  };
  if (card.opening) {
    const {close,due} = cycle(card.openDate,card);
    if (card.opening>0) charge('opening',card.opening,card.openDate,close,due,{label:'رصيد افتتاحي'});
    else add(card.openDate,2,{kind:'credit',id:'opening',amount:-card.opening});
  }
  const rows = [];
  for (const t of transactions) {
    const posted = effective(t);
    const {close,due} = cycle(posted,card);
    const amount = signedAmount(t);
    if (transactionState(t,asOf)!=='posted') {
      if (holdsCredit(t,card,asOf)) pendingHold += amount;
      if (amount>0) {
        const projected = cycle(posted<asOf ? asOf : posted,card);
        pending.push({amount,due:t.due || projected.due,projected:true});
      }
      continue;
    }
    const plan = getPlan(data,t);
    if (amount<0) {
      add(posted,2,{kind:'credit',id:t.id,amount:-amount,manual:t.allocations || {}});
    } else if (!plan || plan.converted>posted) {
      charge(t.id,amount,posted,close,t.due || due,{label:t.merchant || TYPES[t.type]});
    }
    if (!plan) continue;
    const converted = plan.converted;
    if (converted>posted) add(converted,2,{kind:'credit',id:'conversion:'+t.id,amount,target:t.id});
    let accelerated = 0;
    plan.rows.forEach((r,i)=>{
      const rowClose = installmentClose(r.due,card,converted);
      if (plan.settlement && rowClose>plan.settlement.date) {
        accelerated += r.principal;
        return;
      }
      const row = {...r,id:plan.id+':'+i,number:i+1,close:rowClose,plan:plan.id};
      rows.push(row);
      charge(row.id,planRowAmount(row),rowClose,rowClose,row.due,{plan:plan.id,label:t.merchant});
      if (converted<=asOf && rowClose>asOf) futurePrincipal+=r.principal;
    });
    if (plan.settlement) {
      const date = plan.settlement.date;
      const bill = cycle(date,card);
      const row = {id:plan.id+':settlement',number:'تسوية',close:bill.close,due:bill.due,
        principal:accelerated,fee:plan.settlement.fee,interest:0,plan:plan.id};
      rows.push(row);
      charge(row.id,planRowAmount(row),date,bill.close,bill.due,{plan:plan.id,label:t.merchant});
      if (converted<=asOf && date>asOf) futurePrincipal+=accelerated;
    }
  }

  const actual = data.statements.filter(s=>s.card===card.id);
  const closures = new Set(actual.map(s=>s.close));
  events.forEach(e=>{ if(e.item) closures.add(e.item.close); });
  for (const close of closures) add(close,3,{kind:'closing'});
  events.sort((a,b)=>byDate(a.time,b.time)||a.order-b.order);
  const items = [];
  const statements = [];
  const allocations = {};
  let balanceCredit = 0;
  let ignoredManual = 0;
  const ordered = (time, tieTarget) => [...items].sort((a,b)=>{
    if (tieTarget) {
      const priority = Number(b.id===tieTarget)-Number(a.id===tieTarget);
      if (priority) return priority;
    }
    const issueOrder = Number(b.close<=time)-Number(a.close<=time);
    return issueOrder || (card.allocation==='installments' ? Number(Boolean(b.plan))-Number(Boolean(a.plan)) : 0)
      || byDate(a.due,b.due) || byDate(a.time,b.time);
  });
  function apply(item,value,id) {
    const used = Math.min(item.remaining,value);
    item.remaining -= used;
    if (id && used) allocations[id][item.id] = (allocations[id][item.id] || 0) + used;
    return used;
  }
  function consume(amount,time,id,target,manual={}) {
    for (const [key,value] of Object.entries(manual)) {
      const item = items.find(i=>i.id===key);
      const used = item ? apply(item,Math.min(amount,value),id) : 0;
      ignoredManual += value-used;
      amount -= used;
    }
    for (const item of ordered(time,target)) {
      amount -= apply(item,amount,id);
      if (!amount) break;
    }
    return amount;
  }

  for (const event of events) {
    if(event.time>asOf) break;
    if(event.kind==='charge') {
      const item = event.item;
      items.push(item);
      balanceCredit -= apply(item,balanceCredit);
    } else if(event.kind==='credit') {
      allocations[event.id] = {};
      balanceCredit += consume(event.amount,event.time,event.id,event.target,event.manual);
    } else {
      const closedItems = items.filter(i=>i.close<=event.time);
      const computed = closedItems.reduce((n,i)=>n+i.remaining,0)-balanceCredit;
      const override = actual.find(s=>s.close===event.time);
      const diff = override ? override.amount-computed : 0;
      const due = override?.due || dayInMonth(event.time,card.dueOffset,card.dueDay);
      if (override?.due) {
        closedItems.filter(i=>i.close===event.time && !i.plan).forEach(i=>{i.due=due;});
      }
      if(diff>0) {
        const id = 'statement:'+event.time;
        items.push({id,time:event.time,close:event.time,due,amount:diff,remaining:diff,label:'فرق كشف البنك'});
        balanceCredit -= apply(items.at(-1),balanceCredit);
      } else if(diff<0) {
        let correction=-diff;
        for (const item of ordered(event.time).filter(i=>i.close<=event.time)) correction-=apply(item,correction);
        balanceCredit+=correction;
      }
      const snapshot = items.filter(i=>i.close<=event.time && i.remaining>0)
        .map(i=>({id:i.id,remaining:i.remaining}));
      const amount = override?.amount ?? computed;
      const minimum = override?.minimum ?? Math.max(card.minFixed, Math.round(Math.max(0,amount)*card.minRate/100));
      statements.push({close:event.time,due,computed,amount,diff,minimum:Math.min(Math.max(0,amount),minimum),snapshot});
    }
  }

  const indexed = new Map(items.map(i=>[i.id,i]));
  for (const s of statements) {
    s.remaining = s.snapshot.reduce((n, entry)=>n+Math.min(entry.remaining,indexed.get(entry.id)?.remaining ?? 0),0);
    s.paid = Math.max(0,s.amount-s.remaining);
  }
  const bookedRows = rows.map(row=>{
    const total=planRowAmount(row);
    const remaining=indexed.get(row.id)?.remaining ?? total;
    return {...row,total,remaining,paid:total-remaining};
  });
  const sum = (list, value) => list.reduce((n,x)=>n+value(x),0);
  const remaining = i=>i.remaining;
  const dueItems = items.filter(i=>i.close<=asOf && i.remaining>0);
  const billed = sum(dueItems,remaining);
  const overdue = sum(dueItems.filter(i=>i.due<asOf),remaining);
  const unbilled = sum(items.filter(i=>i.close>asOf),remaining);
  const next = dueItems.map(i=>i.due).sort().find(d=>d>=asOf) || '';
  const future = bookedRows.filter(r=>r.close>asOf && !indexed.has(r.id));
  const futureAmount = sum(future,remaining);
  const month = asOf.slice(0,7);
  const approved = transactions.filter(t=>transactionState(t,asOf)==='posted');
  const purchases = sum(approved.filter(t=>purchasing.has(t.type)&&t.date.slice(0,7)===month),t=>t.amount);
  const payments = sum(approved.filter(t=>t.type==='payment'&&t.posting.slice(0,7)===month),t=>t.amount);
  const limit = [...card.limits].filter(x=>x.date<=asOf).sort((a,b)=>byDate(a.date,b.date)).at(-1)?.value ?? 0;
  const creditUsage = {
    opening:0, movements:0, installments:card.reserve==='principal' ? futurePrincipal : 0, reconciliation:0
  };
  for (const item of items) {
    if (item.id==='opening') creditUsage.opening += item.remaining;
    else if (item.plan) creditUsage.installments += item.remaining;
    else if (item.id.startsWith('statement:')) creditUsage.reconciliation += item.remaining;
    else creditUsage.movements += item.remaining;
  }
  const netUsed = sum(Object.values(creditUsage),amount=>amount)+pendingHold-balanceCredit;
  const used = Math.max(0,netUsed);
  const history = Array.from({length:6},(_,i)=>{
    const key = dayInMonth(asOf,i-5,1).slice(0,7);
    return {month:key,spent:sum(approved.filter(t=>spend.has(t.type)&&t.date.slice(0,7)===key),signedAmount)};
  });
  const forecastItems = [
    ...items.filter(i=>i.remaining>0).map(i=>({due:i.due,amount:i.remaining,plan:!!i.plan,estimated:i.close>asOf})),
    ...future.map(r=>({due:r.due,amount:r.remaining,plan:true,estimated:true})),...pending
  ].sort((a,b)=>byDate(a.due,b.due));
  let advance = balanceCredit;
  const forecast = forecastItems.map(i=>{
    const covered = Math.min(advance,i.amount);
    advance -= covered;
    return {...i,amount:i.amount-covered};
  });
  return {
    card,limit,used,available:limit-netUsed,utilization:limit ? used*100/limit : 0,
    outstanding:billed+unbilled+futureAmount-balanceCredit,statement:statements.at(-1)?.amount ?? 0,
    billed,overdue,unbilled,next,nextAmount:sum(dueItems.filter(i=>i.due===next),remaining),
    installmentBalance:sum(bookedRows,remaining),
    monthlyInstallments:sum(bookedRows.filter(r=>r.due.slice(0,7)===month),r=>r.total),
    purchases,payments,pendingHold,balanceCredit,creditUsage,statements,items,rows:bookedRows,forecast,history,allocations,ignoredManual
  };
}


export function nextObligation(metrics, asOf=today()) {
  const dates=new Map();
  for(const {forecast} of metrics) {
    for(const item of forecast) {
      if(item.due<asOf||item.amount<=0) continue;
      const due=dates.get(item.due)??{due:item.due,amount:0,estimated:false};
      due.amount+=item.amount;
      due.estimated=due.estimated||Boolean(item.estimated||item.projected);
      dates.set(item.due,due);
    }
  }
  const first=[...dates.keys()].sort()[0];
  if(first) return dates.get(first);
  const upcoming=metrics.map(m=>cycle(asOf,m.card).due).sort()[0];
  return upcoming?{due:upcoming,amount:0,estimated:true}:null;
}

export function amountDueForMonth(data, card, paymentDate, asOf=paymentDate, excludedPaymentId) {
  const monthEnd = dayInMonth(paymentDate,0,0);
  const transactions = excludedPaymentId
    ? data.transactions.filter(t=>t.id!==excludedPaymentId)
    : data.transactions;
  const {items,rows,balanceCredit} = evaluate({...data,transactions},card,asOf);
  const booked = new Set(items.map(item=>item.id));
  // Future installment rows can be due this month even if their statement is still open.
  const due = [...items,...rows.filter(row=>!booked.has(row.id))]
    .reduce((total,item)=>item.due<=monthEnd ? total+item.remaining : total,0);
  return Math.max(0,due-balanceCredit);
}
