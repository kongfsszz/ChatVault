'use strict';
const $=id=>document.getElementById(id);
const icons={
 bell:'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3Zm5 10a3 3 0 0 0 4 0',
 remember:'M6 3h12v18l-6-4-6 4ZM9 9h6m-3-3v6',
 search:'M17 17l4 4 M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
 refresh:'M20 10A8.2 8.2 0 0 0 5 7L3 10m0-6v6h6 M4 14a8.2 8.2 0 0 0 15 3l2-3m0 6v-6h-6',
 moon:'M21 14.2A9.35 9.35 0 0 1 9.8 3 9.3 9.3 0 1 0 21 14.2Z',
 sun:'M16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19',
 folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z M3 10h18',
 calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2 M7 3v4m10-4v4M3 10h18 M8 14h1m5 0h1m-7 3h1',
 down:'m6 9 6 6 6-6',left:'m14 5-7 7 7 7',right:'m10 5 7 7-7 7',x:'M6 6l12 12M6 18 18 6',
 sort:'M4 6h11M4 11h8M4 16h5m9-7v11m-4-4 4 4 4-4',
 message:'M20 14v2a2 2 0 0 1-2 2H9l-5 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9ZM8 8h8m-8 5h5',
 star:'m12 2 3.1 6.4 6.9 1-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3L7 14.3l-5-4.9 6.9-1Z',
 link:'M9 15l6-6m-6 1-3 3a4.3 4.3 0 0 0 6 6l3-3M9 8l3-3a4.3 4.3 0 0 1 6 6l-3 3',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
 open:'M14 3h7v7 M21 3 10 14M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
 database:'M20 6c0 4-16 4-16 0s16-4 16 0v12c0 4-16 4-16 0V6m0 6c0 4 16 4 16 0',
 user:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21c0-8 16-8 16 0',
 assistant:'m6 7-5 5 5 5M18 7l5 5-5 5M14 4l-4 16',
 progress:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
 copy:'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2M15 5V3H4a1 1 0 0 0-1 1v11h2'
};
function ico(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
  const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',icons[name]);svg.append(p);return svg;
}
for(const item of document.querySelectorAll('[data-i]'))item.append(ico(item.dataset.i));
function el(tag,cls='',s){const item=document.createElement(tag);item.className=cls;if(s!==undefined)item.textContent=s;return item;}
function click(text,cls,fn){const b=el('button',cls,text);b.onclick=fn;return b;}
const showError=e=>toast(e.message||String(e));
let noticeTimer;
function toast(text){$('notice').textContent=text;$('notice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').hidden=true,3800);}
const bridge=window.chrome.webview,waiting=new Map();
let serial=0;
function request(op,args={},value){
  return new Promise((resolve,reject)=>{
    const id=++serial;waiting.set(id,{resolve,reject});bridge.postMessage({id,op,args,value});
  });
}
bridge.addEventListener('message',({data:m})=>{
  if(m.event==='progress')$('syncInfo').textContent='已读取 '+m.parsed+' 条会话…';
  if(m.event==='focus'&&isHistory()&&!hasDialog())focusSearch();
  if(['activate','reminder','focus'].includes(m.event))window.memoryPane?.update(m.event);
  const pair=waiting.get(m.id);if(!pair)return;waiting.delete(m.id);
  if(m.ok)pair.resolve(m.value);else pair.reject(Error(m.error));
});
window.addEventListener('unhandledrejection',e=>showError(e.reason));
const prefs=localStorage;
function paint(dark){document.documentElement.classList.toggle('dark',dark);$('theme').replaceChildren(ico(dark?'sun':'moon'));}
const scheme=matchMedia('(prefers-color-scheme: dark)');
paint(prefs.mode?prefs.mode==='dark':scheme.matches);
scheme.onchange=e=>{if(!prefs.mode)paint(e.matches);};
$('theme').onclick=()=>{const dark=!document.documentElement.classList.contains('dark');prefs.mode=dark?'dark':'light';paint(dark);};
const pad=n=>String(n).padStart(2,'0');
function date(x){const d=new Date(x);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
function time(ts){const d=new Date(ts);return pad(d.getHours())+':'+pad(d.getMinutes());}
const stamp=ts=>date(ts)+' '+time(ts);
const short=ts=>date(ts)===date(Date.now())?time(ts):date(ts).slice(date(ts).slice(0,4)===date(Date.now()).slice(0,4)?5:0);
const number=x=>x.toLocaleString('zh-CN');
const speakers={user:'我',assistant:'Codex',progress:'进度'};
const blank=()=>({scope:'all',role:'all',sort:'latest',cwd:null,q:'',from:'',to:''});
let filter=blank(), rows=[],selected=null,stats, hits=[], current=0, page=null, qid=0, rid=0, total=0, regex, busy=false,typing;
function highlight(e,text){
  if(!regex){e.append(document.createTextNode(text));return;}
  let pos=0;
  for(const m of text.matchAll(regex)){
    if(m.index>pos)e.append(document.createTextNode(text.slice(pos,m.index)));
    e.append(el('mark','',m[0]));pos=m.index+m[0].length;
  }
  if(pos<text.length)e.append(document.createTextNode(text.slice(pos)));
}
function inline(e,text){
  // Only create text nodes and a small set of known elements. Never load historical URLs.
  for(const t of text.split(/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*)/g)){
    if(!t)continue;
    const bold=t.startsWith('**')&&t.endsWith('**')&&t.length>4,code=t.startsWith('\x60')&&t.endsWith('\x60')&&t.length>2;
    if(bold||code){const node=el(bold?'strong':'code');highlight(node,bold?t.slice(2,-2):t.slice(1,-1));e.append(node);}
    else highlight(e,t);
  }
}
function format(body,role){
  const div=el('div','text');
  if(role==='user'){const p=el('p');highlight(p,body);div.append(p);return div;}
  const lines=body.replace(/\r/g,'').split('\n');
  const block=(type,s,parent=div)=>{const x=el(type);inline(x,s);parent.append(x);};
  for(let i=0;i<lines.length;i++){
    const l=lines[i];
    if(!l.trim()||/^\s*-{3,}\s*$/.test(l))continue;
    if(/^\s*\x60{3}/.test(l)){
      const a=[];while(++i<lines.length&&!/^\s*\x60{3}/.test(lines[i]))a.push(lines[i]);
      const pre=el('pre');highlight(pre,a.join('\n'));div.append(pre);
    }else if(/^#{1,6} /.test(l))block('h3',l.replace(/^#+ /,''));
    else if(/^\s*[-*] /.test(l)){
      const ul=el('ul');do{block('li',lines[i].replace(/^\s*[-*] /,''),ul);i++;}while(i<lines.length&&/^\s*[-*] /.test(lines[i]));i--;div.append(ul);
    }else if(/^> /.test(l))block('blockquote',l.slice(2));
    else if(l.trim().startsWith('|')&&/^\s*\|[ :|-]+\|/.test(lines[i+1]||'')){
      const table=el('table');let header=true;
      while(i<lines.length&&lines[i].trim().startsWith('|')){
        const tr=el('tr');
        for(const c of lines[i].trim().replace(/^\||\|$/g,'').split('|'))block(header?'th':'td',c.trim(),tr);
        table.append(tr);i+=header?2:1;header=false;
      }i--;div.append(table);
    }else block('p',l);
  }
  return div;
}
function updateStatus(s) {
  stats=s;
  $('stats').textContent=number(s.threads)+' 条会话　·　'+number(s.messages)+' 条消息　·　'+s.projects.length+' 个项目';
  $('mcptext').textContent=s.registered?'MCP 已配置':'MCP 未配置';$('mcp').classList.toggle('on',s.registered);
  const issues=s.failed||s.missing||s.broken;
  $('syncInfo').textContent=(issues?'部分记录未读取　':'')+(s.synced?'上次更新 '+stamp(s.synced):'尚未同步');
  $('syncInfo').classList.toggle('warn',!!issues);
}
async function refresh(auto=false){
  if(busy)return;busy=true;$('refresh').disabled=true;
  if(!auto)$('syncInfo').textContent='正在更新索引…';
  try{
    const old=stats;const s=await request('sync');updateStatus(s);
    if(!auto||!old?.synced||s.messages!==old.messages||s.threads!==old.threads){
      await search(false,!!old?.synced);
    }
    if(!auto&&old?.synced)toast(s.failed||s.broken||s.missing?'部分记录未能读取，点击右下角查看':'索引已更新');
  }catch(e){
    $('syncInfo').textContent='更新失败，点击查看';$('syncInfo').classList.add('warn');stats.error=e.message;showError(e);
    if(!stats?.synced)$('list').replaceChildren(el('div','empty','未能读取 Codex 历史。请点右上角刷新重试。'));
  }finally{busy=false;$('refresh').disabled=false;}
}
function filters(){
  for(const b of document.querySelectorAll('[data-role]'))b.setAttribute('aria-pressed',String(b.dataset.role===filter.role));
  for(const b of document.querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',String(b.dataset.scope===filter.scope));
  const chosen=stats?.projects.find(p=>p.cwd===filter.cwd);
  $('projectText').textContent=chosen?.project||'全部项目';$('project').title=chosen?.cwd||'选择工作目录';
  $('project').classList.toggle('active',filter.cwd!==null);
  const dated=!!(filter.from||filter.to);
  $('dateText').textContent=dated?(filter.from===filter.to?filter.from:(filter.from||'最早')+' 至 '+(filter.to||'今天')):'不限日期';
  $('dates').title=$('dateText').textContent;$('dates').classList.toggle('active',dated);
  $('reset').disabled=JSON.stringify(filter)===JSON.stringify(blank());
  $('sort').firstElementChild.textContent=filter.sort==='first'?'最早优先':'最近优先';
  $('clear').hidden=!$('q').value;$('shortcut').hidden=!!$('q').value;
}
function matchesMode(){return !!(filter.q||filter.from||filter.to||filter.role!=='all');}
function resultButton(r){
  const b=click('','result',()=>choose(r));b.dataset.id=r.id;
  const title=el('div','resultTitle'),name=el('span');highlight(name,r.title||'未命名会话');
  title.append(name);if(r.starred)title.append(ico('star'));b.title=r.title+'\n'+r.cwd;
  const preview=el('p');highlight(preview,(matchesMode()&&!r.titleMatch?speakers[r.role]+' · ':'')+r.preview);
  const m=el('div','resultMeta');m.append(ico('folder'),el('span','',r.project));
  if(matchesMode())m.append(el('em','',r.titleMatch?'标题匹配':r.hits+' 条'));
  else if(r.archived)m.append(el('em','','已归档'));
  m.append(el('time','',short(matchesMode()?r.time:r.updated)));b.append(title,preview,m);
  return b;
}
function markSelection(){
  for(const b of document.querySelectorAll('.result')){
    const yes=b.dataset.id===selected?.id;b.classList.toggle('selected',yes);b.setAttribute('aria-current',String(yes));
  }
}
async function search(more=false,keep=false){
  clearTimeout(typing);
  filter.q=$('q').value.trim();filters();
  const ticket=++qid;
  const result=await request('search',{...filter,offset:more?rows.length:0,limit:40});
  if(ticket!==qid)return;
  const terms=filter.q.split(/\s+/).filter(Boolean).sort((a,b)=>b.length-a.length).map(x=>x.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&'));
  regex=terms.length?new RegExp(terms.join('|'),'giu'):null;
  if(!more){rows=[];$('list').replaceChildren();$('list').scrollTop=0;}
  $('more')?.remove();
  total=result.total;
  $('count').textContent=number(total)+' 条会话'+(matchesMode()?' · '+number(result.count)+' 条消息':'');
  for(const r of result.rows){rows.push(r);$('list').append(resultButton(r));}
  if(rows.length<total){
    const btn=click('加载更多','showmore',()=>{btn.disabled=true;search(true);});btn.id='more';$('list').append(btn);
  }
  if(!total){
    const empty=el('div','empty');
    empty.append(el('strong','',filter.scope==='stars'&&!stats.stars?'还没有收藏':'没有匹配的会话'),el('span','',filter.scope==='stars'&&!stats.stars?'点右侧的星标，下次可以直接找到。':'试试更短的关键词，或放宽日期、项目范围。'),click('返回全部会话','quiet',reset));
    $('list').append(empty);selected=null;rid++;$('readerHead').hidden=$('messages').hidden=true;$('messages').replaceChildren();$('placeholder').hidden=false;
  }else if(!more){
    const same=keep&&rows.find(r=>r.id===selected?.id);
    if(same&&page&&selected.n===same.n&&selected.title===same.title&&selected.hit===same.hit){selected=same;markSelection();return;}
    await choose(same||rows[0]);
  }else markSelection();
}
function choose(r){
  selected=r;markSelection();$('placeholder').hidden=true;$('readerHead').hidden=false;$('messages').hidden=false;
  $('title').textContent=r.title||'未命名会话';$('title').title=r.title;
  $('meta').textContent=r.project+'　·　'+r.turns+' 轮　·　'+date(r.created)+(date(r.created)!==date(r.updated)?' 至 '+date(r.updated):'')+(r.archived?'　·　已归档':'');
  $('meta').title=r.cwd+'\n'+r.id;
  starState();$('messages').replaceChildren();page=null;hits=[];
  return read(r.hit);
}
function starState(){
  $('star').classList.toggle('active',!!selected.starred);
  $('star').title=selected.starred?'取消收藏':'收藏会话';
  $('star').setAttribute('aria-pressed',String(!!selected.starred));
}
function message(m){
  const item=el('section','msg '+m.role+(m.seq===current&&hits.includes(current)?' current':''));
  item.id='msg-'+m.seq;
  const bar=el('div','sender'), icon=el('i');icon.append(ico(m.role));
  const copy=click('','icon',()=>copyText(m.body,'已复制原文'));copy.title='复制原文';copy.append(ico('copy'));
  const tm=el('time','',stamp(m.ts));tm.title='本机记录 '+m.part+' · 第 '+m.line+' 行';
  const remember=click('记到项目','remember',()=>{
    const selection=window.getSelection();
    const part=selection&&item.contains(selection.anchorNode)&&item.contains(selection.focusNode)?selection.toString().trim():'';
    window.memoryPane.capture({thread:selected.id,title:selected.title,cwd:selected.cwd,seq:m.seq,role:m.role,ts:m.ts,body:m.body,
      part:part&&m.body.includes(part)?part:''}).catch(showError);
  });
  remember.prepend(ico('remember'));
  remember.title='把选中的原话或本条消息整理成项目草稿';
  remember.onmousedown=e=>e.preventDefault();
  bar.append(icon,el('strong','',speakers[m.role]),tm,remember,copy);item.append(bar,format(m.body,m.role));return item;
}
async function read(seq,edge){
  if(!selected)return;
  const ticket=++rid,t=selected.id,old=page;
  const res=await request('read',{thread:t,seq,edge,limit:32,query:matchesMode()&&!edge?filter:null});
  if(ticket!==rid||selected?.id!==t)return;
  const view=$('messages');
  if(edge&&old){
    const up=edge==='before';
    const added=up?[...res.messages,...old.messages]:[...old.messages,...res.messages];
    res.messages=up?added.slice(0,150):added.slice(-150);
  }else{
    current=seq;hits=res.hits;
  }
  page=res;
  const topNode=edge&&[...view.querySelectorAll('.msg')].find(x=>x.getBoundingClientRect().bottom>view.getBoundingClientRect().top+10&&x.getBoundingClientRect().height);
  const anchor=topNode?.getBoundingClientRect().top;
  const content=el('div','msgs'), ms=res.messages;
  const earlier=ms[0]?.seq, later=ms.at(-1)?.seq;
  if(res.first<earlier)content.append(click('查看更早的消息','showmore',()=>read(earlier,'before')));
  let group=null;
  for(const m of ms){
    if(m.role==='progress'&&m.seq!==seq&&!hits.includes(m.seq)){
      if(!group){group=el('details');group.append(el('summary'));content.append(group);}
      group.firstChild.textContent='展开 '+group.children.length+' 条进度说明';group.append(message(m));
    }else{group=null;content.append(message(m));}
  }
  if(res.last>later)content.append(click('查看后续消息','showmore',()=>read(later,'after')));
  view.replaceChildren(content);
  const index=hits.indexOf(current);
  $('finder').hidden=!hits.length;
  $('hit').textContent=index<0?hits.length+' 条匹配':'第 '+(index+1)+' / '+hits.length+' 条';
  $('prev').disabled=hits.length===1&&index===0;$('next').disabled=$('prev').disabled;
  $('reading').textContent=selected.titleMatch?'标题匹配':hits.length?'':number(res.info.n)+' 条消息';
  if(topNode&&$(topNode.id))view.scrollTop+=$(topNode.id).getBoundingClientRect().top-anchor;
  else {
    const target=$('msg-'+seq)||content.querySelector('.msg');
    const align=()=>{
      if(ticket!==rid||!target?.isConnected)return;
      const bounds=view.getBoundingClientRect(),pos=target.getBoundingClientRect();
      const mark=target.querySelector('mark')?.getBoundingClientRect();
      const top=mark&&mark.top-pos.top>bounds.height-90?mark.top-85:pos.top-5;
      view.scrollTop+=top-bounds.top;
    };
    align();
    // WebView can finish laying out collapsed progress blocks after the first pass.
    requestAnimationFrame(()=>requestAnimationFrame(align));
  }
}
function move(step){if(!hits.length)return;const i=hits.indexOf(current);read(hits[i<0?(step>0?0:hits.length-1):(i+step+hits.length)%hits.length]);}
function projectList(){
  const q=$('findProject').value.trim().toLowerCase(),box=$('projectList');box.replaceChildren();
  for(const row of [{cwd:null,project:'全部项目',n:stats.threads},...stats.projects]){
    if(q&&!(row.project+' '+(row.cwd||'')).toLowerCase().includes(q))continue;
    const b=click('',filter.cwd===row.cwd?'selected':'',()=>{filter.cwd=row.cwd;$('projectPane').hidePopover();search();});
    const label=el('span','',row.project);
    if(row.cwd)label.append(el('small','',row.cwd));
    b.append(label,el('span','',row.n));box.append(b);
  }
  if(!box.children.length)box.append(el('p','empty','没有此项目'));
}
$('projectPane').ontoggle=e=>{if(e.newState==='open'){$('findProject').value='';projectList();$('findProject').focus();}};
$('findProject').oninput=projectList;
$('datePane').ontoggle=e=>{if(e.newState==='open'){$('from').value=filter.from;$('to').value=filter.to;}};
function dates(from,to){
  if(from&&to&&from>to){toast('开始日期不能晚于结束日期');return;}
  filter.from=from;filter.to=to;$('datePane').hidePopover();search();
}
$('applyDates').onclick=()=>dates($('from').value,$('to').value);
$('allDates').onclick=()=>dates('','');
for(const b of document.querySelectorAll('[data-days]'))b.onclick=()=>{const d=new Date();d.setDate(d.getDate()-Number(b.dataset.days)+1);dates(date(d),date(Date.now()));};
for(const b of document.querySelectorAll('[data-role]'))b.onclick=()=>{filter.role=b.dataset.role;search();};
for(const b of document.querySelectorAll('[data-scope]'))b.onclick=()=>{filter.scope=b.dataset.scope;search();};
function reset(){filter=blank();$('q').value='';search();focusSearch();}
$('reset').onclick=reset;
$('sort').onclick=()=>{filter.sort=filter.sort==='first'?'latest':'first';search();};
$('refresh').onclick=()=>refresh();
$('prev').onclick=()=>move(-1);$('next').onclick=()=>move(1);
$('first').onclick=()=>page&&read(page.first);$('last').onclick=()=>page&&read(page.last);
$('star').onclick=async()=>{
  const r=selected, value=!r.starred;
  const s=await request('star',{thread:r.id,value});updateStatus(s);
  if(r.id!==selected?.id)return;
  r.starred=+value;starState();
  if(filter.scope==='stars'&&!value)return search();
  const b=[...document.querySelectorAll('.result')].find(x=>x.dataset.id===r.id);
  if(b)b.replaceWith(resultButton(r));markSelection();toast(value?'已加入收藏':'已取消收藏');
};
async function copyText(value,label){await request('copy',{},value);toast(label);}
$('link').onclick=()=>copyText(selected.link,'已复制 Codex 会话链接');
$('open').onclick=async()=>{try{await request('open',{},selected.id);}catch{toast('无法唤起 Codex，请复制会话链接。');}};
$('export').onclick=async()=>{const r=await request('export',{thread:selected.id});if(await request('save',{},r.text))toast('已保存 Markdown 副本');};
function info(title,nodes){$('infoTitle').textContent=title;$('body').replaceChildren(...nodes);$('info').showModal();}
$('dismiss').onclick=()=>$('info').close();
$('mcp').onclick=()=>{
  const sample='用 ChatVault 搜索我以前关于「论文 引用」的对话，列出匹配的原话、日期和会话链接。';
  const handoff='继续这个项目，先告诉我上次完成了什么，接下来做什么。';
  info('在 Codex 中使用 ChatVault',[
    el('p','',stats.registered?'已检测到 ChatVault 连接配置。新对话可按项目恢复进度，在「项目记忆 → 自动交接」查看最近读取和保存时间。':'尚未检测到本机配置。请运行 ChatVault 目录里的 连接Codex.cmd，再新建会话。'),
    el('p','example',sample),click('复制示例','primary',()=>copyText(sample,'已复制示例')),
    el('p','example',handoff),click('复制续接示例','primary',()=>copyText(handoff,'已复制续接示例')),
    el('small','','历史检索只读。项目记忆可独立保存和恢复。调用工具时，查询返回的内容会进入当前模型对话。')
  ]);
};
$('syncInfo').onclick=()=>{
  info('本机索引',[
    el('p','',stats.synced?'最近更新于 '+stamp(stats.synced)+'。已检查 '+stats.sources+' 条本地记录和 '+stats.parts+' 个文件。':'尚未完成首次索引。'),
    el('p','',stats.threads+' 条独立会话，包含 '+stats.archived+' 条已归档会话，合计 '+number(stats.turns)+' 轮，'+number(stats.messages)+' 条消息。'),
    el('p','',stats.error||'读取失败 '+(stats.failed||0)+' 条，缺少源文件 '+(stats.missing||0)+' 条，解析异常 '+stats.broken+' 行。'),
    el('small','','只检索本机 Codex 的用户消息、答复和进度。分支中继承的轮次仅计一次。日期按本地消息时间筛选。自动子代理、工具日志和附件正文不在范围内。'),
    el('small','','搜索索引存放在当前 Windows 用户的 %LOCALAPPDATA%\\ChatVault 目录中。')
  ]);
};
function focusSearch(){$('q').focus();$('q').select();}
function isHistory(){return document.body.dataset.view==='history'}
function hasDialog(){return $('info').open||!!window.memoryPane?.hasDialog()}
function selectPane(view){
  const history=view==='history';
  if(!history){
    for(const node of [$('projectPane'),$('datePane')])if(node.matches(':popover-open'))node.hidePopover();
  }
  document.body.dataset.view=view;
  $('showHistory').setAttribute('aria-pressed',String(history));
  $('showMemory').setAttribute('aria-pressed',String(!history));
  $('memoryView').shadowRoot.getElementById('layout').hidden=history;
  if(history)focusSearch();
}
async function locateSource(row){
  clearTimeout(typing);qid++;
  selectPane('history');
  // Preserve the user's current filters. The original thread may sit outside the result list.
  await choose(row);
  const target=$('msg-'+row.hit);
  if(!target||page?.info.id!==row.id)throw Error('未能定位到已核对的原话，请刷新后重试。');
  target.classList.add('sourceHit');
  $('reading').textContent='记忆来源 · 第 '+row.hit+' 条';
}
$('showHistory').onclick=()=>selectPane('history');
$('showMemory').onclick=()=>window.memoryPane.enter().catch(showError);
$('showReminders').onclick=()=>window.memoryPane.notices().catch(showError);
$('trayPref').onchange=async e=>{
  const toggle=e.target;
  toggle.disabled=true;
  try{
    toggle.checked=await request('trayPreference',{},String(toggle.checked));
    toast(toggle.checked?'最小化后单击托盘图标可恢复窗口':'最小化后保留任务栏按钮');
  }catch(err){toggle.checked=!toggle.checked;showError(err)}
  finally{toggle.disabled=false}
};
request('trayPreference').then(on=>{$('trayPref').checked=on;$('trayPref').disabled=false}).catch(showError);
window.chatVault={request,selectPane,isHistory,locateSource,toast};
$('clear').onclick=()=>{$('q').value='';search();focusSearch();};
$('q').oninput=e=>{
  $('clear').hidden=!$('q').value;$('shortcut').hidden=!!$('q').value;
  clearTimeout(typing);if(!e.isComposing)typing=setTimeout(()=>search(),190);
};
$('q').onkeydown=e=>{if(e.isComposing)return;if(e.key==='Enter'){e.preventDefault();search();}if(e.key==='Escape')$('clear').click();};
document.onkeydown=e=>{
  if(e.isComposing||hasDialog())return;
  if(e.ctrlKey&&['k','f'].includes(e.key.toLowerCase())){e.preventDefault();selectPane('history');return}
  if(!isHistory())return;
  if(e.key==='F3'){e.preventDefault();move(e.shiftKey?-1:1);}
  if(e.altKey&&['ArrowDown','ArrowUp'].includes(e.key)){
    e.preventDefault();const i=rows.indexOf(selected)+(e.key==='ArrowDown'?1:-1);
    if(rows[i]){choose(rows[i]);document.querySelector('.result.selected').scrollIntoView({block:'nearest'});}
  }
};
(async()=>{
  updateStatus(await request('status'));
  if(stats.synced)await search();
  if(isHistory()&&!hasDialog())focusSearch();await refresh(true);
  setInterval(()=>{if(isHistory()&&!document.hidden&&!hasDialog())refresh(true);},120000);
})();
