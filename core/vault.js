'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {catalogue,readEvents,codexDir}=require('./import');
const fold = x=>x.toLowerCase();
const maxInt=(v,def,max)=>Number.isInteger(v)&&v>0?Math.min(max,v):def;
const clean=t=>t.replace(/\s+/g,' ').trim();
function words(q) {
  if(!q)return [];
  if(typeof q!=='string'||q.length>250)throw Error('关键词最长 250 个字符');
  return [...new Set(fold(q.trim()).split(/\s+/u).filter(Boolean))];
}
function date(s,end=false) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('请使用 YYYY-MM-DD 日期');
  const [year,month,day]=s.split('-').map(Number),d=new Date(year,month-1,day);
  if(d.getDate()!==day||d.getMonth()!==month-1)throw Error('日期无效');
  if(end)d.setDate(d.getDate()+1);
  return +d;
}
function excerpt(text,terms,n=175){
  const s=clean(text), low=fold(s);
  const positions=terms.map(t=>low.indexOf(t)).filter(i=>i>=0);
  const start=Math.max(0,(positions.length?Math.min(...positions):0)-Math.floor(n*.24));
  return (start?'…':'')+s.slice(start,start+n)+(s.length>start+n?'…':'');
}
function settings() {
  const root=process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share');
  return {home:codexDir(),data:path.join(root,'ChatVault')};
}
class Vault {
  constructor({home,data}=settings()){
    this.home=home; this.data=data;
    fs.mkdirSync(data,{recursive:true,mode:0o700});
    this.db=new DatabaseSync(path.join(data,'history-v1.sqlite'),{timeout:8000});
    this.db.exec('PRAGMA busy_timeout=8000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY;');
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY,title TEXT,project TEXT,cwd TEXT,archived INTEGER,created INTEGER,stamp TEXT,parent TEXT,updated INTEGER DEFAULT 0,n INTEGER DEFAULT 0,turns INTEGER DEFAULT 0,broken INTEGER DEFAULT 0);'+
      'CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,thread TEXT REFERENCES threads(id) ON DELETE CASCADE,seq INTEGER,turn TEXT,ts INTEGER,role TEXT,body TEXT,folded TEXT,part TEXT,line INTEGER,visible INTEGER DEFAULT 1);'+
      'CREATE INDEX IF NOT EXISTS seq_idx ON messages(thread,seq); CREATE INDEX IF NOT EXISTS turn_idx ON messages(turn);'+
      'CREATE TABLE IF NOT EXISTS stars(thread TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS info(k TEXT PRIMARY KEY,v TEXT);'+
      'CREATE VIRTUAL TABLE IF NOT EXISTS ft USING fts5(folded, content=messages,content_rowid=id,tokenize=trigram);'+
      "CREATE TRIGGER IF NOT EXISTS ft_delete AFTER DELETE ON messages BEGIN INSERT INTO ft(ft,rowid,folded) VALUES('delete',old.id,old.folded); END;"+
      'CREATE TRIGGER IF NOT EXISTS ft_insert AFTER INSERT ON messages BEGIN INSERT INTO ft(rowid,folded) VALUES(new.id,new.folded); END;');
  }
  close(){this.db.close();}
  get(key){return this.db.prepare('SELECT v FROM info WHERE k=?').get(key)?.v;}
  async sync(notify=()=>{}){
    if(this.active)return this.active;
    this.active=this.refresh(notify).finally(()=>{this.active=null;});
    return this.active;
  }
  async refresh(notify){
    const db=this.db, start=Date.now(), ts=catalogue(this.home);
    const old=new Map(db.prepare('SELECT id,stamp FROM threads').all().map(r=>[r.id,r.stamp]));
    const changed=[], missing=[], errors=[];
    let i=0;
    for(const t of ts){
      old.has(t.id)||old.set(t.id,null);
      if(!t.files.length){missing.push(t.id);continue;}
      if(old.get(t.id)===t.stamp)continue;
      try{
        const x=await readEvents(t);
        if(x.broken&&old.get(t.id)&&!x.records.length)throw Error('记录损坏');
        changed.push({t,...x});
      }catch(e){errors.push(t.id);}
      if(++i%5===0)notify({parsed:i,total:ts.length});
    }
    const live=new Set(ts.filter(t=>t.files.length).map(t=>t.id));
    const deleted=[...old].filter(([id,stamp])=>!live.has(id)&&stamp).map(([id])=>id);
    db.exec('BEGIN IMMEDIATE');
    try {
      // A newer process may have indexed new messages while we were decoding.
      if(Number(this.get('started'))>start){db.exec('ROLLBACK');return this.status();}
      const meta=db.prepare('INSERT INTO threads(id,title,project,cwd,archived,created) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,project=excluded.project,cwd=excluded.cwd,archived=excluded.archived');
      for(const t of ts) if(live.has(t.id))meta.run(t.id,t.title,t.project,t.cwd,t.archived,t.created);
      for(const id of deleted)db.prepare('DELETE FROM threads WHERE id=?').run(id);
      const insert=db.prepare('INSERT INTO messages(thread,seq,turn,ts,role,body,folded,part,line) VALUES(?,?,?,?,?,?,?,?,?)');
      for(const {t,records,broken,parent} of changed){
        db.prepare('DELETE FROM messages WHERE thread=?').run(t.id);
        let seq=0;
        for(const m of records)insert.run(t.id,++seq,m.turn,m.ts,m.role,m.body,fold(m.body),m.part,m.line);
        db.prepare('UPDATE threads SET stamp=?,parent=?,broken=? WHERE id=?').run(t.stamp,parent,broken,t.id);
      }
      if(changed.length||deleted.length){
        db.exec(
          'CREATE TEMP TABLE owners(turn TEXT PRIMARY KEY, thread TEXT);'+
          "INSERT OR IGNORE INTO owners SELECT m.turn,m.thread FROM messages m JOIN threads t ON m.thread=t.id WHERE m.role='user' ORDER BY t.created,t.id;"+
          'UPDATE messages AS m SET visible=EXISTS(SELECT 1 FROM owners o WHERE o.turn=m.turn AND o.thread=m.thread);'+
          'DROP TABLE owners;'+
          'UPDATE threads SET (updated,n,turns)=(SELECT COALESCE(MAX(ts),0),COUNT(*),COUNT(DISTINCT turn) FROM messages WHERE thread=threads.id AND visible=1);');
      }
      const set=db.prepare('INSERT OR REPLACE INTO info(k,v) VALUES(?,?)');
      set.run('started',String(start));set.run('synced',String(Date.now()));
      set.run('problems',JSON.stringify({failed:errors.length,missing:missing.length,parts:ts.reduce((n,t)=>n+t.files.length,0),sources:ts.length}));
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    return {...this.status(),refreshed:changed.length};
  }
  status(){
    const db=this.db;
    const totals=db.prepare('SELECT count(*) threads,coalesce(sum(n),0) messages,coalesce(sum(turns),0) turns,coalesce(sum(archived),0) archived,count(s.thread) stars FROM threads t LEFT JOIN stars s ON s.thread=t.id WHERE n>0').get();
    const projects=db.prepare('SELECT cwd,project,COUNT(*) n FROM threads WHERE n>0 GROUP BY cwd ORDER BY max(updated) DESC').all();
    let registered=false;
    try {const block=fs.readFileSync(path.join(this.home,'config.toml'),'utf8').split(/^\[mcp_servers\.chatvault\]\s*$/m)[1]?.split(/^\[/m)[0];registered=!!block&& !/^enabled\s*=\s*false/m.test(block)&&/mcp\.js/i.test(block);}catch{}
    return {...totals,projects,registered,synced:Number(this.get('synced')||0),...JSON.parse(this.get('problems')||'{}'),
      broken:db.prepare('SELECT coalesce(sum(broken),0) n FROM threads').get().n};
  }
  mark(id,value){
    if(!this.thread(id))throw Error('会话已变更，请刷新。');
    this.db.prepare(value?'INSERT OR IGNORE INTO stars VALUES(?)':'DELETE FROM stars WHERE thread=?').run(id);
    return this.status();
  }
  thread(id){
    return this.db.prepare('SELECT t.id,title,project,cwd,updated,archived,turns,n,created,(s.thread IS NOT NULL) starred FROM threads t LEFT JOIN stars s ON t.id=s.thread WHERE n>0 AND id=?').get(id);
  }
  results(o={}){
    const terms=words(o.q),filters=['m.visible=1'],params=[];
    const add=(sql,p)=>{filters.push(sql);params.push(p);};
    if(o.role&&o.role!=='all'){
      if(!['user','assistant','progress'].includes(o.role))throw Error('发言人无效');
      add('m.role=?',o.role);
    }
    if(o.thread)add('m.thread=?',o.thread);
    if(o.from)add('m.ts>=?',date(o.from));
    if(o.to)add('m.ts<?',date(o.to,true));
    if(o.from&&o.to&&o.from>o.to)throw Error('开始日期不能晚于结束日期');
    if(o.cwd!==undefined&&o.cwd!==null)add('t.cwd=?',o.cwd);
    if(o.project)add("instr(lower(t.project||' '||t.cwd),?)>0",fold(o.project));
    if(o.scope==='stars')filters.push('s.thread IS NOT NULL');
    if(o.scope==='archived')filters.push('t.archived=1');
    const base=filters.slice(),p0=params.slice(),long=terms.filter(t=>Array.from(t).length>=3);
    if(long.length)add('m.id IN (SELECT rowid FROM ft WHERE ft MATCH ?)',long.map(t=>'"'+t.replaceAll('"','""')+'"').join(' AND '));
    for(const term of terms)add('instr(m.folded,?)>0',term);
    const tables=' FROM messages m JOIN threads t ON t.id=m.thread LEFT JOIN stars s ON t.id=s.thread WHERE ';
    const matches=this.db.prepare('SELECT m.id,m.thread,m.seq,m.ts,m.role'+tables+filters.join(' AND ')+' ORDER BY m.ts DESC,m.seq DESC').all(...params);
    const groups=new Map();
    for(const hit of matches){
      let g=groups.get(hit.thread);
      if(!g){g={hit,ids:[],titleMatch:false};groups.set(hit.thread,g);}
      g.ids.push(hit.seq);
      if(!terms.length&&(!o.role||o.role==='all')&&g.hit.role!=='user'&&hit.role==='user')g.hit=hit;
    }
    if(terms.length&&(!o.role||o.role==='all')&&!o.from&&!o.to&&o.titles!==false){
      const tfilters=terms.map(()=>'instr(lower(t.title),?)>0');
      const rows=this.db.prepare("SELECT m.id,m.thread,m.seq,m.ts,m.role"+tables+[...base,...tfilters,"m.role='user'"].join(' AND ')+' ORDER BY m.ts DESC').all(...p0,...terms);
      for(const hit of rows)if(!groups.has(hit.thread))groups.set(hit.thread,{hit,ids:[],titleMatch:true});
    }
    return {groups,terms,total:groups.size,count:matches.length};
  }
  search(o={}){
    const {groups,terms,total,count}=this.results(o),rows=[];
    const offset=maxInt(o.offset,0,100000),limit=maxInt(o.limit,40,80);
    if(o.thread&&o.individual){
      const match=groups.get(o.thread),t=this.thread(o.thread);
      const one=this.db.prepare('SELECT role,ts,body FROM messages WHERE thread=? AND seq=? AND visible=1');
      for(const seq of (match?.ids||[]).slice(offset,offset+limit)){
        const m=one.get(o.thread,seq);
        if(m&&t)rows.push({...t,role:m.role,hit:seq,time:m.ts,hits:count,titleMatch:false,preview:excerpt(m.body,terms),link:'codex://threads/'+t.id});
      }
      return {rows,total:count,count,offset};
    }
    const body=this.db.prepare('SELECT body FROM messages WHERE id=?');
    for(const [id,g] of groups){
      const t=this.thread(id);
      if(t)rows.push({...t,hit:g.hit.seq,time:g.hit.ts,role:g.hit.role,hits:g.ids.length,titleMatch:g.titleMatch,mid:g.hit.id});
    }
    rows.sort((a,b)=>(o.sort==='first'?1:-1)*((terms.length||o.from||o.to||o.role&&o.role!=='all')?a.time-b.time:a.updated-b.updated));
    const page=rows.slice(offset,offset+limit);
    for(const r of page){
      r.preview=excerpt(body.get(r.mid)?.body||'',terms);delete r.mid;
      r.link='codex://threads/'+r.id;
    }
    return {rows:page,total,count,offset};
  }
  read(o={}){
    const info=this.thread(o.thread);
    if(!info)throw Error('会话不存在或已移出本机索引。');
    const limit=maxInt(o.limit,20,60), seq=maxInt(o.seq,0,10000000);
    const get=(dir,order,start,n)=>this.db.prepare('SELECT seq,ts,role,body,turn,part,line FROM messages WHERE visible=1 AND thread=? AND seq'+dir+'? ORDER BY seq '+order+' LIMIT ?').all(o.thread,start,n);
    let messages=[];
    if(o.edge==='before')messages=get('<','DESC',seq,limit).reverse();
    else if(o.edge==='after')messages=get('>','ASC',seq,limit);
    else if(seq>0)messages=[...get('<','DESC',seq,Math.floor(limit*.4)).reverse(),...get('>=','ASC',seq,limit-Math.floor(limit*.4))];
    else messages=get('>','ASC',0,limit);
    const range=this.db.prepare('SELECT min(seq) first,max(seq) last FROM messages WHERE visible=1 AND thread=?').get(o.thread);
    const hits=o.query?this.results({...o.query,thread:o.thread}).groups.get(o.thread)?.ids.reverse()||[]:[];
    return {info,messages,hits,...range};
  }
  markdown(id){
    const t=this.thread(id);if(!t)throw Error('找不到会话');
    const rows=this.db.prepare('SELECT role,ts,body FROM messages WHERE visible=1 AND thread=? ORDER BY seq').iterate(id);
    const lines=['# '+t.title,t.cwd,'codex://threads/'+t.id];
    for(const m of rows)lines.push('## '+({user:'我',assistant:'Codex',progress:'Codex 进度'})[m.role]+' · '+new Date(m.ts).toLocaleString('zh-CN'),m.body);
    return lines.join('\n\n');
  }
}
module.exports={Vault,settings,words};
