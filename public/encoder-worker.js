import {frameSamples,getFrame} from './timeline.js';
import {paintFrame,imageCache} from './render.js';
import {muxMP4} from './mp4.js';
let canceled=false,running=false;
self.onmessage=async ({data})=>{if(data.type==='cancel'){canceled=true;return;}if(data.type!=='render'||running)return;running=true;canceled=false;try{await render(data);}catch(e){self.postMessage({type:canceled?'canceled':'error',message:e?.message||String(e)});}finally{running=false;}};
const RAM_LIMIT=256*1024*1024,MAX_BYTES=3900000000;
async function sink(name){
  let root,access;
  try{
    root=await navigator.storage.getDirectory();
    const handle=await root.getFileHandle(name,{create:true});access=await handle.createSyncAccessHandle();let pos=0,closed=false;
    return {name,inMemory:false,write(a){const n=access.write(a,{at:pos});if(n!==a.length)throw Error('Không đủ dung lượng đĩa để render.');pos+=n;},async finish(){access.flush();access.close();closed=true;return handle.getFile();},async abort(){if(!closed)access.close();await root.removeEntry(name).catch(()=>{});}};
  }catch{
    try{access?.close();await root?.removeEntry(name);}catch{}
    const chunks=[];let size=0;
    return {name:null,inMemory:true,write(a){size+=a.length;if(size>RAM_LIMIT)throw Error('Bộ nhớ render tạm bị giới hạn 256 MiB khi OPFS không khả dụng. Hãy giảm bitrate/thời lượng hoặc bật lưu trữ trình duyệt.');chunks.push(a);},async finish(){return new Blob(chunks);},async abort(){chunks.length=0;}};
  }
}
async function chooseConfig(width,height,fps,bitrate){
  if(!('VideoEncoder'in self))throw Error('Trình duyệt không hỗ trợ WebCodecs. Hãy mở bằng Chrome hoặc Edge trên máy tính qua HTTPS.');
  const mbFrame=Math.ceil(width/16)*Math.ceil(height/16),mbRate=mbFrame*fps;
  // H.264 level constraints: macroblocks per picture, macroblocks/s and baseline/main bitrate.
  const levels=[['1f',3600,108000,14e6],['20',5120,216000,20e6],['28',8192,245760,20e6],['29',8192,245760,50e6],['2a',8704,522240,50e6],['32',22080,589824,135e6],['33',36864,983040,240e6],['34',36864,2073600,240e6]];
  const level=levels.find(([,frame,rate,bits])=>mbFrame<=frame&&mbRate<=rate&&bitrate<=bits)?.[0]||'34';
  // Try all profiles with hardware acceleration first, before considering software.
  for(const hardwareAcceleration of ['prefer-hardware','no-preference','prefer-software'])for(const codec of [`avc1.4200${level}`,`avc1.4d00${level}`,`avc1.6400${level}`]){
    const config={codec,width,height,framerate:fps,bitrate,hardwareAcceleration,latencyMode:'realtime',avc:{format:'avc'}};
    try{if((await VideoEncoder.isConfigSupported(config)).supported)return config;}catch{}
  }throw Error('Thiết bị/trình duyệt này không cung cấp bộ mã hóa H.264. Hãy thử Chrome hoặc Edge bản mới; kiểm tra tăng tốc phần cứng.');
}
async function render({files,plan,settings,tempName}){
  const {width,height,fps,bitrate,fit}=settings;
  if(plan.total<=0||plan.total>=2**32)throw Error('Video phải dài dưới 71 phút.');
  const {count,at}=frameSamples(plan.total,fps),canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{alpha:false}),cache=imageCache(files,2,width,height,fit),out=await sink(tempName||`video-editor-${crypto.randomUUID()}.raw`);
  let avcConfig,codecError,encoder,completed=false,totalBytes=0,lastTs=-1;const samples=[];
  try{
    const config=await chooseConfig(width,height,fps,bitrate);
    self.postMessage({type:'stage',message:`Đang render H.264 · ${width} × ${height} · ${fps} FPS${out.inMemory?' · RAM (tối đa 256 MiB)':''}`});
    encoder=new VideoEncoder({error:e=>{codecError=e;},output(chunk,metadata){if(codecError)return;try{
      if(metadata?.decoderConfig?.description){const d=new Uint8Array(metadata.decoderConfig.description);if(avcConfig&&(d.length!==avcConfig.length||d.some((v,i)=>v!==avcConfig[i])))throw Error('Bộ mã hóa thay đổi cấu hình AVC giữa video.');if(!avcConfig)avcConfig=d.slice();}
      if(chunk.timestamp<=lastTs)throw Error('Bộ mã hóa trả frame sai thứ tự. Hãy đổi FPS hoặc trình duyệt.');lastTs=chunk.timestamp;
      const idx=samples.length,expected=at(idx);if(idx>=count||chunk.timestamp!==expected.timestamp)throw Error('Bộ mã hóa bỏ qua khung hình. Hãy giảm độ phân giải.');
      const a=new Uint8Array(chunk.byteLength);chunk.copyTo(a);totalBytes+=a.length;if(totalBytes>MAX_BYTES)throw Error('Video vượt giới hạn dung lượng MP4 3.9 GB.');out.write(a);samples.push({size:a.length,duration:expected.duration,key:chunk.type==='key'});
    }catch(e){codecError=e;}}});encoder.configure(config);
    let lastUpdate=0,staticClip=-1;const start=performance.now();
    // Bound queued raw frames. Larger frames are more expensive in CPU/GPU memory.
    const queueLimit=Math.max(2,Math.min(6,Math.floor(64*1024*1024/(width*height*4))));
    for(let i=0;i<count;i++){
      if(canceled)throw Error('Đã hủy render.');if(codecError)throw codecError;
      let waitStart=performance.now();
      while(encoder.encodeQueueSize>=queueLimit||i-samples.length>=Math.max(16,queueLimit*4)){
        if(performance.now()-waitStart>30000)throw Error('Bộ mã hóa không phản hồi. Hãy giảm FPS/độ phân giải hoặc thử Chrome/Edge khác.');
        await new Promise(r=>setTimeout(r,5));if(codecError)throw codecError;if(canceled)throw Error('Đã hủy render.');
      }
      const sample=at(i),frame=getFrame(plan,sample.timestamp),still=!frame.next&&frame.clip.motion==='none';
      if(!still||staticClip!==frame.clip.index){await paintFrame(ctx,plan,sample.timestamp,idx=>cache.get(idx),fit,()=>!canceled,frame);staticClip=still?frame.clip.index:-1;}
      if(canceled)throw Error('Đã hủy render.');
      const f=new VideoFrame(canvas,sample);try{encoder.encode(f,{keyFrame:i===0||i%(fps*2)===0});}finally{f.close();}
      const now=performance.now();if(now-lastUpdate>250||i===count-1){lastUpdate=now;self.postMessage({type:'progress',done:i+1,total:count,elapsed:(now-start)/1000,bytes:totalBytes,previewTime:sample.timestamp});await new Promise(r=>setTimeout(r,0));}
    }
    self.postMessage({type:'stage',message:'Đang hoàn thiện MP4…'});await encoder.flush();if(codecError)throw codecError;if(canceled)throw Error('Đã hủy render.');if(samples.length!==count)throw Error('Số frame xuất ra không khớp timeline.');
    const payload=await out.finish();const blob=muxMP4({width,height,config:avcConfig,samples},payload);completed=true;self.postMessage({type:'done',blob,tempName:out.name,frames:count,duration:plan.total});
  }finally{try{if(encoder?.state!=='closed')encoder?.close();}catch{}cache.clear();if(!completed)await out.abort();}
}
