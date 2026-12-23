'use strict';
// Scan event markers. The separate local fallback may request a bounded public message pair.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const plain=p=>String(p||'').replace(/^\\\\\?\\/,'');
const paper=/写论文|论文|稿件|文献综述|撰写|投稿|返修|审稿|综述|手稿|学位论文|毕业设计|latex|overleaf|manuscript|(?:^|[\\/\s._-])(?:paper|thesis|dissertation|acl|chi|icml|cvpr|neurips|reviewer)(?:[\\/\s._-]|$)|\.tex\b/i;
const isPaper=s=>paper.test(s);
function contextFile(home,row){
 if(!uuid.test(row.id))return null;
 const p=plain(row.rollout_path),root=path.join(home,'sessions');
 if(!path.isAbsolute(p)||p.startsWith('\\\\')||!path.basename(p).toLowerCase().includes(row.id.toLowerCase())||
   !/^rollout-[\w.-]+\.jsonl$/i.test(path.basename(p)))return null;
 const under=(dir,name)=>{
  const rel=path.relative(dir,name);
  return !path.isAbsolute(rel)&&!rel.startsWith('..')&&rel!=='';
 };
 if(!under(root,p)||!under(fs.realpathSync(root),fs.realpathSync(p)))return null;
 return p;
}
// Decode only the event envelope and the beginning of a whitelisted event.
// The envelope can include an ordinal or other metadata in any order.
const event=/,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"(task_complete|task_started|context_compacted|turn_aborted|token_count|thread_rolled_back|item_completed|user_message)"/;
const ENVELOPE=2048,MAX_SCAN=32*1024*1024,RECENT_MS=15*60*1000;
const newStats=()=>({usage:null,busy:true,completed:[],lastStarted:0,lastEvent:0,unrecognized:false});
function accept(stats,h,pos){
 const match=event.exec(h);if(!match)return;
 if(match[1]==='item_completed'&&!/"item"\s*:\s*\{\s*"type"\s*:\s*"(?:UserMessage|user_message)"/.test(h))return;
 const header=h.slice(0,match.index);
 if(!header.includes('"event_msg"'))return;
 let envelope;
 try{envelope=JSON.parse(header+'}')}catch{stats.unrecognized=true;return}
 if(envelope.type!=='event_msg')return;
 const ts=Date.parse(envelope.timestamp);if(!Number.isFinite(ts))return;
 stats.lastEvent=ts;
 const type=match[1];
 if(type==='task_started'){stats.busy=true;stats.lastStarted=ts;stats.request=null;stats.usage=null;return}
 if(type==='item_completed'||type==='user_message'){stats.request=pos;return}
 if(type==='turn_aborted'||type==='thread_rolled_back'){
  stats.busy=true;stats.usage=null;
  if(type==='thread_rolled_back'){
   const n=Number(h.match(/"num_turns"\s*:\s*(\d+)/)?.[1]);
   if(n>0)stats.completed.splice(Math.max(0,stats.completed.length-n));
  }
  return;
 }
 if(type==='context_compacted'){stats.usage=null;return}
 if(type==='token_count'){
  const n=Number(h.match(/"last_token_usage"\s*:\s*\{[^}]*?"total_tokens"\s*:\s*(\d+)/)?.[1]);
  const cap=Number(h.match(/"model_context_window"\s*:\s*(\d+)/)?.[1]);
  if(Number.isSafeInteger(n)&&n>=0&&Number.isSafeInteger(cap)&&cap>=1000)stats.usage=Math.min(100,Math.floor(100*n/cap));
  return;
 }
 const id=h.match(/"turn_id"\s*:\s*"([\w-]+)"/)?.[1]||String(ts);
 if(!stats.completed.some(x=>x.id===id)){
  stats.completed.push({id,ts,started:stats.lastStarted,request:stats.request,pos});
  if(stats.completed.length>60)stats.completed.shift();
 }
 stats.busy=false;
}
// Scan by chunks. Do not decode or cache message bodies, large tool results or attachments.
function consume(stats,bytes,scan){
 let at=0;
 while(at<bytes.length){
  const newline=bytes.indexOf(10,at),end=newline<0?bytes.length:newline;
  if(!scan.skip&&scan.used<ENVELOPE){
   const n=Math.min(ENVELOPE-scan.used,end-at);
   bytes.copy(scan.head,scan.used,at,at+n);scan.used+=n;
  }
  if(newline===-1)break;
  if(!scan.skip&&scan.used)accept(stats,scan.head.toString('utf8',0,scan.used),[scan.offset,scan.base+newline-scan.offset]);
  scan.offset=scan.base+newline+1;
  scan.skip=false;scan.used=0;at=newline+1;
 }
 scan.base+=bytes.length;
}
function scanner(offset,skip){return {offset,base:offset,head:Buffer.alloc(ENVELOPE),used:0,skip}}
function markers(bytes,partial=false){
 const stats=newStats();
 consume(stats,bytes,scanner(0,partial));
 return stats;
}
function readMarkers(file,previous){
 const fd=fs.openSync(file,'r');
 try{
  const st=fs.fstatSync(fd);if(!st.isFile())return null;
  const key=String(st.ino)+'|'+st.birthtimeMs;
  const append=previous?.key===key&&previous.size<st.size&&st.size-previous.offset<=MAX_SCAN;
  const from=append?previous.offset:Math.max(0,st.size-MAX_SCAN);
  const stats=append?{...previous.stats,completed:previous.stats.completed.slice()}:newStats();
  const scan=scanner(from,!append&&from>0);
  const chunk=Buffer.alloc(Math.min(st.size-from,128*1024));
  while(scan.base<st.size){
   const n=fs.readSync(fd,chunk,0,Math.min(st.size-scan.base,chunk.length),scan.base);
   if(!n)break;
   consume(stats,chunk.subarray(0,n),scan);
  }
  return {key,size:st.size,offset:scan.offset,stats,incomplete:scan.offset<st.size};
 }finally{fs.closeSync(fd)}
}
class Activity{
 constructor(home,started){
  this.home=home;this.started=started;this.files=new Map();
 }
 // A separate opt-in fallback reads only a bounded pair of public events in a newly completed turn.
 completedText(id,t){
  const entry=this.files.get(id);
  if(!entry||!t.pos||!t.request)return null;
  let fd;
  try{
   const file=contextFile(this.home,{id,rollout_path:entry.file});
   if(!file)return null;
   fd=fs.openSync(file,'r');
   const st=fs.fstatSync(fd);
   if(entry.key!==String(st.ino)+'|'+st.birthtimeMs)return null;
   const read=([offset,len])=>{
    if(len<=0||len>65536||offset<0||offset+len>st.size)return null;
    const b=Buffer.alloc(len);
    if(fs.readSync(fd,b,0,len,offset)!==len)return null;
    const e=JSON.parse(b.toString('utf8'));
    if(e.type!=='event_msg'||(e.payload.turn_id&&e.payload.turn_id!==t.id))return null;
    return e;
   };
   const q=read(t.request),a=read(t.pos);
   if(!q||!a||Date.parse(a.timestamp)!==t.ts||Date.parse(q.timestamp)<t.started||a.payload.type!=='task_complete')return null;
   const u=q.payload;
   const text=u.type==='user_message'?u.message:
    u.type==='item_completed'&&['UserMessage','user_message'].includes(u.item?.type)?
    (u.item.content||[]).filter(x=>['text','Text'].includes(x.type)).map(x=>x.text).join('\n'):'';
   if(!text||typeof a.payload.last_agent_message!=='string')return null;
   const hint=text.replace(/^<in-app-browser-context\b[^>]*>[\s\S]*?<\/in-app-browser-context>\s*(?:## My request:\s*)?/i,'').trim();
   if(hint.length>1000||hint.startsWith('<'))return null;
   return {hint,final:a.payload.last_agent_message};
  }catch{return null}finally{if(fd!==undefined)fs.closeSync(fd)}
 }
 recent(now){
  const states=fs.readdirSync(this.home).filter(n=>/^state_\d+\.sqlite$/.test(n)).sort((a,b)=>parseInt(b.slice(6))-parseInt(a.slice(6)));
  if(!states.length)throw Error('没有发现本机 Codex 状态库');
  const db=new DatabaseSync(path.join(this.home,states[0]),{readOnly:true,timeout:200});
  const earliest=Math.floor(Math.max(this.started-2000,now-RECENT_MS)/1000);
  let rows;
  try{
   db.exec('PRAGMA query_only=ON');
   const cols=new Set(db.prepare('PRAGMA table_info(threads)').all().map(x=>x.name));
   const title=['name','title'].filter(k=>cols.has(k)).map(k=>`substr(coalesce(${k},''),1,120)`).join("||' '||")||"''";
   const words=['论文','稿件','审稿','投稿','返修','文献综述','手稿','latex','overleaf','manuscript','thesis','paper writing','.tex'];
   const match=words.map(()=>'instr(lower(heading),?)>0').join(' OR ');
   // The query returns a boolean for writing, never the actual title or a prompt.
   rows=db.prepare(`WITH recent AS (SELECT id,cwd,rollout_path,${title} AS heading FROM threads
    WHERE updated_at>=? AND archived=0 AND source IN ('cli','vscode','appServer','app_server','desktop','tui')
    ORDER BY updated_at DESC LIMIT 12)
    SELECT id,cwd,rollout_path,CASE WHEN ${match} THEN 1 ELSE 0 END AS writing FROM recent`).all(earliest,...words);
  }finally{db.close()}
  const out=[];
  for(const r of rows){
   try{
    const file=contextFile(this.home,r);if(!file)continue;
    const stat=fs.statSync(file),mark=stat.size+'-'+stat.mtimeMs;
    const prev=this.files.get(r.id);
    if(stat.mtimeMs<this.started-2000||prev?.mark===mark)continue;
    const next=readMarkers(file,prev);
    if(!next)continue;
    const info=next.stats;
    this.files.set(r.id,{...next,mark,file});
    if(this.files.size>96)this.files.delete(this.files.keys().next().value);
    const cwd=plain(r.cwd);
    const busy=info.busy||next.incomplete;
    if(busy||info.completed.at(-1)?.ts>=this.started-2000)
     out.push({...info,id:r.id,cwd,busy,writing:!!r.writing||isPaper(cwd)});
   }catch{/* A moved or compressed session can be skipped without disturbing Codex. */}
  }
  return out;
 }
}
module.exports={Activity,markers,contextFile,isPaper,uuid,RECENT_MS};
