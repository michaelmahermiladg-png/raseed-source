import { cycle, effective, TYPES, signedAmount, dayInMonth, distance, today, getPlan, transactionState, holdsCredit, isSpending, nextObligation } from './engine.mjs';
import { h, icon, btn, actions, money, dateText, monthText, tag, empty, table, page, panel, select, input, states, modes, paymentKinds, sum } from './ui.mjs';
import { SYNC_LAST4, describeSms } from './sms.mjs';

export const pages = {
  dashboard:['نظرة عامة','dashboard'],cards:['البطاقات','card'], transactions:['الحركات','arrows'],
  installments:['الأقساط','layers'],payments:['السداد','wallet'],statements:['كشوف الحساب','file'],
  forecast:['الالتزامات الشهرية','chart'], alerts:['التنبيهات','bell'], reminders:['التذكيرات','clock'], sync:['مزامنة الرسائل','download'], settings:['الإعدادات','settings']
};
const add=(text,action,id='')=>btn(text,action,id,'primary','plus');
const link=(text,action,id='')=>btn(text,action,id,'text-button small');
const lookup=(data,id)=>data.cards.find(c=>c.id===id);
const percent=x=>x.toFixed(1).replace(/\.0$/,'')+'%';
const badgeStyle=(value,limits)=>value>=limits[2]?'bad':value>=limits[0]?'warn':'';
function meter(value,limits) {
  const shade=value>=limits[2]?'bad':value>=limits[1]?'warn':'';
  return '<div class="meter" role="meter" aria-label="استخدام الحد الائتماني" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+Math.min(100,Math.round(value))+'"><i class="'+shade+'" style="width:'+Math.min(100,value)+'%"></i></div>';
}
function metric(title,value,symbol,detail='',extra='') {
  return '<div class="metric"><div class="metric-head"><span>'+h(title)+'</span><span class="metric-icon">'+icon(symbol)+'</span></div><strong>'+value+'</strong><small>'+detail+'</small>'+extra+'</div>';
}
function creditTile(m,settings,details=false) {
  const {card}=m;
  const c=card.currency;
  return '<article class="card-tile"><div class="card-top"><div><h2>'+h(card.name)+'</h2><p>'+h(card.bank)+(card.last4?' <bdi>•••• '+h(card.last4)+'</bdi>':'')+'</p></div><span class="metric-icon">'+icon('card')+'</span></div>'+
    '<div class="split"><span>الحد المتاح</span><strong>'+money(m.available,c)+'</strong></div>'+meter(m.utilization,settings.thresholds)+
    '<div class="card-meta"><span>الحد الائتماني '+money(m.limit,c)+'</span>'+tag(percent(m.utilization),badgeStyle(m.utilization,settings.thresholds))+'</div>'+
    (m.available>m.limit?'<div class="card-meta"><span>رصيد دائن متاح</span>'+money(m.available-m.limit,c)+'</div>':'')+
    (details?'<div class="card-meta"><span>الإغلاق '+(card.closeDay || 'آخر يوم')+'</span><span>السداد يوم '+h(card.dueDay)+'</span></div>':'')+
    actions(details?link('تعديل','card',card.id):link('نظرة على البطاقة','scope',card.id),
      details?link('تعديل الحد','limit',card.id):'',details?link('سجل الحد','limits',card.id):'')+'</article>';
}
function graph(months,currency) {
  const max=Math.max(1,...months.flatMap(x=>[Math.abs(x.spent),x.committed]));
  const bar=(amount,label,style='')=>amount===0?'':'<span class="bar '+style+'" style="height:'+Math.max(3,Math.abs(amount)/max*100)+'%" title="'+h(label+': '+moneyText(amount,currency))+'" tabindex="0" aria-label="'+h(label+' '+moneyText(amount,currency))+'"></span>';
  return '<div class="chart">'+months.map(x=>'<div class="chart-col"><div class="bar-wrap">'+
    bar(x.spent,'مصروفات '+monthText(x.month))+bar(x.committed,'أقساط '+monthText(x.month),'commit')+
    '</div><span class="month">'+h(monthText(x.month))+'</span></div>').join('')+
    '</div><div class="legend"><span><i></i> صافي المصروفات</span><span><i></i> الأقساط المجدولة</span></div>';
}
function moneyText(value,currency) { return new Intl.NumberFormat('ar-EG-u-nu-latn',{style:'currency',currency}).format(value/10**new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits); }
export function alertList(metrics, length=999) {
  const result=[];
  const now=today();
  for (const m of metrics) {
    const events=new Map();
    for(const item of m.items.filter(i=>i.remaining>0 && i.close<=now)) {
      events.set(item.due,(events.get(item.due)||0)+item.remaining);
    }
    events.forEach((amount,due)=>result.push({card:m.card,amount,due,days:distance(now,due)}));
  }
  return result.sort((a,b)=>a.due.localeCompare(b.due)).slice(0,length);
}
function movementStatus(t,card) {
  const current=transactionState(t);
  const state=tag(current==='scheduled'?'مجدولة':states[current],current==='posted'?'good':current==='pending'?'warn':'dim');
  return state+(holdsCredit(t,card)?'<small class="movement-status">محجوزة من الحد</small>':'');
}
const recordedSpending=t=>isSpending(t)&&t.date<=today();

