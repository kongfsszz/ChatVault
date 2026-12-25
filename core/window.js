'use strict';
const {Vault}=require('./vault');
const readline=require('node:readline');
const {Memory,inside}=require('./memory');
const {uuid}=require('./context');
const {win32}=require('node:path');
const {Reminders}=require('./reminders');
const vault=new Vault();
const automatic=require('./automatic');
const db=new Memory();
const reminders=new Reminders(db,{notify:()=>send({event:'reminder'})});
if(!process.env.PROJECTMEMORY_HOME)reminders.start();
const projects={
 threads:a=>{
  const [p,task]=db.scope(a);
  const sources=db.stmt(`SELECT json_extract(source,'$.thread') AS id
    FROM versions WHERE pid=? AND task=? AND json_extract(source,'$.thread') IS NOT NULL
    UNION SELECT thread FROM auto_bindings WHERE pid=? AND task=?`).all(p.id,task,p.id,task);
  const linked=new Set(sources.map(s=>s.id.toLowerCase()));
  const latest=db.version(p.id,task);
  const current=latest.source?.thread;
  const saved=Date.parse(latest.stamp);
  const parent=p.root&&win32.dirname(p.root);
  // Older handoffs may have only a project folder. Folder and time matches
  // are suggestions, never evidence for opening a thread without a choice.
  const rows=vault.db.prepare('SELECT id,title,cwd,updated,archived FROM threads WHERE n>0 ORDER BY archived,updated DESC,id').all();
  const choices=[];
  for(const r of rows){
   if(!uuid.test(r.id))continue;
   const related=linked.has(r.id.toLowerCase());
   const sameFolder=p.root&&r.cwd&&inside(p.root,r.cwd);
   const shared=parent&&r.cwd&&win32.relative(parent,r.cwd)==='';
   const near=(sameFolder||shared)&&Math.abs(r.updated-saved)<=120000;
   const label=related?'任务关联':near?'保存时段':sameFolder?'项目目录':shared?'上级目录':'';
   const rank=related?0:near?1:sameFolder?2:shared?3:4;
   choices.push({...r,label,rank});
  }
  choices.sort((a,b)=>a.rank-b.rank);
  const preferred=current||(linked.size===1?[...linked][0]:null);
  return {preferred,choices};
 },
 catalog:()=>db.catalog(),create:a=>db.create(a),addTask:a=>db.addTask(a),configure:a=>db.configure(a),
 desktop:a=>db.desktop(a),resume:a=>db.resume(a),history:a=>db.history(a),pending:a=>db.pending(a),
 explain:a=>db.explain(a),checkSource:a=>db.checkSource(a),review:a=>db.review(a),
 prepare:a=>db.prepare(a),commit:a=>db.commit(a),discard:a=>db.discard(a),restore:a=>db.prepare(a,'restore'),
 progress:a=>db.prepare(a,'progress'),backup:()=>db.backup(),
 automation:()=>({...automatic.settings(db),problem:reminders.get('autoProblem')||reminders.get('problem')||'',
   loaded:db.stmt(`SELECT p.name,r.task,r.ts stamp,r.base version FROM auto_runs r JOIN projects p ON p.id=r.pid
    WHERE r.base>0 AND r.ts>? ORDER BY r.ts DESC LIMIT 1`).get(Date.now()-2*86400000),
   saved:db.stmt(`SELECT p.name,v.task,v.stamp,v.v version FROM versions v JOIN projects p ON p.id=v.pid
    WHERE json_extract(v.source,'$.approval')='automatic' ORDER BY v.stamp DESC LIMIT 1`).get(),
   decisions:db.stmt(`SELECT d.id draft,p.id project,p.name,d.task,json_extract(d.source,'$.proposal') topic FROM drafts d JOIN projects p ON p.id=d.pid
    WHERE d.status='pending' AND json_extract(d.source,'$.proposal') IS NOT NULL ORDER BY d.stamp DESC LIMIT 20`).all()}),
 configureAutomation:a=>automatic.configure(db,a),
 reminders:()=>reminders.list(),setReminders:a=>reminders.configure(a),
 reminderAction:a=>reminders.action(a),testReminder:()=>reminders.preview()
};

const send=r=>process.stdout.write(JSON.stringify(r)+'\n');
const commands={
  status:()=>vault.status(),
  sync:()=>vault.sync(p=>send({event:'progress',...p})),
  search:a=>vault.search(a),
  read:a=>vault.read(a),
  locate:a=>{
    const hit=db.checkSource(a);
    if(!hit.matched)throw Error(hit.notice);
    const info=vault.thread(hit.thread);
    if(!info)throw Error('会话已移出索引，请刷新后复核');
    return {...info,hit:hit.seq,link:hit.link};
  },
  capture:a=>{
    // Never trust a stale position or a newly edited quotation.
    const {info,messages}=vault.read({thread:a.thread,seq:a.seq,limit:4});
    const m=messages.find(x=>x.seq===a.seq);
    if(!m||m.role!==a.role||m.ts!==a.ts||typeof a.excerpt!=='string'||!m.body.includes(a.excerpt))
      throw Error('原话或序号已变化，请重新搜索并选取连续原文。');
    if(!a.excerpt.trim()||a.excerpt.length>360)throw Error('请选择 1 至 360 字符的摘录');
    const source={type:m.role==='user'?'user':'assistant',note:info.title.slice(0,180),thread:info.id,seq:m.seq,role:m.role,time:new Date(m.ts).toISOString(),excerpt:a.excerpt};
    const {project,task,base,patch}=a;
    return db.prepare({project,task,base,patch,source});
  },
  star:a=>vault.mark(a.thread,!!a.value),
  export:a=>({text:vault.markdown(a.thread)})
};
const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',async line=>{
  let id;
  try {
    const req=JSON.parse(line);id=req.id;
    const memoryOp=typeof req.op==='string'&&req.op.startsWith('memory.');
    const ops=memoryOp?projects:commands,key=memoryOp?req.op.slice(7):req.op;
    if(!Object.hasOwn(ops,key))throw Error('不支持的操作');
    send({id,ok:true,value:await ops[key](req.args||{})});
  } catch(e){send({id,ok:false,error:e.message.slice(0,200)});}
});
input.on('close',()=>{reminders.close();db.close();if(!vault.active)vault.close();});
