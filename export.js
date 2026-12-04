import {current,days,filled,labels,differences} from './model.js';
export function tables(s){
 const plan=[['День','Направление','Название','Подходы','Повторения','Время работы, с','Техника','Ощущения','Включено'],
 ...current(s).map(e=>[days[e.day],e.block,e.name,e.sets,e.goal,e.seconds,e.technique,e.feeling,e.active?'Да':'Нет'])];
 const results=[['Дата тренировки','Блок','Упражнение','Подход','Показатели','Выполнено']];
 for(const e of Object.values(s.entries)){
  const rows=e.sets.flatMap((set,i)=>filled(set)?[[i+1,Object.entries(set).filter(([,v])=>v!=='').map(([k,v])=>labels[k]+' · '+v).join(' / ')]]:[]);
  if(!rows.length&&e.done)rows.push(['','']);
  for(const [i,summary] of rows)results.push([e.date,e.snapshot.block,e.snapshot.name,i,summary,e.done?'Да':'Нет']);
 }
 const journal=[['Версия','Дата','Изменения'],...s.versions.map((v,i)=>[i+1,v.time,i?differences(s.versions[i-1].plan,v.plan).join('\n'):'Исходная программа'])];
 return {'План':plan,'Результаты':results,'Замеры':[['Дата замера','Удержание стойки, с','Вертикаль корпуса','Работа пресса','Подъём таза'],...s.handstandMeasurements.map(m=>[m.date,m.hold,m.vertical,m.core,m.hips])],'Журнал':journal};
}
export function csv(s){
 const sheet=tables(s),rows=[['Версия','Версия '+String(s.versions.length).padStart(2,'0')],...sheet.План,[],...sheet.Результаты,[],...sheet.Замеры,[],...sheet.Журнал];
 return '\ufeff'+rows.map(row=>row.map(v=>{let text=String(v??'');if(/^[=+@\-\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"'}).join(';')).join('\r\n');
}
const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const encoder=new TextEncoder();
function zip(files){
 const local=[],central=[];let offset=0;
 function header(size,values){const out=new Uint8Array(size),dv=new DataView(out.buffer);for(const [at,n,bytes] of values)dv[bytes===4?'setUint32':'setUint16'](at,n,true);return out}
 for(const [path,content] of Object.entries(files)){
  const name=encoder.encode(path),bytes=encoder.encode(content);let crc=-1;
  for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  crc=(~crc)>>>0;
  local.push(header(30,[[0,0x04034b50,4],[4,20],[14,crc,4],[18,bytes.length,4],[22,bytes.length,4],[26,name.length]]),name,bytes);
  central.push(header(46,[[0,0x02014b50,4],[4,20],[6,20],[16,crc,4],[20,bytes.length,4],[24,bytes.length,4],[28,name.length],[42,offset,4]]),name);
  offset+=30+name.length+bytes.length;
 }
 const count=Object.keys(files).length;
 return new Blob([...local,...central,header(22,[[0,0x06054b50,4],[8,count],[10,count],[12,central.reduce((n,a)=>n+a.length,0),4],[16,offset,4]])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function xlsx(s){
 const sheets=Object.entries(tables(s)),main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
 const files={};
 files['[Content_Types].xml']='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/s'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>';
 files['_rels/.rels']='<Relationships xmlns="'+pkg+'"><Relationship Id="wb" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>';
 files['xl/workbook.xml']='<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+sheets.map(([name],i)=>'<sheet name="'+xml(name)+'" sheetId="'+(i+1)+'" r:id="r'+i+'"/>').join('')+'</sheets></workbook>';
 files['xl/_rels/workbook.xml.rels']='<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="r'+i+'" Type="'+rel+'/worksheet" Target="worksheets/s'+i+'.xml"/>').join('')+'</Relationships>';
 sheets.forEach(([,rows],i)=>{files['xl/worksheets/s'+i+'.xml']='<worksheet xmlns="'+main+'"><sheetData>'+rows.map(row=>'<row>'+row.map(v=>'<c t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>'});
 return zip(files);
}
export function download(data,extension){
 const url=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type:extension==='json'?'application/json':'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='Тренировки-'+new Date().toISOString().slice(0,10)+'.'+extension;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
