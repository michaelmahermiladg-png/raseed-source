Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
import { CATEGORIES, EXTRA_CATEGORIES, arabicCategory, dayInMonth, today, schedule } from './engine.mjs';

export const storageKey='raseed.credit.v1:'+new URL('./',import.meta.url).pathname;
export const defaults=()=>({
  version:1,revision:0,schemaVersion:migrations.length,categoryLocale:'ar',cards:[],transactions:[],plans:[],statements:[],audit:[],
  categories:[...CATEGORIES],settings:{thresholds:[50,75,90],horizon:12,reminderDays:7,notifications:false}
});
export const id=()=>crypto.randomUUID();
export function localizeCategories(data) {
  if(data.categoryLocale==='ar') return data;
  for(const t of data.transactions) t.category=arabicCategory(t.category||'');
  data.categories=[...new Set([...data.categories.map(arabicCategory),...EXTRA_CATEGORIES,
    ...data.transactions.map(t=>t.category).filter(Boolean)])];
  data.categoryLocale='ar';
  return data;
}
const migrations = [
  localizeCategories,
  data=>{
    for(const t of data.transactions) {
      if(t.type==='payment'&&!t.paymentMonth) t.paymentMonth=t.date.slice(0,7);
    }
  }
];

export function migrateData(data) {
  const version=data.schemaVersion ?? 0;
  if(data.version!==1||!Number.isInteger(version)||version<0||version>migrations.length) {
    throw new Error('إصدار البيانات المخزنة غير مدعوم.');
  }
  for(const migrate of migrations.slice(version)) migrate(data);
  data.schemaVersion=migrations.length;
  return data;
}

function readStored() {
  const raw=localStorage.getItem(storageKey);
  return raw?JSON.parse(raw):defaults();
}

export function storageAccessDenied(error) {
  return error?.name==='SecurityError'||error?.name==='NotAllowedError';
}

async function withStorageLock(action) {
  let started=false;
  try {
    const locks=navigator.locks;
    if(locks) return await locks.request(storageKey,()=>{
      started=true;
      return action();
    });
  } catch(error) {
    // Embedded previews can expose the API while denying access to it.
    if(started||!storageAccessDenied(error)) throw error;
  }
  return action();
}

export async function loadData() {
  return withStorageLock(()=>{
    const stored=readStored();
    const previousVersion=stored.schemaVersion;
    const data=migrateData(stored);
    if(data.schemaVersion===previousVersion) return {data};

    // Mark the write as a newer revision so forms open in another tab cannot overwrite it.
    const updated={...data,revision:data.revision+1};
    try {
      localStorage.setItem(storageKey,JSON.stringify(updated));
      return {data:updated};
    } catch {
      return {data,migrationPending:true};
    }
  });
}

export async function save(change,action,detail,revision) {
  return withStorageLock(()=>{
    const fresh=migrateData(readStored());
    if (fresh.revision!==revision) throw new Error('تغيّرت البيانات في تبويب آخر. أعد فتح النموذج وحاول مجددًا.');
    const before=JSON.parse(JSON.stringify(fresh));
    change(fresh);
    const changedAt=new Date().toISOString();
    for(const key of ['cards','transactions','plans','statements']) {
      const old=new Map((before[key]||[]).map(item=>[item.id,item]));
      for(const item of fresh[key]||[]) {
        const prior=old.get(item.id);
        if(!prior||JSON.stringify({...prior,syncUpdatedAt:''})!==JSON.stringify({...item,syncUpdatedAt:''})) item.syncUpdatedAt=changedAt;
      }
    }
    if(JSON.stringify(before.settings)!==JSON.stringify(fresh.settings)) fresh.settingsSyncUpdatedAt=changedAt;
    fresh.audit.unshift({id:id(),time:changedAt,action,detail});
    fresh.revision++;
    localStorage.setItem(storageKey,JSON.stringify(fresh));
    return fresh;
  });
}
export function demo() {
  const now=today();
  const last=dayInMonth(now,-1,1);
  const before=dayInMonth(now,-2,1);
  const makeCard=(name,bank,last4,limit)=>({
    id:id(),name,bank,last4,currency:'EGP',closeDay:0,dueDay:27,dueOffset:1,
    minRate:5,minFixed:10000,opening:0,openDate:dayInMonth(now,-6,1),
    reserve:'principal',pendingHold:true,allocation:'oldest',
    limits:[{date:dayInMonth(now,-6,1),value:limit*100}],demo:true
  });
  const a=makeCard('بلاتينيوم','البنك الأهلي','4729',80000);
  const b=makeCard('كاش باك','بنك مصر','1863',45000);
  const tx=(card,date,merchant,amount,type='purchase',category='تسوق')=>({
    id:id(),card:card.id,date,posting:date,merchant,amount:amount*100,type,category:arabicCategory(category),status:'posted',notes:'',due:''
  });
  const laptop=tx(a,dayInMonth(last,0,4),'كمبيوتر محمول',24000,'installment','Electronics');
  const transactions=[
    laptop,tx(a,dayInMonth(last,0,7),'متجر المنزل',3400),
    tx(a,dayInMonth(last,0,21),'محطة الوقود',1150,'purchase','Fuel'),
    tx(b,dayInMonth(last,0,12),'السوبرماركت',2470,'purchase','Groceries'),
    tx(a,dayInMonth(before,0,8),'مستلزمات المكتب',4800),
    tx(b,dayInMonth(before,0,19),'مطعم',860,'purchase','Restaurants'),
    tx(a,dayInMonth(now,-3,11),'اشتراك شهري',1850,'purchase','Subscriptions'),
    tx(b,dayInMonth(now,-4,19),'صيانة سيارة',7200,'purchase','Car Expenses'),
    tx(a,dayInMonth(now,-5,22),'مشتريات',6100),
    tx(a,now,'صيدلية',675,'purchase','Medical'),tx(b,now,'مشتريات منزلية',1865),
    {...tx(a,dayInMonth(now,0,1),'سداد بنكي',5300,'payment',''),paymentMonth:now.slice(0,7),paymentKind:'partial',method:'تحويل بنكي'},
    {...tx(b,dayInMonth(last,0,22),'سداد بنكي',7000,'payment',''),paymentMonth:last.slice(0,7),paymentKind:'partial',method:'تحويل بنكي'}
  ];
  const terms={amount:2400000,term:12,firstDue:dayInMonth(now,0,27),mode:'zero',rate:0,fees:0,actual:0};
  return {cards:[a,b],transactions,plans:[{...terms,id:id(),source:laptop.id,converted:laptop.date,rows:schedule(terms)}]};
}
