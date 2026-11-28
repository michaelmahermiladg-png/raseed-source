const displayMode=window.matchMedia?.('(display-mode: standalone)');
const hosted=location.protocol==='https:'||(location.protocol==='http:'&&window.isSecureContext);
let deferredPrompt;

window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  deferredPrompt=event;
});

export function isInstalled() {
  return Boolean(displayMode?.matches||navigator.standalone);
}

export function setupInstall(button) {
  const update=()=>{button.hidden=!hosted||isInstalled();};
  update();
  window.addEventListener('appinstalled',()=>{
    deferredPrompt=null;
    button.hidden=true;
  });
  displayMode?.addEventListener?.('change',update);
  if(hosted&&'serviceWorker' in navigator) {
    navigator.serviceWorker.register(new URL('./sw.js',import.meta.url),{updateViaCache:'none'}).catch(error=>{
      console.warn('Could not register the Raseed service worker.',error);
    });
  }
}

export async function startInstall() {
  if(!deferredPrompt) return false;
  const event=deferredPrompt;
  deferredPrompt=null;
  await event.prompt();
  return true;
}
