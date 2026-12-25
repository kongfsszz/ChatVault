'use strict';
(function(){
const shell=window.chatVault,shellDocument=window.document;
const root=shellDocument.getElementById('memoryView').shadowRoot;
const $=id=>root.getElementById(id);
function rpc(op,args={},value){
 return shell.request(['open','folder','copy','save'].includes(op)?op:'memory.'+op,args,value);
}
const {labels,modes,types}=window.PM;
const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=t=>t?new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'暂无记录';
const paths={folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',add:'M4 12h16M12 4v16',close:'M5 5l14 14M5 19 19 5',back:'M20 12H4l6-6m-6 6 6 6',refresh:'M3 10a9 9 0 1 1 2 9M3 4v6h6',edit:'m4 16 12-12 4 4-12 12H4Zm9-9 4 4',file:'M6 3h8l5 5v13H5V3ZM14 3v6h5M9 13h6M9 17h4',flag:'M5 21V4m0 1c6-5 8 4 15-1v10c-7 5-9-4-15 1',pin:'M8 4h8m-7 0-1 8-3 3h14l-3-3-1-8m-3 11v6',copy:'M9 9h11v12H9ZM15 6V3H4v12h2',more:'M3 6h18M3 12h18M3 18h18M9 4v4m6 2v4m-6 2v4',tick:'m4 12 5 5L20 6',time:'M12 3a9 9 0 1 0 .01 0M12 7v6l4 2',save:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4'};
paths.open='M14 3h7v7 M21 3 10 14M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5';
paths.down='m6 9 6 6 6-6';
const icon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
function btn(k,title,cls='out',ico='',val=''){
 return `<button type="button" data-do="${k}" data-val="${esc(val)}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${ico?icon(ico):''}${cls==='icon'?'':esc(title)}</button>`;
}
function badge(text,cls=''){return `<span class="badge ${cls}">${esc(text)}</span>`}
const state={all:[],pid:'',task:'',tab:0,page:0,p:null,current:null,editor:null,brief:'',filter:''};
const scope=extra=>({project:state.pid,task:state.task,...extra});
let loading=0,working=false,timer;
function toast(text){
 if(shell.isHistory())return shell.toast(text);
 clearTimeout(timer);$('toast').textContent=text;timer=setTimeout(()=>$('toast').textContent='',3600);
}
function error(e){
 if($('modal').open&&$('err'))$('err').textContent=e.message;
 else toast(e.message);
}
function dialog(title,html,buttons='',small=false){
 const d=$('modal');d.className=small?'small':'';
 d.innerHTML=`<div class="dialoghead"><h2 id="dialogTitle">${esc(title)}</h2>${btn('close','关闭','icon','close')}</div><div id="err" role="alert"></div><div class="dialogbody">${html}</div>${buttons?'<div class="dialogfoot">'+buttons+'</div>':''}`;
 if(!d.open)d.showModal();d.scrollTop=0;
}
function projects(){
 $('pList').innerHTML=state.all.filter(x=>[x.name,...(x.aliases||[])].some(s=>s.toLowerCase().includes(state.filter.toLowerCase()))).map(p=>{
  const n=p.tasks.reduce((s,x)=>s+x.pending,0);
  return `<button class="project" data-do="project" data-val="${p.id}" title="${esc(p.name)}" aria-pressed="${p.id===state.pid}">${icon('folder')}<span>${esc(p.name)}</span>${n?badge(n,'warn'):''}</button>`;
 }).join('')||'<p class="empty">还没有匹配的项目</p>';
}
function sidebar(){
 const old=$('pList')?.scrollTop||0;
 $('sidebar').innerHTML=`<div class="between"><h3>我的项目　<span class="muted">${state.all.length}</span></h3>${btn('new','新建项目','icon','add')}</div>
 <input id="filter" placeholder="筛选项目或别名" aria-label="筛选项目" value="${esc(state.filter)}"><div id="pList"></div>
 ${btn('automation',state.automation.enabled?'自动交接已开启':'自动交接已暂停','soft','more')}
`;
 projects();$('pList').scrollTop=old;
 shellDocument.getElementById('memoryActions').innerHTML=btn('reload','刷新项目','icon','refresh')+(state.p?btn('settings','项目设置','out','more')+btn('record','记录进度','primary','add'):btn('new','新建项目','primary','add'));
}
const klabel=k=>labels[k]??k.replace(/^decision:/,'决定 · ');
function row(k,v){return `<section class="row"><h4>${esc(k)}</h4><p class="text">${esc(v)}</p></section>`}
function panel(content){return `<section class="panel">${content}</section>`}
function heading(h,action='',ico=''){return `<div class="between"><h2>${ico?icon(ico):''} ${esc(h)}</h2>${action}</div>`}
function pageNav(more){
 return `<div class="between block">${state.page?btn('prev','上一页'):'<span></span>'}<span class="muted">第 ${state.page+1} 页</span>${more?btn('next','下一页'):'<span></span>'}</div>`;
}
function pendingBox(data,all){
 const ds=data.drafts;
 if(!ds.length)return all?panel('<p class="empty">没有待审草稿。用「记录进度」整理一次工作。</p>'):'';
 const list=ds.map((d,i)=>{
  const stale=d.base!==state.current.version;
  return `<div class="row"><div class="between"><h3>${d.topic?badge('重要决定','warn')+' '+esc(d.topic):esc(types[d.type])} ${stale?badge('需对照','warn'):''}</h3>${btn('review','查看差异',all?'out':'link','',d.draft)}</div>
  <span class="sub">${time(d.stamp)}　·　基于 v${d.base}</span></div>`;
 }).join('');
 return panel(heading('待确认',all?'':btn('tab','全部草稿','link','',1))+list+(all&&(data.more||state.page)?pageNav(data.more):''));
}
function home(cur,pending){
 const d=cur.doc;
 const first=!cur.version&&pending.drafts.length;
 const next=`<section class="hero"><div class="between"><span class="cap">${icon('flag')}下一步</span>${btn('edit','编辑记忆','link','edit')}</div>
 <h2>${esc(d.next||(first?'核对首次交接内容':'还没有设置下一步'))}</h2>${d.goal?'<p class="text">'+esc(d.goal)+'</p>':''}</section>`;
 let rows=['progress','blocker','verified','files','attempts'].filter(k=>d[k]).map(k=>row(labels[k],d[k])).join('');
 if(first)rows=`<div class="row"><h3>有草稿等待确认</h3><p class="muted">可以修改、放弃或确认保存。确认后，新会话才能读到本次进度。</p><div class="block">${btn('review','查看首份草稿','primary','file',pending.drafts[0].draft)}</div></div>`;
 if(!rows)rows=`<div class="row"><h3>从一次工作交接开始</h3><p class="muted">粘贴今天的工作笔记，或请 Codex 整理本次进展。确认草稿后，下一次打开即可看到记录。</p><div class="block">${btn('record','整理工作笔记','soft','file')}</div></div>`;
 const decisions=d.decisions.map(x=>`<div class="row"><div class="between"><h4 class="break">${esc(x.key)}</h4>${btn('explain','追溯决定','link','',x.key)}</div>
 <p class="text"><strong>${esc(x.choice)}</strong></p><p class="muted text">${esc(x.reason)}</p></div>`).join('');
 const last=cur.stamp?`<div class="between"><span class="sub">${icon('time')}${time(cur.stamp)}　·　v${cur.version}　·　${esc(types[cur.source.type])}</span>${btn('detail','查看出处','link','',cur.version)}</div>`:'';
 return `<div class="grid">
 <div class="stack"><div class="panel nopad">${next}${rows}</div>${last}</div>
 <div class="stack">${pendingBox(pending,false)}
 ${panel(heading('当前决定',btn('addDecision','记录决定','link','add'),'pin')+(decisions||'<p class="muted block">记录选定的方案与原因。建议保存在待议区，确认采纳后再列为决定。</p>'))}
 ${d.suggestions?panel(heading('建议与待议',badge('不进摘要','warn'))+'<p class="text block">'+esc(d.suggestions)+'</p>'):''}
 ${panel(heading('新会话交接',btn('tab','查看摘要','link','',3))+'<p class="muted block">只带入当前任务的已确认内容和自动保存的普通进度。完整历史可按需查看。</p>')}
 </div></div>`;
}
function versions(data){
 const rows=data.versions.map(v=>`<div class="history">
 <div><span class="op">v${v.version}</span> ${v.version===state.current.version?badge('当前','good'):''}</div>
 <div class="break"><h3>${esc(v.keys.map(klabel).join('、'))}</h3>
 <div class="sub">${time(v.stamp)}　·　${esc(types[v.type])}　·　${v.approval==='automatic'?'自动记录':'已确认'}</div></div>
 <div class="flex">${btn('detail','查看变更','out','',v.version)}${v.version===state.current.version?btn('restore','撤回本次','link','',v.version-1):btn('restore','恢复此版','link','',v.version)}</div></div>`).join('');
 return panel(heading('变更记录',badge('恢复会生成新版本'))+'<div class="block">'+(rows||'<p class="empty">确认第一条进度后将出现在这里。</p>')+'</div>'+((data.more||state.page)?pageNav(data.more):''));
}
function preview(r){
 const b=r.brief;
 state.brief=['# '+r.project.name+' · '+r.task,'版本 v'+r.version+'　'+time(r.stamp),
  ...Object.entries(b).filter(([k])=>k!=='decisions').map(([k,v])=>labels[k]+'　'+v),
  ...(b.decisions||[]).map(x=>'决定 · '+x.key+'　'+x.choice)].join('\n');
 return `<div class="grid"><div class="panel">${heading('新会话摘要',badge('v'+r.version))}<pre class="box block">${esc(state.brief)}</pre>
 <div class="flex block">${btn('copy','复制摘要','primary','copy')}${btn('save','另存为 Markdown','out','save')}</div></div>
 <div class="stack">${panel(heading('按需读取')+row('已载入',state.brief.length+' 字符，最多列出 3 项有效决定。')+row('不带入','待确认草稿、待议内容、其他项目及完整原文。')+(r.more.length?row('另有内容',r.more.map(k=>labels[k]||'其他决定与理由').join('、')):'')+row('使用提醒','这是历史记录。变更文件或运行实验前，仍需核对现状。'))}
 ${panel(heading('在 Codex 中继续')+'<p class="text block">继续「'+esc(r.project.name)+'」的「'+esc(r.task)+'」，接着上次的进度做。</p>')}</div></div>`;
}
async function load(reset=true){
 const req=++loading,[all]=await Promise.all([rpc('catalog'),autoStatus()]);if(req!==loading)return;
 const p=all.find(x=>x.id===state.pid)||all[0];
 state.all=all;state.p=p;
 await notices.refresh();if(req!==loading)return;
 if(!p){
  sidebar();$('workspace').innerHTML=`<div class="page"><div class="panel intro"><span class="cap">${icon('folder')}本机项目</span><h1>从一个项目开始</h1><p>给项目起个名字，记录工作进度、关键决定和下一步。所有数据保存在当前 Windows 用户目录。</p>${btn('new','新建第一个项目','primary','add')}</div></div>`;return;
 }
 const task=p.tasks.find(x=>x.task===state.task)||p.tasks[0];state.pid=p.id;state.task=task.task;
 const tab=state.tab;
 const args=scope({offset:state.page*10,limit:tab===0?2:10});
 const [cur,data]=await Promise.all([rpc('desktop',scope()),rpc(['pending','pending','history','resume'][tab],args)]);
 if(req!==loading)return;
 state.current=cur;sidebar();
 const tabLabels=['项目简报','待确认','变更记录','交接预览'];
 const body=[()=>home(cur,data),()=>pendingBox(data,true),()=>versions(data),()=>preview(data)][tab]();
 $('workspace').innerHTML=`<div class="page">
 <div class="titlebar"><div><h1>${esc(p.name)}</h1><div class="path">${icon('folder')}<span title="${esc(p.root)}">${esc(p.root||'未绑定目录')}</span>${badge(modes[p.mode])}</div></div>
 <div class="toolbar"><label for="tasks" class="muted">任务</label><select id="tasks">${p.tasks.map(t=>`<option value="${esc(t.task)}" ${t.task===task.task?'selected':''}>${esc(t.task)}${t.pending?' ('+t.pending+')':''}</option>`).join('')}</select>${btn('addTask','新任务','out','add')}
 <div class="codexActions">${btn('openTask','在 Codex 中打开','primary','open')}${btn('pickThread','选择其他会话','icon','down')}</div></div></div>
 <nav class="tabs">${tabLabels.map((k,i)=>`<button data-do="tab" data-val="${i}" aria-pressed="${i===tab}">${k}${i===1&&task.pending?badge(task.pending,'warn'):''}</button>`).join('')}<span class="sub">${cur.version?'最近保存 '+time(cur.stamp):'等待首次保存'}</span></nav>${body}</div>`;
 if(reset)$('workspace').scrollTop=0;
}

function field(id,title,value='',holder='',rows=0,max=2000){
 const text=rows?`<textarea id="${id}" rows="${rows}" maxlength="${max}" placeholder="${esc(holder)}">${esc(value)}</textarea>`:
 `<input id="${id}" maxlength="${max}" value="${esc(value)}" placeholder="${esc(holder)}">`;
 return `<label>${esc(title)}${text}</label>`;
}
const val=id=>$(id)?.value.trim()||'';
const cancel=()=>btn('close','取消');
function automationForm(){
 const a=state.automation;
 const option=(key,title,hint)=>`<div><label class="flex"><input type="checkbox" id="au-${key}" ${a[key]?'checked':''}>${title}</label><p class="muted">${hint}</p></div>`;
 const trace=(label,v,empty)=>`<div>${label}　${v?esc(v.name)+' · '+esc(v.task)+' · v'+v.version+'　'+time(v.stamp):empty}</div>`;
 dialog('自动交接',`<div class="form">
 ${option('enabled','自动识别项目并交接','新对话开始项目工作时，Codex 按目录、项目名或别名读取一份摘要。普通进度按项目设置保存，重要决定逐条确认。')}
 ${option('discover','为新的独立项目建档','仅在 Codex 确认具体项目目录时按文件夹名建档。多个候选时先核对，不合并内容。')}
 ${option('observe','补记遗漏的进度','仅处理开启后新完成的本机 Codex 对话。对已绑定的自动项目，用当轮请求识别项目，从最终答复提取明确进展。不导入整段对话、工具输出或附件。')}
 <div class="box">关闭总开关会暂停自动读取、建档和写入。已有内容保留。单个项目可在「项目设置」改成半自动或手动。${a.enabled&&a.observe&&a.problem?'<p class="sub">'+esc(a.problem)+'</p>':''}</div>
 <div class="clipMeta">${trace('最近返回摘要',a.loaded,'近两天无读取记录')}${trace('最近自动保存',a.saved,'暂无自动保存记录')}</div>
 ${a.decisions.length?'<h3>待确认的重要决定</h3>'+a.decisions.map((d,i)=>`<div class="between"><span class="text">${esc(d.name)} · ${esc(d.task)}<br><strong>${esc(d.topic)}</strong></span>${btn('autoReview','核对','out','',i)}</div>`).join(''):''}
 </div>`,cancel()+btn('saveAuto','保存设置','primary'),true);
 const toggle=()=>{for(const k of ['discover','observe'])$('au-'+k).disabled=!$('au-enabled').checked};
 $('au-enabled').onchange=toggle;toggle();
}
async function autoStatus(){
 state.automation=await rpc('automation');
 const n=state.automation.decisions.length;
 const el=shellDocument.getElementById('showMemory');
 el.textContent=n?'项目记忆 · '+n+(n===20?'+':''):'项目记忆';
 el.title=n?'有重要决定待确认':'查看项目进度与交接设置';
}
function projectForm(edit){
 if(!edit)shell.selectPane('memory');
 const p=edit?state.p:{};
 dialog(edit?'项目设置 · '+p.name:'新建项目',`<div class="form">
 ${edit?'':field('pname','项目名称','','例如，阅读提示效果评估',0,72)+field('tname','首个任务','主任务','例如，图 3 对比',0,72)}
 <div><label for="root">项目目录（可选）</label><div class="flex"><input id="root" placeholder="选择关联的本机目录" value="${esc(p.root)}">${btn('folder','浏览')}</div></div>
 ${edit?`${field('aliases','项目别名（用顿号隔开）',(p.aliases||[]).join('、'),'例如，ACL、阅读论文')}<label>整理方式<select id="mode">${Object.entries(modes).map(([k,v])=>`<option value="${k}" ${p.mode===k?'selected':''}>${v}</option>`).join('')}</select></label>
 <div class="box"><strong>自动交接</strong>　自动保存普通进度、核验结果和下一步，重要决定单独确认。<br><strong>半自动</strong>　进度也先生成草稿。<br><strong>手动</strong>　只在你主动操作时读写。<p class="sub">自动交接的总开关、建档和补记选项在左侧栏底部。</p></div>`:'<div class="box">新项目默认自动交接，重要决定需单独确认。绑定具体项目目录有助于识别，无需扫描项目文件。</div>'}
 </div>`,(edit?btn('backup','备份全部项目','link push','save'):'')+cancel()+btn(edit?'saveSettings':'create',edit?'保存设置':'创建项目','primary'),true);
}
function sourceForm(s={}){
 return `<details ${s.thread?'open':''}><summary>来源与原话（选填）</summary><div class="form">
 <div class="half"><label>来源类型<select id="stype">${Object.entries(types).filter(([k])=>k!=='restore').map(([k,v])=>`<option value="${k}" ${s.type===k?'selected':''}>${v}</option>`).join('')}</select></label>${field('snote','来源说明',s.note,'文件、测试或讨论范围',0,400)}</div>
 <div class="notice">也可从「会话搜索」点击「记到项目」自动填入来源。仅保存必要的短摘录，之后可按需核对。</div>
 <div class="half">${field('thread','会话 ID',s.thread,'完整 ID',0,36)}${field('seq','消息序号',s.seq,'例如 15',0,9)}
 ${field('stime','消息时间',s.time,'YYYY-MM-DD HH:mm:ss',0,48)}
 <label>发言人<select id="srole">${Object.entries({user:'我',assistant:'Codex 答复',progress:'进度说明'}).map(([k,v])=>`<option value="${k}" ${s.role===k?'selected':''}>${v}</option>`).join('')}</select></label></div>
 ${field('excerpt','原话摘录',s.excerpt,'1 至 360 字符',2,360)}</div></details>`;
}
function sourceInput(){
 const s={type:val('stype'),note:val('snote')};
 if(val('thread')||val('seq')||val('excerpt')||val('stime'))Object.assign(s,{thread:val('thread'),seq:Number(val('seq')),time:val('stime'),role:val('srole'),excerpt:val('excerpt')});
 return s;
}
function record(){
 if(state.p.mode==='manual')return editor();
 const auto=state.p.mode==='auto'&&state.automation.enabled;
 dialog('整理工作笔记',`<div class="form"><p class="notice">${esc(state.p.name)} / ${esc(state.task)}　·　基于 v${state.current.version}</p>
 ${field('notes','粘贴或输入本次工作，每行一项','','进度：两组结果已经导出\n下一步：核对图 3 纵轴的单位\n决定：主图规模 = 32 张图，因为要和其他图保持一致\n建议：增加 64 张图对照组',7,12000)}
 <div class="box">可使用「目标、进度、验证、问题、下一步、文件、尝试、决定、建议」等标签。新进度替换上一版，建议和未分类内容放入待议区。<p class="sub">${auto?'当前为自动模式。只有普通进度和下一步可直接保存，其他改动先生成草稿。':'先生成草稿，可以逐项修改或放弃。'} 请勿粘贴密码或密钥。</p></div>
 ${sourceForm({type:'mixed',note:'桌面工作笔记'})}</div>`,btn('edit','改为逐项填写','link push')+cancel()+btn('parse',auto?'整理并记录':'生成草稿','primary'));
}
function decisionForm(x={},fixed=false){
 return `<section class="detail decision"><div class="between"><label>决定主题</label>${btn('removeDecision',fixed?'停用':'移除','danger')}</div>
 <input class="dkey" maxlength="72" aria-label="决定主题" placeholder="例如，主图规模" value="${esc(x.key)}" ${fixed?'readonly':''}>
 <div class="half block"><label>采用方案<textarea class="dchoice" maxlength="420" rows="2" placeholder="明确的选择">${esc(x.choice)}</textarea></label>
 <label>原因与条件<textarea class="dreason" maxlength="600" rows="2" placeholder="为什么采用，适用范围">${esc(x.reason)}</textarea></label></div></section>`;
}
function editor(review=null,add=false){
 const cur=state.current,doc=structuredClone(cur.doc);
 const stale=review&&review.base!==cur.version;
 if(review)for(const x of review.changes){
  if(x.key!=='decision')doc[x.key]=x.after;
  else{
   doc.decisions=doc.decisions.filter(d=>d.key!==x.label);
   if(x.after)doc.decisions.push(x.after);
  }
 }
 state.editor={base:cur.version,replace:!stale&&review?review.draft:undefined,old:cur.doc};
 dialog('编辑记忆 · '+state.task,`<div class="form">
 <p class="notice">${esc(state.p.name)}　·　基于 v${cur.version}　·　空白字段会清除原内容。保存前会显示差异。</p>
 ${stale?'<div class="box warn">旧草稿的改动已填入下方，请核对。将基于最新版本另建草稿，旧草稿仍保留。</div>':''}
 ${field('goal','任务目标',doc.goal,'当前要解决的问题')}
 <div class="half">${field('progress','最新进度',doc.progress,'本次完成了什么',3)}${field('next','下一步',doc.next,'下一件可执行的事',3)}</div>
 <div class="half">${field('verified','验证记录',doc.verified,'测试、条件和结果',2)}${field('blocker','当前问题',doc.blocker,'卡点与待核查事项',2)}</div>
 ${field('files','关联文件',doc.files,'记录相对路径、用途或版本，不自动读取文件',2)}
 <div class="half">${field('attempts','尝试与结论',doc.attempts,'失败原因与适用范围',2)}${field('suggestions','建议与待议',doc.suggestions,'不会自动写入摘要',2)}</div>
 <div class="between"><h3>有效决定</h3>${btn('append','增加决定','soft','add')}</div>
 <div id="decisionRows">${doc.decisions.map(d=>decisionForm(d,cur.doc.decisions.some(x=>x.key===d.key))).join('')}${add?decisionForm():''}</div>
 ${sourceForm(review?.source?.type==='restore'?{}:review?.source)}
 </div>`,cancel()+btn('stage','预览改动','primary'));
 if(add)$('decisionRows').lastElementChild.querySelector('input').focus();
}
function fromEditor(){
 const e=state.editor,patch={};
 for(const k of Object.keys(labels))if(val(k)!==(e.old[k]||''))patch[k]=val(k);
 const decisions=[...root.querySelectorAll('#decisionRows .decision')].map(r=>({key:r.querySelector('.dkey').value.trim(),choice:r.querySelector('.dchoice').value.trim(),reason:r.querySelector('.dreason').value.trim()}));
 for(const d of e.old.decisions)if(!decisions.some(n=>n.key===d.key))decisions.push({key:d.key,remove:true});
 patch.decisions=decisions;
 return scope({patch,source:sourceInput(),base:e.base,replace:e.replace});
}
function rendered(x){
 if(!x)return '<span class="muted">无</span>';
 return typeof x==='string'?esc(x):`<strong>${esc(x.choice)}</strong><br>${esc(x.reason)}`;
}
function differences(xs,latest=null){
 return xs.map(x=>{
  const v=latest&&(x.key==='decision'?latest.decisions.find(d=>d.key===x.label):latest[x.key]);
  return `<div class="detail"><h3>${x.key==='decision'?badge('决定','warn')+' ':''}${esc(x.label)}</h3>
  <div class="diff"><div><div class="muted">原内容</div><p>${rendered(x.before)}</p></div><div><div class="muted">变化后</div><p>${rendered(x.after)}</p></div></div>
  ${latest?'<div class="box warn block">当前版本　'+rendered(v)+'</div>':''}</div>`;
 }).join('');
}
function attribution(s,v){
 if(!s)return '';
 const date=s.time&&Number.isFinite(Date.parse(s.time))?time(s.time):s.time;
 return `<div class="box text">${esc(types[s.type])}${s.approval?'　·　'+(s.approval==='automatic'?'自动记录':'已确认'):''}${s.note?'　·　'+esc(s.note):''}${s.thread?`<blockquote class="block">${esc(s.excerpt)}</blockquote><div class="sub">${esc(date)} · ${esc(({user:'我',assistant:'Codex 答复',progress:'进度说明'})[s.role])} · 消息 #${s.seq}</div>${v?btn('check','在会话中定位原话','link','',v):''}`:''}</div>`;
}
async function review(r){
 if(r.status!=='pending'){await load(false);throw Error('该草稿已处理，请刷新查看。')}
 if(r.current!==state.current.version)await load(false);
 state.review=r;
 const stale=r.base!==state.current.version;
 const ack=r.requiresDecision&&!stale?'<label class="flex box warn"><input type="checkbox" id="ack">已核对决定的内容、理由及适用范围，同意本次决定变化。</label>':'';
 dialog('确认记忆变更',`<div class="form">
 <div class="between"><h3>${esc(state.p.name)} / ${esc(state.task)}</h3>${badge('基于 v'+r.base)}</div>
 ${stale?'<div class="box warn">已有更新的进度，不能直接保存。请先对照当前版本，再编辑为新草稿。</div>':''}
 ${attribution(r.source)}<div>${differences(r.changes,stale?state.current.doc:null)}</div>${ack}</div>`,
 btn('discardAsk','放弃草稿','danger push')+btn('revise',stale?'对照后重编':'编辑草稿')+btn('later','稍后处理')+(stale?'':btn('commit','确认保存','primary','tick')));
}
async function details(n){
 const v=await rpc('desktop',scope({version:n}));
 dialog('版本 v'+n+' · '+state.task,`<div class="form"><div class="sub">${time(v.stamp)}</div>${attribution(v.source,n)}
 <div>${differences(v.changes)}</div></div>`,cancel()+btn('restore',n===state.current.version?'预览撤回':'预览恢复此版','primary','',n===state.current.version?n-1:n));
}
async function explain(key,page=0){
 state.key=key;
 const r=await rpc('explain',scope({key,offset:page*5,limit:5}));
 const rows=r.events.map(e=>`<div class="detail"><div class="between"><h3>v${e.version}　${esc(e.value?.choice||'已停用')}</h3><span class="muted">${time(e.stamp)}</span></div>
 <p class="text block">${esc(e.value?.reason)}</p>${e.previous?'<p class="muted block">此前为「'+esc(e.previous.choice)+'」</p>':''}
 <div class="block">${attribution(e.source,e.version)}</div></div>`).join('');
 dialog('决定沿革 · '+key,rows,(page?btn('exPage','较新记录','out','',page-1):'')+(r.more?btn('exPage','更早记录','out','',page+1):'')+btn('close','完成','primary'));
}

// Only a successful, explicit choice changes this task's local shortcut.
let picker;
function showThreads(){
 const query=$('threadQuery').value.trim().toLowerCase();
 const matches=picker.choices.filter(r=>query?[r.title,r.cwd,r.id].some(x=>x?.toLowerCase().includes(query)):r.label||r.id===picker.saved);
 const rows=matches.map(r=>`<button type="button" class="threadChoice" data-do="chooseThread" data-val="${esc(r.id)}">
  <span class="threadInfo"><strong>${esc(r.title||'未命名会话')}</strong>
  <span class="sub">${r.id===picker.saved?badge('已记住'):r.label?badge(r.label):''}${r.archived?badge('已归档','warn'):''}${time(r.updated)}　${esc(r.cwd)}</span></span>${icon('open')}</button>`);
 $('threadRows').innerHTML=rows.join('')||`<p class="empty">${query?'没有匹配的会话。':picker.choices.length?'暂无关联会话，请搜索标题或目录。':'本机索引为空，请先在「会话搜索」刷新。'}</p>`;
}
async function openTask(choose){
 const {pid,task}=state,key='codexThread:'+JSON.stringify([pid,task]);
 const {preferred,choices}=await rpc('threads',scope());
 if(pid!==state.pid||task!==state.task||shell.isHistory())return;
 const saved=localStorage.getItem(key);
 const target=choices.find(r=>r.id===(saved||preferred));
 if(!choose&&target)return launchThread(target.id);
 picker={choices,key,saved};
 const missing=(saved||preferred)&&!target;
 dialog('选择要在 Codex 中打开的会话',`<div class="form">
  <h3>${esc(state.p.name)} / ${esc(task)}</h3>
  ${missing?'<p class="notice">原会话已不在本机索引中，请重新选择。</p>':''}
  <input id="threadQuery" type="search" aria-label="搜索全部会话" placeholder="按标题、目录或会话 ID 搜索全部会话">
  <div id="threadRows"></div></div>`,
  '<label class="flex push"><input id="rememberThread" type="checkbox" checked>记住此任务的选择</label>'+cancel());
 showThreads();
 $('threadQuery').focus();
}
async function launchThread(id,fromPicker=false){
 try{await rpc('open',{},id)}
 catch{
  return dialog('未能打开 Codex','<p>请确认已安装 Codex 桌面应用，也可以复制会话链接。</p>',
   cancel()+btn('copyThread','复制会话链接','primary','copy',id),true);
 }
 if(fromPicker){
  if($('rememberThread').checked)localStorage.setItem(picker.key,id);
  $('modal').close();
 }
}

async function done(text='',tab=0){
 $('modal').close();state.tab=tab;state.page=0;if(shell.isHistory())await notices.refresh();else await load();if(text)toast(text);
}
async function act(k,v,el){
 if(k==='notices'||k.startsWith('rm-'))return notices.action(k,v);
 switch(k){
 case 'new':return projectForm(false);
 case 'settings':return projectForm(true);
  case 'automation':await autoStatus();return automationForm();
  case 'saveAuto':{
   const options=Object.fromEntries(['enabled','discover','observe'].map(x=>[x,$('au-'+x).checked]));
   await rpc('configureAutomation',options);return done(options.enabled?'自动交接设置已保存':'自动交接已暂停',state.tab);
  }
  case 'autoReview':{
   const d=state.automation.decisions[Number(v)];state.pid=d.project;state.task=d.task;state.filter='';
   await done('',1);return review(await rpc('review',scope({draft:d.draft})));
  }
 case 'backup':{
  const r=await rpc('backup');
  dialog('已备份本机记忆库','<div class="form"><p>备份包含所有项目、草稿和 '+r.versions+' 个历史版本，已通过 SQLite 完整性检查。</p><div class="box text">'+esc(r.file)+'</div><p class="muted">不包含外部关联文件。备份文件包含明文记录，请妥善保管。</p></div>',btn('close','完成','primary'),true);
  return;
 }
 case 'folder':{const x=await rpc('folder');if(x)$('root').value=x;return}
 case 'create':{
  const p=await rpc('create',{name:val('pname'),task:val('tname'),root:val('root')});
  state.pid=p.id;state.task=p.task;state.filter='';return done('项目已创建');
 }
 case 'saveSettings':await rpc('configure',scope({mode:val('mode'),root:val('root'),aliases:val('aliases').split(/[、,，;；\n]/).map(x=>x.trim()).filter(Boolean)}));return done('项目设置已保存',state.tab);
 case 'addTask':return dialog('新建任务',field('newTask','任务名称','','例如，附录的参数表',0,72),cancel()+btn('createTask','创建任务','primary'),true);
 case 'createTask':{
  const t=await rpc('addTask',scope({task:val('newTask')}));state.task=t.task;return done('已切换到新任务');
 }
 case 'project':state.pid=v;state.task='';state.page=0;state.tab=0;return load();
 case 'tab':state.tab=Number(v);state.page=0;return load();
 case 'reload':await load(false);return toast('已读取最新进度');
 case 'prev':state.page=Math.max(0,state.page-1);return load();
 case 'next':state.page++;return load();
 case 'record':return record();
 case 'edit':return editor();
 case 'addDecision':return editor(null,true);
 case 'append':$('decisionRows').insertAdjacentHTML('beforeend',decisionForm());$('decisionRows').lastElementChild.querySelector('input').focus();return;
 case 'removeDecision':el.closest('.decision').remove();return;
 case 'parse':{
  const r=await rpc(state.p.mode==='auto'?'progress':'prepare',scope({notes:val('notes'),source:sourceInput(),base:state.current.version}));
  if(r.automatic)return done('已自动记录到 v'+r.version+'，可在变更记录中撤回');
  return review(r);
 }
 case 'stage':return review(await rpc('prepare',fromEditor()));
 case 'review':return review(await rpc('review',scope({draft:v})));
 case 'revise':return editor(state.review);
 case 'later':return done('草稿已保留，尚未生效',1);
 case 'commit':{
  if(state.review.requiresDecision&&!$('ack')?.checked)throw Error('请先勾选同意本次决定变化。');
  const result=await rpc('commit',scope({draft:state.review.draft,confirmed:true,confirmDecisions:!!$('ack')?.checked}));
  return done('已保存为 v'+result.version);
 }
 case 'discardAsk':return dialog('放弃待审草稿？','已确认的版本不会改变。这份草稿将不再可用。',btn('review','返回','out','',state.review.draft)+btn('discard','确认放弃','danger'),true);
 case 'discard':await rpc('discard',scope({draft:state.review.draft}));return done('已放弃草稿',1);
 case 'detail':return details(Number(v));
 case 'restore':return review(await rpc('restore',scope({base:state.current.version,target:Number(v)})));
 case 'explain':return explain(v);
 case 'exPage':return explain(state.key,Number(v));
 case 'check':{
  const row=await shell.request('locate',scope({version:Number(v)}));
  $('modal').close();await shell.locateSource(row);return;
 }
 case 'useExcerpt':return selectExcerpt();
 case 'clipSave':return saveClip();
 case 'openTask':return openTask(false);
 case 'pickThread':return openTask(true);
 case 'chooseThread':return launchThread(v,true);
 case 'copyThread':await rpc('copy',{},'codex://threads/'+v);$('modal').close();return toast('已复制会话链接');
 case 'open':return rpc('open',{},v);
 case 'copy':await rpc('copy',{},state.brief);return toast('已复制交接摘要');
 case 'save':if(await rpc('save',{},state.brief))toast('已导出摘要');return;
 case 'close':$('modal').close();return shell.isHistory()?notices.refresh():load(false);
 }
}
async function runAction(e){
 const el=e.target.closest('[data-do]');if(!el||working)return;
 working=true;if($('err'))$('err').textContent='';
 try{await act(el.dataset.do,el.dataset.val,el)}catch(e){error(e)}finally{working=false}
}
root.addEventListener('click',runAction);
root.addEventListener('input',e=>{if(e.target.id==='threadQuery')showThreads()});
root.addEventListener('input',e=>{if(e.target.id==='filter'){state.filter=e.target.value;projects()}});
root.addEventListener('change',e=>{if(e.target.id==='tasks'){state.task=e.target.value;state.tab=0;state.page=0;load().catch(error)}});
$('modal').addEventListener('cancel',e=>{if(working)e.preventDefault();else if(!shell.isHistory())load(false).catch(error)});

// Start from one message. Use a bounded exact quote as evidence, and review the proposed record separately.
let clip;
async function capture(m){
 if(working||$('modal').open)return;
 const projects=await rpc('catalog');
 const matched=projects.filter(p=>p.root&&p.root.toLowerCase()===m.cwd?.toLowerCase());
 const selected=matched.length===1?matched[0].id:projects.length?'':'new';
 const who={user:'我的原话',assistant:'Codex 答复',progress:'进度说明'}[m.role];
 const excerpt=(m.part||m.body).trim().slice(0,360).replace(/[\uD800-\uDBFF]$/,'');
 clip={...m,projects,excerpt};
 dialog('记到项目',`<div class="form">
 <div class="clipMeta">${esc(who)}　·　${time(m.ts)}　·　${esc(m.title)}　·　#${m.seq}</div>
 <div class="half"><label>目标项目<select id="clipProject">
 ${projects.length?'<option value="">请选择项目</option>':''}
 ${projects.map(p=>`<option value="${p.id}" ${p.id===selected?'selected':''}>${esc(p.name)}</option>`).join('')}
 <option value="new" ${selected==='new'?'selected':''}>＋ 新建项目</option></select></label>
 <label id="clipTaskLabel">任务<select id="clipTask"></select></label>
 <div id="clipNewTask">${field('clipTaskName','首个任务','主任务','',0,72)}</div></div>
 <div class="half" id="clipNew">${field('clipName','新项目名称','','填写项目名',0,72)}${field('clipRoot','关联目录（可选）',m.cwd,'',0,512)}</div>
 <div><div class="between"><h3>原文摘录</h3><span class="muted" id="clipLength"></span></div>
 <div class="box" id="clipExcerpt"></div>
 <details class="block" id="clipPick"><summary>从原消息重新选取</summary>
 <textarea id="clipBody" aria-label="原消息" rows="5" readonly></textarea><div class="between"><span class="muted">选取一段连续原文，最多 360 字符。</span>${btn('useExcerpt','使用选段','soft')}</div></details></div>
 <label>记入哪一栏<select id="clipKind">${['suggestions','progress','next','blocker','files','attempts','verified','goal','decision'].map(k=>`<option value="${k}">${labels[k]||'提议一项决定'}</option>`).join('')}</select></label>
 <div id="clipDecision" class="half" hidden>${field('clipKey','决定主题','','例如，主图的实验规模',0,72)}${field('clipReason','原因与条件','','写明理由和适用范围',0,600)}</div>
 ${field('clipText','草稿内容（可改写）',excerpt,'请概括要记下的事项',3)}
 <p class="notice">原消息保持不变。仅保存这里显示的摘录、发言人、位置与草稿。普通字段会追加到原内容，决定需要另行确认。</p></div>`,
 cancel()+btn('clipSave','预览草稿','primary','file'));
 $('clipBody').value=m.body;
 $('clipProject').onchange=clipTarget;
 $('clipKind').onchange=()=>{$('clipDecision').hidden=val('clipKind')!=='decision'};
 clipTarget();paintExcerpt();
}
function paintExcerpt(){
 $('clipExcerpt').textContent=clip.excerpt;
 $('clipLength').textContent=(clip.excerpt.length<clip.body.length&&!clip.part?'已截取开头 · ':'')+clip.excerpt.length+' / 360';
}
function clipTarget(){
 const id=val('clipProject'),create=id==='new';
 const p=clip.projects.find(x=>x.id===id);
 $('clipNew').hidden=$('clipNewTask').hidden=!create;
 $('clipTaskLabel').hidden=create;
 $('clipTask').innerHTML=(p?.tasks.length>1?'<option value="">请选择任务</option>':'')+(p?.tasks||[]).map(t=>`<option>${esc(t.task)}</option>`).join('');
 $('clipTask').disabled=!p;
 const save=root.querySelector('[data-do="clipSave"]');
 save.textContent=create?'创建项目并预览':'预览草稿';
 save.disabled=!id;
}
function selectExcerpt(){
 const area=$('clipBody'),text=area.value.slice(area.selectionStart,area.selectionEnd).trim();
 if(!text||text.length>360)throw Error('请选取 1 至 360 字符的连续原文。');
 if(val('clipText')===clip.excerpt)$('clipText').value=text;
 clip.excerpt=clip.part=text;
 $('clipPick').open=false;paintExcerpt();
}
async function saveClip(){
 const x=clip,k=val('clipKind'),text=val('clipText');
 const isNew=val('clipProject')==='new';
 let p=x.projects.find(t=>t.id===val('clipProject')),task=isNew?val('clipTaskName'):val('clipTask');
 if(!task||(!p&&!isNew))throw Error('请选择要写入的项目和任务。');
 if(!x.excerpt||!text)throw Error('请填写原文摘录与草稿内容。');
 const decision=k==='decision';
 if(decision&&(!val('clipKey')||!val('clipReason')||text.length>420))throw Error('请填写决定主题和原因，决定内容最多 420 字符。');
 if(isNew){
  const project=await rpc('create',{name:val('clipName'),task,root:val('clipRoot')});
  p={...project,tasks:[{task,version:0}]};
  x.projects.push(p);$('clipProject').add(new Option(p.name,p.id));$('clipProject').value=p.id;clipTarget();
 }
 const current=await rpc('desktop',{project:p.id,task});
 const patch=decision?{decisions:[{key:val('clipKey'),choice:text,reason:val('clipReason')}]}:{[k]:[current.doc[k],text].filter(Boolean).join('\n')};
 const r=await shell.request('capture',{thread:x.thread,role:x.role,seq:x.seq,ts:x.ts,excerpt:x.excerpt,project:p.id,task,base:current.version,patch});
 state.pid=p.id;state.task=task;state.filter='';state.tab=0;state.page=0;clip=null;
 shell.selectPane('memory');await load();
 await review(r);
}
async function enter(){
 if($('modal').open)return;
 shell.selectPane('memory');await load(false);
}
async function update(event){
 if(working||$('modal').open)return;
 try{
  if(shell.isHistory())await Promise.all([notices.refresh(),autoStatus()]);
  else await load(false);
 }catch(e){error(e)}
}
async function openSettings(){
 state.all=await rpc('catalog');
 if(!state.p&&state.all.length){state.p=state.all[0];state.pid=state.p.id;state.task=state.p.tasks[0]?.task||''}
 await notices.action('notices');
}
const notices=createMemoryNotices({$,rpc,state,dialog,btn,esc,time,badge,val,done,record,toast,projectForm});
shellDocument.getElementById('memoryActions').addEventListener('click',runAction);
$('modal').addEventListener('close',()=>{clip=null;picker=null});
window.memoryPane={enter,capture,update,notices:openSettings,hasDialog:()=>$('modal').open};
update('reminder');
})();