function creditDetails(group,currency) {
  const used=key=>sum(group,m=>m.creditUsage[key]);
  const opening=used('opening');
  const reconciliation=used('reconciliation');
  const pending=sum(group,m=>m.pendingHold);
  const credit=sum(group,m=>m.balanceCredit);
  const lines=[
    ['المديونية السابقة المتبقية',opening],
    ['الحركات غير المسدّدة',used('movements')],
    ['الأقساط المحتسبة على الحد',used('installments')],
    ['فروق كشوف الحساب المتبقية',reconciliation],
    ['حجوزات معلّقة',pending],
    ['رصيد دائن يُضاف للمتاح',credit]
  ].filter(([,value])=>value>0);
  if (!lines.length) return '';
  const openingCards=group.filter(m=>m.creditUsage.opening>0);
  const controls=openingCards.map(m=>link(openingCards.length===1?'مراجعة المديونية السابقة':'مراجعة مديونية '+m.card.name,'opening',m.card.id));
  if(reconciliation) controls.push(link('مراجعة كشوف الحساب','go','statements'));
  const noteworthy=group.some(m=>m.creditUsage.opening>0&&m.card.opening===m.limit&&m.limit>0);
  return '<details class="panel credit-details" '+(noteworthy || group.some(m=>m.available<0)?'open':'')+'>'+
    '<summary>تفاصيل حساب الحد المتاح</summary><dl>'+
    lines.map(([label,value])=>'<div><dt>'+h(label)+'</dt><dd>'+money(value,currency)+'</dd></div>').join('')+
    '</dl>'+(noteworthy?'<p class="inline-warning">فيه بطاقة المديونية السابقة المسجّلة لها تساوي حدها الائتماني. لو كانت البداية من غير مديونية، صحّح المديونية السابقة إلى صفر.</p>':'')+
    (controls.length?actions(...controls):'')+'</details>';
}

function editMovement(transaction, plan) {
  return link('تعديل',transaction.type==='payment'?'payment':plan?'plan':'transaction',plan?.id||transaction.id);
}
const deleteMovement=transaction=>btn('حذف','delete',transaction.id,'text-button small danger');

function recentSpending(data,group) {
  const cards=new Map(group.map(m=>[m.card.id,m.card]));
  const rows=data.transactions.filter(t=>cards.has(t.card)&&recordedSpending(t)).reverse()
    .sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);
  const body=rows.length?'<ul class="recent-spending">'+rows.map(t=>{
    const card=cards.get(t.card);
    const kind=TYPES[t.type];
    return '<li><span class="metric-icon">'+icon('card')+'</span><div class="spending-label"><strong>'+h(t.merchant||kind)+'</strong>'+
      '<small>'+h(card.name)+(t.merchant?' · '+h(kind):'')+' · '+dateText(t.date)+'</small></div>'+
      '<div class="spending-amount"><strong>'+money(t.amount,card.currency)+'</strong>'+movementStatus(t,card)+'</div>'+
      '<div class="spending-controls">'+editMovement(t,getPlan(data,t))+deleteMovement(t)+'</div></li>';
  }).join('')+'</ul>':empty('لا توجد حركات صرف','تظهر هنا المشتريات والسحوبات والرسوم المسجّلة.');
  return panel('حركات الصرف','',body,rows.length?link('عرض سجل الصرف','spending',group.length===1?group[0].card.id:''):'');
}

function spendingByCategory(data,group,month) {
  const cards=new Set(group.map(m=>m.card.id));
  const byCategory=new Map();
  for(const transaction of data.transactions) {
    if(!cards.has(transaction.card)||!recordedSpending(transaction)||!transaction.date.startsWith(month)) continue;
    const category=transaction.category||'بدون تصنيف';
    byCategory.set(category,(byCategory.get(category)||0)+transaction.amount);
  }
  const totals=[...byCategory].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ar'));
  const currency=group[0]?.card.currency||'EGP';
  const total=sum(totals,x=>x[1]);
  const monthPicker='<label class="field"><span>شهر الصرف</span>'+input('spending-month',month,'month','aria-label="شهر الصرف"')+'</label>';
  const summary='<div class="category-period">'+monthPicker+'<div><span>إجمالي الصرف المسجّل</span><strong>'+money(total,currency)+'</strong></div></div>';
  const chart=totals.length?'<ul class="category-totals">'+totals.map(([category,amount])=>
    '<li><div><strong>'+h(category)+'</strong>'+money(amount,currency)+'</div>'+
    '<div class="meter" aria-hidden="true"><i style="width:'+amount/totals[0][1]*100+'%"></i></div></li>').join('')+'</ul>':
    empty('لا توجد حركات صرف في الشهر ده');
  return panel('الصرف حسب التصنيف','',summary+chart,add('إضافة تصنيف','category'));
}

const upcomingRow=x=>'<div class="upcoming-row"><span class="metric-icon">'+icon('calendar')+'</span><div><strong>'+h(x.card.name)+'</strong><small>'+dateText(x.due)+' · '+(x.days<0?'متأخر '+(-x.days)+' يوم':x.days===0?'اليوم':'بعد '+x.days+' يوم')+'</small></div><b>'+money(x.amount,x.card.currency)+'</b></div>';

