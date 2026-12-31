import { evaluate, today, distance, nextDay, formatMoney, major, minor, transactionState, holdsCredit } from './engine.mjs';
import { loadData, save, id as newId, demo, storageKey, defaults, storageAccessDenied } from './store.mjs';
import { parseBankMessages, describeSms } from './sms.mjs';
import { createForms } from './forms.mjs';
import { view, pages, alertList } from './views.mjs';
import { h, icon, btn, money, dateText, longDate, table, empty, input, field, creditChange } from './ui.mjs';
import { readBackup } from './backup.mjs';
import { setupInstall, startInstall, isInstalled } from './install.mjs';
import { unlockGate } from './lock.mjs';
import { cloudState, cloudConfigured, cloudConnected, connectCloud, disconnectCloud, configureCloud, syncCloudChange } from './cloud.mjs';

const $=selector=>document.querySelector(selector);
const appUrl=new URL('./',import.meta.url).href;
const blockedStorageMessage='معاينة الملف هنا لا تسمح بحفظ البيانات. افتح عنوان رصيد المنشور مباشرة في المتصفح، ثم استعد نسختك الاحتياطية من الإعدادات.';
let data=defaults(), readError, migrationPending, cloud=cloudState();
async function reloadData() {
  try {
    ({data,migrationPending}=await loadData());
    readError=null;
  } catch(error) {readError=error;}
}
await unlockGate();
await reloadData();
let metrics=[], scope, recentCard, spendingMonth, submit, onToast, task, formRevision, formEvents;
let filters={transactions:{},payments:{}};
let syncState={text:'',date:'',result:null,report:null,messages:null};
let syncAuto=false;
const smsBridge=()=>typeof window!=='undefined'&&window.RaseedSms?window.RaseedSms:null;
function parseSmsDraft() {
  syncState.report=null;
  syncState.result=parseBankMessages(syncState.text,{cards:data.cards,existing:data.transactions,today:today(),dateFilter:syncState.date,messages:syncState.messages});
}
function stampParts(ms) {
  const d=new Date(Number(ms));
  if(Number.isNaN(d.getTime())) return {date:'',time:''};
  return {
    date:[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'),
    time:[String(d.getHours()).padStart(2,'0'),String(d.getMinutes()).padStart(2,'0')].join(':')
  };
}
function readPhoneSms(bridge) {
  const date=syncState.date;
  let from,to;
  if(date) {
    const [y,m,d]=date.split('-').map(Number);
    from=new Date(y,m-1,d,0,0,0,0).getTime()-86400000;
    to=new Date(y,m-1,d,23,59,59,999).getTime()+86400000;
  } else {
    to=Date.now()+60000;
    from=to-31*86400000;
  }
  let response;
  try {response=JSON.parse(bridge.readBankSms(from,to)||'{}');}
  catch {response={error:'read'};}
  if(response.error==='permission') {
    flash('لازم تسمح لرصيد إنه يقرأ الرسائل: اضغط «سماح» وبعدها اضغط مزامنة تاني.');
    return;
  }
  if(response.error) {flash('تعذّر قراءة الرسائل من الموبايل.');return;}
  const seen=new Set();
  const messages=[];
  for(const item of response.messages||[]) {
    const body=String(item?.body||'').trim();
    if(!body||seen.has(body)) continue;
    seen.add(body);
    messages.push({body,...stampParts(item.date)});
  }
  if(!messages.length) {
    syncState.text='';
    syncState.messages=null;
    syncState.result=null;
    syncState.report=null;
    render();
    flash(date?'مفيش رسائل بنك على الموبايل في التاريخ ده.':'مفيش رسائل بنك على الموبايل في آخر 30 يوم.');
    return;
  }
  syncState.messages=messages;
  syncState.text=messages.map(m=>m.body).join('\n');
  parseSmsDraft();
  render();
}
function autoSyncSms() {
  const bridge=smsBridge();
  if(!bridge||syncState.result||syncAuto) return;
  syncAuto=true;
  readPhoneSms(bridge);
}
function takeSharedText() {
  if(!location.search) return;
  const params=new URLSearchParams(location.search);
  const text=params.get('text')?.trim()||[params.get('title'),params.get('url')].map(x=>(x||'').trim()).filter(Boolean).join('\n');
  try {history.replaceState(null,'',location.pathname+(text?'#sync':location.hash));}
  catch {if(text) location.hash='sync';}
  if(!text) return;
  syncState={text,date:'',result:null,report:null,messages:null};
  try {parseSmsDraft();} catch {syncState.result=null;}
}
function balanceReport(result) {
  const latest=new Map();
  for(const item of result.items) {
    if(!item.cardId||item.availableMinor==null||item.duplicate==='repeated') continue;
    const key=item.date+' '+(item.time||'99:99');
    const prior=latest.get(item.cardId);
    if(!prior||key>prior.key) latest.set(item.cardId,{key,item});
  }
  const checks=[];
  for(const {item} of latest.values()) {
    const card=data.cards.find(c=>c.id===item.cardId);
    const m=metrics.find(x=>x.card.id===item.cardId);
    if(!card||!m) continue;
    checks.push({cardId:item.cardId,cardName:card.name,last4:card.last4||item.last4,currency:card.currency,
      date:item.date,time:item.time,bank:item.availableMinor,app:m.available,diff:m.available-item.availableMinor,ok:m.available===item.availableMinor});
  }
  return {checks,gaps:result.gaps||[]};
}
function importSms(form) {
  const result=syncState.result;
  if(!result) throw new Error('اضغط مزامنة أولًا لمراجعة الرسائل.');
  const picked=new FormData(form).getAll('item').map(Number).filter(Number.isInteger);
  if(!picked.length) throw new Error('اختر حركة واحدة على الأقل.');
  const existingKeys=new Set(data.transactions.filter(t=>!t.deleted&&t.smsKey).map(t=>t.smsKey));
  const records=[];
  for(const index of picked) {
    const item=result.items[index];
    if(!item||existingKeys.has(item.key)) continue;
    const chosen=form.elements['card-'+index]?.value||'';
    const card=data.cards.find(c=>c.id===(item.cardId||chosen));
    if(!card) throw new Error('اختار بطاقة للحركة: '+(item.merchant||item.amountText+' جم')+' بتاريخ '+item.date+'.');
    let amount;
    try {amount=minor(item.amountText,card.currency);}
    catch {throw new Error('مبلغ الرسالة ('+item.amountText+') مش مناسب لعملة بطاقة '+card.name+'.');}
    const isPayment=item.kind==='payment';
    const label=describeSms(item);
    const record={id:newId(),card:card.id,date:item.date,posting:item.date,amount,type:item.kind,
      merchant:isPayment?(item.channel||'رسالة البنك'):item.merchant,method:isPayment?(item.channel||'رسالة البنك'):'',
      paymentKind:isPayment?'partial':'',status:'posted',category:'',
      ...(isPayment?{paymentMonth:item.date.slice(0,7)}:{}),
      notes:[label,item.time?'الساعة '+item.time:'',item.dateNote?(item.dateNote==='sms'?'التاريخ من وقت وصول الرسالة':'التاريخ من تاريخ اليوم (مفيش تاريخ واضح في الرسالة)'):'',item.raw].filter(Boolean).join(' · ').slice(0,700),due:'',smsKey:item.key};
    existingKeys.add(item.key);
    records.push(record);
  }
  if(!records.length) throw new Error('الحركات المختارة مسجّلة بالفعل.');
  const detail=records.map(r=>r.merchant||'حركة').join('، ').slice(0,300);
  return commit(d=>{d.transactions.push(...records);},'مزامنة رسائل البنك',detail)
    .then(()=>{
      const report=balanceReport(result);
      const problems=report.gaps.length+report.checks.filter(c=>!c.ok).length;
      syncState={text:'',date:'',result:null,report,messages:null};
      if(problems) {
        render();
        flash('تمت إضافة '+records.length+' حركة، لكن في فرق في مطابقة الرصيد المتاح — راجع التقرير.');
      } else {
        navigate('transactions');
        flash('تمت إضافة '+records.length+' حركة من رسائل البنك، والرصيد المتاح مطابق لآخر رسالة.');
      }
    });
}
const dialog=$('#dialog');
const form=$('#form').cloneNode(true);
const main=$('#main');
const pageName=()=>Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'dashboard';
const navigate=page=>{
  if(pageName()===page) render();
  else location.hash=page;
  $('#sidebar').classList.remove('open');
  if(page==='sync') autoSyncSms(); else syncAuto=false;
};
function flash(message,control) {
  clearTimeout(task);
  const toast=$('#toast');
  toast.textContent=message;
  onToast=control?.callback;
  if(control) toast.insertAdjacentHTML('beforeend',btn(control.caption,'toast','','text-button'));
  task=setTimeout(()=>toast.replaceChildren(),control?12000:5200);
}
function open(title,caption,fields,callback,setup) {
  formEvents?.abort();
  formEvents=new AbortController();
  const newForm=form.cloneNode(true);
  const live=$('#form');
  live.replaceWith(newForm);
  $('#dialog-title').textContent=title;
  $('#dialog-caption').textContent=caption;
  $('#fields').innerHTML=fields;
  $('#form-error').textContent='';
  $('#submit').hidden=!callback;
  formRevision=data.revision;
  submit=callback;
  newForm.addEventListener('submit',send,{signal:formEvents.signal});
  setup?.(newForm);
  if(!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
  ($('[autofocus]')||newForm.querySelector('input:not([readonly]),select,textarea')||newForm.querySelector('[data-action="close"]')).focus();
}
function updateSyncLabel() {
  const label=$('.local-status');
  if(!label) return;
  const dot=label.querySelector('i');
  label.replaceChildren(dot,document.createTextNode(cloud.connected?
    (cloud.busy?'جارٍ مزامنة Google…':'البيانات متزامنة مع Google'):'البيانات محفوظة على هذا المتصفح'));
}
async function commit(change,action,detail,revision=dialog.open?formRevision:data.revision) {
  if(readError) throw new Error(storageAccessDenied(readError)?blockedStorageMessage:'تعذّر قراءة التخزين الحالي.');
  data=await save(change,action,detail,revision);
  migrationPending=false;
  render();
  if(cloudConnected()) void syncCloudChange(data);
  return true;
}
function render() {
  metrics=data.cards.map(c=>evaluate(data,c));
  const page=pageName();
  updateSyncLabel();
  $('#crumb').textContent=pages[page][0];
  $('#calendar-date').textContent=longDate();
  $('#nav').innerHTML=Object.entries(pages).filter(([key])=>key!=='settings').map(([key,[label,symbol]])=>
    '<button type="button" class="nav-item '+(key===page?'active':'')+'" data-nav="'+key+'" '+(key===page?'aria-current="page"':'')+'>'+icon(symbol)+h(label)+'</button>').join('');
  $('.settings-link').classList.toggle('active',page==='settings');
  $('.bell').classList.toggle('signal',alertList(metrics).some(x=>x.days<=data.settings.reminderDays)||dueReminders().length>0);
  const blocked=storageAccessDenied(readError);
  const storageNotice=blocked?blockedStorageMessage:readError?'تعذّر قراءة بيانات المتصفح. '+readError.message:
    migrationPending?'البيانات ظاهرة بالتحديث الجديد، لكن المتصفح لم يتمكّن من حفظ ترحيلها.':'';
  const browserLink=blocked&&location.protocol!=='file:'?'<a class="button secondary small" href="'+h(appUrl)+'" target="_blank" rel="noopener">فتح رصيد في المتصفح</a>':'';
  main.innerHTML=(storageNotice?'<div class="notice warn" role="alert">'+h(storageNotice)+' '+browserLink+'</div>':'')+
    view(page,data,metrics,filters,scope,recentCard,spendingMonth,cloud,syncState);
}
const forms=createForms({getData:()=>data,getMetrics:()=>metrics,open,commit,flash,navigate});

function showTransactionBalance(transaction, previous) {
  const balance=metrics.find(m=>m.card.id===transaction.card);
  const card=balance.card;
  recentCard=card.id;
  render();

  const state=transactionState(transaction);
  const reason=state==='cancelled'?'الحركة ملغاة.':
    state==='scheduled'?'الحركة مجدولة لتاريخ لاحق.':
    holdsCredit(transaction,card)?'مبلغ الحركة محجوز حتى التسجيل البنكي.':
    state==='pending'?'الحركة معلّقة وسيُحتسب أثرها عند التسجيل البنكي.':'';
  flash(['تم الحفظ · '+card.name+' · '+creditChange(previous,balance.available,card.currency),reason].filter(Boolean).join('. '),
    {caption:'عرض البطاقة',callback:()=>{scope=card.id;navigate('dashboard');}});
}

function openTransaction(key, payment=false) {
  const page=pageName();
  const selected=$('select[name="scope"]')?.value;
  const selectedCard=selected?.startsWith('currency:')
    ? data.cards.find(c=>c.currency===selected.slice(9))?.id : selected;
  forms.transaction(key,payment,{card:selectedCard || filters[page]?.card || recentCard});
}

async function send(event) {
  event.preventDefault();
  const active=event.currentTarget;
  if(!submit||active.dataset.saving) return;
  const values=Object.fromEntries([...new FormData(active)].map(([k,v])=>[k,typeof v==='string'?v.trim():v]));
  active.dataset.saving='1';
  const button=active.querySelector('#submit');
  const errorBox=active.querySelector('#form-error');
  button.disabled=true;
  errorBox.textContent='';
  try {
    const previous=metrics;
    const saved=await submit(values,active);
    if(saved && active.isConnected) {
      dialog.close();
      if (saved.transaction) showTransactionBalance(saved.transaction,
        previous.find(m=>m.card.id===saved.transaction.card)?.available);
      else flash('تم الحفظ.');
      checkNotifications();
    }
  } catch(error) {
    if(active.isConnected) errorBox.textContent=error.message;
    else flash(error.message);
  } finally {button.disabled=false;delete active.dataset.saving;}
}
function download(filename,type,content) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const a=document.createElement('a');
  a.href=url;a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportCalendar() {
  const icsEscape=value=>value.replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/[,;]/g,x=>'\\'+x);
  const dateKey=date=>date.replaceAll('-','');
  const now=today();
  const known=new Map();
  for (const m of metrics) {
    for (const item of m.forecast.filter(i=>!i.projected&&i.amount>0&&i.due>=now)) {
      const key=m.card.id+'-'+item.due;
      const event=known.get(key)||{card:m.card,amount:0,due:item.due};
      event.amount+=item.amount;
      known.set(key,event);
    }
  }
  if(!known.size) return flash('لا توجد التزامات قادمة لتصديرها.');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Raseed//Payment Reminders//AR','CALSCALE:GREGORIAN'];
  for (const [key,event] of known) {
    lines.push('BEGIN:VEVENT','UID:'+key+'@raseed.local','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,''),
      'DTSTART;VALUE=DATE:'+dateKey(event.due),'DTEND;VALUE=DATE:'+dateKey(nextDay(event.due)),
      'SUMMARY:'+icsEscape('سداد البطاقة — '+event.card.name),
      'DESCRIPTION:'+icsEscape('المبلغ المتوقع '+formatMoney(event.amount,event.card.currency)),
      'BEGIN:VALARM','ACTION:DISPLAY',data.settings.reminderDays?'TRIGGER:-P'+data.settings.reminderDays+'D':'TRIGGER:PT0S',
      'DESCRIPTION:Credit card payment reminder','END:VALARM','END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  const utf8=new TextEncoder();
  const folded=lines.map(line=>{
    const parts=[];
    let segment='', length=0;
    for(const char of line) {
      const size=utf8.encode(char).length;
      if(length+size>75){parts.push(segment);segment=' ';length=1;}
      segment+=char;length+=size;
    }
    return [...parts,segment].join('\r\n');
  });
  download('raseed-payments.ics','text/calendar;charset=utf-8',folded.join('\r\n')+'\r\n');
}
async function enableNotifications() {
  if(data.settings.notifications) {
    await commit(d=>{d.settings.notifications=false;},'إيقاف الإشعارات','المتصفح');
    return flash('تم إيقاف إشعارات المتصفح.');
  }
  if(!('Notification' in window)) return flash('هذا المتصفح لا يدعم الإشعارات. يمكنك تنزيل تقويم السداد.');
  const notificationPermission=await Notification.requestPermission();
  if(notificationPermission!=='granted') return flash('تعذّر الحصول على إذن الإشعارات. راجع إعدادات المتصفح أو نزّل تقويم السداد.');
  await commit(d=>{d.settings.notifications=true;},'تفعيل الإشعارات','المتصفح');
  flash('تم تفعيل إشعارات المتصفح أثناء فتح التطبيق.');
  checkNotifications();
}
function dueReminders() {
  const now=Date.now();
  return data.reminders.filter(r=>!r.deleted&&Date.parse(r.at)<=now);
}
function checkNotifications() {
  const canNotify=data.settings.notifications&&'Notification' in window&&Notification.permission==='granted';
  try {
    const key='raseed.reminded.v1';
    const now=today();
    const prior=JSON.parse(localStorage.getItem(key)||'{}');
    const delivered=Object.fromEntries(Object.entries(prior).filter(([,day])=>distance(day,now)<60));
    for(const event of alertList(metrics).filter(x=>x.days<=data.settings.reminderDays)) {
      if(!canNotify) break;
      const phase=event.days<0?'overdue':event.days===0?'today':'upcoming';
      const signature=event.card.id+event.due+phase;
      if(delivered[signature]) continue;
      new Notification('رصيد — '+(phase==='overdue'?'سداد متأخر':'تذكير بالسداد'),{
        body:event.card.name+' · '+event.due+' · '+formatMoney(event.amount,event.card.currency),tag:signature
      });
      delivered[signature]=now;
    }
    for(const reminder of dueReminders()) {
      const signature='reminder:'+reminder.id+':'+reminder.at;
      if(delivered[signature]) continue;
      delivered[signature]=now;
      flash('تذكير · '+reminder.title);
      if(canNotify) new Notification('رصيد — تذكير',{
        body:reminder.title+(reminder.note?' · '+reminder.note:''),tag:signature
      });
    }
    localStorage.setItem(key,JSON.stringify(delivered));
  } catch { /* In-app reminders remain available if OS notifications are unavailable. */ }
}
function audit() {
  const deleted=data.transactions.filter(t=>t.deleted).map(t=>[
    h(t.merchant||'حركة'),dateText(t.date),money(t.amount,data.cards.find(c=>c.id===t.card).currency),
    btn('استعادة','undo',t.id,'text-button small')
  ]);
  open('سجل التعديلات والمحذوفات','راجع العمليات المسجلة واستعد الحركات المحذوفة.',
    '<section class="wide"><h3>الحركات المحذوفة</h3>'+(deleted.length?table(['الحركة','التاريخ','المبلغ','الإجراء'],deleted):empty('لا توجد حركات محذوفة'))+
    '<h3>التعديلات</h3>'+table(['الوقت','الإجراء','التفاصيل'],data.audit.map(entry=>[
      h(new Date(entry.time).toLocaleString('ar-EG')),h(entry.action),h(entry.detail)
    ]))+'</section>');
}
function limits(key) {
  const card=data.cards.find(c=>c.id===key);
  open('سجل الحد الائتماني',card.name,
    '<div class="wide">'+table(['ساري من','الحد الائتماني',''],[...card.limits].sort((a,b)=>b.date.localeCompare(a.date)).map(r=>
      [dateText(r.date),money(r.value,card.currency),btn('تصحيح','correct-limit',key+'|'+r.date,'text-button small')]))+'</div>');
}
function correctLimit(key) {
  const [id,date]=key.split('|');
  const card=data.cards.find(c=>c.id===id);
  const old=card.limits.find(r=>r.date===date);
  open('تصحيح حد ائتماني مسجّل',card.name+' · '+date,
    field('قيمة الحد',input('value',major(old.value,card.currency),'text','required dir="ltr" inputmode="decimal"')),
    v=>{
      const value=minor(v.value,card.currency);
      if(value<=0) throw new Error('أدخل مبلغًا أكبر من صفر.');
      return commit(d=>{d.cards.find(c=>c.id===id).limits.find(r=>r.date===date).value=value;},'تصحيح حد ائتماني',
        card.name+' · '+date+' · '+major(old.value,card.currency)+' ← '+major(value,card.currency)+' '+card.currency);
    });
}
async function installApp() {
  if(isInstalled()) return flash('رصيد مفتوح بالفعل كتطبيق.');
  if(await startInstall()) return;

  const agent=navigator.userAgent;
  const ios=/iPhone|iPad|iPod/.test(agent)||(/Macintosh/.test(agent)&&navigator.maxTouchPoints>1);
  const android=/Android/.test(agent);
  const instructions=ios?[
    'افتح رصيد في Safari.',
    'اضغط مشاركة، ثم إضافة إلى الشاشة الرئيسية، ثم إضافة.'
  ]:android?[
    'افتح رصيد في Chrome واضغط قائمة ⋮.',
    'اختار تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية.'
  ]:[
    'افتح رصيد في Chrome أو Edge وابحث عن أيقونة التثبيت بجوار عنوان الموقع.',
    'في Chrome افتح القائمة وابحث عن تثبيت الصفحة كتطبيق. في Edge اختار التطبيقات ثم تثبيت هذا الموقع كتطبيق.',
    'على Safari في Mac اختار إضافة إلى Dock من قائمة ملف.'
  ];
  open('تثبيت رصيد','بعد التثبيت هتلاقي التطبيق ضمن تطبيقات جهازك.',
    '<ol class="wide install-guide">'+instructions.map(step=>'<li>'+h(step)+'</li>').join('')+'</ol>');
  $('.dialog-foot [data-action="close"]').textContent='إغلاق';
}

function restore() {
  open('رفع نسخة احتياطية','اختر ملف JSON اللي نزّلته من إعدادات رصيد. الاستعادة تستبدل السجلات الموجودة على الجهاز ده.',
    field('ملف النسخة الاحتياطية',input('file','','file','required accept="application/json,.json"'),'',true)+
    '<p class="hint wide credit-preview" data-backup-preview role="status">اختار الملف لمراجعة محتواه قبل الاستعادة.</p>',
    async v=>{
      const incoming=await readBackup(v.file);
      return commit(d=>{
        const revision=d.revision;
        Object.assign(d,incoming,{revision,reminders:incoming.reminders.length?incoming.reminders:d.reminders});
      },'استعادة نسخة','السجلات المحلية');
    },form=>{
      const fileInput=form.elements.file;
      const summary=form.querySelector('[data-backup-preview]');
      const button=form.querySelector('#submit');
      button.disabled=true;
      button.textContent='استعادة النسخة';
      fileInput.addEventListener('change',async ()=>{
        const file=fileInput.files[0];
        button.disabled=true;
        if(!file) {summary.textContent='اختار الملف لمراجعة محتواه قبل الاستعادة.';return;}
        summary.textContent='جارٍ قراءة النسخة…';
        try {
          const incoming=await readBackup(file);
          if(fileInput.files[0]!==file) return;
          const active=incoming.transactions.filter(t=>!t.deleted).length;
          summary.textContent='النسخة فيها '+incoming.cards.length+' بطاقة مسجّلة و'+active+' حركة.';
          button.disabled=false;
        } catch(error) {
          if(fileInput.files[0]===file) summary.textContent=error.message;
        }
      });
    });
}
async function undo(id) {
  await commit(d=>{d.transactions.find(t=>t.id===id).deleted=false;},'استعادة حركة',data.transactions.find(t=>t.id===id).merchant||'حركة');
  flash('تمت استعادة الحركة.');
  if(dialog.open) audit();
}
function remove(id) {
  const t=data.transactions.find(x=>x.id===id);
  open('حذف الحركة',t.merchant||'حركة مسجلة','<p class="hint wide">يُعاد احتساب الأرصدة بعد الحذف. يمكنك استعادة الحركة من سجل التعديلات.</p>',
    async ()=>{
      await commit(d=>{d.transactions.find(x=>x.id===id).deleted=true;},'حذف حركة',t.merchant||'حركة');
      dialog.close();
      flash('تم حذف الحركة.',{caption:'تراجع',callback:()=>undo(id)});
    });
  $('#submit').textContent='حذف';
}
function removeReminder(id) {
  const reminder=data.reminders.find(r=>r.id===id);
  open('حذف التذكير',reminder.title+' · '+reminder.at.replace('T',' '),
    '<p class="hint wide">هيتشال من كل الأجهزة بعد المزامنة.</p>',
    async ()=>{
      await commit(d=>{d.reminders.find(r=>r.id===id).deleted=true;},'حذف تذكير',reminder.title);
      dialog.close();
      flash('تم حذف التذكير.');
    });
  $('#submit').textContent='حذف';
}
function removeDemo() {
  open('حذف البيانات التجريبية','ستُحذف البطاقات التجريبية والحركات المرتبطة بها.',
    '<p class="hint wide">تعرف على البطاقات التجريبية من التنبيه أعلى لوحة المتابعة.</p>',
    ()=>commit(d=>{
      const sample=new Set(d.cards.filter(c=>c.demo).map(c=>c.id));
      const related=new Set(d.transactions.filter(t=>sample.has(t.card)).map(t=>t.id));
      d.cards=d.cards.filter(c=>!sample.has(c.id));
      d.transactions=d.transactions.filter(t=>!sample.has(t.card));
      d.plans=d.plans.filter(p=>!related.has(p.source));
      d.statements=d.statements.filter(s=>!sample.has(s.card));
    },'حذف البيانات التجريبية','لوحة المتابعة'));
  $('#submit').textContent='حذف';
}
const handlers={
  card:forms.card,opening:forms.opening,limit:forms.limit,limits,'correct-limit':correctLimit,
  transaction:openTransaction,payment:key=>openTransaction(key,true),
  'confirm-payment':key=>forms.transaction(key,true,{confirm:true}),
  plan:forms.plan,convert:key=>forms.plan('',{source:data.transactions.find(x=>x.id===key)}),
  statement:forms.statement,settle:forms.settle,allocation:forms.allocation,
  preferences:forms.preferences,category:forms.category,delete:remove,undo,audit,restore,
  reminder:forms.reminder,'delete-reminder':removeReminder,
  install:installApp,
  backup:()=>download('raseed-backup-'+today()+'.json','application/json',JSON.stringify(data,null,2)),
  'connect-cloud':async ()=>{
    if(!cloudConfigured()) throw new Error('يلزم إنشاء مشروع Firebase وربط التطبيق به أولًا.');
    await connectCloud();
    flash('تم ربط رصيد بـGoogle. سجّل بالحساب نفسه على أجهزتك لمزامنة البيانات.');
  },
  'disconnect-cloud':disconnectCloud,
  notifications:enableNotifications,calendar:exportCalendar,
  demo:async ()=>{
    if(data.cards.length) return;
    const sample=demo();
    await commit(d=>{d.cards.push(...sample.cards);d.transactions.push(...sample.transactions);d.plans.push(...sample.plans);},'إضافة عينة تجريبية','لوحة المتابعة');
  },
  'remove-demo':removeDemo, 'clear-filter':key=>{filters[key]={};render();},
  'paste-sms':async ()=>{
    let text;
    try {text=await navigator.clipboard.readText();}
    catch {return flash('المتصفح رفض قراءة الحافظة. الصق الرسائل يدويًا في الخانة.');}
    if(!text?.trim()) return flash('الحافظة فاضية.');
    const current=syncState.text.trim();
    syncState.text=current?current+'\n'+text.trim():text.trim();
    parseSmsDraft();
    navigate('sync');
  },
  'clear-sms':()=>{syncState={text:'',date:'',result:null,report:null,messages:null};syncAuto=true;navigate('sync');},
  spending:card=>{filters.transactions={card,spending:'on'};navigate('transactions');},
  go:navigate,scope:key=>{scope=key;navigate('dashboard');},
  toast:()=>onToast?.(),close:()=>dialog.close(),
  menu:()=>$('#sidebar').classList.toggle('open')
};
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action],[data-nav]');
  if(!button) return;
  if(button.dataset.nav) return navigate(button.dataset.nav);
  try {await handlers[button.dataset.action]?.(button.dataset.id??'');}
  catch(error) {flash(error.message);}
});
main.addEventListener('submit',async event=>{
  const target=event.target;
  if(target.id==='sync-form') {
    event.preventDefault();
    const values=Object.fromEntries(new FormData(target));
    syncState.date=values.date||'';
    syncState.report=null;
    const bridge=smsBridge();
    if(bridge) {readPhoneSms(bridge);return;}
    syncState.text=(values.messages||'').trim();
    if(!syncState.text) {syncState.result=null;render();return flash('الصق رسائل البنك أولًا.');}
    parseSmsDraft();
    render();
    return;
  }
  if(target.id==='sync-import-form') {
    event.preventDefault();
    const button=target.querySelector('button[type="submit"]');
    if(button?.disabled) return;
    if(button) button.disabled=true;
    try {await importSms(target);}
    catch(error) {flash(error.message);}
    finally {if(button?.isConnected) button.disabled=false;}
    return;
  }
  if(target.id!=='filters') return;
  event.preventDefault();
  filters[target.dataset.mode]=Object.fromEntries(new FormData(target));
  render();
  $('#filters input, #filters select')?.focus();
});
main.addEventListener('change',event=>{
  if(event.target.name==='scope'){scope=event.target.value;render();$('select[name="scope"]').focus();}
  if(event.target.name==='spending-month'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) {
    spendingMonth=event.target.value;
    render();
    $('input[name="spending-month"]').focus();
  }
});
window.addEventListener('hashchange',render);
window.addEventListener('storage',async event=>{
  if(event.key!==storageKey&&event.key!==null) return;
  await reloadData();
  render();
});
window.addEventListener('focus',checkNotifications);
configureCloud({
  getData:()=>data,
  applyRemote:remote=>{
    data=remote;
    localStorage.setItem(storageKey,JSON.stringify(data));
    readError=null;
    migrationPending=false;
    render();
  },
  onStatus:status=>{cloud=status;updateSyncLabel();if(pageName()==='settings') render();}
});
document.querySelectorAll('[data-icon]').forEach(node=>{node.innerHTML=icon(node.dataset.icon);});
setupInstall($('#install-app'));
window.onRaseedSmsPermission=()=>{if(pageName()==='sync'&&smsBridge()) readPhoneSms(smsBridge());};
takeSharedText();
render();
checkNotifications();
let renderedDay=today();
setInterval(()=>{
  if(renderedDay!==today()){renderedDay=today();render();}
  checkNotifications();
},60000);
