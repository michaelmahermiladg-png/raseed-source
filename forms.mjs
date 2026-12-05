import { cycle, dayInMonth, today, TYPES, minor, major, effective, schedule, evaluate, amountDueForMonth, transactionState, formatMoney, arabicCategory } from './engine.mjs';
import { id } from './store.mjs';
import { h, field, input, select, textArea, flag, states, modes, paymentKinds, money, sum, creditChange } from './ui.mjs';

const find=(rows,key)=>rows.find(x=>x.id===key);
const required='required';
const date=(name,value='',props='required')=>input(name,value,'date',props);
const amount=(name,value='',props='required')=>input(name,value,'text','dir="ltr" inputmode="decimal" '+props);
const number=(name,value,min,max,step=1)=>input(name,value,'number','required min="'+min+'" max="'+max+'" step="'+step+'"');
const text=(name,value,max=100,props='required')=>input(name,value,'text','maxlength="'+max+'" '+props);
const choices=(name,options,value)=>select(name,Object.entries(options),value);
const cardChoice=(data,card)=>select('card',data.cards.map(c=>[c.id,c.name+' · '+c.currency]),card,'required');
const settings={
  reserve:{principal:'حجز كامل أصل التقسيط',billed:'حجز الأقساط المحمّلة فقط'},
  allocation:{oldest:'الأقدم استحقاقًا أولًا',installments:'الأقساط المفوترة أولًا'}
};
const currencies='EGP USD EUR GBP SAR AED KWD QAR BHD OMR JOD CAD CHF AUD JPY CNY SEK'.split(' ');
const amountPrefill=(n,c)=>n==null?'':major(n,c);
const expect=(ok,msg)=>{ if(!ok) throw new Error(msg); };
const ensureDate=(when,msg)=>expect(/^\d{4}-\d\d-\d\d$/.test(when)&&when>='1901-01-01'&&when<='2199-12-31'&&new Date(when).toJSON()?.slice(0,10)===when,msg);
const setRecord=(rows,record)=>{const i=rows.findIndex(x=>x.id===record.id);if(i<0) rows.push(record);else rows[i]=record;};
const cash=(value,currency,signed=false)=>minor(value,currency,{signed});
const positive=(value,currency)=>{const n=cash(value,currency);expect(n>0,'أدخل مبلغًا أكبر من صفر.');return n;};
const asNumber=(v,min,max,step=1)=>{const n=Number(v);expect(v!==''&&Number.isFinite(n)&&n>=min&&n<=max&&Math.abs(n/step-Math.round(n/step))<1e-7,'تحقق من القيم الرقمية.');return n;};
const cardWith=(data,v)=>{const card=find(data.cards,v.card);expect(card,'اختر بطاقة.');return card;};
const whenPosted=(v)=>{ensureDate(v.date,'تحقق من تاريخ العملية.'); if(v.posting){ensureDate(v.posting,'تحقق من تاريخ اعتماد العملية.');expect(v.posting>=v.date,'تاريخ الاعتماد يجب أن يوافق تاريخ العملية أو يليه.');}};

function categoryFields(data, selected='', newName='') {
  return field('التصنيف',select('category',[['','بدون تصنيف'],...data.categories.map(name=>[name,name])],selected))+
    field('إضافة تصنيف جديد',text('newCategory',newName,100,'placeholder="مثال: خضار وفاكهة"'),'اختياري. يُحفظ التصنيف مع الحركة.');
}
function chosenCategory(data, values) {
  const name=arabicCategory(values.newCategory||values.category||'');
  return data.categories.find(c=>c.toLowerCase()===name.toLowerCase()) || name;
}
function storeMovement(data, record) {
  if(record.category && !data.categories.includes(record.category)) data.categories.push(record.category);
  setRecord(data.transactions,record);
}