function dashboard(data, metrics, scope, spendingMonth) {
  const all=Object.groupBy(metrics,m=>m.card.currency);
  const options=[...Object.keys(all).map(c=>['currency:'+c,'جميع بطاقات '+c]),...metrics.map(m=>[m.card.id,m.card.name+' · '+m.card.currency])];
  const scoped=options.some(o=>o[0]===scope)?scope:options[0]?.[0];
  const group=scoped?.startsWith('currency:') ? all[scoped.slice(9)] : metrics.filter(m=>m.card.id===scoped);
  const currency=group[0]?.card.currency || 'EGP';
  const value=key=>sum(group,m=>m[key]);
  const amount=key=>money(value(key),currency);
  const ratio=value('limit') ? value('used')*100/value('limit') : 0;
  const upcoming=alertList(group);
  const next=nextObligation(group);
  const days=next?distance(today(),next.due):0;
  const buttons=actions(data.cards.length?add('حركة جديدة','transaction'):'',
    add('إضافة بطاقة','card'),!data.cards.length?btn('عرض بيانات تجريبية','demo'): '');
  const hero='<section class="hero"><div><span class="hero-heading">'+icon('wallet')+' الحد الائتماني المتاح</span>'+
    '<strong class="hero-total">'+amount('available')+'</strong>'+
    (group.length?'<dl class="hero-balances"><div><dt>إجمالي الحد الائتماني</dt><dd>'+amount('limit')+'</dd></div>'+
      '<div><dt>المستخدم من الحد</dt><dd>'+amount('used')+'</dd></div></dl>':
      '<p class="hero-note">أضف بطاقة لبدء متابعة الرصيد والاستحقاقات.</p>')+
    (value('available')<0?'<p class="hero-note">تجاوز الحد بمقدار '+money(-value('available'),currency)+'</p>':'')+
    '</div>'+(next?'<div class="hero-display"><small>الاستحقاق القادم</small><strong>'+money(next.amount,currency)+'</strong>'+
      '<span class="hero-due-date">'+dateText(next.due)+' · '+(days===0?'اليوم':'بعد '+days+' يوم')+'</span>'+
      '<span>'+(next.amount===0?'لا يوجد مبلغ مسجّل للدورة':next.estimated?'مبلغ متوقّع':'المتبقي للسداد')+'</span></div>':'')+'</section>';
  const history=Array.from({length:6},(_,i)=>{
    const month=dayInMonth(today(),i-5,1).slice(0,7);
    return {month,spent:sum(group,m=>m.history[i].spent),
      committed:sum(group,m=>sum(m.rows.filter(r=>r.due.startsWith(month)),r=>r.total))};
  });
  return page('نظرة عامة','تابع رصيدك واستحقاقاتك لجميع بطاقات الائتمان.',buttons)+
    (options.length?'<div class="filters"><label>البطاقة أو العملة'+select('scope',options,scoped,'aria-label="البطاقة أو العملة"')+'</label></div>':'')+
    (data.cards.some(c=>c.demo)?'<div class="notice">تظهر بطاقات تجريبية مميّزة في بياناتك. '+link('حذف البيانات التجريبية','remove-demo')+'</div>':'')+
    hero+creditDetails(group,currency)+(group.length?'<div class="dash-grid spending-dashboard">'+
      spendingByCategory(data,group,spendingMonth||today().slice(0,7))+recentSpending(data,group)+'</div>':'')+'<div class="kpis">'+
    metric('الحد المستخدم',amount('used'),'percent',percent(ratio)+' من الحد الائتماني',meter(ratio,data.settings.thresholds))+
    metric('إجمالي الرصيد القائم',amount('outstanding'),'wallet','يشمل الأقساط المستقبلية')+
    metric('المتبقي للسداد',amount('billed'),'calendar','متأخر '+amount('overdue'))+
    metric('حركات غير مفوترة',amount('unbilled'),'arrows','حجوزات معلّقة '+amount('pendingHold'))+
    '</div><div class="dash-grid">'+panel('المصروفات والأقساط','آخر ستة أشهر',group.length?graph(history,currency):empty('سيظهر الرسم هنا','أضف بطاقة وسجّل أول حركة.'),tag(currency))+
    panel('مواعيد السداد','المبالغ المتبقية من كشوف الحساب','<div class="upcoming">'+(upcoming.length?upcoming.slice(0,4).map(upcomingRow).join(''):empty('لا توجد مبالغ متبقّية في الكشوف المقفولة','المبلغ المتوقّع للدورة القادمة ظاهر في خانة الاستحقاق القادم.','',true))+'</div>',link('عرض الكل','go','alerts'))+
    '</div><div class="kpis">'+
    metric('رصيد آخر كشف',amount('statement'),'file')+
    metric('الأقساط المتبقية',amount('installmentBalance'),'layers','المجدولة هذا الشهر '+amount('monthlyInstallments'))+
    metric('مشتريات الشهر',amount('purchases'),'card')+
    metric('مدفوعات الشهر',amount('payments'),'check')+'</div>'+
    (group.length?'<div class="cards">'+group.map(m=>creditTile(m,data.settings)).join('')+'</div>':'');
}
function cards(data,metrics) {
  return page('البطاقات','أدر البطاقات وحدودها الائتمانية وإعدادات دورة الكشف.',add('إضافة بطاقة','card'))+
    (metrics.length?'<div class="cards">'+metrics.map(m=>creditTile(m,data.settings,true)).join('')+'</div>':
      empty('لم تُضف بطاقات بعد','أضف اسم البطاقة والبنك والحد الائتماني لبدء التسجيل.',add('إضافة بطاقة','card')));
}
function transactionMatch(t,f={}) {
  return (!f.card||t.card===f.card)&&(!f.type||t.type===f.type)&&(!f.category||t.category===f.category)&&(!f.from||t.date>=f.from)&&(!f.to||t.date<=f.to)&&
    (!f.search||[t.merchant,t.notes].join(' ').toLowerCase().includes(f.search.toLowerCase().trim()));
}
function transactions(data, metrics, filter, recentCard, payments=false) {
  const mode=payments?'payments':'transactions';
  const title=pages[mode][0];
  const relevant=data.transactions.filter(t=>!t.deleted && (payments?t.type==='payment':true));
  const focus=filter.card || recentCard || (metrics.length===1 ? metrics[0].card.id : '');
  const balance=metrics.find(m=>m.card.id===focus);
  const rows=relevant.filter(t=>transactionMatch(t,filter)&&(!filter.spending||recordedSpending(t))).sort((a,b)=>b.date.localeCompare(a.date)).map(t=>{
    const card=lookup(data,t.card);
    const current=transactionState(t);
    const awaitingPayment=payments&&['scheduled','pending'].includes(current);
    const status=movementStatus(t,card)+(awaitingPayment?'<small class="movement-status">يُضاف للمتاح بعد الاعتماد</small>':'');
    const amount=money(payments?t.amount:signedAmount(t),card.currency);
    const plan=getPlan(data,t);
    return payments ? [
      dateText(t.date), dateText(t.paymentMonth||t.date.slice(0,7)), h(card.name), amount, h(paymentKinds[t.paymentKind]||'—'),
      h(t.method||'—'),dateText(current==='scheduled'&&t.posting>today()?'':t.posting),status,
      actions(awaitingPayment?link('تأكيد السداد الفعلي','confirm-payment',t.id):'',
        editMovement(t),current==='posted'?link('توزيع السداد','allocation',t.id):'',deleteMovement(t))
    ]:[
      dateText(t.date),dateText(t.posting),h(t.merchant||'—'),h(card.name),h(t.category||'—'),h(TYPES[t.type]),amount,
      dateText(t.type==='payment'?'':(t.due||cycle(effective(t),card).due)),status,
      actions(editMovement(t,plan),t.type==='purchase'&&!plan&&current==='posted'?link('تحويل لتقسيط','convert',t.id):'',
        deleteMovement(t))
    ];
  });
  const cardOptions=[['','كل البطاقات'],...data.cards.map(c=>[c.id,c.name])];
  const filters='<form class="filters" id="filters" data-mode="'+mode+'"><label>البطاقة'+select('card',cardOptions,filter.card)+'</label>'+
    (!payments?'<label>التاجر أو الملاحظات'+input('search',filter.search,'search','placeholder="بحث…"')+'</label>'+
      '<label>النوع'+select('type',[['','كل الأنواع'],...Object.entries(TYPES)],filter.type)+'</label>'+
      '<label>التصنيف'+select('category',[['','كل التصنيفات'],...data.categories.map(c=>[c,c])],filter.category)+'</label>':'')+
    '<label>من تاريخ'+input('from',filter.from,'date')+'</label><label>إلى تاريخ'+input('to',filter.to,'date')+
    '</label>'+(!payments?'<label class="spending-filter"><input type="checkbox" name="spending" '+
      (filter.spending?'checked':'')+'> حركات الصرف فقط</label>':'')+
    '<button class="button secondary small" type="submit">تصفية</button>'+link('مسح','clear-filter',mode)+'</form>';
  const headings=payments?['تاريخ الدفع','شهر الاستحقاق','البطاقة','المبلغ','النوع','الطريقة','الاعتماد','الحالة','الإجراءات']
    :['تاريخ العملية','التسجيل البنكي','التاجر','البطاقة','التصنيف','النوع','المبلغ','الاستحقاق المتوقع','الحالة','الإجراءات'];
  const controls=actions(link('مزامنة رسائل البنك','go','sync'),link('سجل التعديلات والمحذوفات','audit'),add(payments?'تسجيل سداد':'إضافة حركة',payments?'payment':'transaction'));
  return page(title,payments?'سجّل مدفوعاتك واعتماد البنك وراجع توزيعها.':'سجّل عملياتك اليومية وابحث فيها حسب التاريخ أو البطاقة أو التاجر.',controls)+
    (balance ? '<section class="panel ledger-balance" aria-label="رصيد البطاقة">'+
      '<div><span class="muted">البطاقة</span><strong>'+h(balance.card.name)+'</strong></div>'+
      '<div><span class="muted">الحد المستخدم</span><strong>'+money(balance.used,balance.card.currency)+'</strong></div>'+
      '<div><span class="muted">الحد المتاح</span><strong>'+money(balance.available,balance.card.currency)+'</strong></div>'+
      (balance.pendingHold ? '<div><span class="muted">حجوزات معلّقة</span><strong>'+money(balance.pendingHold,balance.card.currency)+'</strong></div>':'')+
      '</section>' : '')+
    panel(payments?'سجل السداد':filter.spending?'سجل الصرف':'سجل الحركات','',filters+table(headings,rows));
}
function plans(data,metrics) {
  const panels = data.plans.map(plan=>{
    const source=data.transactions.find(t=>t.id===plan.source);
    if (!source || source.deleted || source.status==='cancelled') return '';
    const m=metrics.find(x=>x.card.id===source.card);
    const c=m.card.currency;
    const rows=m.rows.filter(r=>r.plan===plan.id);
    const state=r=>r.remaining===0?tag('مسدّد','good'):r.paid?tag('مسدّد جزئيًا','warn'):
      r.due<today()?tag('متأخر','bad'):r.close>today()?tag('مستقبلي','dim'):tag('مستحق');
    const title=source.merchant||'خطة تقسيط';
    const note=m.card.name+' · '+modes[plan.mode]+' · أصل الشراء '+moneyText(plan.amount,c);
    return panel(title,note,'<div class="card-meta" style="margin-bottom:10px"><span>المتبقي '+money(sum(rows,r=>r.remaining),c)+'</span><span>التحويل '+dateText(plan.converted)+'</span>'+
      (plan.settlement?'<span>التسوية المبكرة '+dateText(plan.settlement.date)+'</span>':'')+'</div>'+
      table(['القسط','الاستحقاق','الأصل','الفائدة','الرسوم','الإجمالي','المسدّد','المتبقي','الحالة'],
        rows.map(r=>[h(r.number),dateText(r.due),money(r.principal,c),money(r.interest,c),money(r.fee,c),money(r.total,c),money(r.paid,c),money(r.remaining,c),state(r)])),
      actions(link('تعديل','plan',plan.id),plan.settlement?link('تعديل التسوية','settle',plan.id):
        rows.some(r=>r.close>today())?link('تسوية مبكرة','settle',plan.id):''));
  }).filter(Boolean);
  return page('الأقساط','راجع جداول الأقساط وتابع الأصل والفوائد والرسوم والمدفوعات.',add('خطة تقسيط جديدة','plan'))+
    (panels.join('')||empty('لا توجد خطط تقسيط','يمكنك تسجيل خطة جديدة أو تحويل عملية شراء من شاشة الحركات.',add('إنشاء خطة','plan')));
}
function statements(data,metrics) {
  const sections=metrics.map(m=>{
    const c=m.card.currency;
    const rows=[...m.statements].reverse().map(s=>[
      dateText(s.close),dateText(s.due),money(s.computed,c),money(s.amount,c),s.diff?tag(moneyText(s.diff,c),'warn'):money(0,c),
      money(s.minimum,c),money(s.paid,c),money(s.remaining,c),link('مطابقة الكشف','statement',m.card.id+'|'+s.close)
    ]);
    return panel(m.card.name,m.card.bank,
      table(['إغلاق الكشف','الاستحقاق','الرصيد المحسوب','رصيد الكشف','الفرق','الحد الأدنى','المغطّى منذ الإصدار','المتبقي','الإجراءات'],rows),
      link('إدخال كشف البنك','statement',m.card.id));
  });
  return page('كشوف الحساب','طابق رصيد الكشف في سجلاتك مع كشف البنك وتابع المبالغ المتبقية.',add('إدخال كشف البنك','statement'))+
    (sections.join('')||empty('أضف بطاقة أولًا','تُحسب الكشوف تلقائيًا عند إغلاق الدورة.'));
}
function forecast(data,metrics) {
  const future=(group,month)=>sum(group,m=>sum(m.forecast.filter(i=>i.due.startsWith(month)),i=>i.amount));
  const now=today();
  const panels=Object.entries(Object.groupBy(metrics,m=>m.card.currency)).map(([currency,group])=>{
    const months=Array.from({length:data.settings.horizon},(_,i)=>dayInMonth(now,i,1).slice(0,7));
    const expected=months.map(month=>{
      const installment=sum(group,m=>sum(m.forecast.filter(i=>i.plan&&i.due.startsWith(month)),i=>i.amount));
      const full=future(group,month);
      return [dateText(month),money(installment,currency),money(full-installment,currency),money(full,currency)];
    });
    const backlog=sum(group,m=>sum(m.forecast.filter(i=>i.due<months[0]+'-01'),i=>i.amount));
    const body=(backlog?'<div class="notice warn">مبالغ متبقية عن أشهر سابقة '+money(backlog,currency)+'</div>':'')+
      table(['الشهر','الأقساط المتبقية','التزامات أخرى','إجمالي التدفق النقدي المتوقع'],expected);
    return panel('التوقع الشهري · '+currency,'يشمل الالتزامات المسجلة والحركات المعلّقة. قد تتغير تواريخها بعد اعتماد البنك.',body);
  });
  return page('الالتزامات الشهرية','توقّع المدفوعات بناءً على بياناتك الحالية.',link('تعديل مدة التوقع','preferences'))+
    (panels.join('')||empty('لا توجد بطاقات','أضف بطاقة لعرض التوقعات.'));
}
function alerts(data, metrics) {
  const all=alertList(metrics);
  const urgent=all.filter(x=>x.days<=data.settings.reminderDays);
  const later=all.filter(x=>x.days>data.settings.reminderDays);
  return page('التنبيهات','تابع المبالغ المستحقة والمتأخرة.',actions(btn('تنزيل تقويم السداد','calendar','','secondary','download'),btn('إشعارات المتصفح','notifications','','primary','bell')))+
    '<div class="notice">تنبيهات التطبيق تعمل أثناء فتحه. استورد تقويم السداد في تطبيق التقويم للحصول على تذكير بعد الإغلاق، وأعد الاستيراد بعد تغيّر المواعيد أو الأرصدة.</div>'+
    panel('الاستحقاقات والمتأخرات','التذكير قبل '+data.settings.reminderDays+' أيام','<div class="upcoming">'+(urgent.map(upcomingRow).join('')||empty('لا توجد استحقاقات قريبة'))+'</div>')+
    panel('المواعيد اللاحقة','بعد فترة التذكير الحالية','<div class="upcoming">'+(later.map(upcomingRow).join('')||empty('لا توجد مواعيد لاحقة'))+'</div>');
}
const reminderWhen=at=>new Intl.DateTimeFormat('ar-EG',{weekday:'long',day:'numeric',month:'long',hour:'numeric',minute:'2-digit'})
  .format(new Date(at));
