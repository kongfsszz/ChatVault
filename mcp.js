'use strict';
// History remains read-only. Only the project tools can write to the separate memory store.
const projects=require('./core/memory-tools');
const {Memory}=require('./core/memory');
const {startWithMcp}=require('./core/reminders');
const {Vault}=require('./core/vault');
const readline=require('node:readline');
const limit={type:'integer',minimum:1,maximum:20},offset={type:'integer',minimum:0};
const thread={type:'string',description:'search_history 返回的完整本机会话 ID'};
const day={type:'string',description:'本机日期，YYYY-MM-DD，包含当天'};
const definitions=[
  ['search_history','按用户要求搜索本地历史。空格分词须同条命中，每会话取最近一条。指定 thread 后可按 offset 逐条翻页。',{
    q:{type:'string',minLength:1,maxLength:250,description:'要找的原词，如 论文 引用，或项目名 FileMind'},
    project:{type:'string',description:'工作目录名或路径中的文字'},from:day,to:day,
    role:{type:'string',enum:['all','user','assistant','progress'],description:'我 / Codex 答复 / 进度，缺省全部'},
    scope:{type:'string',enum:['all','stars','archived']},thread,offset,limit
  },['q']],
  ['read_context','按命中的 thread、seq 读取邻近原文。长消息用 characterOffset 续读。',{
    thread,seq:{type:'integer',minimum:1},radius:{type:'integer',minimum:0,maximum:4,description:'前后各几条，默认 2，取单条填 0'},characterOffset:offset
  },['thread','seq']],
  ['list_history','按近期活动列出本机会话，可筛项目和日期。',{project:{type:'string'},from:day,to:day,limit,offset},[]],
  ['history_status','查看 ChatVault 在本机索引的会话总数、最后同步时间与异常数量。',{},[]]
];
const tools=definitions.map(([name,description,properties,required])=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}));
let vault,memory,runner;
const combined=[...tools,...projects.defs.map(d=>d.spec)];
const when=ts=>new Date(ts).toLocaleString('sv-SE');
function validate(tool,args){
  const schema=tool.inputSchema;
  if(schema.required.some(k=>!Object.hasOwn(args,k)))throw Error('缺少必填参数');
  for(const [k,v] of Object.entries(args)){
    const col=schema.properties[k];
    if(!Object.hasOwn(schema.properties,k)||!col||(col.type==='integer'?!Number.isInteger(v):typeof v!==col.type)
      || v<col.minimum || v>col.maximum || (col.enum&&!col.enum.includes(v)) || (typeof v==='string' && (!v.trim()||v.length>(col.maxLength||500))))throw Error('参数无效 '+k);
  }
}
async function call(name,a){
  const projectTool=projects.defs.find(d=>d.spec.name===name);
  if(projectTool){
    projects.validate(a,projectTool.spec.inputSchema);
    memory??=new Memory();
    return projectTool.call(memory,a);
  }
  const tool=tools.find(x=>x.name===name);
  if(!tool)throw Error('没有这个工具');
  validate(tool,a);
  if(!vault)vault=new Vault();
  let warning='';
  if(Date.now()-Number(vault.get('synced')||0)>15000){
    try{await vault.sync();}catch(e){if(!vault.get('synced'))throw e;warning='刷新失败，以下为上次索引。';}
  }
  const health=vault.status();
  if(health.failed||health.missing||health.broken)warning+='部分会话未能完整读取。';
  if(name==='history_status'){
    const {projects,...stats}=health;return {...stats,projects:projects.length,synced:when(stats.synced),warning};
  }
  if(name==='read_context'){
    const n=a.radius??2;
    const {info,messages}=vault.read({thread:a.thread,seq:a.seq,limit:14});
    if(!messages.some(m=>m.seq===a.seq))throw Error('找不到该位置，请重新搜索。');
    return {warning,thread:a.thread,title:info.title,project:info.project,link:'codex://threads/'+a.thread,
      messages:messages.filter(m=>Math.abs(m.seq-a.seq)<=n).map(m=>{
        const start=m.seq===a.seq?(a.characterOffset||0):0,end=start+(m.seq===a.seq?5000:850);
        return {seq:m.seq,time:when(m.ts),role:m.role,text:m.body.slice(start,end),nextCharacterOffset:m.body.length>end?end:null};
      })};
  }
  const r=vault.search({...a,individual:name==='search_history',limit:a.limit||8});
  return {warning,total:r.total,more:r.total>r.offset+r.rows.length,results:r.rows.map(t=>({
    thread:t.id,title:t.title,project:t.project,archived:!!t.archived,link:t.link,
    ...(name==='search_history'?{seq:t.hit,time:when(t.time),role:t.role,matched:t.titleMatch?'title':'body',preview:t.preview,hits:t.hits}:{updated:when(t.updated),turns:t.turns})
  }))};
}
async function handle(req){
  if(!req||req.jsonrpc!=='2.0'||typeof req.method!=='string')return {jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}};
  if(!Object.hasOwn(req,'id'))return;
  const out={jsonrpc:'2.0',id:req.id},p=req.params||{};
  if(req.method==='initialize'){
    runner??=startWithMcp();
    const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
    out.result={protocolVersion:versions.includes(p.protocolVersion)?p.protocolVersion:versions[0],capabilities:{tools:{listChanged:false}},
      serverInfo:{name:'chatvault',version:'0.4.1'},instructions:projects.instructions+' 仅应用户要求检索个人历史或索引，先读片段，按需补读。区分用户、助手与进度，标注会话标题、日期、来源链接，保护隐私。'};
  }else if(req.method==='tools/list')out.result={tools:combined};
  else if(req.method==='ping')out.result={};
  else if(req.method==='tools/call'){
    try{const data=await call(p.name,p.arguments||{});out.result={content:[{type:'text',text:JSON.stringify(data)}]};}
    catch(e){out.result={isError:true,content:[{type:'text',text:/^[\u4e00-\u9fff]/.test(e.message)?e.message:'暂时无法访问本机数据，请在 ChatVault 中刷新。'}]};}
  }else out.error={code:-32601,message:'Method not found'};
  return out;
}
async function main(){
  const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
  for await(const line of input){
    let answer;
    try{answer=await handle(JSON.parse(line));}catch{answer={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}};}
    if(answer)process.stdout.write(JSON.stringify(answer)+'\n');
  }
  runner?.close();memory?.close();vault?.close();
}
if(require.main===module)main().catch(()=>process.exitCode=1);
module.exports={handle};
