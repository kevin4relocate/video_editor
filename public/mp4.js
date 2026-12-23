// Minimal ISO BMFF muxer for a single AVC track (length-prefixed NAL units).
const te=new TextEncoder();
const bytes=(...a)=>Uint8Array.from(a);
function num(n,len){const a=new Uint8Array(len);for(let i=len-1;i>=0;i--){a[i]=n%256;n=Math.floor(n/256);}return a;}
const u16=n=>num(n,2),u32=n=>num(n,4),str=s=>te.encode(s),zero=n=>new Uint8Array(n);
function join(parts){const out=new Uint8Array(parts.reduce((a,b)=>a+b.length,0));let i=0;for(const p of parts){out.set(p,i);i+=p.length;}return out;}
const cat=(...parts)=>join(parts);
function box(type,...data){const payload=cat(...data);return cat(u32(payload.length+8),str(type),payload);}
const full=(type,v,f,...data)=>box(type,bytes(v,(f>>16)&255,(f>>8)&255,f&255),...data);
const matrix=cat(u32(65536),u32(0),u32(0),u32(0),u32(65536),u32(0),u32(0),u32(0),u32(0x40000000));
const ftyp=box('ftyp',str('isom'),u32(512),str('isomiso2avc1mp41'));
function runs(samples){const r=[];for(const s of samples){const last=r.at(-1);if(last?.duration===s.duration)last.count++;else r.push({duration:s.duration,count:1});}return r;}
function moov({width,height,config,samples},offset){
  const scale=1000000,duration=samples.reduce((s,x)=>s+x.duration,0);if(duration>=2**32)throw Error('Video quá dài cho định dạng MP4 hiện tại (tối đa khoảng 71 phút).');
  const mvhd=full('mvhd',0,0,u32(0),u32(0),u32(scale),u32(duration),u32(65536),u16(256),zero(10),matrix,zero(24),u32(2));
  const tkhd=full('tkhd',0,7,u32(0),u32(0),u32(1),u32(0),u32(duration),zero(8),u16(0),u16(0),u16(0),u16(0),matrix,u32(width*65536),u32(height*65536));
  const mdhd=full('mdhd',0,0,u32(0),u32(0),u32(scale),u32(duration),u16(0x55c4),u16(0));
  const hdlr=full('hdlr',0,0,u32(0),str('vide'),zero(12),str('VideoHandler\0'));
  const avc1=box('avc1',zero(6),u16(1),zero(16),u16(width),u16(height),u32(0x00480000),u32(0x00480000),u32(0),u16(1),zero(32),u16(24),u16(65535),box('avcC',config));
  const stsd=full('stsd',0,0,u32(1),avc1);
  const r=runs(samples),stts=full('stts',0,0,u32(r.length),join(r.map(x=>cat(u32(x.count),u32(x.duration)))));
  const stsc=full('stsc',0,0,u32(1),u32(1),u32(samples.length),u32(1));
  const stsz=full('stsz',0,0,u32(0),u32(samples.length),join(samples.map(s=>u32(s.size))));
  const stco=full('stco',0,0,u32(1),u32(offset));
  const keys=samples.flatMap((s,i)=>s.key?[u32(i+1)]:[]);
  const stss=full('stss',0,0,u32(keys.length),join(keys));
  const stbl=box('stbl',stsd,stts,stsc,stsz,stco,stss);
  const dinf=box('dinf',full('dref',0,0,u32(1),full('url ',0,1)));
  const minf=box('minf',full('vmhd',0,1,zero(8)),dinf,stbl);
  return box('moov',mvhd,box('trak',tkhd,box('mdia',mdhd,hdlr,minf)));
}
export function muxMP4(info,payload){
  if(!info.config?.length||!info.samples.length)throw Error('Bộ mã hóa không trả về dữ liệu AVC hợp lệ.');
  const size=info.samples.reduce((s,x)=>s+x.size,0);if(size+8>=2**32)throw Error('MP4 vượt giới hạn 4 GB. Hãy giảm bitrate hoặc độ phân giải.');
  let m=moov(info,0);const offset=ftyp.length+m.length+8;m=moov(info,offset);
  return new Blob([ftyp,m,u32(size+8),str('mdat'),payload],{type:'video/mp4'});
}