function reminders(data) {
  const list=data.reminders.filter(r=>!r.deleted);
  const now=Date.now();
  const upcoming=list.filter(r=>Date.parse(r.at)>now).sort((a,b)=>a.at.localeCompare(b.at));
  const past=list.filter(r=>Date.parse(r.at)<=now).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,20);
  const row=r=>'<div class="reminder-row"><span class="metric-icon">'+icon('clock')+'</span>'+
    '<div class="reminder-body"><strong>'+h(r.title)+'</strong><small>'+h(reminderWhen(r.at))+(r.note?' · '+h(r.note):'')+'</small></div>'+
    (Date.parse(r.at)<=now?tag('فات','dim'):'')+
    '<div class="actions">'+link('تعديل','reminder',r.id)+btn('حذف','delete-reminder',r.id,'text-button small danger')+'</div></div>';
  return page('التذكيرات','مواعيد شخصية بتختارها، وتوصلك في وقتها.',
    actions(btn(data.settings.notifications?'إيقاف إشعارات المتصفح':'تفعيل إشعارات المتصفح','notifications','','secondary','bell'),add('تذكير جديد','reminder')))+
    '<div class="notice">'+h('الإشعارات بتظهر أثناء فتح رصيد على الجهاز (التطبيق أو المتصفح). التذكير بيفضل ظاهر هنا حتى لو الجهاز كان مقفول وقت الموعد.')+'</div>'+
    panel('التذكيرات القادمة','مرتبة حسب الموعد',
      upcoming.length?'<div class="reminder-list">'+upcoming.map(row).join('')+'</div>':
        empty('لا توجد تذكيرات قادمة','أضف تذكيرًا بموعد محدد.',add('إضافة تذكير','reminder')))+
    (past.length?panel('تذكيرات فاتت','آخر 20 موعدًا','<div class="reminder-list">'+past.map(row).join('')+'</div>'):'');
}
function smsSync(data,state) {
  const result=state?.result;
  const items=result?.items||[];
  const ignored=result?.ignored||[];
  const gaps=result?.gaps||[];
  const native=typeof window!=='undefined'&&!!window.RaseedSms;
  const intro=native
    ? '<div class="notice">'+h('رصيد شغال تطبيق على الموبايل: بيقرا رسائل البنك الأهلي من صندوق الرسائل لوحده أول ما تفتح الصفحة، واضغط «مزامنة» لو عايز يعيد القراءة. اختار تاريخ لو عايز رسائل يوم معين، أو سيبه فاضي لآخر 30 يوم. المزامنة بتسجّل خصومات وسداد بطاقات '+SYNC_LAST4.join(' و ')+' بس، وبتطابق «المتاح» مع رصيدك.')+'</div>'
    : '<div class="notice">'+h('الصق رسائل البنك الأهلي اللي بتوصلك على الموبايل، أو شارك الرسالة من تطبيق الرسائل واختار «رصيد». المزامنة بتسجّل خصومات وسداد بطاقات '+SYNC_LAST4.join(' و ')+' بس؛ أي رسالة تانية (تسجيل دخول، تحويلات، بطاقات تانية) مش هتتسجل. كل رسالة بتتحوّل لحركة بنفس تفاصيل الحركة اللي بتسجّلها بنفسك، وبنطابق «المتاح» في آخر الرسائل مع رصيدك.')+'</div>';
  const form=native
    ? '<form class="sync-form native" id="sync-form">'+
      '<label class="field"><span>تاريخ الرسائل (اختياري)</span>'+input('date',state?.date||'','date')+'</label>'+
      '<div class="sync-actions"><button class="button primary" type="submit">'+icon('download')+'مزامنة من رسائل الموبايل</button>'+
      btn('مسح','clear-sms','','text-button small')+'</div></form>'
    : '<form class="sync-form" id="sync-form">'+
      '<label class="field wide"><span>رسائل البنك</span><textarea name="messages" dir="auto" placeholder="تم خصم 627.45 جم من بطاقة الائتمان رقم 9061 ..." required>'+h(state?.text||'')+'</textarea></label>'+
      '<label class="field"><span>اعرض رسائل تاريخ محدد (اختياري)</span>'+input('date',state?.date||'','date')+'</label>'+
      '<div class="sync-actions"><button class="button primary" type="submit">'+icon('download')+'مزامنة</button>'+
      btn('لصق من الحافظة','paste-sms')+btn('مسح','clear-sms','','text-button small')+'</div></form>';
  const gapNotice=gaps.length?'<div class="notice warn"><strong>'+h('تنبيه على حسبة «المتاح» في الرسائل:')+'</strong><ul class="sms-gap-list">'+
    gaps.map(g=>'<li>'+h('•••• '+g.last4+' · '+g.date+(g.time?' '+g.time:'')+': المتاح في الرسالة ')+money(g.actual,g.currency)+
      h('، لكن من الرسالة اللي قبلها ('+g.prevDate+(g.prevTime?' '+g.prevTime:'')+') المفروض ')+money(g.expected,g.currency)+
      h(' (فرق ')+money(g.diff,g.currency)+h(') — ممكن يكون فيه عملية ناقصة بين الرسالتين.')+'</li>').join('')+'</ul></div>':'';
  let preview='';
  if(result) {
    const filterNote=state.date?' بعد تصفية تاريخ '+state.date:'';
    const sourceNote=native?' من صندوق رسائل الموبايل':'';
    const scanned=result.scanned||result.matchedTotal||0;
    const summary='<p class="sync-summary">'+h('قرأت '+scanned+' رسالة'+sourceNote+filterNote+' — حركات جاهزة '+items.length+'، ومستبعد '+ignored.length+'.')+'</p>';
    if(!items.length) {
      preview=summary+gapNotice+(result.matchedTotal
        ? empty('لا توجد رسائل في التاريخ المحدد','غيّر التاريخ أو امسحه لعرض كل الرسائل.')
        : empty('لم أجد رسائل بنكية في النص ده','تأكد إن النص رسالة من البنك بنفس صيغة الرسائل اللي بتوصلك.'));
    } else {
      const rows=items.map(item=>{
        const blocked=item.duplicate;
        const card=data.cards.find(c=>c.id===item.cardId);
        const amount=item.amountMinor!==null?money(item.amountMinor,item.currency):h(item.amountText+' '+item.currency);
        const meta=[item.time,card?card.name+' •••• '+card.last4:'',item.channel].filter(Boolean).join(' · ');
        const dupLabel=item.duplicate==='repeated'?'مكررة في النص':item.duplicate==='imported'?'مسجلة بالفعل من رسالة سابقة':'موجودة في سجل الحركات';
        return '<div class="sms-row'+(blocked?' is-dup':'')+'"><input type="checkbox" name="item" value="'+item.index+'" id="sms-'+item.index+'"'+(blocked?' disabled':' checked')+'>'+
          '<label class="sms-body" for="sms-'+item.index+'"><strong><span>'+h(describeSms(item))+'</span>'+tag(TYPES[item.kind]||'حركة')+'<span class="sms-amount">'+amount+'</span></strong>'+
          '<small>'+h([item.date,meta].filter(Boolean).join(' · '))+'</small>'+
          (item.dateNote?'<small class="sms-warn">'+h(item.dateNote==='sms'?'التاريخ والوقت مأخوذين من وقت وصول الرسالة — عدّلهم لو مختلفين.':'مفيش تاريخ واضح في الرسالة — استخدمت تاريخ اليوم، عدّله لو لازم.')+'</small>':'')+
          (blocked?'<small>'+tag(dupLabel,'dim')+'</small>':
            !card?'<small class="sms-warn">'+h('رقم •••• '+item.last4+' مش مسجّل على أي بطاقة عندك. اختار البطاقة الصح:')+'</small>'+
              select('card-'+item.index,[['','اختر البطاقة'],...data.cards.map(c=>[c.id,c.name+' •••• '+c.last4])],'')+
              (item.amountMinor===null?'<small class="sms-warn">'+h('المبلغ بيتحسب بعملة البطاقة اللي هتختارها.')+'</small>':''):'')+
          '<small>'+h(item.raw.length>160?item.raw.slice(0,160)+'…':item.raw)+'</small></label></div>';
      }).join('');
      preview=summary+gapNotice+'<form id="sync-import-form"><div class="sms-list">'+rows+'</div>'+
        '<div class="sync-submit"><button class="button primary" type="submit">'+icon('check')+'إضافة الحركات المحددة</button>'+
        '<small class="muted">'+h('الحركات المضافة بتدخل سجل الحركات وتتزامن مع Google زي أي حركة بتضيفها بنفسك.')+'</small></div></form>';
    }
  }
  const ignoredPanel=ignored.length?panel('نصوص مش هتتسجل','دي مش حركات بطاقات المزامنة أو مش من صيغ رسائل البنك الأهلي المعروفة، فهتتجاهل.',
    '<ul class="sms-ignored">'+ignored.map(x=>'<li><strong>'+h(x.reason)+'</strong>'+h(x.raw)+'</li>').join('')+'</ul>'):'';
  const report=state?.report;
  let reportPanel='';
  if(report) {
    const checks=report.checks||[];
    const reportGaps=report.gaps||[];
    const checkRows=checks.map(c=>{
      const title=h(c.cardName+' •••• '+c.last4);
      const meta='آخر رسالة '+c.date+(c.time?' '+c.time:'');
      if(c.ok) return '<div class="sms-report-row"><strong>'+title+' '+tag('مطابق','good')+'</strong><small>'+h(meta+' · المتاح ')+money(c.bank,c.currency)+'</small></div>';
      return '<div class="sms-report-row bad"><strong>'+title+' '+tag('فرق ','bad')+money(c.diff,c.currency)+'</strong>'+
        '<small>'+h(meta+' · المتاح في رسالة البنك: ')+money(c.bank,c.currency)+'</small>'+
        '<small>'+h('الرصيد المحسوب في رصيد: ')+money(c.app,c.currency)+'</small>'+
        '<small>'+h('الفرق ممكن يكون من حركات قديمة مش مسجلة في رصيد أو حركة لسه ما نزلتش في رسالة. راجع سجل الحركات.')+'</small></div>';
    }).join('');
    const gapRows=reportGaps.map(g=>'<div class="sms-report-row bad"><strong>'+h('•••• '+g.last4+' · '+g.date+(g.time?' '+g.time:''))+' '+tag('فرق ','bad')+money(g.diff,g.currency)+'</strong>'+
      '<small>'+h('المتاح في الرسالة: ')+money(g.actual,g.currency)+'</small>'+
      '<small>'+h('المفروض من الرسالة اللي قبلها ('+g.prevDate+(g.prevTime?' '+g.prevTime:'')+'): ')+money(g.expected,g.currency)+'</small>'+
      '<small>'+h('ممكن يكون فيه عملية ناقصة بين الرسالتين.')+'</small></div>').join('');
    reportPanel=panel('مطابقة الرصيد المتاح','آخر «المتاح» في رسائل البنك مقابل الرصيد اللي رصيد حاسبه بعد إضافة الحركات.',
      '<div class="sms-report">'+checkRows+gapRows+'</div>'+
      '<div class="sync-submit">'+link('عرض سجل الحركات','go','transactions')+'<small class="muted">'+h('الحركات اتسجلت زي ما اخترت؛ راجع الفرق لو ظهر.')+'</small></div>');
  }
  return page('مزامنة الرسائل','حوّل رسائل البنك الأهلي إلى حركات جاهزة في حسابك.',actions(link('عرض سجل الحركات','go','transactions')))+intro+
    panel('رسائل البنك',native?'رصيد بيقرأ رسائل البنك الأهلي من صندوق رسائل الموبايل نفسه لما تضغط «مزامنة».':'رصيد بيقرأ الرسائل من النص اللي بتلصقه أو بتشاركه، مش من صندوق الرسائل مباشرة.',form+preview)+reportPanel+ignoredPanel;
}
function settings(data,cloud) {
  return page('الإعدادات','سجّل بحساب Google نفسه على كل جهاز لتظهر بياناتك وتحديثاتك تلقائيًا.')+
    panel('مزامنة البيانات عبر Google',cloud?.message||'البيانات محفوظة على هذا المتصفح فقط.',
      '<div class="transfer-actions">'+(cloud?.connected?
        btn(cloud.busy?'جارٍ المزامنة…':'إيقاف المزامنة على هذا الجهاز','disconnect-cloud','','secondary'):
        btn(cloud?.configured?'ربط حساب Google':'إعداد ربط Google','connect-cloud','','primary'))+
        btn('تنزيل نسخة احتياطية','backup','','secondary','download')+
        btn('رفع نسخة احتياطية','restore')+'</div>')+
    panel('تفضيلات العرض والتنبيهات','',
      '<div class="setting-list"><div class="setting-row"><div><p>حدود استخدام الائتمان</p><small>'+data.settings.thresholds.map(x=>x+'%').join(' · ')+'</small></div>'+link('تعديل','preferences')+'</div>'+
      '<div class="setting-row"><div><p>مدة التوقع وتوقيت التنبيه</p><small>'+data.settings.horizon+' شهر · تذكير قبل '+data.settings.reminderDays+' أيام</small></div>'+link('تعديل','preferences')+'</div>'+
      '<div class="setting-row"><div><p>إشعارات المتصفح</p><small>'+(data.settings.notifications?'مفعّلة':'متوقفة')+'</small></div>'+link(data.settings.notifications?'إيقاف':'تفعيل','notifications')+'</div></div>')+
    panel('تصنيفات المصروفات','تسري إعادة التسمية على الحركات المسجلة.','<div class="chip-list">'+data.categories.map(c=>'<span class="chip">'+h(c)+
      '<button type="button" title="تعديل" aria-label="'+h('تعديل '+c)+'" data-action="category" data-id="'+h(c)+'">'+icon('edit')+'</button></span>').join('')+'</div>',add('تصنيف جديد','category'));
}

export function view(name,data,metrics,filters,scope,recentCard,spendingMonth,cloud,sync) {
  switch(name) {
    case 'dashboard':return dashboard(data,metrics,scope,spendingMonth);
    case 'cards':return cards(data,metrics);
    case 'transactions':return transactions(data,metrics,filters.transactions,recentCard);
    case 'payments':return transactions(data,metrics,filters.payments,recentCard,true);
    case 'installments':return plans(data,metrics);
    case 'statements':return statements(data,metrics);
    case 'forecast':return forecast(data,metrics);
    case 'alerts':return alerts(data,metrics);
    case 'reminders':return reminders(data);
    case 'sync':return smsSync(data,sync);
    case 'settings':return settings(data,cloud);
    default:return '';
  }
}
