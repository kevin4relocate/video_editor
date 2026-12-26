import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTimeline,frameSamples} from '../public/timeline.js';

test('worker renders every frame, reuses static canvas, prefers HW, and closes bitmaps',async()=>{
  const messages=[],configs=[];let draws=0,closed=0,encoded=0;
  globalThis.self={postMessage:m=>messages.push(m)};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{storage:{getDirectory:async()=>{throw Error('OPFS unavailable');}}}});
  globalThis.OffscreenCanvas=class{constructor(w,h){this.width=w;this.height=h;}getContext(){return {canvas:this,save(){},restore(){},clearRect(){},fillRect(){},drawImage(){draws++;}};}};
  globalThis.createImageBitmap=async()=>({width:1280,height:720,close(){closed++;}});
  globalThis.VideoFrame=class{constructor(canvas,sample){this.timestamp=sample.timestamp;}close(){}};
  globalThis.VideoEncoder=self.VideoEncoder=class{
    static async isConfigSupported(config){configs.push(config);return {supported:true};}
    constructor(callbacks){this.callbacks=callbacks;this.encodeQueueSize=0;this.state='unconfigured';}
    configure(){this.state='configured';}
    encode(frame,opts){encoded++;this.callbacks.output({timestamp:frame.timestamp,type:opts.keyFrame?'key':'delta',byteLength:1,copyTo(a){a[0]=1;}},encoded===1?{decoderConfig:{description:new Uint8Array([1,66,0,40])}}:{});}
    async flush(){} close(){this.state='closed';}
  };
  await import('../public/encoder-worker.js');
  const settings={width:1280,height:720,fps:30,bitrate:6e6,fit:'cover',motionOn:false,transitionOn:false,seed:1};
  const plan=buildTimeline([{duration:1.015},{duration:1}],settings);
  await self.onmessage({data:{type:'render',files:[{},{}],plan,settings,tempName:'test.raw'}});
  const final=messages.at(-1);
  assert.equal(final.type,'done',final.message);assert.equal(final.frames,frameSamples(plan.total,30).count);
  assert.equal(encoded,final.frames);assert.equal(draws,2);assert.equal(closed,2);
  assert.equal(configs[0].hardwareAcceleration,'prefer-hardware');assert.equal(configs[0].codec,'avc1.42001f');assert.equal(final.duration,2015000);assert.equal(final.blob.type,'video/mp4');assert.equal(final.tempName,null);
});
