import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/[[path]].js';
const id='12345678-1234-1234-1234-123456789abc';
const request=(path,token='secret')=>new Request('https://editor.test/api/videos'+path,{headers:{'X-Editor-Token':token}});
test('R2 denies unauthenticated access and invalid UUID, and enforces legacy upload expiry',async()=>{
  const deleted=[];let reads=0;
  const env={EDITOR_TOKEN:'secret',VIDEO_BUCKET:{
    async get(){reads++;return {uploaded:new Date(Date.now()-49*3600000),customMetadata:{},size:1,body:'x',writeHttpMetadata(){}};},
    async delete(key){deleted.push(key);}
  }};
  assert.equal((await onRequest({request:request('/download?id='+id,'wrong'),env})).status,401);assert.equal(reads,0);
  assert.equal((await onRequest({request:request('/download?id='+'-'.repeat(36)),env})).status,400);
  assert.equal((await onRequest({request:request('/download?id='+id),env})).status,410);
  assert.equal(deleted.length,1);
});
