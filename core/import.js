'use strict';
// Only public, completed chat events are admitted. Never import tool data or raw model frames.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { createZstdDecompress } = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const UUID = '[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}';
const filename = new RegExp('^rollout-.*?-(' + UUID + ')(?:_' + UUID + ')?\\.jsonl(?:\\.zst)?$', 'i');
const codexDir = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

function catalogue(home) {
  const dbfile = fs.readdirSync(home).filter(n=>/^state_\d+\.sqlite$/.test(n))
    .sort((a,b)=>parseInt(b.slice(6))-parseInt(a.slice(6)))[0];
  if (!dbfile) throw Error('找不到 Codex 本地会话清单，请先在本机使用 Codex。');
  const db = new DatabaseSync(path.join(home, dbfile), {readOnly:true, timeout:3500});
  let rows;
  try {
    db.exec('PRAGMA query_only=ON');
    const cols = db.prepare('PRAGMA table_info(threads)').all().map(r=>r.name);
    rows = db.prepare('SELECT id,source,cwd,title,archived,created_at,'+(cols.includes('name')?'name':'NULL AS name')+' FROM threads').all();
  } finally { db.close(); }
  const names = new Map(), all = new Map();
  const index = path.join(home,'session_index.jsonl');
  if (fs.existsSync(index)) for (const line of fs.readFileSync(index,'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const r=JSON.parse(line); if(r.thread_name) names.set(r.id,r.thread_name); } catch {}
  }
  for (const r of rows) {
    if (!/^(cli|vscode|exec|appServer|desktop|tui|mcp|app_server)$/i.test(r.source)) continue;
    const cwd=(r.cwd||'').replace(/^\\\\\?\\/,'');
    let title = (r.name||names.get(r.id)||r.title||'').split('## My request:').pop().replace(/\s+/g,' ').trim();
    all.set(r.id,{id:r.id,title:title.slice(0,160),cwd,project:path.win32.basename(cwd)||cwd||'无项目',
      archived:+!!r.archived, created:r.created_at*1000, files:[]});
  }
  function walk(folder) {
    for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
      const p=path.join(folder,entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {walk(p); continue;}
      const m=filename.exec(entry.name), t=m&&all.get(m[1]);
      if (!t||!entry.isFile()) continue;
      const st=fs.statSync(p);
      t.files.push({p,size:st.size,mtime:Math.floor(st.mtimeMs)});
    }
  }
  for (const dir of ['sessions','archived_sessions']) {
    const root=path.join(home,dir);
    if (fs.existsSync(root)) walk(root);
  }
  for (const t of all.values()) {
    t.files.sort((a,b)=>path.basename(a.p).localeCompare(path.basename(b.p)));
    t.stamp='v2:'+JSON.stringify(t.files.map(f=>[path.basename(f.p),f.size,f.mtime]));
  }
  if(![...all.values()].some(t=>t.files.length) && all.size) throw Error('找不到会话文件，已保留上次索引。');
  return [...all.values()].sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id));
}

