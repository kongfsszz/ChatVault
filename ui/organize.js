'use strict';
// Shared by the local review form and Node. Source text is never executed.
(function(root){
const labels={goal:'任务目标',progress:'最新进度',verified:'验证记录',blocker:'当前问题',next:'下一步',files:'关联文件',attempts:'尝试与结论',suggestions:'建议与待议'};
const types={note:'手工记录',user:'用户原话',assistant:'Codex 整理',evidence:'核验记录',mixed:'工作笔记',restore:'历史恢复'};
const modes={review:'半自动',manual:'手动',auto:'自动交接'};
function redact(s){
 return s.replace(/(?:sk-[\w-]{14,}|gh[pousr]_[\w-]{15,}|github_pat_[\w-]{15,}|Bearer\s+\S{8,})/gi,'[已隐去]')
 .replace(/((?:api[_-]?key|password|passwd|token|secret|密码|密钥|口令)\s*["']?\s*[:=：]\s*)[^\n，。；]+/gi,'$1[已隐去]');
}
const rules=[
 ['suggestions',/^(?:建议|待议|备选|可能|考虑|不确定|可以考虑|拟议|也许|是否|或许|打算)/],
 ['attempts',/^(?:已尝试|尝试|试过|失败原因|已否决|放弃|未采用|无效方案|失败)/],
 ['verified',/^(?:已验证|验证记录|核查结果|核验记录|验证|测试结果|测试通过|实测|复核)/],
 ['blocker',/^(?:阻塞|卡点|问题|遗留|待核实|风险|当前问题|困难|尚未|未完成)/],
 ['next',/^(?:下一步|下一项|待办|后续|接下来|明天|下次|TODO)/i],
 ['goal',/^(?:任务目标|项目目标|当前目标|目标|目的)/],
 ['files',/^(?:输出文件|关联文件|文件|产物|附件|相关文件|路径)/],
 ['progress',/^(?:最新进度|当前进度|已完成|完成|已实现|实现了|进度|成果|今天完成|已修复|已导出|已经)/]
];
function organize(text){
 const patch={},decisions=[],unknown=[];
 const add=(k,v)=>{if(!v)return;patch[k]=[...new Set([...(patch[k]||'').split('\n').filter(Boolean),v])].join('\n')};
 for(let raw of redact(text).split(/\r?\n|[；;]|(?<=[。！？])(?=\S)/u)){
  raw=raw.replace(/^(?:\s*[-*•#]|\s*\d+[.、])\s*/,'').trim();
  if(!raw)continue;
  const role=raw.match(/^(我|用户|助手|Codex|AI)\s*[:：]\s*/i);
  const agent=role&&/助手|Codex|AI/i.test(role[1]);
  let line=raw.slice(role?.[0].length||0).trim();
  const dec=line.match(/^(?:我(?:们)?(?:已)?决定|已确认的决定|决定|决策|已决定|确定采用|确认采用)\s*[:：]?\s*(.+)$/);
  const tentative=/建议|是否|考虑|也许|暂不确定|可能|先试试|要不要|[?？]|未确认|待定|拟采用|不确定|尚未决定/.test(line);
  if((agent&&dec)||tentative){add('suggestions',raw);continue}
  if(dec){
   const [body,...why]=dec[1].split(/\s*(?:[，,]\s*)?(?:因为|原因[：:]|理由[：:])/);
   const m=body.match(/^(.{1,48}?)\s*(?:[：:=]|→)\s*(.+)$/);
   if(!m||!why.join('').trim()){add('suggestions',raw);continue}
   decisions.push({key:m[1].trim(),choice:m[2].trim(),reason:why.join(' ').trim()});
   continue;
  }
  const found=rules.find(([,r])=>r.test(line));
  if(found){
   const [k,pattern]=found;
   // Preserve verbs and negation unless the word is explicitly a field label.
   const v=line.replace(new RegExp(pattern.source+'\\s*[:：]\\s*',pattern.flags),'').trim();
   add(k,agent?'Codex 记录 · '+v:v);
  }else if(/(?:失败|报错|尚未|无法|未通过|没通过)/.test(line))add('blocker',raw);
  else if(/(?:完成了|已完成|已更新|已保存|已生成|通过了)/.test(line))add('progress',raw);
  else unknown.push(raw);
 }
 if(decisions.length)patch.decisions=decisions;
 return {patch,unknown};
}
const api={labels,types,modes,redact,organize};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.PM=api;
})(globalThis);
