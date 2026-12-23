'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {Memory}=require('../core/memory');
const {organize}=require('../ui/organize');
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pm-test-'));
 const vault=path.join(dir,'vault.sqlite');
 const db=new Memory({dir,vault});t.after(()=>db.close());
 const p=db.create({name:'甲',root:'D:\\lab',task:'主图'});
 const scope={project:p.id,task:'主图'};
 const draft=(base,patch,source)=>db.prepare({...scope,base,patch,source});
 const commit=(r,confirmDecisions=true)=>db.commit({...scope,draft:r.draft,confirmed:true,confirmDecisions});
 return {db,dir,vault,scope,draft,commit};
}
const pick=n=>({decisions:[{key:'规模',choice:n+' 张图',reason:'便于比较'}],next:'核对 '+n+' 张图'});
test('多个项目共用目录，任务互相隔离，子目录优先',t=>{
 const {db,scope,draft,commit}=setup(t);
 commit(draft(0,pick(32)));
 const b=db.create({name:'乙',root:'D:\\lab'});
 const r=db.resume({cwd:'D:\\lab\\child'});
 assert.equal(r.select,'project');assert.doesNotMatch(JSON.stringify(r),/32 张图/);
 assert.deepEqual(db.resume({project:b.id}).brief,{});
 db.create({name:'子',root:'D:\\lab\\child'});
 assert.equal(db.resume({cwd:'d:\\LAB\\child'}).project.name,'子');
 assert.equal(db.resume({cwd:'D:\\laboratory'}).total,0);
 db.addTask({...scope,task:'附表'});
 assert.equal(db.resume({project:scope.project}).select,'task');
 assert.deepEqual(db.resume({...scope,task:'附表'}).brief,{});
 const d=draft(1,{next:'单个任务'});
 assert.throws(()=>db.commit({...scope,project:b.id,task:b.task,draft:d.draft,confirmed:true}),/不属于/);
});
test('提议不生效，决定另行确认，重复提交不增版本，撤回保留来历',t=>{
 const {db,scope,draft,commit}=setup(t);
 commit(draft(0,pick(32)));
 const d=draft(1,pick(64),{type:'assistant',note:'讨论稿'});
 assert.throws(()=>commit(d,false),/单独确认/);
 assert.doesNotMatch(JSON.stringify(db.resume(scope)),/64 张图/);
 assert.equal(commit(d).version,2);assert.equal(commit(d).alreadySaved,true);
 assert.equal(db.resume(scope).brief.next,'核对 64 张图');
 const rb=db.prepare({...scope,base:2,target:1},'restore');
 assert.equal(db.resume(scope).version,2);commit(rb);
 assert.equal(db.resume(scope).brief.next,'核对 32 张图');
 const e=db.explain({...scope,key:'规模'});
 assert.deepEqual(e.events.map(x=>x.value.choice),['32 张图','64 张图','32 张图']);
 assert.equal(e.events[1].source.type,'assistant');
 const rd=draft(3,{decisions:[{key:'规模',remove:true}]});commit(rd);
 assert.equal(db.explain({...scope,key:'规模'}).current,null);
});
test('另一连接更新后旧草稿不能覆盖，新内容可重新对照',t=>{
 const {db,dir,scope,draft,commit}=setup(t);
 const db2=new Memory({dir});t.after(()=>db2.close());
 const a=draft(0,pick(32));
 const b=db2.prepare({...scope,base:0,patch:{next:'后续'}});
 commit(a);
 assert.throws(()=>db2.commit({...scope,draft:b.draft,confirmed:true}),/版本冲突/);
 assert.equal(db2.review({...scope,draft:b.draft}).stale,true);
 assert.throws(()=>draft(0,pick(64)),/已更新/);
 assert.equal(db.resume(scope).brief.next,'核对 32 张图');
});
test('本地分类保留不确定性、提议和否定，过滤常见密钥，逐字段摘要有界',t=>{
 const {db,scope,draft,commit}=setup(t);
 const parsed=organize('Codex：决定：规模 = 64，因为更大\n我：建议再跑\n尚未完成核验\n尝试：旧方案失败\n进度：已导出\n下一步：复查\n未标记的资料');
 assert.equal(parsed.patch.decisions,undefined);assert.match(parsed.patch.suggestions,/64/);
 assert.match(parsed.patch.blocker,/尚未/);assert.deepEqual(parsed.unknown,['未标记的资料']);
 const d=draft(0,{progress:'成果'.repeat(900),suggestions:'建议把参数改成 999',files:'token=a_private_value',decisions:[1,2,3,4,5,6].map(i=>({key:'项'+i,choice:'值',reason:'理由'}))});
 commit(d);const r=db.resume(scope);
 assert.doesNotMatch(JSON.stringify(r.brief),/999|a_private_value|理由/);
 assert.doesNotMatch(JSON.stringify(r),/建议把参数改成|a_private_value|理由/);
 assert.equal(r.brief.decisions.length,3);assert.ok(r.more.includes('progress'));
 assert.equal(db.read({...scope,field:'progress'}).value.length,1800);
 assert.equal(db.read({...scope,field:'decisions',offset:5}).items.length,1);
});
test('自动模式限普通进度，手工和半自动模式不直接写入',t=>{
 const {db,scope,commit}=setup(t);
 for(const mode of ['manual','review','auto']){
  db.configure({...scope,mode,root:'D:\\lab'});
  const a=db.prepare({...scope,base:0,patch:{progress:'已出图'}},'progress');
  if(mode!=='auto')assert.equal(a.status,'pending');else assert.equal(a.automatic,true);
 }
 assert.equal(db.resume(scope).version,1);
 const p=db.prepare({...scope,base:1,patch:pick(64)},'progress');
 assert.equal(p.status,'pending');
 const edit=db.prepare({...scope,base:1,patch:pick(32),replace:p.draft});
 assert.throws(()=>commit(p),/已被替换/);commit(edit);
 assert.equal(db.resume(scope).brief.next,'核对 32 张图');
});
test('原话重新编号、重复和删除都不改变已确认记忆',t=>{
 const {db,vault,scope,commit,draft}=setup(t);
 const thread='11111111-1111-4111-a111-111111111111',time='2026-01-02 10:11:12',excerpt='主图用三十二张图';
 const v=new DatabaseSync(vault);t.after(()=>v.close());
 v.exec('CREATE TABLE messages(thread,seq,role,visible,ts,body)');
 const add=i=>v.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?)').run(thread,i,'user',1,new Date(time.replace(' ','T')).getTime(),excerpt);
 const s={type:'user',thread,seq:3,role:'user',time,excerpt};
 commit(draft(0,pick(32),s));
 const check=()=>db.checkSource({...scope,version:1});
 add(5);assert.equal(check().renumbered,true);assert.equal(check().seq,5);
 add(7);assert.equal(check().matched,false);
 v.exec('DELETE FROM messages');assert.equal(check().matched,false);
 assert.equal(db.resume(scope).brief.next,'核对 32 张图');
});
test('真实 MCP 子进程先写草稿，重启确认，再次重启仅读一屏',t=>{
 const {dir,scope}=setup(t);
 function send(calls){
  const reqs=calls.map(([name,args],id)=>({id,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}}));
  const out=spawnSync(process.execPath,['--no-warnings',path.resolve(__dirname,'../mcp.js')],{encoding:'utf8',input:reqs.map(x=>JSON.stringify(x)).join('\n')+'\n',env:{...process.env,PROJECTMEMORY_HOME:dir}});
  assert.equal(out.status,0,out.stderr);
  return out.stdout.trim().split('\n').map(l=>{const r=JSON.parse(l).result;assert.ok(!r.isError,r.content[0].text);return JSON.parse(r.content[0].text)});
 }
 const [p,before]=send([['prepare_update',{...scope,base:0,notes:'进度：已完成\n下一步：复查\n建议：补充测试',source:{type:'assistant'}}],['resume_project',scope]]);
 assert.equal(before.version,0);assert.equal(before.pending,1);
 const [v]=send([['commit_update',{...scope,draft:p.draft,confirmed:true}]]);
 assert.equal(v.version,1);
 const [next]=send([['resume_project',scope]]);
 assert.equal(next.brief.next,'复查');assert.doesNotMatch(JSON.stringify(next),/补充测试/);
});
test('在线备份到独立文件，恢复到空目录后保留版本与未确认建议',t=>{
 const {dir,db,scope,draft,commit}=setup(t);
 commit(draft(0,pick(32)));const d=draft(1,pick(64));
 const copy=db.backup();
 assert.equal(copy.versions,1);
 commit(d);
 const dest=path.join(dir,'restored');
 fs.mkdirSync(dest);fs.copyFileSync(copy.file,path.join(dest,'memory.sqlite'),fs.constants.COPYFILE_EXCL);
 const fresh=new Memory({dir:dest});t.after(()=>fresh.close());
 assert.equal(fresh.resume(scope).brief.next,'核对 32 张图');
 assert.equal(fresh.pending(scope).drafts[0].draft,d.draft);
 assert.equal(db.resume(scope).brief.next,'核对 64 张图');
 assert.equal(fresh.explain({...scope,key:'规模'}).events.length,1);
});
