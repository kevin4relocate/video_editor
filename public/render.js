import {getFrame} from './timeline.js';
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>x*x*(3-2*x);
// Motion uses linear progress; ease-in/out is confined to the transition blend.
export function motionProgress(clip,time){const start=clip.motionStart??clip.start,end=clip.motionEnd??clip.end;return clamp((time-start)/Math.max(1,end-start));}
function picture(ctx,img,clip,time,w,h,fit){
  const p=motionProgress(clip,time);const base=fit==='contain'?Math.min(w/img.width,h/img.height):Math.max(w/img.width,h/img.height);
  let s=1,x=0,y=0;
  switch(clip.motion){case'zoomIn':s=1+p*.2;break;case'zoomOut':s=1.2-p*.2;break;case'panLeft':s=1.14;x=(.5-p)*w*.13;break;case'panRight':s=1.14;x=(p-.5)*w*.13;break;case'panUp':s=1.14;y=(.5-p)*h*.13;break;case'panDown':s=1.14;y=(p-.5)*h*.13;break;}
  const iw=img.width*base*s,ih=img.height*base*s;
  if(fit==='contain'){ctx.fillStyle='#101014';ctx.fillRect(0,0,w,h);}ctx.drawImage(img,(w-iw)/2+x,(h-ih)/2+y,iw,ih);
}
export async function paintFrame(ctx,plan,time,getImage,fit='cover'){
  const w=ctx.canvas.width,h=ctx.canvas.height;const f=getFrame(plan,time);const a=await getImage(f.clip.index);
  ctx.save();ctx.clearRect(0,0,w,h);
  if(!f.next){picture(ctx,a,f.clip,time,w,h,fit);ctx.restore();return;}
  const b=await getImage(f.next.index),p=smooth(f.progress);
  const paintA=()=>picture(ctx,a,f.clip,time,w,h,fit),paintB=()=>picture(ctx,b,f.next,time,w,h,fit);
  const overlay=(alpha)=>{ctx.save();ctx.globalAlpha=alpha;paintB();ctx.restore();};
  const shift=(x,y,paint)=>{ctx.save();ctx.translate(x,y);paint();ctx.restore();};
  const wipe=(x,y,cw,ch)=>{ctx.save();ctx.beginPath();ctx.rect(x,y,cw,ch);ctx.clip();paintB();ctx.restore();};
  switch(f.transition.type){
    case'black':if(p<.5){paintA();ctx.fillStyle=`rgba(0,0,0,${p*2})`;ctx.fillRect(0,0,w,h);}else{paintB();ctx.fillStyle=`rgba(0,0,0,${(1-p)*2})`;ctx.fillRect(0,0,w,h);}break;
    case'slideLeft':shift(-w*p,0,paintA);shift(w*(1-p),0,paintB);break;
    case'slideRight':shift(w*p,0,paintA);shift(-w*(1-p),0,paintB);break;
    case'slideUp':shift(0,-h*p,paintA);shift(0,h*(1-p),paintB);break;
    case'slideDown':shift(0,h*p,paintA);shift(0,-h*(1-p),paintB);break;
    case'wipeLeft':paintA();wipe(w*(1-p),0,w*p,h);break;
    case'wipeRight':paintA();wipe(0,0,w*p,h);break;
    case'zoom':paintA();ctx.save();ctx.globalAlpha=p;ctx.translate(w/2,h/2);ctx.scale(1.15-.15*p,1.15-.15*p);ctx.translate(-w/2,-h/2);paintB();ctx.restore();break;
    case'blur':paintA();ctx.save();ctx.filter=`blur(${(1-p)*Math.max(w,h)*.012}px)`;overlay(p);ctx.restore();break;
    default:paintA();overlay(p);
  }ctx.restore();
}
export function imageCache(files,max=3,targetWidth=1920,targetHeight=1080){const cache=new Map();return {async get(i){if(cache.has(i)){const v=cache.get(i);cache.delete(i);cache.set(i,v);return v;}const original=await createImageBitmap(files[i]);let b=original;const maxSide=Math.ceil(Math.max(targetWidth,targetHeight)*1.4);if(Math.max(original.width,original.height)>maxSide){const ratio=maxSide/Math.max(original.width,original.height);b=await createImageBitmap(original,{resizeWidth:Math.max(1,Math.round(original.width*ratio)),resizeHeight:Math.max(1,Math.round(original.height*ratio)),resizeQuality:'high'});original.close();}cache.set(i,b);if(cache.size>max){const k=cache.keys().next().value;cache.get(k).close();cache.delete(k);}return b;},clear(){for(const b of cache.values())b.close();cache.clear();}};}

