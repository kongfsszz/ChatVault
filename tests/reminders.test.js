'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto');
const {Memory}=require('../core/memory');
const {Reminders,defaults}=require('../core/reminders');
const {Activity,markers,contextFile}=require('../core/context');
const initial=Date.parse('2026-12-22T03:00:00Z');
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'pm-reminder-'));
 const m=new Memory({dir:home}),notices=[],opened=[];
 let now=initial;
 const opts={now:()=>now,home,show:(r,action)=>notices.push({...r,action}),open:()=>opened.push(1)};
 const r=new Reminders(m,opts);
 t.after(()=>{r.close();m.close()});
 const id=randomUUID(),cwd='D:\\Lab';
 function end(n,usage=null,writing=false,dir=cwd,thread=id){
  now+=20000;
  return {cwd:dir,id:thread,writing,usage,completed:[{id:'t'+n,ts:now}]};
 }
 return {r,m,opts,id,home,cwd,end,notices,opened,add:n=>{now+=n},clock:opts.now};
}
function evt(type,ts=initial,other={}){return JSON.stringify({timestamp:new Date(ts).toISOString(),ordinal:42,type:'event_msg',payload:{type,...other}})+'\n'}
function usage(n=400,window=1000){
 return evt('token_count',initial,{info:{total_token_usage:{total_tokens:5000000},last_token_usage:{input_tokens:n-1,total_tokens:n},model_context_window:window}});
}
test('当前窗口比例不取累计数，活动中、未写完、已中断和刚压缩不误报',()=>{
 const text=evt('task_started')+usage()+evt('task_complete',initial,{turn_id:'a',last_agent_message:'私人正文'});
 const r=markers(Buffer.from(text));
 assert.equal(r.usage,40);assert.equal(r.completed.length,1);
 assert.doesNotMatch(JSON.stringify(r),/私人正文/);
 assert.equal(markers(Buffer.from(text+evt('task_started'))).busy,true);
 assert.equal(markers(Buffer.from(text+evt('turn_aborted'))).busy,true);
 assert.equal(markers(Buffer.from(text+evt('context_compacted'))).usage,null);
 assert.equal(markers(Buffer.from(text.trimEnd())).busy,true);
});
test('兼容有无 ordinal、可变字段顺序和额外元数据，忽略正文中的伪完成标记',()=>{
 const ts=new Date(initial).toISOString();
 const old=JSON.stringify({timestamp:ts,type:'event_msg',payload:{type:'task_complete',turn_id:'first'}});
 const second=JSON.stringify({type:'event_msg',ordinal:50000000,metadata:{version:2},timestamp:ts,payload:{type:'task_complete',turn_id:'second'}});
 const fake=JSON.stringify({timestamp:ts,type:'response_item',payload:{type:'task_complete',turn_id:'fake'}});
 const a=markers(Buffer.from([old,fake,evt('task_started'),evt('turn_aborted'),evt('task_started'),usage(380),second,''].join('\r\n')));
 assert.deepEqual(a.completed.map(e=>e.id),['first','second']);
 assert.equal(a.usage,38);assert.equal(a.busy,false);
});
test('长论文会话重启后补计 12 轮，进行中不打扰，完成后只提醒一次',t=>{
 const {home,id,cwd,notices,m,opts,add,clock}=fixture(t);
 const dir=path.join(home,'sessions','2026');fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'rollout-paper-'+id+'.jsonl');
 const sql=new DatabaseSync(path.join(home,'state_5.sqlite'));
 sql.exec('CREATE TABLE threads (id TEXT,updated_at INTEGER,source TEXT,archived INTEGER,cwd TEXT,rollout_path TEXT,title TEXT)');
 sql.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?)').run(id,initial/1000,'vscode',0,cwd,file,'论文写作');
 sql.close();
 const rounds=Array.from({length:12},(_,i)=>evt('task_complete',initial-180000+i*10000,{turn_id:'v'+i})).join('');
 const huge=JSON.stringify({timestamp:new Date(initial).toISOString(),type:'response_item',payload:{text:'x'.repeat(3*1024*1024)}});
 fs.writeFileSync(file,rounds+huge+'\n'+evt('task_started')+usage(380));
 fs.utimesSync(file,new Date(initial),new Date(initial));
 add(240000);
 const r=new Reminders(m,opts);t.after(()=>r.close());
 r.tick();assert.equal(notices.length,0);
 assert.equal(r.list().recent[0].turns,12);
 assert.equal(r.list().recent[0].busy,true);
 const previous=r.source.files.get(id);assert.equal(previous.stats.completed.length,12);
 assert.equal(previous.stats.usage,38);assert.ok(previous.offset>2*1024*1024);
 const line=evt('task_complete',clock(),{turn_id:'latest'});
 fs.appendFileSync(file,line.slice(0,45));r.tick();assert.equal(notices.length,0);
 fs.appendFileSync(file,line.slice(45));r.tick();r.tick();
 assert.equal(notices.length,1);assert.equal(notices[0].reason,'turns');
 assert.match(notices[0].message,/论文写作.*13 轮/);
 assert.equal(r.list().recent[0].turns,13);
 assert.equal(r.list().recent[0].busy,false);
});
test('刚在程序重启前完成的论文轮次可补提醒，重复启动不再提示',t=>{
 const {home,id,cwd,notices,m,opts,add}=fixture(t);
 const dir=path.join(home,'sessions');fs.mkdirSync(dir);
 const file=path.join(dir,'rollout-recent-'+id+'.jsonl');
 const sql=new DatabaseSync(path.join(home,'state_5.sqlite'));
 sql.exec('CREATE TABLE threads (id TEXT,updated_at INTEGER,source TEXT,archived INTEGER,cwd TEXT,rollout_path TEXT,title TEXT)');
 sql.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?)').run(id,initial/1000,'vscode',0,cwd,file,'论文写作');
 sql.close();
 fs.writeFileSync(file,evt('task_started')+usage(435)+evt('task_complete',initial,{turn_id:'one'}));
 fs.utimesSync(file,new Date(initial),new Date(initial));add(10*60000);
 for(let i=0;i<2;i++){const r=new Reminders(m,opts);r.tick();r.close()}
 assert.equal(notices.length,1);assert.match(notices[0].message,/43%/);
});
test('论文满 5 轮提醒，普通任务满 12 轮才提醒，重读同一轮不会重复',t=>{
 const {r,notices,end,id,add}=fixture(t);
 const other=randomUUID();
 for(let i=1;i<=5;i++){
  const a=end(i,null,true);r.observe(a);r.observe(a);r.due();
  assert.equal(notices.length,i===5?1:0);
 }
 assert.equal(notices[0].id,id);assert.match(notices[0].request,/论文写作/);
 add(50000);
 for(let i=1;i<=12;i++){
  r.observe(end(i,null,false,'D:\\other',other));r.due();
  assert.equal(notices.length,i===12?2:1);
 }
});
test('比例达到阈值即触发，浮窗进入、静音与恢复，超过间隔也不重复催同一水平',t=>{
 const {r,notices,end,opened,id,add}=fixture(t);
 r.observe(end(1,64));r.due();assert.equal(notices.length,0);
 r.observe(end(2,65));r.due();assert.equal(notices.length,1);
 notices[0].action('open');assert.equal(opened.length,1);
 assert.ok(r.list().items[0].opening);
 r.action({id,op:'view'});assert.equal(r.list().items[0].opening,false);
 add(91*60000);r.observe(end(3,66));r.due();assert.equal(notices.length,1);
 r.observe(end(4,81));r.due();assert.equal(notices.length,2);
 notices[1].action('mute');add(95*60000);r.observe(end(5,99));r.due();assert.equal(notices.length,2);
 r.action({id,op:'unmute'});assert.equal(r.list().items.length,0);
});
test('推迟后遇到进行中的工作，等下一次完成再显示',t=>{
 const {r,notices,end,id,add}=fixture(t);
 r.observe(end(1,40,true));r.due();notices[0].action('snooze');
 add(29*60000);r.due();assert.equal(notices.length,1);
 add(60000);r.observe({busy:true,id});r.due();assert.equal(notices.length,1);
 r.observe(end(2,41,true));r.due();assert.equal(notices.length,2);
});
test('同目录多项目不自动选中，绑定明确的项目可单独关，草稿和确认后会降频',t=>{
 const {r,m,notices,end,cwd,add}=fixture(t);
 const p=m.create({name:'论文甲',root:cwd}),scope={project:p.id,task:p.task};
 r.configure({...defaults,rules:{[p.id]:'off'}});
 r.observe(end(1,99));r.due();assert.equal(notices.length,0);
 r.configure(defaults);
 r.observe(end(2,42));r.due();assert.equal(notices[0].pid,p.id);
 const d=m.prepare({...scope,patch:{progress:'已整理'},base:0});
 m.stmt('UPDATE drafts SET stamp=? WHERE id=?').run(new Date(r.clock()+100).toISOString(),d.draft);
 add(1500);r.due();assert.equal(r.list().items.length,0);
 m.commit({...scope,draft:d.draft,confirmed:true});
 m.stmt('UPDATE tasks SET updated=? WHERE pid=?').run(new Date(r.clock()).toISOString(),p.id);
 r.observe(end(3,75));r.due();assert.equal(notices.length,1);
 m.create({name:'论文乙',root:cwd});
 assert.equal(r.match(cwd).ambiguous,true);assert.equal(r.match(cwd).pid,undefined);
 r.configure({...defaults,enabled:false});r.observe(end(4,99));r.due();assert.equal(notices.length,1);
 assert.throws(()=>r.configure({...defaults,longPct:200}),/有效/);
});
test('模拟 Codex 状态库和真实 JSONL 结构，双进程共用一次通知，不存标题、原文，限制会话文件范围',t=>{
 const {m,r,opts,notices,home,id,cwd}=fixture(t);
 const sessionDir=path.join(home,'sessions','2026');fs.mkdirSync(sessionDir,{recursive:true});
 const file=path.join(sessionDir,'rollout-now-'+id+'.jsonl');
 const sql=new DatabaseSync(path.join(home,'state_5.sqlite'));
 sql.exec('CREATE TABLE threads (id TEXT,updated_at INTEGER,source TEXT,archived INTEGER,cwd TEXT,rollout_path TEXT,title TEXT)');
 sql.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?)').run(id,initial/1000,'vscode',0,cwd,file,'论文修改-秘密题名');
 sql.close();
 fs.writeFileSync(file,evt('task_started')+usage(401)+evt('task_complete',initial,{turn_id:'done-1',last_agent_message:'隐私内容'}));
 fs.utimesSync(file,new Date(initial),new Date(initial));
 const r2=new Reminders(m,opts);t.after(()=>r2.close());
 r.tick();r2.tick();r.tick();
 assert.equal(notices.length,1);assert.match(notices[0].message,/40%/);
 assert.doesNotMatch(JSON.stringify(r.rows()),/隐私内容|秘密题名/);
 assert.equal(contextFile(home,{id,rollout_path:path.join(home,path.basename(file))}),null);
 assert.equal(new Activity(home,initial+8000).recent(initial+9000).length,0);
 r.configure({...defaults,enabled:false});assert.deepEqual(r.list().items,[]);
});
