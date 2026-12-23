'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {labels,types,modes,redact,organize}=require('../ui/organize');
const idPattern=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const local=process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share');
const defaultDir=()=>process.env.PROJECTMEMORY_HOME||path.join(local,'ProjectMemory');
const now=()=>new Date().toISOString();
const check=(b,s)=>{if(!b)throw Error(s)};
function str(value,label,max,empty=false){
 check(typeof value==='string',label+'应为文本');
 const x=redact(value.trim().replace(/\r\n?/g,'\n'));
 check((empty||x)&&x.length<=max&&!x.includes('\0'),label+'不能为空或超过 '+max+' 字符');
 return x;
}
function name(v,k){const s=str(v,k,72);check(!/[\n\t]/.test(s),'名称请写在同一行');return s}
function num(v,min=0,max=2147483647){check(Number.isSafeInteger(v)&&v>=min&&v<=max,'序号或版本无效');return v}
const object=o=>o&&typeof o==='object'&&!Array.isArray(o);
function only(o,keys){
 check(object(o)&&Object.keys(o).every(k=>keys.includes(k)),'包含不支持的字段，请核对输入');
}
function location(x){
 if(!x)return '';
 const p=str(x,'目录',512).replace(/^\\\\\?\\/,'');
 check(/^[a-z]:[\\/]/i.test(p),'请使用带盘符的本机绝对目录');
 const normalized=path.win32.normalize(p);
 return normalized.length===3?normalized:normalized.replace(/\\+$/,'');
}
function inside(root,cwd){
 if(!root||!cwd)return false;
 const rel=path.win32.relative(root,cwd);
 return rel===''||(!rel.startsWith('..\\')&&rel!=='..'&&!path.win32.isAbsolute(rel));
}
const cut=(s,n)=>s.length<=n?s:s.slice(0,n-1).replace(/[\uD800-\uDBFF]$/,'')+'…';
const empty=()=>({decisions:[]});
function sourceOf(s={}){
 only(s,['type','note','thread','seq','role','excerpt','time']);
 const type=s.type||'note';
 check(Object.hasOwn(types,type)&&type!=='restore','未知的来源类型');
 const out={type,note:str(s.note||'','来源说明',400,true)};
 if(s.thread||s.seq||s.role||s.excerpt||s.time){
  check(idPattern.test(s.thread)&&['user','assistant','progress'].includes(s.role),'请填写有效会话 ID 和发言人');
  Object.assign(out,{thread:s.thread.toLowerCase(),seq:num(s.seq,1),role:s.role,excerpt:str(s.excerpt,'原文摘录',360),time:str(s.time,'原话时间',48)});
  // Short replies are valid when a timestamp, author and precise thread are present.
  check(out.excerpt.length>0,'摘录不能为空');
  check(type!=='user'||out.role==='user','助手消息不能标为用户原话');
 }
 return out;
}
function applyPatch(old,p){
 only(p,[...Object.keys(labels),'decisions']);
 const doc=structuredClone(old);
 for(const k of Object.keys(labels))if(Object.hasOwn(p,k)){
  const v=str(p[k],labels[k],2000,true);
  if(v)doc[k]=v;else delete doc[k];
 }
 if(p.decisions!==undefined){
  check(Array.isArray(p.decisions)&&p.decisions.length<=60,'决定列表过长');
  const seen=new Set();
  for(const e of p.decisions){
   only(e,['key','choice','reason','remove']);
   const key=name(e.key,'决定主题'),pos=doc.decisions.findIndex(x=>x.key===key);
   check(!seen.has(key),'同一主题只能改动一次，请合并重复的决定');seen.add(key);
   if(e.remove===true){
    check(pos!==-1,'找不到要停用的决定');doc.decisions.splice(pos,1);
   }else{
    const item={key,choice:str(e.choice,'决定内容',420),reason:str(e.reason,'决定理由',600)};
    if(pos<0)doc.decisions.push(item);else doc.decisions[pos]=item;
   }
  }
 }
 check(doc.decisions.length<=60,'请按任务拆分决定，单个任务最多 60 项');
 return doc;
}
function diff(a,b){
 const delta=[];
 for(const [key,label] of Object.entries(labels)){
  if(a[key]!==b[key])delta.push({key,label,before:a[key]||'',after:b[key]||''});
 }
 const keys=new Set([...a.decisions,...b.decisions].map(x=>x.key));
 for(const key of keys){
  const before=a.decisions.find(d=>d.key===key)||null,after=b.decisions.find(d=>d.key===key)||null;
  if(JSON.stringify(before)!==JSON.stringify(after))delta.push({key:'decision',label:key,before,after});
 }
 return delta;
}
function dbVersion(row){
 if(!row)return {version:0,doc:empty(),stamp:null,source:null,keys:[]};
 return {version:row.v,doc:JSON.parse(row.doc),stamp:row.stamp,source:JSON.parse(row.source),keys:JSON.parse(row.keys)};
}
function bindId(o){return {id:o.id,name:o.name,root:o.root,mode:o.mode}}
const tag=x=>x.key==='decision'?'decision:'+x.label:x.key;
function deltaKeys(xs){return xs.map(tag)}
class Memory{
 constructor({dir=defaultDir(),vault=path.join(local,'ChatVault','history-v1.sqlite')}={}){
  fs.mkdirSync(dir,{recursive:true});this.vault=vault;this.dir=dir;
  this.db=new DatabaseSync(path.join(dir,'memory.sqlite'),{timeout:5000});
  this.db.exec(`PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;
   CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL COLLATE NOCASE UNIQUE,root TEXT NOT NULL,mode TEXT NOT NULL,updated TEXT);
   CREATE TABLE IF NOT EXISTS tasks(pid TEXT REFERENCES projects(id),task TEXT,updated TEXT,PRIMARY KEY(pid,task));
   CREATE TABLE IF NOT EXISTS versions(pid TEXT,task TEXT,v INTEGER,stamp TEXT NOT NULL,doc TEXT NOT NULL,source TEXT NOT NULL,keys TEXT NOT NULL,
    PRIMARY KEY(pid,task,v),FOREIGN KEY(pid,task) REFERENCES tasks(pid,task));
   CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY,pid TEXT,task TEXT,base INTEGER,stamp TEXT,doc TEXT NOT NULL,source TEXT NOT NULL,status TEXT NOT NULL,committed INTEGER,
    FOREIGN KEY(pid,task) REFERENCES tasks(pid,task));
   CREATE INDEX IF NOT EXISTS draft_scope ON drafts(pid,task,status,stamp);
   CREATE TABLE IF NOT EXISTS traces(pid TEXT,task TEXT,k TEXT,v INTEGER,PRIMARY KEY(pid,task,k,v),
    FOREIGN KEY(pid,task,v) REFERENCES versions(pid,task,v));
   CREATE TABLE IF NOT EXISTS auto_config(k TEXT PRIMARY KEY,value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS auto_names(pid TEXT REFERENCES projects(id),alias TEXT COLLATE NOCASE,PRIMARY KEY(pid,alias));
   CREATE TABLE IF NOT EXISTS auto_bindings(thread TEXT PRIMARY KEY,pid TEXT,task TEXT,cwd TEXT,ts INTEGER,
    FOREIGN KEY(pid,task) REFERENCES tasks(pid,task));
   CREATE TABLE IF NOT EXISTS auto_runs(id TEXT PRIMARY KEY,pid TEXT,task TEXT,base INTEGER,ts INTEGER,thread TEXT,result TEXT,
    FOREIGN KEY(pid,task) REFERENCES tasks(pid,task));
   CREATE INDEX IF NOT EXISTS runs_task ON auto_runs(pid,task,ts);
   CREATE TABLE IF NOT EXISTS auto_turns(thread TEXT,turn TEXT,ts INTEGER,pid TEXT,task TEXT,PRIMARY KEY(thread,turn));
   CREATE INDEX IF NOT EXISTS turns_ts ON auto_turns(ts);`);
 }
 close(){this.db.close()}
 tx(fn){
  if(this.db.isTransaction)return fn();
  this.db.exec('BEGIN IMMEDIATE');
  try{const r=fn();this.db.exec('COMMIT');return r}
  catch(e){this.db.exec('ROLLBACK');throw e}
 }
 stmt(sql){return this.db.prepare(sql)}
 create({name:title,root='',task='主任务',mode='auto'}){
  const n=name(title,'项目名'),t=name(task,'任务名'),r=location(root),id=randomUUID(),stamp=now();
  check(Object.hasOwn(modes,mode),'整理模式无效');
  return this.tx(()=>{
   check(!this.stmt('SELECT id FROM projects WHERE name=? OR id=?').get(n,n),'已有同名项目');
   this.stmt('INSERT INTO projects VALUES(?,?,?,?,?)').run(id,n,r,mode,stamp);
   this.stmt('INSERT INTO tasks VALUES(?,?,?)').run(id,t,stamp);
   return {id,name:n,root:r,mode,task:t,version:0};
  });
 }
 project(project){
  const n=name(project,'项目');
  const p=this.stmt('SELECT * FROM projects WHERE id=? OR name=?').get(n,n);
  check(p,'未找到项目，请列出项目后使用准确名称或 ID');return p;
 }
 list({cwd,query,offset=0,limit=40}={}){
  const r=location(cwd),term=query?str(query,'查询词',72).toLowerCase():'';
  let rows=this.stmt('SELECT * FROM projects ORDER BY updated DESC,name').all().filter(p=>!term||p.name.toLowerCase().includes(term));
  if(r){
   rows=rows.filter(p=>inside(p.root,r));
   const longest=Math.max(0,...rows.map(p=>p.root.length));
   rows=rows.filter(p=>p.root.length===longest);
  }
  num(offset);num(limit,1,100);
  return {total:rows.length,projects:rows.slice(offset,offset+limit).map(bindId)};
 }
 configure({project,mode,root,aliases}){
  const p=this.project(project);
  check(Object.hasOwn(modes,mode),'整理模式无效');
  return this.tx(()=>{
   const dir=location(root);
   this.stmt('UPDATE projects SET mode=?,root=? WHERE id=?').run(mode,dir,p.id);
   if(aliases!==undefined){
    check(Array.isArray(aliases)&&aliases.length<=16,'最多可添加 16 个别名');
    this.stmt('DELETE FROM auto_names WHERE pid=?').run(p.id);
    for(const v of aliases){
     const a=name(v,'项目别名');
     check(a.length>=2,'项目别名至少需要两个字符');
     this.stmt('INSERT OR IGNORE INTO auto_names VALUES(?,?)').run(p.id,a);
    }
   }
   if(p.root!==dir||p.mode!==mode)this.stmt('DELETE FROM auto_bindings WHERE pid=?').run(p.id);
   return bindId(this.project(p.id));
  });
 }
 addTask({project,task}){
  const p=this.project(project),t=name(task,'任务名');
  const r=this.stmt('INSERT OR IGNORE INTO tasks VALUES(?,?,?)').run(p.id,t,now());
  check(r.changes===1,'已有同名任务');
  return {project:p.id,task:t,version:0};
 }
 tasks(pid){
  return this.stmt(`SELECT t.task,t.updated,coalesce((SELECT max(v) FROM versions v WHERE v.pid=t.pid AND v.task=t.task),0) version,
    (SELECT count(*) FROM drafts d WHERE d.pid=t.pid AND d.task=t.task AND status='pending') pending
    FROM tasks t WHERE t.pid=? ORDER BY t.updated DESC, t.task`).all(pid);
 }
 scope(a){
  const p=this.project(a.project),t=name(a.task,'任务');
  check(this.stmt('SELECT 1 FROM tasks WHERE pid=? AND task=?').get(p.id,t),'任务不属于选中的项目');
  return [p,t];
 }
 version(pid,t,v){
  if(v===0)return dbVersion(null);
  const row=v===undefined?this.stmt('SELECT * FROM versions WHERE pid=? AND task=? ORDER BY v DESC LIMIT 1').get(pid,t):
   this.stmt('SELECT * FROM versions WHERE pid=? AND task=? AND v=?').get(pid,t,num(v,1));
  check(v===undefined||row,'找不到这个版本');return dbVersion(row);
 }
 resume(a){
  let p;
  if(a.project)p=this.project(a.project);
  else{
   check(a.cwd,'请提供项目名称、ID 或工作目录');
   const match=this.list({cwd:a.cwd});
   if(match.total!==1)return {select:'project',...match};
   p=match.projects[0];
  }
  let tasks=this.tasks(p.id);
  if(a.task)tasks=tasks.filter(t=>t.task===a.task);
  if(tasks.length!==1)return {select:'task',project:bindId(p),tasks:this.tasks(p.id).slice(0,60)};
  const t=tasks[0],{version,doc,stamp}=this.version(p.id,t.task);
  const result={project:bindId(p),task:t.task,version,stamp,pending:t.pending,brief:{},more:[]};
  const budgets={goal:115,progress:220,next:170,blocker:100,verified:120,files:110,attempts:90};
  for(const [k,n] of Object.entries(budgets)){
   if(doc[k]){result.brief[k]=cut(doc[k],n);if(doc[k].length>n)result.more.push(k)}
  }
  if(doc.decisions.length){
   const order=this.stmt(`SELECT k,max(v) AS last FROM traces WHERE pid=? AND task=? AND k LIKE 'decision:%' AND v<=? GROUP BY k ORDER BY last DESC,k`).all(p.id,t.task,version);
   const active=order.map(x=>doc.decisions.find(d=>'decision:'+d.key===x.k)).filter(Boolean);
   result.brief.decisions=active.slice(0,3).map(d=>({key:d.key,choice:cut(d.choice,96)}));
   if(active.length>3||active.some(d=>d.choice.length>96))result.more.push('decisions');
   result.decisionCount=doc.decisions.length;
  }
  if(doc.suggestions)result.more.push('suggestions');
  return result;
 }
 resolveDraft(a){
  const [p,t]=this.scope(a);
  const row=this.stmt('SELECT * FROM drafts WHERE id=? AND pid=? AND task=?').get(str(a.draft,'草稿 ID',64),p.id,t);
  check(row,'草稿不存在或不属于当前项目与任务');return row;
 }
 review(a){
  const row=this.resolveDraft(a),before=this.version(row.pid,row.task,row.base).doc;
  check(row.status==='pending'||row.status==='committed','草稿已放弃或已被替换');
  const current=this.version(row.pid,row.task);
  const changes=diff(before,JSON.parse(row.doc));
  return {project:row.pid,task:row.task,draft:row.id,status:row.status,base:row.base,stamp:row.stamp,current:current.version,
   stale:row.base!==current.version,source:JSON.parse(row.source),changes,
   requiresDecision:changes.some(d=>d.key==='decision'),committed:row.committed};
 }
 pending(a){
  const [p,t]=this.scope(a),offset=num(a.offset??0),limit=num(a.limit??20,1,60);
  const rows=this.stmt(`SELECT id,base,stamp,source FROM drafts WHERE pid=? AND task=? AND status='pending' ORDER BY stamp DESC LIMIT ? OFFSET ?`).all(p.id,t,limit+1,offset);
  return {more:rows.length>limit,drafts:rows.slice(0,limit).map(x=>({draft:x.id,base:x.base,stamp:x.stamp,type:JSON.parse(x.source).type,topic:JSON.parse(x.source).proposal}))};
 }
 prepare(a,kind='edit'){
  return this.tx(()=>{
   const [p,t]=this.scope(a),base=num(a.base),old=this.version(p.id,t);
   check(base===old.version,'项目进度已更新，当前为 v'+old.version+'。请先恢复最新摘要，再核对差异。');
   let doc,source,unknown=[];
   if(kind==='restore'){
    const target=num(a.target);check(target<base,'请选择更早的版本');
    doc=this.version(p.id,t,target).doc;
    source={type:'restore',note:'恢复到 v'+target+' 的任务状态',target};
   }else{
    source=sourceOf(a.source);
    let patch=a.patch;
    if(a.notes!==undefined){
     check(patch===undefined,'请在结构化修改与笔记中选择一种');
     const parsed=organize(str(a.notes,'工作笔记',12000));
     patch=parsed.patch;unknown=parsed.unknown;
     if(unknown.length)patch.suggestions=[patch.suggestions,...unknown.map(x=>'待分类 · '+x)].filter(Boolean).join('\n');
     // Paste is additive. Never remove earlier evidence by importing notes.
     for(const k of ['attempts','files','verified','suggestions'])if(patch[k]&&old.doc[k])patch[k]=old.doc[k]+'\n'+patch[k];
    }
    doc=applyPatch(old.doc,patch);
   }
   const changes=diff(old.doc,doc);
   check(changes.length,'没有需要保存的变化');
   if(a.replace){
    const prev=this.resolveDraft({...a,draft:a.replace});
    check(prev.status==='pending'&&prev.base===base,'原草稿已变化，请重新查看');
    if(JSON.parse(prev.source).proposal)kind='proposal';
    this.stmt("UPDATE drafts SET status='replaced',doc='{}',source='{}' WHERE id=?").run(prev.id);
   }
   if(kind==='proposal'&&changes.length===1&&changes[0].key==='decision')source.proposal=changes[0].label;
   const id=randomUUID();
   this.stmt("INSERT INTO drafts VALUES(?,?,?,?,?,?,?,'pending',NULL)").run(id,p.id,t,base,now(),JSON.stringify(doc),JSON.stringify(source));
   const args={project:p.id,task:t,draft:id};
   if(kind==='progress'&&p.mode==='auto'&&require('./automatic').settings(this).enabled&&changes.every(x=>['progress','next'].includes(x.key)&&x.after)&&
     !changes.some(x=>require('./automatic').needsReview(x.after))){
    return {...this.save(args,true),automatic:true};
   }
   return this.review(args);
  });
 }
 commit(a){check(a.confirmed===true,'确认草稿后才能保存');return this.tx(()=>this.save(a,false))}
 save(a,auto){
  const row=this.resolveDraft(a),{pid,task,base}=row;
  if(row.status==='committed')return {project:pid,task,version:row.committed,alreadySaved:true};
  check(row.status==='pending','草稿已取消或已被替换，请重新查看');
  const current=this.version(pid,task);
  check(current.version===base,'版本冲突。当前已是 v'+current.version+'，旧草稿已保留，请对照后重新整理。');
  const changes=diff(current.doc,JSON.parse(row.doc)),keys=deltaKeys(changes);
  if(auto){
   check(this.project(pid).mode==='auto'&&require('./automatic').settings(this).enabled,'此项目已关闭自动记录');
   check(changes.length&&changes.every(x=>['progress','next','verified','files','attempts','blocker'].includes(x.key)&&x.after&&!require('./automatic').needsReview(x.after)),'涉及重要事项，需先核对');
  }
  check(!changes.some(x=>x.key==='decision')||a.confirmDecisions===true,'决定变化需要单独确认');
  const stamp=now(),v=base+1;
  const src={...JSON.parse(row.source),approval:auto?'automatic':'confirmed'};
  this.stmt('INSERT INTO versions VALUES(?,?,?,?,?,?,?)').run(pid,task,v,stamp,row.doc,JSON.stringify(src),JSON.stringify(keys));
  const trace=this.stmt('INSERT INTO traces VALUES(?,?,?,?)');
  for(const key of keys)trace.run(pid,task,key,v);
  this.stmt("UPDATE drafts SET status='committed',committed=? WHERE id=?").run(v,row.id);
  this.stmt('UPDATE tasks SET updated=? WHERE pid=? AND task=?').run(stamp,pid,task);
  this.stmt('UPDATE projects SET updated=? WHERE id=?').run(stamp,pid);
  // Only advance untouched single-decision proposals. The old choice must still match.
  const updated=JSON.parse(row.doc);
  for(const d of this.stmt("SELECT id,doc,source FROM drafts WHERE pid=? AND task=? AND base=? AND status='pending'").all(pid,task,base)){
   const proposal=JSON.parse(d.source).proposal;
   if(!proposal||keys.includes('decision:'+proposal))continue;
   const delta=diff(current.doc,JSON.parse(d.doc));
   if(delta.length!==1||delta[0].key!=='decision'||delta[0].label!==proposal||!delta[0].after)continue;
   if(updated.decisions.length>=60&&!updated.decisions.some(x=>x.key===proposal))continue;
   const revised=applyPatch(updated,{decisions:[delta[0].after]});
   this.stmt('UPDATE drafts SET base=?,doc=? WHERE id=?').run(v,JSON.stringify(revised),d.id);
  }
  return {project:pid,task,version:v,keys,stamp};
 }
 discard(a){
  const r=this.resolveDraft(a);
  check(r.status==='pending','只能放弃待确认的草稿');
  const change=this.stmt("UPDATE drafts SET status='discarded',doc='{}',source='{}' WHERE id=? AND status='pending'").run(r.id);
  check(change.changes===1,'草稿状态已变化');return {discarded:true};
 }

