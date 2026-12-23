'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const {Activity,isPaper,uuid,RECENT_MS}=require('./context');
const automatic=require('./automatic');
const MIN=60000;
const defaults={enabled:true,paperTurns:5,paperPct:40,longTurns:12,longPct:65,quiet:90,rules:{}};
const limits={paperTurns:[2,60],longTurns:[2,60],paperPct:[15,95],longPct:[15,95],quiet:[15,1440]};
function preferences(x){
 const o={...defaults,...x};
 if(typeof o.enabled!=='boolean'||!o.rules||typeof o.rules!=='object')throw Error('请检查提醒开关');
 const res={enabled:o.enabled,rules:{}};
 for(const [k,[min,max]] of Object.entries(limits)){
  if(!Number.isInteger(o[k])||o[k]<min||o[k]>max)throw Error('请输入有效范围内的整数。轮数 2–60，上下文 15–95%，间隔 15–1440 分钟。');
  res[k]=o[k];
 }
 for(const [k,v] of Object.entries(o.rules)){
  if(!uuid.test(k)||!['auto','paper','long','off'].includes(v))throw Error('项目提醒类型无效');
  if(v!=='auto')res.rules[k]=v;
 }
 return res;
}
const codeDir=path.resolve(__dirname,'..');
const promptFor=paper=>paper?
 '请用 ChatVault 的项目记忆功能 整理这次论文写作的交接草稿。列明稿件版本、已改章节、已确认的论点和参数、原文依据、待核查内容及下一步。区分原文结论、实验结果和推断。只生成草稿，不直接保存。若项目或任务不唯一，先让我选择。':
 '请用 ChatVault 的项目记忆功能 整理本次工作的交接草稿。记录已完成的改动、决定和原因、相关文件、验证结果、待处理问题与下一步。区分建议和已确认事项。只生成草稿，不直接保存。若项目或任务不唯一，先让我选择。';
