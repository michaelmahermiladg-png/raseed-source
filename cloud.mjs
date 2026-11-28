Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
import { firebaseConfig } from './cloud-config.mjs';
import { migrateData } from './store.mjs';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, setPersistence, browserLocalPersistence, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getFirestore, doc, onSnapshot, runTransaction } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const configured=Boolean(firebaseConfig.apiKey&&firebaseConfig.authDomain&&firebaseConfig.projectId&&firebaseConfig.appId);
const disabledKey='raseed.google-cloud.disabled.v1';
let app,auth,db,stopListening,hooks={},writeQueue=Promise.resolve(),authReady;
let state={configured,connected:false,busy:false,message:configured?'البيانات محفوظة على هذا المتصفح فقط.':'يلزم إكمال إعداد Firebase مرة واحدة.'};

export const cloudState=()=>({...state});
export const cloudConfigured=()=>configured;
export const cloudConnected=()=>state.connected;

function setState(patch) {
  state={...state,...patch};
  hooks.onStatus?.(cloudState());
}

function makeServices() {
  if(app) return;
  app=initializeApp(firebaseConfig);
  auth=getAuth(app);
  db=getFirestore(app);
}

function hasRecords(data) {
  return Boolean(data?.cards?.length||data?.transactions?.length||data?.plans?.length||data?.statements?.length);
}

function mergeRecords(remote,local) {
  const merged={...structuredClone(remote),revision:Math.max(remote.revision||0,local.revision||0)};
  for(const key of ['cards','transactions','plans','statements']) {
    const values=new Map((remote[key]||[]).map(item=>[item.id,item]));
    for(const item of local[key]||[]) {
      const prior=values.get(item.id);
      if(!prior||String(item.syncUpdatedAt||'')>=String(prior.syncUpdatedAt||'')) values.set(item.id,item);
    }
    merged[key]=[...values.values()];
  }
  const audit=new Map((remote.audit||[]).map(item=>[item.id,item]));
  for(const item of local.audit||[]) if(!audit.has(item.id)) audit.set(item.id,item);
  merged.audit=[...audit.values()].sort((a,b)=>String(b.time).localeCompare(String(a.time)));
  merged.categories=[...new Set([...(remote.categories||[]),...(local.categories||[])])];
  if(String(local.settingsSyncUpdatedAt||'')>String(remote.settingsSyncUpdatedAt||'')) {
    merged.settings=structuredClone(local.settings);
    merged.settingsSyncUpdatedAt=local.settingsSyncUpdatedAt;
  }
  merged.revision=Math.max(remote.revision||0,local.revision||0)+1;
  return migrateData(merged);
}

function sameData(a,b) {
  const normalize=data=>{
    const copy=structuredClone(data);
    delete copy.revision;
    for(const key of ['cards','transactions','plans','statements','audit','categories']) {
      if(Array.isArray(copy[key])) copy[key].sort((x,y)=>String(x.id||x).localeCompare(String(y.id||y)));
    }
    return JSON.stringify(copy);
  };
  return normalize(a)===normalize(b);
}

function userDocument(user) { return doc(db,'users',user.uid,'raseed','main'); }

async function reconcile(user,local) {
  const reference=userDocument(user);
  let result;
  await runTransaction(db,async transaction=>{
    const snapshot=await transaction.get(reference);
    const remote=snapshot.exists()?migrateData(snapshot.data().data):null;
    result=remote?mergeRecords(remote,local):local;
    if(!remote||!sameData(result,remote)) transaction.set(reference,{version:1,data:result,updatedAt:new Date().toISOString()});
  });
  return result;
}

function listen(user) {
  stopListening?.();
  stopListening=onSnapshot(userDocument(user),snapshot=>{
    if(!snapshot.exists()) return;
    const remote=migrateData(snapshot.data().data);
    const local=hooks.getData();
    const merged=mergeRecords(remote,local);
    if(!sameData(merged,remote)) {
      hooks.applyRemote(merged);
      void queueWrite(merged);
    } else if(!sameData(remote,local)) hooks.applyRemote(remote);
    setState({connected:true,busy:false,message:'مزامنة Google مفعّلة · تم تحديث البيانات.'});
  },error=>setState({connected:false,busy:false,message:'توقفت مزامنة Google: '+error.message}));
}

async function activate(user) {
  if(!user||localStorage.getItem(disabledKey)) return;
  setState({connected:true,busy:true,message:'جارٍ ربط بيانات هذا الجهاز بمزامنة Google…'});
  try {
    const merged=await reconcile(user,hooks.getData());
    hooks.applyRemote(merged);
    listen(user);
    setState({connected:true,busy:false,message:'مزامنة Google مفعّلة · التحديثات تظهر على أجهزتك.'});
  } catch(error) {
    setState({connected:false,busy:false,message:'تعذّر الاتصال بقاعدة Google: '+error.message});
  }
}

export function configureCloud(callbacks) {
  hooks=callbacks;
  if(!configured) return;
  makeServices();
  authReady=setPersistence(auth,browserLocalPersistence).then(()=>new Promise(resolve=>{
    const unsubscribe=onAuthStateChanged(auth,user=>{
      unsubscribe();
      if(user&& !localStorage.getItem(disabledKey)) void activate(user);
      resolve(user);
    });
  })).catch(error=>setState({message:'تعذّر تهيئة تسجيل Google: '+error.message}));
}

export async function connectCloud() {
  if(!configured) throw new Error('يلزم إعداد مشروع Firebase وربط التطبيق أولًا.');
  if(state.busy) return;
  makeServices();
  setState({busy:true,message:'جارٍ تسجيل الدخول بحساب Google…'});
  try {
    await setPersistence(auth,browserLocalPersistence);
    const result=await signInWithPopup(auth,new GoogleAuthProvider());
    localStorage.removeItem(disabledKey);
    await activate(result.user);
    if(!state.connected) throw new Error(state.message);
  } catch(error) {
    setState({connected:false,busy:false,message:'تعذّر الاتصال: '+error.message});
    throw error;
  }
}

async function queueWrite(data) {
  if(!auth?.currentUser||!state.connected) return;
  writeQueue=writeQueue.catch(()=>{}).then(async()=>{
    setState({busy:true,message:'جارٍ حفظ التعديل ومزامنته عبر Google…'});
    try {
      const merged=await reconcile(auth.currentUser,data);
      if(!sameData(merged,data)) hooks.applyRemote(merged);
      setState({connected:true,busy:false,message:'تم حفظ البيانات ومزامنتها مع Google.'});
    } catch(error) {
      setState({connected:Boolean(auth.currentUser),busy:false,message:'حُفظ التعديل على هذا الجهاز، لكن تعذّرت مزامنته: '+error.message});
    }
  });
  return writeQueue;
}

export function syncCloudChange(data) { return queueWrite(data); }

export async function disconnectCloud() {
  localStorage.setItem(disabledKey,'1');
  stopListening?.();
  stopListening=null;
  if(auth?.currentUser) await signOut(auth);
  setState({connected:false,busy:false,message:'أُوقفت المزامنة على هذا الجهاز. بيانات Google باقية كما هي.'});
}
