import test from 'node:test';
import assert from 'node:assert/strict';
import {muxMP4} from '../public/mp4.js';
function boxes(bytes,start=0,end=bytes.length){
  const out=[],view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  for(let p=start;p<end;){const size=view.getUint32(p),type=String.fromCharCode(...bytes.subarray(p+4,p+8));assert.ok(size>=8&&p+size<=end);out.push({type,start:p,end:p+size});p+=size;}
  return out;
}
test('MP4 has correct sample sizes, times and offsets including a partial last frame',async()=>{
  const samples=[{size:4,duration:33333,key:true},{size:3,duration:33334,key:false},{size:2,duration:8333,key:false}],payload=new Blob([new Uint8Array(9)]);
  const blob=muxMP4({width:1280,height:720,config:new Uint8Array([1,66,0,40]),samples},payload);
  const bytes=new Uint8Array(await blob.arrayBuffer()),view=new DataView(bytes.buffer),root=boxes(bytes);
  assert.deepEqual(root.map(x=>x.type),['ftyp','moov','mdat']);
  const get=(b,t)=>boxes(bytes,b.start+8,b.end).find(x=>x.type===t);
  const moov=root[1],stbl=get(get(get(get(moov,'trak'),'mdia'),'minf'),'stbl');
  const stsz=get(stbl,'stsz'),stts=get(stbl,'stts'),stco=get(stbl,'stco'),stss=get(stbl,'stss');
  assert.equal(view.getUint32(stco.start+16),root[2].start+8);
  assert.deepEqual([0,1,2].map(i=>view.getUint32(stsz.start+20+i*4)),[4,3,2]);
  assert.deepEqual([0,1,2].map(i=>view.getUint32(stts.start+20+i*8)),[33333,33334,8333]);
  assert.equal(view.getUint32(stss.start+16),1);
  assert.throws(()=>muxMP4({width:1280,height:720,config:new Uint8Array([1]),samples},new Blob([])),/không khớp/);
});