function display(reason,stats){
 if(reason==='sample')return '提醒预览，不会读取或修改会话。';
 const a=stats.paper?'论文写作':'长会话';
 const n=stats.turns+' 轮工作';
 return a+' · '+(reason==='usage'?'上下文约 '+stats.usage+'%':n);
}
function popup(r,cb){
 const exe=path.join(codeDir,'ChatVault.exe');
 if(!fs.existsSync(exe))return cb('failed');
 const proc=spawn(exe,['--reminder',Buffer.from(JSON.stringify({note:r.message,request:r.request,preview:r.id==='sample'})).toString('base64')],{cwd:codeDir,windowsHide:false,stdio:'ignore'});
 let called=false;
 const once=value=>{if(!called){called=true;cb(value)}};
 proc.once('error',()=>once('failed'));
 proc.once('exit',n=>once(({0:'timeout',10:'open',20:'snooze',30:'mute',40:'copy'})[n]||'failed'));
 proc.unref();
}
function launch(){
 const child=spawn(path.join(codeDir,'ChatVault.exe'),[],{cwd:codeDir,stdio:'ignore'});
 child.once('error',()=>{});child.unref();
}
class Reminders{
 constructor(memory,{now=Date.now,home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),show=popup,open=launch,notify=()=>{}}={}){
  this.m=memory;this.clock=now;this.notify=notify;this.show=show;this.open=open;
  this.key='chatvault/auto1/'+randomUUID();this.source=new Activity(home,now()-RECENT_MS);
  this.db=new DatabaseSync(path.join(memory.dir,'reminders.sqlite'),{timeout:800});
  this.db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=800;
   CREATE TABLE IF NOT EXISTS info(k TEXT PRIMARY KEY,v TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,seen INTEGER NOT NULL,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS leader(one INTEGER PRIMARY KEY,owner TEXT NOT NULL,until INTEGER NOT NULL);`);
  this.busy=new Set();this.closed=false;
 }
 get(k){return this.db.prepare('SELECT v FROM info WHERE k=?').get(k)?.v}
 set(k,v){this.db.prepare('INSERT OR REPLACE INTO info VALUES(?,?)').run(k,String(v))}
 options(){return preferences(JSON.parse(this.get('options')||'{}'))}
 configure(opts){
  const conf=preferences(opts);
  this.set('options',JSON.stringify(conf));
  if(!conf.enabled){
   this.db.exec('DELETE FROM sessions');
   this.set('recentStatus','{}');
   this.set('after',this.clock());
  }else{
   for(const r of this.rows())if(r.pid&&conf.rules[r.pid]==='off')this.db.prepare('DELETE FROM sessions WHERE id=?').run(r.id);
  }
  this.notify();return conf;
 }
 rows(){return this.db.prepare('SELECT body FROM sessions ORDER BY seen DESC').all().map(r=>JSON.parse(r.body))}
 read(id){const r=this.db.prepare('SELECT body FROM sessions WHERE id=?').get(id);return r&&JSON.parse(r.body)}
 put(r){this.db.prepare('INSERT OR REPLACE INTO sessions VALUES(?,?,?)').run(r.id,r.seen,JSON.stringify(r))}
 // Reminders can refer to an existing project only on an unambiguous match.
 match(cwd){
  try{
   if(!cwd||!/^[A-Za-z]:[\\/]/.test(cwd))return {};
   const candidates=this.m.list({cwd});
   if(candidates.total!==1)return {ambiguous:candidates.total>1};
   const p=candidates.projects[0],ts=this.m.tasks(p.id);
   if(ts.length!==1)return {pid:p.id,ambiguous:true,paper:isPaper(p.name)};
   const t=ts[0];
   // An ordinary automatic checkpoint is not a deliberate long-context summary.
   const d=this.m.stmt(`SELECT max(stamp) AS ts FROM (
    SELECT stamp FROM drafts WHERE pid=? AND task=? AND status='pending' AND json_extract(source,'$.proposal') IS NULL
    UNION ALL SELECT stamp FROM versions WHERE pid=? AND task=? AND coalesce(json_extract(source,'$.approval'),'')!='automatic'
   )`).get(p.id,t.task,p.id,t.task);
   return {pid:p.id,task:t.task,paper:isPaper(p.name+' '+t.task),
    saved:Date.parse(d?.ts)||0};
  }catch{return {}}
 }
 reset(r,stamp){
  r.status='idle';r.since=stamp;r.turns=0;r.lastNotice=stamp;r.usageAtNotice=r.usage;r.due=0;r.reason='';r.opening=false;
 }
 observe(e,opts=this.options()){
  if(!opts.enabled||!uuid.test(e.id))return;
  if(e.busy){this.busy.add(e.id);return}
  this.busy.delete(e.id);
  const now=this.clock(),end=e.completed.at(-1);
  if(!end||end.ts>now+30000||end.ts<=Number(this.get('after')||0)||end.ts<now-RECENT_MS)return;
  const prev=this.read(e.id);
  if(prev?.status==='mute'||prev?.last===end.id||end.ts<=(prev?.seen||0))return;
  const match=this.match(e.cwd),rule=opts.rules[match.pid]||'auto';
  if(rule==='off')return;
  const paper=rule==='paper'||(rule==='auto'&&(e.writing||match.paper))||false;
  const r=prev||{id:e.id,status:'idle',since:0,turns:0,seen:0,lastNotice:0};
  Object.assign(r,{cwd:e.cwd,pid:match.pid,task:match.task,paper,usage:e.usage});
  if(match.saved>r.since){
   this.reset(r,match.saved);
  }
  const last=Math.max(r.since,r.seen);
  r.turns+=e.completed.filter(x=>x.ts>last).length;
  r.last=end.id;r.seen=end.ts;
  const targetTurns=paper?opts.paperTurns:opts.longTurns,pct=paper?opts.paperPct:opts.longPct;
  if(r.usage!=null&&r.usage<pct)r.usageAtNotice=null;
  const usage=r.usage!=null&&r.usage>=pct&&(r.usageAtNotice==null||r.usageAtNotice<pct||r.usage>=r.usageAtNotice+15);
  const reason=usage?'usage':r.turns>=targetTurns?'turns':null;
  if(r.status!=='snooze'&&reason&&(!r.lastNotice||now-r.lastNotice>=opts.quiet*MIN)){
   r.reason=reason;r.message=display(reason,r);r.status='ready';r.due=now;
  }
  this.put(r);
 }
 list(){
  const settings=this.options();
  const items=this.rows().filter(r=>['shown','ready','snooze','mute'].includes(r.status)).map(r=>{
   const match=this.match(r.cwd);
   return {id:r.id,seen:r.seen,cwd:r.cwd,status:r.status,opening:r.opening||false,due:r.due,
    message:r.message,pid:match.pid,task:match.task,ambiguous:!!match.ambiguous,request:promptFor(r.paper)};
  });
  const heartbeat=this.db.prepare('SELECT until FROM leader WHERE one=1').get();
  const recent=Object.values(JSON.parse(this.get('recentStatus')||'{}')).filter(x=>x.ts>this.clock()-RECENT_MS);
  return {settings,items,recent,running:!!(heartbeat?.until>this.clock()),checked:heartbeat?.until-35000||0,problem:this.get('problem')||''};
 }
 // Two short diagnostic lines, one per class. No titles, paths, quotes or thread IDs.
 recordStatus(events,opts){
  if(!events.length)return;
  const last=JSON.parse(this.get('recentStatus')||'{}');
  for(const e of events){
   if(!e.lastEvent||e.lastEvent<this.clock()-RECENT_MS)continue;
   const match=this.match(e.cwd),rule=opts.rules[match.pid]||'auto';
   if(rule==='off')continue;
   const paper=rule==='paper'||(rule==='auto'&&(e.writing||match.paper))||false;
   const kind=paper?'paper':'long',r=this.read(e.id);
   if((last[kind]?.ts||0)>e.lastEvent)continue;
   const after=Math.max(match.saved||0,r?.seen||0,r?.since||0);
   const turns=(r?.turns||0)+e.completed.filter(t=>t.ts>after).length;
   last[kind]={paper,ts:e.lastEvent,busy:e.busy,usage:e.usage,turns};
  }
  this.set('recentStatus',JSON.stringify(last));
 }
 action({id,op},fromPopup=false){
  const r=this.read(id);
  if(!r)throw Error('提醒已处理，请刷新');
  if(fromPopup&&r.status!=='shown')return;
  const now=this.clock();
  r.opening=false;
  switch(op){
   case 'open':r.opening=true;break;
   case 'snooze':r.status='snooze';r.due=now+30*MIN;break;
   case 'mute':r.status='mute';r.due=0;break;
   case 'unmute':case 'done':case 'copy':this.reset(r,now);break;
   case 'view':break;
   default:throw Error('提醒操作无效');
  }
  this.put(r);this.notify();
  if(op==='open')this.open();
  return true;
 }
 preview(){
  this.show({id:'sample',message:display('sample'),request:''},()=>{});return true;
 }
 due(opts=this.options()){
  if(!opts.enabled)return;
  const now=this.clock();
  let changed=false;
  for(const r of this.rows()){
   if(r.status==='mute'||r.status==='idle')continue;
   if(r.pid&&r.task){
    const match=this.match(r.cwd);
    if(match.pid===r.pid&&match.task===r.task&&match.saved>r.since&&match.saved>=(r.lastNotice||0)){
     this.reset(r,match.saved);this.put(r);changed=true;continue;
    }
   }
   if(!['ready','snooze'].includes(r.status)||r.due>now||this.busy.has(r.id))continue;
   if(now-r.due>2*60*MIN){this.reset(r,now);this.put(r);changed=true;continue}
   if(now-Number(this.get('lastPopup')||0)<45000)continue;
   r.status='shown';r.lastNotice=now;r.usageAtNotice=r.usage;r.since=now;r.turns=0;r.due=0;r.opening=false;
   this.put(r);this.set('lastPopup',now);changed=true;
   this.show({...r,request:promptFor(r.paper)},op=>{
    if(this.closed||op==='timeout')return;
    try{
     if(op==='failed'){this.set('problem','无法显示桌面提醒，可在此查看。');return}
     if(this.read(r.id)?.lastNotice===now)this.action({id:r.id,op},true);
    }catch{/* A previously handled notice may still have been on screen. */}
   });
   break;
  }
  if(changed)this.notify();
 }
 tick(){
  if(this.closed)return;
  const now=this.clock();
  try{
   // The desktop and multiple MCP instances share a short lease. Only one polls.
   const ok=this.db.prepare(`INSERT INTO leader VALUES(1,?,?) ON CONFLICT(one) DO UPDATE SET owner=excluded.owner,until=excluded.until
    WHERE leader.owner=excluded.owner OR leader.until<? OR leader.until>? OR leader.owner NOT LIKE 'chatvault/auto1/%'`).run(this.key,now+35000,now,now+60000);
   if(!ok.changes)return;
   const opts=this.options(),policy=automatic.settings(this.m);
   const record=policy.enabled&&policy.observe;
   if(!opts.enabled&&!record)return;
   if(!this.clean||now-this.clean>60*MIN){
    this.db.prepare('DELETE FROM sessions WHERE seen<?').run(now-7*24*60*MIN);
    this.clean=now;
   }
   const events=this.source.recent(now);
   if(record){
    try{
     const changes=automatic.processCompleted(this.m,this.source,events,now);
     if(changes.length)this.notify();
     if(this.get('autoProblem'))this.set('autoProblem','');
    }catch{this.set('autoProblem','本地补记未完成，请检查项目和会话状态。')}
   }
   if(!opts.enabled)return;
   this.recordStatus(events,opts);
   for(const e of events)this.observe(e,opts);
   if(this.get('problem')==='暂时读不到 Codex 活动，稍后自动重试。')this.set('problem','');
   this.due(opts);
  }catch{try{this.set('problem','暂时读不到 Codex 活动，稍后自动重试。')}catch{}}
 }
 start(){
  if(this.first||this.timer)return;
  this.first=setTimeout(()=>this.tick(),1600);this.first.unref();
  this.timer=setInterval(()=>this.tick(),12000);this.timer.unref();
 }
 close(){
  clearTimeout(this.first);clearInterval(this.timer);this.closed=true;
  try{this.db.prepare('DELETE FROM leader WHERE owner=?').run(this.key)}finally{this.db.close()}
 }
}
function startWithMcp(){
 if(process.platform!=='win32'||process.env.PROJECTMEMORY_HOME)return null;
 const {Memory}=require('./memory');
 let db,runner;
 try{db=new Memory();runner=new Reminders(db);runner.start()}
 catch{db?.close();return null}
 return {close(){runner.close();db.close()}};
}
module.exports={Reminders,preferences,defaults,promptFor,startWithMcp,popup};
