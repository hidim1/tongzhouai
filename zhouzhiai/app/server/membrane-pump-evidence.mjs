import fs from'node:fs';
export const pumpManual=JSON.parse(fs.readFileSync(new URL('./templates/membrane-flow/pump-catalog.json',import.meta.url)));
// Complete model suffixes remain exact; A/B impeller arrangements are distinct.
export function identifyPump(value='',connection=''){
 const text=String(value).normalize('NFKC').replace(/[–—−]/g,'-').replace(/\s/g,'').toUpperCase(),m=text.match(/^(CDMF?)(\d+)-([A-Z0-9]+(?:-[A-Z0-9]+)*)$/);
 if(!text)return{state:'missing-selection',reason:'项目尚未填写已选泵型号。已有候选不能代替项目选型确认。'};
 if(!m){const family=text.match(/^CDMF?(\d+)/)?.[1];return{state:family?'unread-model':'manual-missing',family,reason:family?'完整型号写法未与手册匹配，不裁掉后缀猜型号。':'现有CDM/CDMF手册不覆盖所填型号；需对应厂家的完整性能资料。'};}
 const[,prefix,family,suffix]=m,entry=pumpManual.models.find(c=>c.model===family+'-'+suffix);
 if(!entry)return{state:'manual-missing',family,prefix,reason:'手册性能表没有此完整型号；保留待确认，不套相邻级数或裁掉后缀。'};
 if(entry.availablePrefixes&&!entry.availablePrefixes.includes(prefix))return{state:'manual-missing',family,prefix,reason:'手册星号脚注明确此型号无CDM型；不得套用CDMF性能作为CDM选型。'};
 const order=pumpManual.models.filter(c=>c.family===family).map(c=>c.model),before=model=>order.indexOf(entry.model)<=order.indexOf(model);
 let rating=null,specialRating=null,reason='按手册具体系列、级数读取；特殊订货必须另有证明。';
 if(['1','3','5','10','15','20'].includes(family)){
  if(['法兰','卡套','管螺纹'].includes(connection))rating=25;
  else if(connection==='腰型法兰'&&['1','3','5','10'].includes(family))rating=16;
  reason=rating===null?'手册耐压取决于连接形式：法兰/卡套/管螺纹25bar，1/3/5/10腰型法兰16bar；连接形式未确认，不推定额定压力。':`按手册${connection}连接读取${rating}bar，实际连接形式需项目确认。`;
 }else if(family==='32'){rating=prefix==='CDM'&&before('32-8')?16:30;if(rating===16)specialRating=30;}
 else if(family==='42'){rating=prefix==='CDM'&&before('42-6-2')?16:before('42-9')?25:30;if(rating<30)specialRating=30;}
 else if(family==='65'){rating=prefix==='CDM'&&before('65-5-2')?16:25;if(rating===16)specialRating=25;}
 else if(family==='95')rating=25;
 else if(['125','155','185','215','255'].includes(family))rating=40;
 return{state:'recognized',prefix,family,entry,rating,specialRating,sourcePage:entry.sourcePage,rpm:entry.rpm,reason};
}
export function interpolatePump(points,q){if(!Number.isFinite(q)||q<points[1][0]||q>points.at(-1)[0])return null;for(let i=1;i<points.length;i++)if(q<=points[i][0]){const[a,h]=points[i-1],[b,k]=points[i];return h+(k-h)*(q-a)/(b-a);}return null;}
export function pumpCandidates(q,head){if(q===null||head===null)return[];return pumpManual.models.map(c=>({...c,headAtDuty:interpolatePump(c.points,q)})).filter(c=>c.headAtDuty!==null&&c.headAtDuty>=head).sort((a,b)=>a.headAtDuty-b.headAtDuty).slice(0,3).map(c=>({model:'CDMF'+c.model,motorRatedKw:c.motorRatedKw,headAtDuty:c.headAtDuty,q,rpm:c.rpm,source:pumpManual.source,sourceSha256:pumpManual.sha256,sourcePage:c.sourcePage,status:'参考候选，未确认选型',conditions:`20℃不含空气清水，${c.rpm}rpm，表内插值，不外推。型号、材质、机封、耐压和实际工况须确认。`}));}
