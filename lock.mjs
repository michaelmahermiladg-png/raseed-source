// كود الدخول يحمي الشاشة من الاستخدام العابر على الجهاز نفسه، وليس تشفيرًا للبيانات.
const pinHash='9f34c2714da8094973e5fcda387d9e1cd8e44e3fc4a64835015de39d3d54d6f1';
const rememberKey='raseed.lock.v1';
const windowMs=30*60*1000;

async function digest(value) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

function stamp() {
  try {localStorage.setItem(rememberKey,String(Date.now()));} catch { /* Lock still works while the app stays open. */ }
}

function clearStamp() {
  try {localStorage.removeItem(rememberKey);} catch { /* Nothing to clear when storage is unavailable. */ }
}

function validStamp() {
  try {
    const time=Number(localStorage.getItem(rememberKey));
    return time>0&&Date.now()-time<windowMs?time:0;
  } catch {return 0;}
}

export async function unlockGate() {
  const screen=document.getElementById('lock');
  const form=screen.querySelector('form');
  const input=form.elements.code;
  const remember=form.elements.remember;
  const error=form.querySelector('[role="alert"]');
  const waitForCode=async ()=>{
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
    if(remember.checked) stamp(); else clearStamp();
    input.value='';
    error.textContent='';
  };
  let deadline=validStamp()+windowMs;
  remember.checked=deadline>0;
  const showLock=()=>{
    document.getElementById('dialog')?.close();
    screen.hidden=false;
    document.documentElement.removeAttribute('data-unlocked');
  };
  const hideLock=()=>{
    screen.hidden=true;
    document.documentElement.dataset.unlocked='';
  };
  if(Date.now()>=deadline) {
    showLock();
    await waitForCode();
    deadline=Date.now()+windowMs;
  }
  hideLock();
  void (async ()=>{
    for (;;) {
      await new Promise(resolve=>setTimeout(resolve,Math.max(1000,deadline-Date.now())));
      showLock();
      await waitForCode();
      deadline=Date.now()+windowMs;
      hideLock();
    }
  })();
}