 history(a){
  const [p,t]=this.scope(a),limit=num(a.limit??12,1,50),off=num(a.offset??0);
  const rows=this.stmt('SELECT v,stamp,keys,source FROM versions WHERE pid=? AND task=? ORDER BY v DESC LIMIT ? OFFSET ?').all(p.id,t,limit+1,off);
  return {more:rows.length>limit,versions:rows.slice(0,limit).map(x=>{
   const s=JSON.parse(x.source);return {version:x.v,stamp:x.stamp,keys:JSON.parse(x.keys),type:s.type,approval:s.approval};
  })};
 }
 read(a){
  const [p,t]=this.scope(a),v=this.version(p.id,t,a.version);
  if(a.field==='decisions'){
   const start=num(a.offset??0),items=v.doc.decisions.slice(start,start+5);
   return {version:v.version,total:v.doc.decisions.length,items,more:v.doc.decisions.length>start+5};
  }
  check(Object.hasOwn(labels,a.field),'请指定要读取的字段');
  const hit=this.stmt('SELECT v FROM traces WHERE pid=? AND task=? AND k=? AND v<=? ORDER BY v DESC LIMIT 1').get(p.id,t,a.field,v.version);
  const ref=hit?this.version(p.id,t,hit.v):null;
  return {version:v.version,field:a.field,value:v.doc[a.field]||'',lastChanged:ref?.version,source:ref?.source};
 }
 explain(a){
  const [p,t]=this.scope(a),key=name(a.key,'决定主题'),limit=num(a.limit??5,1,20),off=num(a.offset??0);
  const current=this.version(p.id,t);
  const rows=this.stmt(`SELECT v FROM traces WHERE pid=? AND task=? AND k=? ORDER BY v DESC LIMIT ? OFFSET ?`).all(p.id,t,'decision:'+key,limit+1,off);
  const find=v=>v.doc.decisions.find(d=>d.key===key)||null;
  return {key,current:find(current),version:current.version,more:rows.length>limit,events:rows.slice(0,limit).map(r=>{
   const v=this.version(p.id,t,r.v);
   return {version:v.version,stamp:v.stamp,value:find(v),previous:find(this.version(p.id,t,r.v-1)),source:v.source};
  })};
 }
 checkSource(a){
  const [p,t]=this.scope(a),v=this.version(p.id,t,num(a.version,1)),s=v.source;
  check(s?.thread,'这条记录没有关联 ChatVault 消息');
  // A parameterized read in the selected thread only. No indexing, refresh, or import.
  const unavailable={matched:false,notice:'未能唯一匹配本机索引中的原话，请复核。保留原始摘录。'};
  if(!fs.existsSync(this.vault))return unavailable;
  let db;
  try{
   db=new DatabaseSync(this.vault,{readOnly:true,timeout:1200});
   const when=new Date(s.time.replace(' ','T'));
   if(!Number.isFinite(when.getTime()))return unavailable;
   const start=Math.floor(when.getTime()/1000)*1000;
   const matches=db.prepare(`SELECT seq FROM messages WHERE thread=? AND role=? AND visible=1 AND ts>=? AND ts<? AND instr(body,?)>0 LIMIT 2`)
    .all(s.thread,s.role,start,start+1000,s.excerpt);
   if(matches.length!==1)return unavailable;
   return {matched:true,seq:matches[0].seq,renumbered:matches[0].seq!==s.seq,thread:s.thread,link:'codex://threads/'+s.thread,notice:'已与本机 ChatVault 索引核对，索引可能滞后。'};
  }catch{return unavailable}finally{db?.close()}
 }
 // Desktop-only operations. These are never forwarded from the MCP dispatcher.
 backup(){
  const folder=path.join(this.dir,'Backups');
  fs.mkdirSync(folder,{recursive:true});
  const file=path.join(folder,'memory-'+now().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8)+'.sqlite');
  this.stmt('VACUUM INTO ?').run(file);
  const copy=new DatabaseSync(file,{readOnly:true});
  try{
   check(copy.prepare('PRAGMA integrity_check').get().integrity_check==='ok','备份未通过完整性检查');
   return {file,versions:copy.prepare('SELECT count(*) AS n FROM versions').get().n};
  }finally{copy.close()}
 }
 desktop(a){
  const [p,t]=this.scope(a),v=this.version(p.id,t,a.version);
  return {...v,project:bindId(p),task:t,changes:v.version?diff(this.version(p.id,t,v.version-1).doc,v.doc):[]};
 }
 catalog(){
  return this.stmt('SELECT * FROM projects ORDER BY updated DESC,name').all().map(p=>({...bindId(p),tasks:this.tasks(p.id),aliases:this.stmt('SELECT alias FROM auto_names WHERE pid=? ORDER BY alias').all(p.id).map(r=>r.alias)}));
 }
}
module.exports={Memory,defaultDir,labels,diff,applyPatch,location,inside};
