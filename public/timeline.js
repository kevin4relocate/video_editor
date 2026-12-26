export const MOTIONS = [
  ['zoomIn','Zoom in'],['zoomOut','Zoom out'],['panLeft','Pan trái'],['panRight','Pan phải'],['panUp','Pan lên'],['panDown','Pan xuống']
];
export const TRANSITIONS = [
  ['fade','Crossfade'],['blur','Blur dissolve'],['tear','Paper tear'],
  ['shatter','Fragment dissolve'],['grain','Grain dissolve'],['ink','Ink dissolve']
];
function csvDelimiter(raw){
  const counts={',':0,';':0,'\t':0};let quote=false;
  for(let i=0;i<raw.length;i++){
    const c=raw[i];if(c==='"'){if(quote&&raw[i+1]==='"')i++;else quote=!quote;}
    else if(!quote){if(c==='\n'||c==='\r')break;if(c in counts)counts[c]++;}
  }
  return Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];
}
export function parseCSV(text) {
  const raw = String(text).replace(/^\uFEFF/, '');
  if(raw.startsWith('PK\x03\x04')||raw.includes('\u0000'))throw Error('File không phải CSV văn bản. Trong Numbers chọn File → Export To → CSV.');
  const delim=csvDelimiter(raw);
  const rows=[];let row=[],field='',quote=false,column=0,nonblank=false;
  const pushField=()=>{if(column<3)row.push(field.trim());field='';column++;};
  const pushRow=()=>{pushField();if(nonblank||row.some(Boolean))rows.push(row);row=[];column=0;nonblank=false;};
  // Read at most three columns, but still parse quoting/newlines in all columns.
  for(let i=0;i<raw.length;i++){
    const c=raw[i];
    if(c==='"'){if(quote&&raw[i+1]==='"'){if(column<3)field+='"';i++;nonblank=true;}else quote=!quote;}
    else if(!quote&&c===delim)pushField();
    else if(!quote&&(c==='\n'||c==='\r')){if(c==='\r'&&raw[i+1]==='\n')i++;pushRow();}
    else {if(column<3)field+=c;if(c.trim())nonblank=true;}
  }
  if(quote)throw Error('CSV có dấu ngoặc kép chưa đóng.');
  pushRow();
  if(rows.length<2||rows[0].length<2)throw Error('CSV cần header và ít nhất 2 cột: số thứ tự, thời lượng.');
  return rows.slice(1).map((r,i)=>{
    if(r.length<2||!/^\d+$/.test(r[0])||Number(r[0])!==i+1)throw Error(`Dòng ${i+2}: số thứ tự phải là ${i+1} và có ít nhất 2 cột.`);
    const duration=parseDuration(r[1]);if(!(duration>0)||duration>86400)throw Error(`Dòng ${i+2}: thời lượng không hợp lệ.`);
    // The optional third column is retained for reference, never used to override duration.
    return {index:i+1,duration,...(r.length>=3?{timeline:r[2]}:{})};
  });
}
export function parseDuration(value){
  const s=String(value).trim().replace(/\s*(?:seconds?|secs?|giây|s)$/i,'').replace(',','.');
  if(/^\d+(?:\.\d+)?$/.test(s))return Number(s);
  if(/^\d+:\d{2}(?::\d{2})?(?:\.\d+)?$/.test(s)){
    const p=s.split(':').map(Number);if(p.slice(1).some(n=>n>=60))return NaN;return p.reduce((a,b)=>a*60+b,0);
  }
  return NaN;
}
export function sortFiles(files){return [...files].sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true,sensitivity:'base'})||(a.name<b.name?-1:a.name>b.name?1:0));}
// File chooser order is irrelevant: map natural A–Z order to CSV row order.
// For fully numbered file sets, catch numbering gaps/duplicates before render.
export function mapSortedFiles(input,rows){
  const files=sortFiles(input),prefixes=files.map(f=>{const m=/^(\d+)/.exec(f.name);return m&&Number.isSafeInteger(Number(m[1]))?Number(m[1]):null;});
  const numbered=files.length>0&&prefixes.every(n=>n!==null);
  const names=new Map();for(const f of files){const key=f.name.toLocaleLowerCase('en');names.set(key,(names.get(key)||0)+1);}
  const entries=Array.from({length:Math.max(files.length,rows.length)},(_,i)=>{
    const file=files[i]||null,row=rows[i]||null,index=row?.index??i+1;
    const duplicate=!!file&&names.get(file.name.toLocaleLowerCase('en'))>1;
    const prefixMismatch=!!file&&numbered&&prefixes[i]!==index;
    const status=duplicate?'duplicate':!file?'missing':!row?(rows.length?'extra':'pending'):prefixMismatch?'mismatch':'matched';
    return {index,file,row,prefix:prefixes[i]??null,prefixMismatch,duplicate,status};
  });
  return {files,entries,numbered,prefixMismatches:entries.filter(e=>e.prefixMismatch).length,duplicates:entries.filter(e=>e.duplicate).length,matched:entries.filter(e=>e.file&&e.row).length};
}
function rng(seed){return()=>{seed|=0;seed=seed+0x6d2b79f5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function sequence(items,count,shuffle,random){if(!items.length)return Array(count).fill('none');let bag=[],out=[];for(let i=0;i<count;i++){
  if(!shuffle){out.push(items[i%items.length]);continue;}if(!bag.length){bag=[...items];for(let j=bag.length-1;j>0;j--){const k=Math.floor(random()*(j+1));[bag[j],bag[k]]=[bag[k],bag[j]];}if(bag.length>1&&bag[0]===out.at(-1))[bag[0],bag[1]]=[bag[1],bag[0]];}
  out.push(bag.shift());}return out;}
export function buildTimeline(rows,settings){
  const motions=sequence(settings.motionOn?settings.motions:[],rows.length,settings.shuffleMotion,rng(settings.seed));
  const transitions=sequence(settings.transitionOn?settings.transitions:[],Math.max(0,rows.length-1),settings.shuffleTransition,rng(settings.seed^0xabc894));
  let elapsed=0;
  const clips=rows.map((r,i)=>{const start=elapsed;elapsed+=Math.round(r.duration*1e6);return {index:i,start,end:elapsed,duration:elapsed-start,motion:motions[i]};});
  const boundaries=clips.slice(0,-1).map((c,i)=>{const d=transitions[i]==='none'?0:Math.min(Math.round(settings.transitionDuration*1e6),c.duration,clips[i+1].duration);return {index:i,time:c.end,start:c.end-d/2,end:c.end+d/2,duration:d,type:transitions[i]};});
  // The nominal CSV timeline is unchanged. Motion spans the entire visible interval,
  // including the incoming half-transition and outgoing half-transition.
  clips.forEach((clip,i)=>{const incoming=boundaries[i-1],outgoing=boundaries[i];clip.motionStart=incoming?.duration?incoming.start:clip.start;clip.motionEnd=outgoing?.duration?outgoing.end:clip.end;});
  return {clips,boundaries,total:elapsed};
}
export function getFrame(plan,time){
  time=Math.max(0,Math.min(time,plan.total-1));let lo=0,hi=plan.clips.length-1;
  while(lo<hi){let mid=(lo+hi)>>1;if(time<plan.clips[mid].end)hi=mid;else lo=mid+1;}
  const clip=plan.clips[lo];for(const b of [plan.boundaries[lo-1],plan.boundaries[lo]])if(b?.duration&&time>=b.start&&time<b.end)return {clip:plan.clips[b.index],next:plan.clips[b.index+1],transition:b,progress:(time-b.start)/b.duration};
  return {clip};
}
export function frameSamples(total,fps){let count=Math.ceil(total*fps/1e6);while(count>1&&Math.round((count-1)*1e6/fps)>=total)count--;return {count,at(i){const timestamp=Math.round(i*1e6/fps);return {timestamp,duration:Math.min(total,Math.round((i+1)*1e6/fps))-timestamp};}};}
export function timeLabel(us){const sec=us/1e6,m=Math.floor(sec/60),s=sec-m*60;return `${String(m).padStart(2,'0')}:${s.toFixed(2).padStart(5,'0')}`;}


