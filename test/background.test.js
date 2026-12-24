const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert');
const dir=process.argv[2]||path.join(__dirname,'../checker-lite'); const clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
function world(){
  const w={boxes:{0:[],1:[]},emails:['a@gmail.com','b@gmail.com'],offline:false,idle:'active',notes:[],tabs:0,badge:'',cookie:new Set(),failAfterSend:false,ignore:false,sent:0,L:{}};
  const area=()=>{const d={};return{d,get:async k=>{const o={};for(const x of [].concat(k))if(x in d)o[x]=clone(d[x]);return o;},set:async o=>{await 0;Object.assign(d,clone(o));},remove:async k=>{for(const x of [].concat(k))delete d[x];}}};
  const ev=n=>({addListener:f=>w.L[n]=f}); w.local=area(); w.session=area();
  const chrome={storage:{local:w.local,session:w.session},idle:{setDetectionInterval(){},queryState:async()=>w.idle,onStateChanged:ev('idle')},
   notifications:{create:async(id,o)=>{ if(w.open)await w.L.closed?.(id,false); w.open=true; w.notes.push(clone(o)); return id;},update(){},clear(){w.open=false;},onButtonClicked:ev('btn'),onClicked:ev('click'),onClosed:ev('closed')},
   alarms:{get:async()=>({}),create(){},onAlarm:ev('alarm')},runtime:{onInstalled:ev('inst'),onStartup:ev('start'),onMessage:ev('msg'),reload(){}},
   action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async o=>w.badge=o.text},offscreen:{},
   cookies:{get:async({url})=>{const i=url.match(/u\/(\d+)\//)[1];return w.cookie.has(i)?{value:'tok'}:null;}},
   tabs:{create:async({url})=>{w.tabs++;w.cookie.add(url.match(/u\/(\d+)\//)[1]);return{id:1};},remove:async()=>{}}};
  const res=(url,t,status=200)=>({ok:status<400,status,url,text:async()=>t});
  const fetch=async(url,o={})=>{ await 0; if(w.offline)throw new TypeError('Failed to fetch');
    let i=+url.match(/\/u\/(\d+)\//)[1]; 
    if(url.includes('/feed/atom')){ if(w.feedDown)throw new TypeError('down'); if(!(i in w.boxes)){url=url.replace('/u/'+i,'/u/0');i=0;}
      const lab=decodeURIComponent(url.split('/feed/atom')[1].replace('/','')); const m=w.boxes[i].filter(x=>!lab||(w.tabbed&&x.cat&&lab.includes(x.cat))||(w.tabbed&&!x.cat&&lab.includes('personal'))).sort((a,b)=>b.t-a.t);
      return res(url,`<feed><title>Gmail - Inbox for ${w.emails[i]}</title><fullcount>${m.length}</fullcount>${m.slice(0,20).map(x=>`<entry><title>${x.title||x.id+' it&#8217;s'}</title><summary>${x.sum||'s'}</summary><link href="x?message_id=${x.id}&amp;v"/><issued>${new Date(x.t).toISOString()}</issued><author><name>N</name></author></entry>`).join('')}</feed>`);}
    if(url.includes('view=pt')){w.pt=(w.pt||0)+1;if(w.ptFail>0){w.ptFail--;throw new TypeError('down');}return res(url,'<div class="maincontent">'+(w.body||'x')+'</div>');}
    if(o.method==='POST'){w.sent++; const b=[...o.body.values()].join(); if(!w.ignore){w.boxes[i]=w.boxes[i].filter(x=>!b.includes('"'+x.id+'"'));} if(w.failAfterSend)w.feedDown=true; return res(url,'ok');}
    return res(url,"GM_ID_KEY='ik'"); };
  const ctx=vm.createContext({chrome,fetch,console:{warn(){},log(){}},setTimeout:(f,ms)=>setTimeout(f,Math.min(ms,5)),clearTimeout,AbortController,FormData,URL});
  ctx.importScripts=(...f)=>f.forEach(x=>vm.runInContext(fs.readFileSync(path.join(dir,x),'utf8'),ctx));
  vm.runInContext(fs.readFileSync(path.join(dir,'background.js'),'utf8'),ctx);
  w.poll=f=>vm.runInContext(`poll(${!!f})`,ctx); w.act=(id,mailId)=>vm.runInContext(`doAction({id:${id},mailId:"${mailId}",action:"delete"})`,ctx);
  return w;
}
const T0=Date.now()-864e5; const mail=(id,t)=>({id,t});
(async()=>{ const t=async(n,f)=>{try{await f();console.log('ok   '+n)}catch(e){console.log('FAIL '+n+': '+e.message)}};
 await t('seeds silently, then one notification for new mail, entities decoded',async()=>{const w=world();w.boxes[0]=[mail('m1',T0)];await w.poll(true);assert.equal(w.notes.length,0);w.boxes[0].push(mail('m2',Date.now()));await w.poll();assert.equal(w.notes.length,1);assert(w.notes[0].message.includes('it’s'));});
 await t('old mail moving up after a delete is not announced',async()=>{const w=world();for(let i=0;i<40;i++)w.boxes[0].push(mail('o'+i,T0+i*1e3));await w.poll(true);await w.act(0,'o39');await w.act(0,'o38');await w.poll();assert.equal(w.notes.length,0);});
 await t('locked: 4 checks with mail give one notification at login',async()=>{const w=world();await w.poll(true);w.idle='locked';for(let i=0;i<4;i++){w.boxes[i%2].push(mail('n'+i,Date.now()+i));await w.poll();}assert.equal(w.notes.length,0);w.boxes[0]=w.boxes[0].filter(x=>x.id!=='n0');w.idle='active';await w.poll();assert.equal(w.notes.length,1);assert.equal(w.notes[0].title,'3 new emails');await w.poll();assert.equal(w.notes.length,1);});
 await t('merge keeps buttons working even if replacing fires onClosed',async()=>{const w=world();await w.poll(true);w.boxes[0].push(mail('a1',Date.now()));await w.poll();w.boxes[0].push(mail('a2',Date.now()+1));await w.poll();assert.equal(w.notes[1].title,'2 new emails');assert(w.session.d.notifMeta.mail);});
 await t('Delete all: one Gmail tab, all gone, count right',async()=>{const w=world();w.boxes[0]=[mail('keep',T0)];await w.poll(true);for(let i=0;i<8;i++)w.boxes[0].push(mail('d'+i,Date.now()+i));await w.poll();await w.L.btn('mail',1);assert.equal(w.tabs,1);assert.equal(w.boxes[0].length,1);assert.equal(w.local.d.state[0].unread,1);assert.equal(w.badge,'1');});
 await t('offline keeps accounts, mail and badge',async()=>{const w=world();w.boxes[0]=[mail('m1',T0)];await w.poll(true);w.offline=true;await w.poll(true);assert.equal(w.local.d.accounts.length,2);assert.equal(w.local.d.state[0].mails.length,1);assert.equal(w.badge,'1');});
 await t('ignored delete reports failure',async()=>{const w=world();w.boxes[0]=[mail('m1',T0)];await w.poll(true);w.ignore=true;await assert.rejects(w.act(0,'m1'));});
 await t('delete that cannot be verified is not called a success',async()=>{const w=world();w.boxes[0]=[mail('m1',T0)];await w.poll(true);w.failAfterSend=true;w.ignore=true;await assert.rejects(w.act(0,'m1'));});
 await t('signed-out account does not show account 0 mail',async()=>{const w=world();w.boxes[0]=[mail('m1',T0)];await w.poll(true);delete w.boxes[1];await w.poll();assert.equal(w.local.d.state[1].error,'unauthorized');assert.equal(w.local.d.state[1].mails.length,0);});
 await t('mail cache: reuse, refetch on new reply, capped at 40',async()=>{const w=world();const g=(m,i)=>new Promise(r=>w.L.msg({type:'thread',id:0,mailId:m,issued:i},null,r));await g('x',1);await new Promise(r=>setTimeout(r,20));await g('x',1);assert.equal(w.pt,1);await g('x',2);assert.equal(w.pt,2);await Promise.all(Array.from({length:60},(_,i)=>g('y'+i,1)));await new Promise(r=>setTimeout(r,50));assert.equal(Object.keys(w.session.d).filter(k=>k.startsWith('thread:')).length,40);assert.equal(w.session.d.threadKeys.length,40);});
 const tabbed=async()=>{const w=world();w.tabbed=true;w.boxes[0]=[mail('p1',T0),{...mail('u1',T0),cat:'notification'}];await w.poll(true);assert.equal(w.local.d.accounts[0].cats,true);return w;};
 const msg=c=>`<table class="message"><tr><td>x</td></tr><tr><td><table><tr><td><p>Your code is</p><p>${c}</p></td></tr></table></td></tr></table>`;
 await t('code filed under Updates is announced once, with a Copy button',async()=>{const w=await tabbed();w.boxes[0].push({...mail('u2',Date.now()),cat:'notification',title:'Your login code is 482913'});await w.poll();await w.poll();assert.equal(w.notes.length,1);assert.equal(w.notes[0].buttons[0].title,'Copy 482913');});
 await t('other Updates mail stays quiet and is read only once',async()=>{const w=await tabbed();w.boxes[0].push({...mail('u2',Date.now()),cat:'notification',title:'Your order shipped'});await w.poll();await w.poll();assert.equal(w.notes.length,0);assert.equal(w.pt,1);});
 await t('code only in the body: newest message of the conversation, after a failed load',async()=>{const w=world();await w.poll(true);w.body=msg('111222')+msg('482913');w.ptFail=1;w.boxes[0].push({...mail('n1',Date.now()),title:'Hello from Acme',sum:'Hi Sam'});await w.poll();assert.equal(w.notes[0].buttons[0].title,'Copy 482913');});
 await t('code already read elsewhere is not announced after unlocking',async()=>{const w=await tabbed();w.idle='locked';w.boxes[0].push({...mail('u2',Date.now()),cat:'notification',title:'Your login code is 482913'});await w.poll();w.boxes[0]=w.boxes[0].filter(x=>x.id!=='u2');w.idle='active';await w.poll();assert.equal(w.notes.length,0);});
 await t('code mail later moved to Primary is not announced twice',async()=>{const w=await tabbed();const u={...mail('u2',Date.now()),cat:'notification',title:'Your login code is 482913'};w.boxes[0].push(u);await w.poll();delete u.cat;await w.poll();assert.equal(w.notes.length,1);});
})();
