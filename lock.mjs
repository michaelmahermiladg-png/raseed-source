// كود الدخول يحمي الشاشة من الاستخدام العابر على الجهاز نفسه، وليس تشفيرًا للبيانات.
const pinHash='9f34c2714da8094973e5fcda387d9e1cd8e44e3fc4a64835015de39d3d54d6f1';
const rememberKey='raseed.lock.v1';

async function digest(value) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

function remembered() {
  try {return localStorage.getItem(rememberKey)==='1';} catch {return false;}
}

export async function unlockGate() {
  const screen=document.getElementById('lock');
  if(remembered()) {
    document.documentElement.dataset.unlocked='';
    screen.hidden=true;
    return;
  }
  const form=screen.querySelector('form');
  const input=form.elements.code;
  const remember=form.elements.remember;
  const error=form.querySelector('[role="alert"]');
  screen.hidden=false;
  input.focus();
  for (;;) {
    const code=await new Promise(resolve=>{
      form.addEventListener('submit',event=>{
        event.preventDefault();
        resolve(input.value.trim());
      },{once:true});
    });
    if(!code) continue;
    if(await digest(code)===pinHash) break;
    error.textContent='الكود غير صحيح. جرّب تاني.';
    input.value='';
    input.focus();
  }
  if(remember.checked) {
    try {localStorage.setItem(rememberKey,'1');} catch { /* Lock stays active when storage is unavailable. */ }
  }
  document.documentElement.dataset.unlocked='';
  screen.hidden=true;
  form.reset();
  error.textContent='';
}
