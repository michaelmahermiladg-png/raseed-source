import { formatMoney, today } from './engine.mjs';

const icons = {
  wallet:'<path d="M19 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2H5a2 2 0 0 1 0-4"/><path d="M21 12h-5a2 2 0 0 0 0 4h5"/>',
  dashboard:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  card:'<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M3 10h18M6 15h3"/>',
  arrows:'<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',
  layers:'<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4M8 15h3m3 0h2"/>',
  file:'<path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm8 0v5h5M8 12h7m-7 4h7"/>',
  chart:'<path d="M4 3v17h17M8 16l4-5 4 2 5-7"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10m-8 13a2 2 0 0 0 4 0"/>',
  settings:'<path d="m9 3-.7 3.1-2.8-1-2.8 4.8L5 12l-2.3 2.1 2.8 4.8 2.8-1L9 21h6l.7-3.1 2.8 1 2.8-4.8L19 12l2.3-2.1-2.8-4.8-2.8 1L15 3z"/><circle cx="12" cy="12" r="3"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  edit:'<path d="m14 5 5 5M4 20l1-5L16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9 19z"/>',
  history:'<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l4 2"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  more:'<path d="m14 6-6 6 6 6"/>',
  percent:'<circle cx="7" cy="7" r="3"/><circle cx="17" cy="17" r="3"/><path d="M5 19 19 5"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};
export const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[name]||'')+'</svg>';
export const h=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
export const sum=(list,value)=>list.reduce((n,x)=>n+value(x),0);
export const money=(value,currency)=>'<bdi class="numeric">'+h(formatMoney(value,currency))+'</bdi>';
export function creditChange(before,after,currency) {
  const display=amount=>'\u2066'+formatMoney(amount,currency)+'\u2069';
  if (before===after) return 'الحد المتاح '+display(after)+' (بدون تغيير)';
  const change=after-before;
  const direction=change<0?'انخفض الحد المتاح':'زاد الحد المتاح';
  return direction+' بمقدار '+display(Math.abs(change))+'، من '+display(before)+' إلى '+display(after);
}
export const dateText=date=>date ? '<bdi>'+h(date)+'</bdi>' : '—';
export const longDate=(value=today())=>new Intl.DateTimeFormat('ar-EG',{dateStyle:'full',timeZone:'UTC'}).format(new Date(value));
export const monthText=month=>new Intl.DateTimeFormat('ar-EG',{month:'short',timeZone:'UTC'}).format(new Date(month.slice(0,7)+'-01'));
export const tag=(caption,style='')=>'<span class="tag '+style+'">'+h(caption)+'</span>';
export function btn(caption,action,id='',style='secondary',symbol='') {
  return '<button type="button" class="button '+style+'" data-action="'+h(action)+'" data-id="'+h(id)+'">'+(symbol ? icon(symbol) : '')+h(caption)+'</button>';
}
export const actions=(...content)=>'<div class="actions">'+content.join('')+'</div>';
export function empty(title,detail='',control='',compact=false) {
  return '<div class="empty '+(compact?'compact':'')+'"><strong>'+h(title)+'</strong>'+h(detail)+(control?'<br>'+control:'')+'</div>';
}
export function table(headers,rows) {
  if(!rows.length) return empty('لا توجد نتائج','أضف سجلًا جديدًا أو عدّل عوامل التصفية.');
  return '<div class="table-wrap"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+h(x)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
export function page(name,detail,controls='') {
  return '<header class="page-head"><div><h1>'+h(name)+'</h1><p>'+h(detail)+'</p></div>'+controls+'</header>';
}
export function panel(name,detail,body,controls='') {
  return '<section class="panel"><header class="panel-head"><div><h2>'+h(name)+'</h2>'+(detail?'<p>'+h(detail)+'</p>':'')+'</div>'+controls+'</header>'+body+'</section>';
}
export function select(name,options,selected,props='') {
  return '<select name="'+h(name)+'" '+props+'>'+options.map(([value,label])=>
    '<option value="'+h(value)+'" '+(String(value)===String(selected)?'selected':'')+'>'+h(label)+'</option>').join('')+'</select>';
}
export function input(name,value='',type='text',props='') {
  return '<input name="'+h(name)+'" type="'+h(type)+'" value="'+h(value)+'" '+props+'>';
}
export function field(label,content,hint='',wide=false) {
  return '<label class="field '+(wide?'wide':'')+'"><span>'+h(label)+'</span>'+content+(hint?'<small>'+h(hint)+'</small>':'')+'</label>';
}
export const textArea=(name,value,props='')=>'<textarea name="'+h(name)+'" '+props+'>'+h(value)+'</textarea>';
export const flag=(name,selected,label)=>'<label class="field wide checkbox"><input type="checkbox" name="'+h(name)+'" '+(selected?'checked':'')+'>'+h(label)+'</label>';
export const states={posted:'معتمدة',pending:'معلّقة',cancelled:'ملغاة'};
export const paymentKinds={full:'سداد كامل',partial:'سداد جزئي',minimum:'سداد الحد الأدنى',advance:'سداد مقدّم',over:'سداد زائد'};
export const modes={zero:'بدون فوائد',flat:'فائدة ثابتة',reducing:'فائدة متناقصة',manual:'جدول البنك'};
