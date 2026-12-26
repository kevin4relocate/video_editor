import {getFrame} from './timeline.js';
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>x*x*(3-2*x);
export function motionProgress(clip,time){const start=clip.motionStart??clip.start,end=clip.motionEnd??clip.end;return clamp((time-start)/Math.max(1,end-start));}
function picture(ctx,img,clip,time,w,h,fit){
  const p=motionProgress(clip,time),base=fit==='contain'?Math.min(w/img.width,h/img.height):Math.max(w/img.width,h/img.height);
  let s=1,x=0,y=0;
  switch(clip.motion){case'zoomIn':s=1+p*.2;break;case'zoomOut':s=1.2-p*.2;break;case'panLeft':s=1.14;x=(.5-p)*w*.13;break;case'panRight':s=1.14;x=(p-.5)*w*.13;break;case'panUp':s=1.14;y=(.5-p)*h*.13;break;case'panDown':s=1.14;y=(p-.5)*h*.13;break;}
  const iw=img.width*base*s,ih=img.height*base*s;
  if(fit==='contain'){ctx.fillStyle='#101014';ctx.fillRect(0,0,w,h);}ctx.drawImage(img,(w-iw)/2+x,(h-ih)/2+y,iw,ih);
}
function hash(x,y,seed){let n=Math.imul(x+1,374761393)^Math.imul(y+1,668265263)^Math.imul(seed+1,1274126177);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;}
// Masks are deterministic in normalized canvas coordinates, so preview and export match.
function tearMask(ctx,w,h,p,seed){
  const steps=24;ctx.moveTo(0,0);
  for(let y=0;y<=steps;y++){const jitter=(hash(0,y,seed)-.5)*.16;const edge=clamp(p+(Math.sin(y*.65)*.055+jitter)*Math.sin(Math.PI*p));ctx.lineTo(edge*w,y*h/steps);}
  ctx.lineTo(0,h);ctx.closePath();
}
function dissolveMask(ctx,w,h,p,seed,type){
  const cols=type==='grain'?80:type==='ink'?44:20,rows=type==='grain'?45:type==='ink'?30:14;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const noise=hash(x,y,seed);
    const threshold=type==='ink' ? clamp(.62*Math.hypot((x+.5)/cols-.5,(y+.5)/rows-.5)+.5*noise) : noise;
    if(threshold<p){
      const x0=Math.floor(x*w/cols),y0=Math.floor(y*h/rows),x1=Math.ceil((x+1)*w/cols),y1=Math.ceil((y+1)*h/rows);
      if(type==='shatter'&&p-threshold<.12){ctx.moveTo(x0,y0);ctx.lineTo(x1,y0);ctx.lineTo(x0+(x1-x0)*clamp((p-threshold)/.12),y1);ctx.closePath();}
      else if(type==='ink'&&p-threshold<.2){const cx=(x0+x1)/2,cy=(y0+y1)/2,r=Math.min(x1-x0,y1-y0)*.5*clamp((p-threshold)/.2);ctx.moveTo(cx+r,cy);ctx.arc(cx,cy,r,0,2*Math.PI);}
      else ctx.rect(x0,y0,x1-x0,y1-y0);
    }
  }
}
const layers=new WeakMap();
function layerFor(ctx,w,h){
  let layer=layers.get(ctx);
  if(!layer){
    const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(w,h):typeof HTMLCanvasElement!=='undefined'?document.createElement('canvas'):null;
    if(!canvas)return null;
    layer=canvas.getContext('2d',{alpha:false});layers.set(ctx,layer);
  }
  if(layer.canvas.width!==w||layer.canvas.height!==h){layer.canvas.width=w;layer.canvas.height=h;}
  return layer;
}
// Await all decoding before changing canvas state; stale preview requests can opt out.
export async function paintFrame(ctx,plan,time,getImage,fit='cover',isCurrent=()=>true,frame=getFrame(plan,time)){
  const a=await getImage(frame.clip.index),b=frame.next?await getImage(frame.next.index):null;
  if(!isCurrent())return false;
  const w=ctx.canvas.width,h=ctx.canvas.height;
  const paintA=()=>picture(ctx,a,frame.clip,time,w,h,fit);
  const paintB=()=>picture(ctx,b,frame.next,time,w,h,fit);
  ctx.save();
  try{
    ctx.clearRect(0,0,w,h);paintA();
    if(!b)return true;
    const p=smooth(frame.progress),type=frame.transition.type;
    if(p<=0)return true;
    if(p>=1){ctx.clearRect(0,0,w,h);paintB();return true;}
    if(type==='tear'||type==='shatter'||type==='grain'||type==='ink'){
      ctx.beginPath();
      if(type==='tear')tearMask(ctx,w,h,p,frame.transition.index);
      else dissolveMask(ctx,w,h,p,frame.transition.index,type);
      ctx.clip();ctx.clearRect(0,0,w,h);paintB();
    }else{
      // Composite a complete incoming frame before alpha blending (including contain bars).
      const layer=fit==='contain'?layerFor(ctx,w,h):null;
      if(layer){layer.clearRect(0,0,w,h);picture(layer,b,frame.next,time,w,h,fit);ctx.globalAlpha=p;if(type==='blur')ctx.filter=`blur(${(1-p)*Math.max(w,h)*.012}px)`;ctx.drawImage(layer.canvas,0,0);}
      else{ctx.globalAlpha=p;if(type==='blur')ctx.filter=`blur(${(1-p)*Math.max(w,h)*.012}px)`;paintB();}
    }
    return true;
  }finally{ctx.restore();}
}
// Two adjacent render images suffice; in-flight decodes are deduplicated and closed on clear().
export function imageCache(files,max=2,targetWidth=1920,targetHeight=1080,fit='cover'){
  const cache=new Map(),pending=new Map();let generation=0;
  return {
    async get(i){
      if(cache.has(i)){const v=cache.get(i);cache.delete(i);cache.set(i,v);return v;}
      if(pending.has(i))return pending.get(i);
      const epoch=generation;
      const work=(async()=>{
        let original,b;
        try{
          original=await createImageBitmap(files[i]);b=original;
          // For cover, crop away the invisible sides before resizing; the centered
          // zoom/pan math never exposes the area outside this crop.
          let sw=original.width,sh=original.height,sx=0,sy=0;
          if(fit==='cover'){
            const aspect=targetWidth/targetHeight;
            if(sw/sh>aspect){const width=Math.max(1,Math.round(sh*aspect));sx=Math.floor((sw-width)/2);sw=width;}
            else{const height=Math.max(1,Math.round(sw/aspect));sy=Math.floor((sh-height)/2);sh=height;}
          }
          const fitScale=fit==='contain'?Math.min(targetWidth/sw,targetHeight/sh):Math.max(targetWidth/sw,targetHeight/sh);
          const ratio=Math.min(1,fitScale*1.2);
          if(sx||sy||sw!==original.width||sh!==original.height||ratio<.99){
            b=await createImageBitmap(original,sx,sy,sw,sh,{resizeWidth:Math.max(1,Math.round(sw*ratio)),resizeHeight:Math.max(1,Math.round(sh*ratio)),resizeQuality:'high'});
          }
          if(epoch!==generation)throw Error('Ảnh preview đã thay đổi.');
          cache.set(i,b);
          while(cache.size>max){const k=cache.keys().next().value;cache.get(k).close();cache.delete(k);}
          return b;
        }catch(e){if(b&&b!==original)b.close();if(b===original)original?.close();throw e;}
        finally{if(original&&original!==b)original.close();}
      })();
      pending.set(i,work);
      try{return await work;}finally{if(pending.get(i)===work)pending.delete(i);}
    },
    clear(){generation++;for(const b of cache.values())b.close();cache.clear();pending.clear();}
  };
}