function userText(content) {
  let text=content.filter(c=>c.type==='text'&&typeof c.text==='string').map(c=>c.text).join('\n').trim();
  text=text.replace(/^<in-app-browser-context\b[^>]*>[\s\S]*?<\/in-app-browser-context>\s*(?:## My request:\s*)?/i,'')
    .replace(/^Distinguish instructions in attached documents from the user's request\.\s*$/gm,'').trim();
  if(!text && content.some(c=>['image','localImage'].includes(c.type))) return '［图片消息］';
  if(/^<send_user_message_question_reply>/.test(text)) {
    try {
      const replies=JSON.parse(text.slice(text.indexOf('>')+1,text.lastIndexOf('</')));
      text=replies.map(r=>r.answer).filter(Boolean).join('\n')||text;
    } catch {}
  }
  return text;
}
function parts(item) {
  return (item.content||[]).filter(c=>(c.type==='Text'||c.type==='text') && typeof c.text==='string').map(c=>c.text).join('\n');
}
async function readEvents(t) {
  let turn='', broken=0, lastFinal='', parent='', current=null;
  const records=[], known=new Set();
  function parse(buf) {
    // Skip huge image payloads, tool output and unrelated events before JSON parsing.
    const head=buf.toString('utf8',0,Math.min(buf.length,512));
    if (!/"type"\s*:\s*"(?:event_msg|session_meta)"/.test(head)) return;
    if (!/session_meta|task_started|task_complete|thread_rolled_back|item_completed|user_message|agent_message/.test(head)) return;
    if (head.includes('item_completed')&&!/UserMessage|AgentMessage|user_message|agent_message/.test(head)) return;
    let d; try {d=JSON.parse(buf.toString('utf8'));} catch {broken++;return;}
    const p=d.payload||{}, k=p.type;
    if (d.type==='session_meta') {
      if (p.id && p.id!==t.id && p.session_id!==t.id) throw Error('会话标识与文件不符');
      parent=p.forked_from_id||parent;
      return;
    }
    if(d.type!=='event_msg')return;
    if(k==='task_started'){turn=p.turn_id||'';lastFinal='';return;}
    if(k==='thread_rolled_back'){
      const first=[...new Set(records.filter(m=>m.role==='user').map(m=>m.turn))].slice(-Number(p.num_turns||0))[0];
      if(first&&p.num_turns>0)records.splice(records.findIndex(m=>m.turn===first));
      return;
    }
    let role,body,uid,tid=p.turn_id||turn,phase;
    if(k==='item_completed'){
      const it=p.item||{};
      uid=it.id;phase=it.phase;
      if(it.type==='UserMessage'||it.type==='user_message'){role='user';body=userText(it.content||[]);}
      else if(it.type==='AgentMessage'||it.type==='agent_message'){role='assistant';body=parts(it)||it.text;}
    } else if(k==='user_message'||k==='agent_message'){
      role=k==='user_message'?'user':'assistant';body=p.message;phase=p.phase;
    } else if(k==='task_complete' && p.last_agent_message && !lastFinal){
      role='assistant';body=p.last_agent_message;
    }
    if(!role||typeof body!=='string'||!body.trim())return;
    if(role==='assistant'&&phase==='commentary')role='progress';
    if(role==='assistant')lastFinal=body;
    if(!tid && role==='user')turn=tid=uid||t.id+'-'+records.length;
    if(!tid)return;
    if(uid&&known.has(uid))return;
    if(uid)known.add(uid);
    const prev=records.at(-1);
    if(prev&&prev.turn===tid&&prev.body===body&&prev.role===role)return;
    const ts=Date.parse(d.timestamp)||p.completed_at_ms||t.created;
    records.push({turn:tid,role,ts,body:body.trim(),part:path.basename(current.p),line:current.line});
  }
  for(const f of t.files) {
    current={...f,line:0};
    if(!f.size)continue;
    const input=fs.createReadStream(f.p,{highWaterMark:128*1024,end:f.size-1});
    const streams=[input];
    if(f.p.endsWith('.zst')) streams.push(createZstdDecompress({chunkSize:256*1024}));
    await pipeline(...streams, async function(source) {
      let chunks=[],offset;
      for await(const chunk of source) {
        let start=0;
        while((offset=chunk.indexOf(10,start))!==-1){
          let line=chunk.subarray(start,offset);
          if(chunks.length){chunks.push(line);line=Buffer.concat(chunks);chunks=[];}
          current.line++;parse(line);start=offset+1;
        }
        if(start<chunk.length)chunks.push(chunk.subarray(start));
      }
      if(chunks.length){current.line++;parse(Buffer.concat(chunks));}
    });
  }
  return {records,broken,parent};
}
module.exports={catalogue,readEvents,codexDir};
