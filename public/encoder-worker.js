import {frameSamples} from './timeline.js';
import {paintFrame,imageCache} from './render.js';
import {muxMP4} from './mp4.js';
let canceled=false,running=false;
self.onmessage=async ({data})=>{if(data.type==='cancel'){canceled=true;return;}if(data.type!=='render'||running)return;running=true;canceled=false;try{await render(data);}catch(e){self.postMessage({type:canceled?'canceled':'error',message:e?.message||String(e)});}finally{running=false;}};
async function sink(){
  try{const root=await navigator.storage.getDirectory(),name=`video-editor-${crypto.randomUUID()}.raw`,handle=await root.getFileHandle(name,{create:true}),access=await handle.createSyncAccessHandle();let pos=0,closed=false;
    return {name,write(a){const n=access.write(a,{at:pos});if(n!==a.length)throw Error('Không đủ dung lượng đĩa để render.');pos+=n;},async finish(){access.flush();access.close();closed=true;return handle.getFile();},async abort(){if(!closed)access.close();await root.removeEntry(name).catch(()=>{});}};
  }catch{const chunks=[];return {name:null,write(a){chunks.push(a);},async finish(){return new Blob(chunks);},async abort(){chunks.length=0;}};}
}
async function chooseConfig(width,height,fps,bitrate){
  if(!('VideoEncoder'in self))throw Error('Trình duyệt không hỗ trợ WebCodecs. Hãy mở bằng Chrome hoặc Edge trên máy tính qua HTTPS.');
  const mbRate=Math.ceil(width/16)*Math.ceil(height/16)*fps;const level=mbRate>983040?'34':mbRate>245760?'33':'28';
  for(const codec of [`avc1.4200${level}`,`avc1.4d00${level}`,`avc1.6400${level}`])for(const hardwareAcceleration of ['prefer-hardware','no-preference','prefer-software']){
    const config={codec,width,height,framerate:fps,bitrate,hardwareAcceleration,latencyMode:'realtime',avc:{format:'avc'}};
    try{if((await VideoEncoder.isConfigSupported(config)).supported)return config;}catch{}
  }throw Error('Thiết bị/trình duyệt này không cung cấp bộ mã hóa H.264. Hãy thử Chrome hoặc Edge bản mới; kiểm tra tăng tốc phần cứng.');
}
async function render({files,plan,settings}){
  const {width,height,fps,bitrate,fit}=settings;
  if(plan.total<=0||plan.total>=2**32)throw Error('Video phải dài dưới 71 phút.');
  const {count,at}=frameSamples(plan.total,fps),canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{alpha:false}),cache=imageCache(files,3,width,height),out=await sink();
  let avcConfig,codecError,encoder,completed=false,totalBytes=0,lastTs=-1;const samples=[];
  try{
    const config=await chooseConfig(width,height,fps,bitrate);self.postMessage({type:'stage',message:`Đang render H.264 · ${width} × ${height} · ${fps} FPS`});
    encoder=new VideoEncoder({error:e=>{codecError=e;},output(chunk,metadata){try{
      if(metadata?.decoderConfig?.description){const d=new Uint8Array(metadata.decoderConfig.description);if(avcConfig&&d.some((v,i)=>v!==avcConfig[i]))throw Error('Bộ mã hóa thay đổi cấu hình AVC giữa video.');avcConfig=d.slice();}
      if(chunk.timestamp<=lastTs)throw Error('Bộ mã hóa trả frame sai thứ tự. Hãy đổi FPS hoặc trình duyệt.');lastTs=chunk.timestamp;
      const idx=samples.length,expected=at(idx);if(chunk.timestamp!==expected.timestamp)throw Error('Bộ mã hóa bỏ qua khung hình. Hãy giảm độ phân giải.');
      const a=new Uint8Array(chunk.byteLength);chunk.copyTo(a);totalBytes+=a.length;if(totalBytes>3900000000)throw Error('Video vượt giới hạn dung lượng MP4 3.9 GB.');out.write(a);samples.push({size:a.length,duration:expected.duration,key:chunk.type==='key'});
    }catch(e){codecError=e;}}});encoder.configure(config);
    let lastUpdate=0;const start=performance.now();for(let i=0;i<count;i++){
      if(canceled)throw Error('Đã hủy render.');if(codecError)throw codecError;
      while(encoder.encodeQueueSize>6){await new Promise(r=>setTimeout(r,5));if(codecError)throw codecError;if(canceled)throw Error('Đã hủy render.');}
      const sample=at(i);await paintFrame(ctx,plan,sample.timestamp,idx=>cache.get(idx),fit);const f=new VideoFrame(canvas,sample);try{encoder.encode(f,{keyFrame:i===0||i%(fps*2)===0});}finally{f.close();}
      const now=performance.now();if(now-lastUpdate>250||i===count-1){lastUpdate=now;self.postMessage({type:'progress',done:i+1,total:count,elapsed:(now-start)/1000,bytes:totalBytes,previewTime:sample.timestamp});await new Promise(r=>setTimeout(r,0));}
    }
    self.postMessage({type:'stage',message:'Đang hoàn thiện MP4…'});await encoder.flush();if(codecError)throw codecError;if(canceled)throw Error('Đã hủy render.');if(samples.length!==count)throw Error('Số frame xuất ra không khớp timeline.');
    const payload=await out.finish();const blob=muxMP4({width,height,config:avcConfig,samples},payload);completed=true;self.postMessage({type:'done',blob,tempName:out.name,frames:count,duration:plan.total});
  }finally{try{if(encoder?.state!=='closed')encoder?.close();}catch{}cache.clear();if(!completed)await out.abort();}
}
