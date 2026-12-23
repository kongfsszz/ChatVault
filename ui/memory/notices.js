'use strict';
// UI actions use the existing WebView2 bridge. No message is sent on the user's behalf.
function createMemoryNotices({$,rpc,state,dialog,btn,esc,time,badge,val,done,record,toast,projectForm}){
 let store,opened='';
 const active=()=>store?.items.filter(r=>r.status==='ready'||r.status==='shown')||[];
 const count=()=>active().length;
 async function refresh(){
  store=await rpc('reminders');
  const badgeNode=document.querySelector('#showReminders b');
  badgeNode.textContent=count();badgeNode.hidden=!count();
  const item=store.items.find(x=>x.opening);
  if(item&&!$('modal').open&&!document.getElementById('info').open&&opened!==item.id){
   opened=item.id;
   state.all=await rpc('catalog');
   await rpc('reminderAction',{id:item.id,op:'view'});
   try{if(!$('modal').open)reviewNotice(item)}finally{opened=''}
  }
 }
 const status=x=>x.status==='snooze'?'稍后 · '+time(x.due):x.status==='mute'?'已静音':'待整理';
 const number=(key,title,min,max)=>`<label>${title}<input id="rm-${key}" type="number" min="${min}" max="${max}" value="${store.settings[key]}"></label>`;
 async function screen(){
  await refresh();
  const opts=store.settings;
  const recent=(store.recent||[]).map(x=>{
   const label=x.paper?'论文写作':'其他任务';
   const pct=x.usage==null?'暂无用量':'上下文约 '+x.usage+'%';
   return '<div class="sub">'+label+' · 已完成 '+x.turns+' 轮 · '+pct+' · '+(x.busy?'等待本轮结束':'已检查')+'</div>';
  }).join('');
  const items=store.items.map(x=>`<section class="detail">
    <div class="between"><strong>${esc(x.message)}</strong>${badge(status(x),x.status==='shown'?'warn':'')}</div>
    <p class="muted break">${esc(x.cwd||'未识别目录')}　·　${time(x.seen)}</p>
    <div class="rmActions">${x.status==='mute'?btn('rm-unmute','恢复提醒','out','',x.id):
      btn('rm-view','去整理','soft','file',x.id)+(x.status==='snooze'?'':btn('rm-snooze','30 分钟后提醒','out','',x.id))+btn('rm-mute','本会话静音','link','',x.id)+btn('rm-done','跳过这次','link','',x.id)}</div>
  </section>`).join('');
  const mode=opts.rules[state.pid]||'auto';
  dialog('总结提醒',`<div class="form">
    <div class="between"><label class="flex"><input id="rm-on" type="checkbox" ${opts.enabled?'checked':''}>在一轮工作完成后提醒我</label>
    ${btn('rm-preview','试一条提醒','link','time')}</div>
    ${store.problem?'<div class="box warn">'+esc(store.problem)+'</div>':''}
    ${opts.enabled?'<div class="notice">'+(store.running?'最近检查　'+time(store.checked):'等待提醒服务启动')+recent+'</div>':''}
    ${items?'<div>'+items+'</div>':'<p class="box">目前没有待处理的提醒。提醒只在本机显示，不会替你提交总结。</p>'}
    <section><h3>何时提醒</h3><p class="notice">达到轮数或上下文占用比例中的任意一项即可。一次提问和完整答复计作一轮。</p>
    <div class="half block">${number('paperTurns','论文写作 · 完成轮数',2,60)}${number('paperPct','论文写作 · 上下文占用（%）',15,95)}
    ${number('longTurns','其他任务 · 完成轮数',2,60)}${number('longPct','其他任务 · 上下文占用（%）',15,95)}</div></section>
    <div class="half">${number('quiet','同一会话最短提醒间隔（分钟）',15,1440)}
     ${state.p?`<label>${esc(state.p.name)} · 提醒类型<select id="rm-kind">${Object.entries({auto:'自动识别',paper:'论文写作',long:'其他长任务',off:'关闭此项目提醒'}).map(([k,v])=>`<option value="${k}" ${mode===k?'selected':''}>${v}</option>`).join('')}</select></label>`:''}</div>
     <p class="notice">根据项目、任务、目录和会话标题识别论文写作。项目规则需唯一匹配已绑定目录。读取最近活动的完成标记和用量，缺少比例时按轮数判断。需要 ChatVault 桌面程序或其 Codex 服务运行。</p>
    </div>`,btn('close','取消')+btn('rm-save','保存提醒设置','primary'));
 }
 function reviewNotice(x){
  const project=state.all.find(p=>p.id===x.pid);
  const scopeText=project?project.name+(x.task?' / '+x.task:''):'尚未唯一匹配项目';
  dialog('整理这段进展',`<div class="form">
    <h3>${esc(x.message)}</h3>
    <div class="notice break">${esc(x.cwd)} · ${time(x.seen)}</div>
    <div class="box"><h3>在原会话里总结</h3><p class="text block">${esc(x.request)}</p>
     <div class="rmActions">${btn('rm-chat','复制请求并回到原会话','primary','copy',x.id)}</div>
     <p class="notice block">返回后粘贴并发送。此处只会复制请求，不会自动发送消息。</p></div>
    <h3>在项目记忆库里记录</h3>
    <p class="break">${esc(scopeText)}</p>
    <div class="rmActions">
    ${project&&x.task?btn('rm-record','进入记录进度','soft','edit',x.id):project?btn('rm-select','进入项目选择任务','out','folder',x.id):''}
    ${!project&&!x.ambiguous?btn('rm-create','为此目录新建项目','soft','add',x.id):''}
    ${x.ambiguous&&!project?'<span class="muted">同一目录关联了多个项目，请在左侧选择后记录。</span>':''}
    </div></div>`,btn('rm-mute','本会话不再提醒','link push','',x.id)+btn('rm-snooze','30 分钟后提醒','out','',x.id)+btn('close','关闭'));
 }
 async function action(k,id){
  if(k==='notices')return screen();
  if(k==='rm-preview'){await rpc('testReminder');return}
  if(k==='rm-save'){
   const n={enabled:$('rm-on').checked,rules:{...store.settings.rules}};
   for(const key of ['paperTurns','paperPct','longTurns','longPct','quiet'])n[key]=Number(val('rm-'+key));
   if(state.p)n.rules[state.pid]=val('rm-kind');
   await rpc('setReminders',n);await done('已更新总结提醒',state.tab);return;
  }
  const x=store.items.find(it=>it.id===id);
  if(!x)throw Error('这条提醒已处理，请刷新');
  const mark=op=>rpc('reminderAction',{id,op});
  switch(k){
   case 'rm-view':return reviewNotice(x);
   case 'rm-chat':
    await rpc('copy',{},x.request);await rpc('open',{},x.id);
    await mark('copy');return done('请求已复制，请回到原会话粘贴并发送',state.tab);
   case 'rm-record':case 'rm-select':
    if(!x.pid)throw Error('尚未匹配项目');
    state.pid=x.pid;state.task=x.task||'';state.filter='';window.chatVault.selectPane('memory');await done();
    if(k==='rm-record'&&state.pid===x.pid&&state.task===x.task)record();
    else toast('请在右上角选择正确任务后记录');
    return;
   case 'rm-create':
    window.chatVault.selectPane('memory');await done();projectForm(false);$('root').value=x.cwd||'';
    $('pname').value=x.cwd.split(/[\\/]/).filter(Boolean).pop()?.slice(0,72)||'';return;
   case 'rm-snooze':case 'rm-mute':case 'rm-done':case 'rm-unmute':
    await mark(k.slice(3));return done(({'rm-snooze':'30 分钟后再提醒','rm-mute':'已静音，可在总结提醒中恢复','rm-done':'已跳过这次提醒','rm-unmute':'已恢复提醒'})[k],state.tab);
  }
 }
 return {refresh,action};
}