export function createForms({getData,getMetrics,open,commit,flash,navigate}) {
  function card(key) {
    const old=find(getData().cards,key);
    const currency=old?.currency||'EGP';
    const openingFields=field('المديونية السابقة (الرصيد الافتتاحي)',amount('opening',old?amountPrefill(old.opening,currency):'0'),
      'اتركها صفرًا إذا بدأت تسجيل الحركات من غير مديونية سابقة. أدخل مبلغًا سالبًا للرصيد الدائن فقط.')+
      field('تاريخ المديونية السابقة',date('openDate',old?.openDate??dayInMonth(today(),0,1)));
    open(old?'تعديل البطاقة':'إضافة بطاقة','أدخل اسم البنك والبطاقة وإعدادات دورة الكشف.',
      field('اسم البنك',text('bank',old?.bank))+
      field('اسم البطاقة',text('name',old?.name))+
      field('آخر أربعة أرقام',text('last4',old?.last4,4,'inputmode="numeric" pattern="[0-9]{4}"'),'اختياري')+
      (old?field('العملة',text('currency',currency,3,'readonly')):field('العملة',select('currency',currencies.map(c=>[c,c]),currency))+
        field('الحد الائتماني',amount('limit'),'أدخل إجمالي الحد المحدد للبطاقة.')+field('الحد ساري من',date('limitDate',dayInMonth(today(),0,1))))+
      field('يوم إغلاق كشف الحساب',select('closeDay',[[0,'آخر يوم من الشهر'],...Array.from({length:31},(_,i)=>[i+1,i+1])],old?.closeDay??0))+
      field('يوم السداد الشهري',number('dueDay',old?.dueDay??27,1,31),'يُستخدم آخر يوم في الشهور الأقصر.')+
      field('السداد بعد شهر الإغلاق',select('dueOffset',[[0,'في شهر الإغلاق'],[1,'الشهر التالي'],[2,'بعد شهرين']],old?.dueOffset??1))+
      field('الحد الأدنى (%)',number('minRate',old?.minRate??0,0,100,.01))+
      field('أدنى مبلغ ثابت للسداد',amount('minFixed',old?amountPrefill(old.minFixed,currency):'0'),'يُستخدم الأكبر بين المبلغ والنسبة بحد أقصى رصيد الكشف.')+
      '<details class="wide opening-setup" '+(old?.opening?'open':'')+'><summary>مديونية أو رصيد دائن قبل أول حركة (اختياري)</summary>'+
      '<div class="opening-fields">'+openingFields+'</div></details>'+
      field('سياسة حجز التقسيط',choices('reserve',settings.reserve,old?.reserve??'principal'))+
      field('أولوية توزيع السداد',choices('allocation',settings.allocation,old?.allocation??'oldest'))+
      flag('pendingHold',old?.pendingHold??true,'حجز عمليات الخصم المعلّقة من الحد الائتماني')+
      (old?'<p class="hint wide">تعديل قواعد الدورة يعيد حساب السجلات السابقة. يمكن ضبط تواريخ كشف البنك في شاشة كشوف الحساب.</p>':''),
      v=>{
        expect(v.name&&v.bank,'اكتب اسم البطاقة والبنك.');
        expect(!v.last4||/^\d{4}$/.test(v.last4),'أدخل آخر أربعة أرقام فقط.');
        expect(currencies.includes(v.currency),'اختر عملة مدعومة.');
        ensureDate(v.openDate,'تاريخ الرصيد الافتتاحي غير صالح.');
        if(!old) ensureDate(v.limitDate,'تاريخ نفاذ الحد غير صالح.');
        const record={...old,id:old?.id||id(),name:v.name,bank:v.bank,last4:v.last4,currency:v.currency,
          closeDay:asNumber(v.closeDay,0,31),dueDay:asNumber(v.dueDay,1,31),dueOffset:asNumber(v.dueOffset,0,2),
          minRate:asNumber(v.minRate,0,100,.01),minFixed:cash(v.minFixed,v.currency),opening:cash(v.opening,v.currency,true),
          openDate:v.openDate,reserve:v.reserve,pendingHold:!!v.pendingHold,allocation:v.allocation,
          limits:old?.limits||[{date:v.limitDate,value:positive(v.limit,v.currency)}]};
        if(record.dueOffset===0) {
          expect(['2024-02-01','2025-02-01','2025-04-01','2025-05-01'].every(d=>cycle(d,record).close<cycle(d,record).due),
            'اختر يوم سداد يلي الإغلاق في جميع الشهور أو استخدم الشهر التالي.');
        }
        return commit(d=>setRecord(d.cards,record),old?'تعديل بطاقة':'إضافة بطاقة',record.name);
      });
  }

  function opening(key) {
    const data=getData();
    const card=find(data.cards,key);
    const current=getMetrics().find(m=>m.card.id===key);
    const currency=card.currency;
    open('مراجعة المديونية السابقة',card.name+' · الحد الائتماني '+major(current.limit,currency)+' '+currency,
      '<p class="hint wide">المديونية السابقة هي المبلغ اللي كان مستخدم بالفعل قبل تسجيل أول حركة. لو بدأت والحد كله متاح، سجّل المديونية السابقة بصفر.</p>'+
      field('المديونية السابقة (الرصيد الافتتاحي)',amount('opening',major(card.opening,currency)))+
      field('تاريخ المديونية السابقة',date('openDate',card.openDate))+
      '<button type="button" class="button secondary wide" data-opening-zero>بدأت من غير مديونية</button>'+
      '<p class="hint wide credit-preview" data-credit-preview aria-live="polite"></p>',
      v=>{
        ensureDate(v.openDate,'تاريخ المديونية السابقة غير صالح.');
        const opening=cash(v.opening,currency,true);
        return commit(d=>setRecord(d.cards,{...card,opening,openDate:v.openDate}),
          'تصحيح الرصيد الافتتاحي',card.name+' · '+major(card.opening,currency)+' ← '+major(opening,currency)+' '+currency);
      },form=>{
        const refresh=()=>{
          const preview=form.querySelector('[data-credit-preview]');
          try {
            const openDate=form.elements.openDate.value;
            ensureDate(openDate,'تاريخ المديونية السابقة غير صالح.');
            const opening=cash(form.elements.opening.value,currency,true);
            const after=evaluate(data,{...card,opening,openDate}).available;
            preview.textContent='بعد الحفظ · '+creditChange(current.available,after,currency);
          } catch {
            preview.textContent='أدخل مبلغًا وتاريخًا صالحين لمراجعة الحد المتاح.';
          }
        };
        form.addEventListener('input',refresh);
        form.querySelector('[data-opening-zero]').addEventListener('click',()=>{
          form.elements.opening.value='0';
          refresh();
        });
        refresh();
      });
  }

  function limit(key) {
    const c=find(getData().cards,key);
    open('تعديل الحد الائتماني',c.name,
      field('الحد الجديد',amount('limit'))+field('تاريخ النفاذ',date('date',today())),
      v=>{
        ensureDate(v.date,'تاريخ نفاذ الحد غير صالح.');
        const value=positive(v.limit,c.currency);
        expect(!c.limits.some(r=>r.date===v.date),'يوجد حد مسجّل بالفعل في هذا اليوم. يمكن تعديل التاريخ من سجل الحد.');
        return commit(d=>find(d.cards,key).limits.push({date:v.date,value}), 'تعديل الحد',c.name+' · '+major(value,c.currency)+' '+c.currency+' · '+v.date);
      });
  }

  function transaction(key, payment=false, preset={}) {
    const data=getData();
    if(!data.cards.length) {flash('أضف بطاقة قبل تسجيل الحركة.');return card();}
    const old=find(data.transactions,key);
    const c=find(data.cards,old?.card??preset.card)||data.cards[0];
    const ordinary=Object.entries(TYPES).filter(([name])=>name!=='payment'||!old);
    const type=payment?'payment':old?.type||'purchase';
    const confirming=payment&&Boolean(old&&preset.confirm);
    const now=today();
    const vdate=confirming?(old.date<now?old.date:now):old?.date||preset.date||now;
    const title=confirming?'تأكيد السداد الفعلي':payment?(old?'تعديل السداد':'تسجيل سداد'):(old?'تعديل الحركة':'إضافة حركة');
    const approvedDate=confirming?now:old?.posting??preset.posting??(payment&&vdate<=now?vdate:'');
    const oldMonth=old?.paymentMonth||old?.date.slice(0,7);
    const month=oldMonth||vdate.slice(0,7);
    const recordId=old?.id||id();
    const recordedFull=old?.paymentKind==='full' && transactionState(old)==='posted';
    const autoAmount=v=>payment&&v.paymentKind==='full'&&!v.manualAmount;
    const savedAmountApplies=v=>(confirming||recordedFull)&&v.card===old.card&&v.paymentMonth===oldMonth&&
      (confirming||(v.date===old.date&&v.posting===old.posting));
    const fullAmount=(v,cardData)=>savedAmountApplies(v)?old.amount:
      amountDueForMonth(data,cardData,v.paymentMonth+'-01',v.posting||v.date,old?.id);
    function validateDates(v) {
      whenPosted(v);
      if(!payment) return;
      ensureDate(v.paymentMonth+'-01','اختر شهر الاستحقاق.');
      if(confirming) expect(v.posting&&v.posting<=today(),'أدخل تاريخ اعتماد البنك الفعلي حتى اليوم.');
      else if (v.posting>today() && (v.posting!==old?.posting||v.date!==old.date))
        throw new Error('تاريخ اعتماد البنك لازم يكون اليوم أو قبله. لو السداد مجدول، اترك الاعتماد فارغًا.');
    }
    function movement(v,cardData,calculated) {
      expect(calculated!==0,'لا يوجد مبلغ متبقٍ للسداد حتى نهاية هذا الشهر.');
      const value=calculated??(v.type==='adjustment'?cash(v.amount,cardData.currency,true):positive(v.amount,cardData.currency));
      expect(value!==0,'أدخل مبلغًا غير صفري.');
      return {...old,id:recordId,card:v.card,date:v.date,posting:v.posting,amount:value,
        type:payment?'payment':v.type,merchant:payment?v.method:v.merchant,method:payment?v.method:'',
        paymentKind:payment?v.paymentKind:'',status:payment&&v.status==='posted'&&!v.posting?'pending':v.status,
        ...(payment?{paymentMonth:v.paymentMonth,manualPaymentAmount:v.paymentKind==='full'&&Boolean(v.manualAmount)}:{}),
        category:payment?'':chosenCategory(data,v),notes:v.notes,due:payment?'':v.due};
    }
    open(title,confirming?'سجّل التاريخ اللي دفعت فيه وتاريخ اعتماد البنك. بعد الحفظ يتحدّث الحد المتاح.':
      payment?'شهر الاستحقاق بيحدد المستحقات، والحد المتاح بيتحدّث بتاريخ اعتماد السداد.':'يُحتسب الاستحقاق من تاريخ التسجيل البنكي عند توفره.',
      field('البطاقة',cardChoice(data,c.id))+
      (payment?field('نوع السداد',choices('paymentKind',paymentKinds,old?.paymentKind??'partial')):'')+
      (payment?field('شهر الاستحقاق',input('paymentMonth',month,'month','required pattern="[0-9]{4}-[0-9]{2}"'),
        'ممكن تختار شهر الاستحقاق حتى لو دفعت قبله.'):'')+
      field(payment?'تاريخ الدفع':'تاريخ العملية',date('date',vdate,confirming?'required max="'+now+'"':'required'),
        payment?'اكتب يوم الدفع الفعلي، أو اليوم المخطط له في حالة الجدولة.':'')+
      field(payment?'قيمة السداد':'المبلغ',amount('amount',old?amountPrefill(old.amount,c.currency):preset.amount),
        payment?'السداد الكامل يحسب المتبقي حتى نهاية شهر الاستحقاق.':
          'أدخل مبلغ الشراء بالموجب. المبلغ السالب مخصّص لتسوية الرصيد.')+
      (payment&&old?flag('manualAmount',old.manualPaymentAmount,'تعديل مبلغ السداد الكامل يدويًا'):'')+
      field(payment?'تاريخ اعتماد البنك':'تاريخ التسجيل البنكي',date('posting',approvedDate,confirming?'required max="'+now+'"':''),
        payment?'اتركه فارغًا لو لسه البنك ما اعتمدش السداد.':'اختياري')+
      (payment?field('طريقة السداد',text('method',old?.method,80,'placeholder="مثال: تحويل بنكي"')):
        field('نوع الحركة',select('type',ordinary,type),'الشراء والسحب والرسوم تخصم من المتاح. السداد والاسترداد يزيدانه بعد الاعتماد.')+
        field('اسم التاجر',text('merchant',old?.merchant,100,''))+
        categoryFields(data,old?.category)+
        field('استحقاق يدوي',date('due',old?.due,'')))+
      (confirming?input('status','posted','hidden'):field('الحالة',choices('status',states,old?.status??preset.status??'posted')))+
      (!payment?field('الاستحقاق المحسوب',input('expected','','text','readonly')):'')+
      '<p class="hint wide credit-preview" data-credit-preview aria-live="polite"></p>'+
      field('ملاحظات',textArea('notes',old?.notes??preset.notes,'maxlength="700"'),'',true),
      async (v,form)=>{
        const cardData=cardWith(data,v);
        validateDates(v);
        if(!payment && v.type==='installment') {
          expect(v.status==='posted','سجّل الحركة المعلّقة كشراء عادي وحوّلها إلى تقسيط بعد الاعتماد.');
          form.closest('dialog').close();return plan('',{...v,sourceDraft:old});
        }
        if(!payment && v.type==='payment') {
          form.closest('dialog').close();
          return transaction('',true,v);
        }
        const record=movement(v,cardData,autoAmount(v)?fullAmount(v,cardData):undefined);
        if(v.due) {
          ensureDate(v.due,'تاريخ الاستحقاق غير صالح.');
          expect(v.due>=cycle(v.posting||v.date,cardData).close,'يجب ألا يسبق الاستحقاق تاريخ إغلاق الكشف.');
        }
        if(old?.allocations && Object.keys(old.allocations).length) {
          expect(old.card===v.card,'امسح توزيع السداد اليدوي قبل تغيير البطاقة.');
          expect(sum(Object.values(old.allocations),x=>x)<=record.amount,'عدّل التوزيع اليدوي أولًا ليتوافق مع المبلغ الجديد.');
        }
        await commit(d=>storeMovement(d,record),confirming?'تأكيد السداد الفعلي':old?'تعديل حركة':'إضافة حركة',record.merchant||TYPES[record.type]);
        return {transaction:record};
      },form=>{
        const preview=form.querySelector('[data-credit-preview]');
        const amountInput=form.elements.amount;
        let manualAmount=amountInput.value;
        let followPaymentDate=payment&&!old&&(!approvedDate||approvedDate===vdate);
        let followPaymentMonth=payment&&!old;
        const refresh=()=>{
          const v=Object.fromEntries(new FormData(form));
          const cardData=find(data.cards,v.card);
          const day=v.posting||v.date;
          const manualOption=form.elements.manualAmount;
          if(manualOption) manualOption.closest('label').hidden=v.paymentKind!=='full';
          const full=autoAmount(v);
          if (full) {
            if(!amountInput.readOnly) manualAmount=amountInput.value;
            amountInput.readOnly=true;
          } else if (amountInput.readOnly) {
            amountInput.readOnly=false;
            if(!v.manualAmount||v.paymentKind!=='full') amountInput.value=manualAmount;
            v.amount=amountInput.value;
          }
          if(!payment) form.elements.expected.value=day&&cardData?v.due||cycle(day,cardData).due:'';
          if(v.type==='installment' || v.type==='payment') {
            preview.textContent=v.type==='installment'?'يتحدد أثر الشراء على الحد بعد إعداد خطة التقسيط.':'يظهر أثر السداد في نموذج تسجيل السداد.';
            return;
          }
          try {
            validateDates(v);
            const value=full?fullAmount(v,cardData):undefined;
            if(full) amountInput.value=major(value,cardData.currency);
            const period=full?new Intl.DateTimeFormat('ar-EG',{month:'long',year:'numeric',timeZone:'UTC'})
              .format(new Date(v.paymentMonth+'-01')):'';
            const label=full?(savedAmountApplies(v)?'مبلغ السداد المسجّل':'المتبقي للسداد حتى نهاية '+period)+
              ' · '+formatMoney(value,cardData.currency):'';
            if(full && !value) {preview.textContent=label;return;}
            const record=movement(v,cardData,value);
            const transactions=[...data.transactions];
            setRecord(transactions,record);
            const before=getMetrics().find(m=>m.card.id===v.card).available;
            const after=evaluate({...data,transactions},cardData).available;
            const effect=payment&&['scheduled','pending'].includes(transactionState(record))
              ? 'يُضاف مبلغ السداد للمتاح بعد الاعتماد الفعلي.' : creditChange(before,after,cardData.currency);
            preview.textContent=label?label+' · '+effect:'المتوقع بعد الحفظ · '+cardData.name+' · '+effect;
          } catch {
            if(full) amountInput.value='';
            preview.textContent=full?'اختر البطاقة وأدخل تاريخ سداد واعتماد صالحين لحساب المتبقي.':
              'أدخل مبلغ الحركة وتاريخًا صالحًا لعرض أثرها على الحد المتاح.';
          }
        };
        form.addEventListener('input',event=>{
          const {name,value}=event.target;
          if(name==='posting') followPaymentDate=false;
          if(name==='paymentMonth') followPaymentMonth=false;
          if(name==='date'&&followPaymentDate) form.elements.posting.value=value<=today()?value:'';
          if(name==='date'&&followPaymentMonth) form.elements.paymentMonth.value=value.slice(0,7);
          if(['amount','card','type','date','posting','due','status','paymentKind','paymentMonth','manualAmount'].includes(name)) refresh();
        });
        refresh();
      });
  }

  function plan(key,preset={}) {
    const data=getData();
    if(!data.cards.length) {flash('أضف بطاقة قبل إنشاء خطة تقسيط.');return card();}
    const old=find(data.plans,key);
    const source=old?find(data.transactions,old.source):preset.source;
    const draft=source||preset;
    const c=find(data.cards,draft.card)||data.cards[0];
    const converted=old?.converted||today();
    const manualLines=old?.mode==='manual'?old.rows.map(r=>[r.due,r.principal,r.interest,r.fee].map((x,i)=>i?major(x,c.currency):x).join(',')).join('\n'):'';
    open(old?'تعديل خطة التقسيط':source?'تحويل الشراء إلى تقسيط':'خطة تقسيط جديدة',
      source?'تُربط الخطة بالحركة الحالية ويُحرّر أصلها عند التحويل.':'سجّل بيانات الشراء وحدد طريقة احتساب جدول الأقساط.',
      (source?field('البطاقة',input('linked',c.name,'text','readonly')):field('البطاقة',cardChoice(data,c.id)))+
      field('المنتج أو وصف الشراء',text('merchant',draft.merchant))+
      categoryFields(data,draft.category??'تسوق',preset.newCategory)+
      field('تاريخ الشراء',date('date',draft.date||today(),source?'readonly':'required'))+
      field('تاريخ التسجيل البنكي',date('posting',draft.posting,source?'readonly':''))+
      field('تاريخ التحويل',date('converted',converted))+
      field('قيمة الشراء الأصلية',amount('amount',source?major(source.amount,c.currency):draft.amount,source&&!old?'readonly':'required'),
        old?'تعديل المبلغ يعيد حساب الأقساط. لو بتستخدم جدول البنك، عدّل أصل الأقساط عشان يطابق المبلغ.':'')+
      field('طريقة احتساب الفائدة',choices('mode',modes,old?.mode??'zero'))+
      field('عدد الشهور',number('term',old?.term??12,1,120))+
      field('الفائدة السنوية (%)',number('rate',old?.rate??0,0,100,.01),'الثابتة على الأصل. المتناقصة على الأصل المتبقي.')+
      field('المصروفات الإدارية',amount('fees',old?major(old.fees,c.currency):'0'))+
      field('تاريخ أول قسط',date('firstDue',old?.firstDue||cycle(converted,c).due))+
      field('القسط الفعلي',amount('actual',old?.actual?major(old.actual,c.currency):'',''),'اختياري. القسط الأخير يُسوّي فروق التقريب.')+
      field('جدول البنك',textArea('manual',manualLines,'dir="ltr" placeholder="2027-01-27,2000,150,10"'),'سطر لكل قسط بالترتيب: التاريخ، الأصل، الفائدة، الرسوم. افصل بينها بفاصلة.',true)+
      field('ملاحظات',textArea('notes',draft.notes,'maxlength="700"'),'',true),
      async v=>{
        const cardData=source?c:cardWith(data,v);
        const currency=cardData.currency;
        whenPosted(v);
        ensureDate(v.converted,'تاريخ التحويل غير صالح.');
        expect(v.converted>=effective(v) && v.converted<=today(),'التحويل يكون بعد تسجيل الشراء وحتى اليوم.');
        expect(v.merchant,'أدخل وصف الشراء.');
        const value=source&&!old?source.amount:positive(v.amount,currency);
        const terms={amount:value,mode:v.mode,term:asNumber(v.term,1,120),rate:asNumber(v.rate,0,100,.01),
          fees:cash(v.fees,currency),firstDue:v.firstDue,actual:v.actual?positive(v.actual,currency):0};
        let rows;
        if(v.mode==='manual'){
          rows=v.manual.split(/\r?\n/).filter(x=>x.trim()).map(line=>{
            const parts=line.split(/[,،]/).map(x=>x.trim());
            expect(parts.length===4,'كل سطر من جدول البنك يحتاج أربعة حقول.');
            const [due,p,i,f]=parts;
            ensureDate(due,'تاريخ غير صالح في جدول البنك.');
            return {due,principal:cash(p,currency),interest:cash(i,currency),fee:cash(f,currency)};
          });
          expect(rows.length>0&&rows.length<=120,'أدخل من 1 إلى 120 قسطًا.');
          expect(rows.every((r,i)=>r.due>=v.converted && (!i||r.due>rows[i-1].due)),
            'رتّب أقساط جدول البنك بتواريخ متزايدة تبدأ من تاريخ التحويل أو بعده.');
          expect(sum(rows,r=>r.principal)===value,'مجموع أصل الأقساط يجب أن يساوي قيمة الشراء الأصلية.');
          Object.assign(terms,{term:rows.length,fees:sum(rows,r=>r.fee),firstDue:rows[0].due,rate:0,actual:0});
        } else {
          ensureDate(terms.firstDue,'تاريخ أول قسط غير صالح.');
          expect(terms.firstDue>=v.converted,'أول قسط يجب أن يحل في تاريخ التحويل أو بعده.');
          rows=schedule(terms);
        }
        const linked={...source,id:source?.id||preset.sourceDraft?.id||id(),card:cardData.id,date:v.date,posting:v.posting,
          type:'installment',status:'posted',amount:value,merchant:v.merchant,notes:v.notes,due:source?.due||'',
          category:chosenCategory(data,v)};
        const record={...old,...terms,id:old?.id||id(),source:linked.id,converted:v.converted,rows};
        if(record.settlement) expect(record.settlement.date>=record.converted,'تاريخ التسوية يسبق تاريخ التحويل الجديد.');
        await commit(d=>{storeMovement(d,linked);setRecord(d.plans,record);},
          old?'تعديل خطة تقسيط':source?'تحويل عملية إلى تقسيط':'إضافة خطة تقسيط',v.merchant);
        return {transaction:linked};
      },form=>{
        const refresh=()=>{
          const manual=form.elements.mode.value==='manual';
          for(const name of ['manual','term','rate','fees','firstDue','actual']) {
            const node=form.elements[name];
            const active=manual===(name==='manual');
            node.closest('label').hidden=!active;
            node.required=active&&name!=='actual';
          }
        };
        form.addEventListener('change',refresh);
        refresh();
      });
  }

  function settle(key) {
    const data=getData();
    const p=find(data.plans,key);
    const t=find(data.transactions,p.source);
    const c=find(data.cards,t.card);
    open('تسوية الأقساط مبكرًا',t.merchant,
      field('تاريخ التسوية',date('date',p.settlement?.date||today()))+
      field('رسوم التسوية المبكرة',amount('fee',major(p.settlement?.fee||0,c.currency)))+
      flag('remove',false,'إلغاء التسوية المسجلة')+
      '<p class="hint wide">ترحّل التسوية أصل الأقساط التي لم تُحمّل بعد إلى كشف دورة التسوية وتستبعد فوائدها ورسومها المستقبلية. سجّل السداد المعتمد من شاشة السداد.</p>',
      v=>{
        ensureDate(v.date,'تاريخ التسوية غير صالح.');
        expect(v.date>=p.converted&&v.date<=today(),'اختر تاريخًا من التحويل وحتى اليوم.');
        const settlement={date:v.date,fee:cash(v.fee,c.currency)};
        return commit(d=>{const record=find(d.plans,key);if(v.remove) delete record.settlement;else record.settlement=settlement;},
          v.remove?'إلغاء تسوية مبكرة':'تسوية مبكرة',t.merchant);
      });
  }

  function statement(key) {
    const data=getData();
    if(!data.cards.length) {flash('أضف بطاقة قبل إدخال كشف البنك.');return card();}
    const [cardId,exact]=key.split('|');
    const c=find(data.cards,cardId)||data.cards[0];
    const m=getMetrics().find(x=>x.card.id===c.id);
    const old=data.statements.find(s=>s.card===c.id&&s.close===exact);
    const derived=m.statements.find(s=>s.close===exact);
    const computed=cycle(today(),c).close;
    const defaultClose=computed>today()?dayInMonth(computed,-1,c.closeDay):computed;
    open('مطابقة كشف البنك','يظهر فرق المراجعة ويُحتسب رصيد البنك في الالتزامات بعد الحفظ.',
      field('البطاقة',exact?input('linked',c.name,'text','readonly'):cardChoice(data,c.id))+
      field('تاريخ الإغلاق',date('close',exact||defaultClose,exact?'readonly required':'required'))+
      field('الرصيد في كشف البنك',amount('amount',amountPrefill(old?.amount??derived?.computed,c.currency)),'يمكن إدخال رصيد دائن بإشارة سالبة.')+
      field('الاستحقاق حسب البنك',date('due',old?.due||'',''))+
      field('الحد الأدنى حسب البنك',amount('minimum',amountPrefill(old?.minimum,c.currency),''))+
      (old?flag('remove',false,'إزالة المطابقة والرجوع إلى الرصيد المحسوب'):''),
      v=>{
        const cdata=exact?c:cardWith(data,v);
        ensureDate(v.close,'تاريخ الإغلاق غير صالح.');
        expect(v.close<=today() && (old || v.close===dayInMonth(v.close,0,cdata.closeDay)),'أدخل تاريخ كشف سابق يطابق يوم إغلاق البطاقة.');
        if(v.due){ensureDate(v.due,'تاريخ الاستحقاق غير صالح.');expect(v.due>=v.close,'الاستحقاق يوافق الإغلاق أو يليه.');}
        const record={card:cdata.id,close:v.close,amount:cash(v.amount,cdata.currency,true),
          due:v.due,minimum:v.minimum?cash(v.minimum,cdata.currency):null};
        return commit(d=>{
          d.statements=d.statements.filter(s=>s.card!==record.card||s.close!==record.close);
          if(!v.remove) d.statements.push(record);
        },v.remove?'إزالة مطابقة كشف':'مطابقة كشف',cdata.name+' · '+v.close);
      });
  }

  function allocation(key) {
    const data=getData();
    const t=find(data.transactions,key);
    const c=find(data.cards,t.card);
    if(!t.posting||t.status!=='posted'||t.posting>today()) return flash('يُتاح توزيع السداد بعد اعتماد البنك.');
    const m=getMetrics().find(x=>x.card.id===c.id);
    const applied=m.allocations[t.id]||{};
    const items=m.items.filter(x=>x.time<=t.posting&&(x.remaining>0||applied[x.id]||t.allocations?.[x.id]));
    const fields=items.map(x=>field((x.label||'التزام')+' · '+x.due,
      amount('item:'+x.id,amountPrefill(t.allocations?.[x.id],c.currency),''),
      'الموزع حاليًا '+major(applied[x.id]||0,c.currency)+' '+c.currency));
    open('توزيع السداد يدويًا','المبلغ المتبقي بعد التوزيع اليدوي يتبع أولوية توزيع البطاقة.',
      '<div class="hint wide">مبلغ السداد '+money(t.amount,c.currency)+'. اترك الحقول فارغة للرجوع إلى التوزيع التلقائي.</div>'+
      fields.join('')+(fields.length?'':'<p class="hint wide">يمكن حفظ هذا النموذج لمسح أي تخصيص سابق.</p>'),
      v=>{
        const manual={};
        for(const x of items) {
          const raw=v['item:'+x.id];
          const value=raw?cash(raw,c.currency):0;
          if(value) manual[x.id]=value;
        }
        expect(sum(Object.values(manual),x=>x)<=t.amount,'تجاوز مجموع التوزيع قيمة السداد.');
        return commit(d=>{find(d.transactions,key).allocations=manual;},'تسوية توزيع السداد',c.name+' · '+t.posting);
      });
  }

  function preferences() {
    const s=getData().settings;
    open('تفضيلات لوحة المتابعة','اضبط مؤشرات استهلاك البطاقة وفترة التوقع.',
      field('تنبيه الاستخدام الأول (%)',number('first',s.thresholds[0],1,100))+
      field('تنبيه الاستخدام المرتفع (%)',number('second',s.thresholds[1],1,100))+
      field('تنبيه الاستخدام الحرج (%)',number('third',s.thresholds[2],1,100))+
      field('عدد أشهر التوقع',number('horizon',s.horizon,1,36))+
      field('التذكير قبل السداد (أيام)',number('reminderDays',s.reminderDays,0,30)),
      v=>{
        const thresholds=['first','second','third'].map(k=>asNumber(v[k],1,100));
        expect(thresholds[0]<thresholds[1]&&thresholds[1]<thresholds[2],'يجب أن تزيد حدود التنبيه بالترتيب.');
        return commit(d=>Object.assign(d.settings,{thresholds,horizon:asNumber(v.horizon,1,36),reminderDays:asNumber(v.reminderDays,0,30)}),
          'تعديل التفضيلات','التوقع والتنبيهات');
      });
  }
  function category(old) {
    const data=getData();
    open(old?'تعديل التصنيف':'تصنيف جديد','',
      field('اسم التصنيف',text('name',old),'',true),
      v=>{
        const name=arabicCategory(v.name);
        expect(name,'أدخل اسم التصنيف.');
        expect(!data.categories.some(x=>x!==old&&x.toLowerCase()===name.toLowerCase()),'اسم التصنيف مسجّل بالفعل.');
        return commit(d=>{
          if(old){
            d.categories=d.categories.map(c=>c===old?name:c);
            d.transactions.filter(t=>t.category===old).forEach(t=>{t.category=name;});
          } else d.categories.push(name);
        },old?'تعديل تصنيف':'إضافة تصنيف',name);
      });
  }
  function reminder(key) {
    const old=find(getData().reminders,key);
    const pad=n=>String(n).padStart(2,'0');
    const nextHour=new Date(Date.now()+60*60*1000);
    const suggested=nextHour.getFullYear()+'-'+pad(nextHour.getMonth()+1)+'-'+pad(nextHour.getDate())+'T'+pad(nextHour.getHours())+':00';
    open(old?'تعديل التذكير':'تذكير جديد','يوصلك تنبيه في الموعد ده وأنت فاتح رصيد على الجهاز.',
      field('عنوان التذكير',text('title',old?.title,120))+
      field('التاريخ',date('date',old?.at.slice(0,10)||suggested.slice(0,10)))+
      field('الوقت',input('time',old?.at.slice(11,16)||suggested.slice(11,16),'time','required'))+
      field('ملاحظة',textArea('note',old?.note||'','maxlength="700"'),'اختياري',true)+
      '<p class="hint wide">الإشعارات بتظهر لما رصيد يبقى مفتوح على الجهاز. لو الجهاز مقفول، التذكير هيفضل ظاهر في صفحة التذكيرات.</p>',
      v=>{
        expect(v.title,'اكتب عنوان التذكير.');
        ensureDate(v.date,'تاريخ التذكير غير صالح.');
        expect(/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time),'اختر وقتًا صحيحًا.');
        const at=v.date+'T'+v.time;
        expect(Number.isFinite(Date.parse(at)),'موعد التذكير غير صالح.');
        if(!old) expect(Date.parse(at)>Date.now(),'اختر موعدًا في المستقبل.');
        const record={...old,id:old?.id||id(),title:v.title,note:v.note||'',at,deleted:false,createdAt:old?.createdAt||new Date().toISOString()};
        return commit(d=>setRecord(d.reminders,record),old?'تعديل تذكير':'إضافة تذكير',v.title+' · '+at.replace('T',' '));
      });
  }
  return {card,opening,limit,transaction,plan,settle,statement,allocation,preferences,category,reminder};
}
