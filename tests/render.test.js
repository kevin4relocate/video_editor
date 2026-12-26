import test from 'node:test';
import assert from 'node:assert/strict';
import {TRANSITIONS,buildTimeline} from '../public/timeline.js';
import {paintFrame,imageCache} from '../public/render.js';
const settings={transitionOn:true,transitionDuration:1,shuffleTransition:false,motionOn:false,motions:[],shuffleMotion:false,seed:2};
function capture(){
  const ops=[];const ctx={canvas:{width:320,height:180},save(){ops.push('save');},restore(){ops.push('restore');},clearRect(){},fillRect(){},drawImage(img){ops.push(['image',img.id]);},beginPath(){},rect(...a){ops.push(a);},moveTo(...a){ops.push(a);},lineTo(...a){ops.push(a);},arc(...a){ops.push(a);},closePath(){},clip(){ops.push('clip');}};return {ctx,ops};
}
test('only requested transitions remain; each is deterministic and preserves duration',async()=>{
  assert.deepEqual(TRANSITIONS.map(x=>x[0]),['fade','blur','tear','shatter','grain','ink']);
  for(const [id] of TRANSITIONS){
    const plan=buildTimeline([{duration:2},{duration:3}],{...settings,transitions:[id]});
    assert.equal(plan.total,5000000);const a=capture(),b=capture(),getImage=i=>({id:i,width:320,height:180});
    await paintFrame(a.ctx,plan,2000000,getImage);await paintFrame(b.ctx,plan,2000000,getImage);
    assert.deepEqual(a.ops,b.ops);assert.ok(a.ops.some(x=>Array.isArray(x)&&x[0]==='image'&&x[1]===1));assert.equal(a.ops[0],'save');assert.equal(a.ops.at(-1),'restore');
  }
});
test('obsolete preview is never painted',async()=>{
  const {ctx,ops}=capture(),plan=buildTimeline([{duration:2}],{...settings,transitionOn:false});
  assert.equal(await paintFrame(ctx,plan,0,async()=>({width:320,height:180}), 'cover',()=>false),false);assert.deepEqual(ops,[]);
});
test('cache deduplicates in-flight decoding, evicts old bitmaps and closes stale pending images',async()=>{
  let count=0,closed=0,finish;globalThis.createImageBitmap=()=>{count++;return new Promise(r=>finish=()=>r({width:100,height:100,close(){closed++;}}));};
  const cache=imageCache([{},{}],1,100,100);const a=cache.get(0),b=cache.get(0);finish();assert.equal(await a,await b);assert.equal(count,1);
  const c=cache.get(1);finish();await c;assert.equal(closed,1);cache.clear();assert.equal(closed,2);
  const d=cache.get(0);cache.clear();finish();await assert.rejects(d,/thay đổi/);assert.equal(closed,3);
});
test('cover crops unseen sides before resizing to avoid quality loss and excessive memory',async()=>{
  const calls=[];let closed=0;
  globalThis.createImageBitmap=async(...args)=>{calls.push(args);if(args.length===1)return {width:4000,height:2000,close(){closed++;}};return {width:args.at(-1).resizeWidth,height:args.at(-1).resizeHeight,close(){closed++;}};};
  const cache=imageCache([{}],2,720,1280,'cover'),img=await cache.get(0);
  assert.deepEqual(calls[1].slice(1,5),[1437,0,1125,2000]);assert.equal(img.width,864);assert.equal(img.height,1536);assert.equal(closed,1);cache.clear();assert.equal(closed,2);
});
