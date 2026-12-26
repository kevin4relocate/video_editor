// Cloudflare Pages Functions. Optional: requires VIDEO_BUCKET (R2) and EDITOR_TOKEN (secret).
const PREFIX='video-editor/videos/',PENDING='video-editor/uploads/';
const LIMIT=4_000_000_000,MAX_VIDEO=1_500_000_000,PART=8*1024*1024,TTL=48*3600*1000,UPLOAD_TTL=2*3600*1000;
const j=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
const key=id=>PREFIX+id+'.mp4',pending=id=>PENDING+id+'.json';
async function allowed(actual,expected){if(!actual||!expected)return false;const enc=new TextEncoder();const a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(actual))),b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(expected)));let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;}
async function objects(bucket,prefix){let cursor,all=[];do{const x=await bucket.list({prefix,cursor,include:['customMetadata'],limit:1000});all.push(...x.objects);cursor=x.truncated?x.cursor:undefined;}while(cursor);return all;}
async function manifest(bucket,id){if(!validId(id))throw Error('ID không hợp lệ.');const r=await bucket.get(pending(id));if(!r)throw Error('Phiên upload không tồn tại hoặc đã hết hạn.');const m=await r.json();if(Date.now()-m.createdAt>UPLOAD_TTL)throw Error('Phiên upload đã hết hạn.');return m;}
async function inventory(bucket){let used=0,reserved=0;const videos=[];for(const o of await objects(bucket,PREFIX)){const expiresAt=Number(o.customMetadata?.expiresAt)||o.uploaded.getTime()+TTL;if(expiresAt<=Date.now()){await bucket.delete(o.key);continue;}used+=o.size;videos.push({id:o.key.slice(PREFIX.length,-4),name:o.customMetadata?.name||'video.mp4',size:o.size,expiresAt});}
  for(const o of await objects(bucket,PENDING)){const r=await bucket.get(o.key);if(!r)continue;const m=await r.json();if(Date.now()-m.createdAt>UPLOAD_TTL){try{await bucket.resumeMultipartUpload(key(m.id),m.uploadId).abort();}catch{}await bucket.delete(o.key);continue;}reserved+=m.size;}
  return {videos:videos.sort((a,b)=>b.expiresAt-a.expiresAt),used,reserved,limit:LIMIT};}
export async function onRequest({request,env}){
  const u=new URL(request.url),path=u.pathname.replace(/\/$/,''),method=request.method,bucket=env.VIDEO_BUCKET;
  if(!path.startsWith('/api/videos'))return j({error:'Không tìm thấy.'},404);
  if(!bucket||!env.EDITOR_TOKEN)return j({error:'R2 chưa được kích hoạt. Cần cấu hình VIDEO_BUCKET và EDITOR_TOKEN trên Cloudflare.'},503);
  if(!(await allowed(request.headers.get('X-Editor-Token'),env.EDITOR_TOKEN)))return j({error:'Khóa truy cập R2 không đúng.'},401);
  try{
    if(path==='/api/videos'&&method==='GET')return j(await inventory(bucket));
    if(path==='/api/videos/init'&&method==='POST'){
      const body=await request.json(),size=Number(body.size),name=String(body.name||'video.mp4').replace(/[^a-z0-9_.-]/gi,'_').slice(0,120);
      if(!Number.isSafeInteger(size)||size<=0||size>MAX_VIDEO)return j({error:'Video phải nhỏ hơn hoặc bằng 1.5 GB để lưu R2. Tải trực tiếp nếu lớn hơn.'},400);
      const inv=await inventory(bucket);if(inv.reserved>0)return j({error:'Có một phiên tải lên đang hoạt động. Hoàn tất hoặc đợi phiên hết hạn.'},409);
      if(inv.used+inv.reserved+size>LIMIT)return j({error:'Đã chạm giới hạn lưu trữ riêng 4 GB. Xóa video cũ hoặc tải MP4 trực tiếp.'},413);
      const id=crypto.randomUUID(),createdAt=Date.now(),expiresAt=createdAt+TTL;
      const up=await bucket.createMultipartUpload(key(id),{httpMetadata:{contentType:'video/mp4',contentDisposition:`attachment; filename="${name}"`},customMetadata:{name,expiresAt:String(expiresAt)}});
      try{await bucket.put(pending(id),JSON.stringify({id,uploadId:up.uploadId,size,createdAt,expiresAt,name}),{httpMetadata:{contentType:'application/json'}});}catch(e){await up.abort().catch(()=>{});throw e;}
      return j({id,partSize:PART});
    }
    if(path==='/api/videos/part'&&method==='PUT'){
      const id=u.searchParams.get('id'),number=Number(u.searchParams.get('number')),m=await manifest(bucket,id),count=Math.ceil(m.size/PART),expected=number===count?m.size-(count-1)*PART:PART;
      if(!Number.isInteger(number)||number<1||number>count)return j({error:'Số phần không hợp lệ.'},400);
      const length=Number(request.headers.get('Content-Length'));if(length&&length!==expected)return j({error:'Kích thước phần không hợp lệ.'},400);
      const reader=request.body?.getReader();if(!reader)return j({error:'Không có dữ liệu.'},400);const data=new Uint8Array(expected);let off=0;try{while(true){const {done,value}=await reader.read();if(done)break;if(off+value.length>expected){await reader.cancel();return j({error:'Phần dữ liệu quá lớn.'},400);}data.set(value,off);off+=value.length;}}finally{reader.releaseLock();}if(off!==expected)return j({error:'Phần dữ liệu thiếu.'},400);
      const uploaded=await bucket.resumeMultipartUpload(key(id),m.uploadId).uploadPart(number,data);return j(uploaded);
    }
    if(path==='/api/videos/complete'&&method==='POST'){
      const {id,parts}=await request.json(),m=await manifest(bucket,id),count=Math.ceil(m.size/PART);
      if(!Array.isArray(parts)||parts.length!==count||parts.some((p,i)=>p.partNumber!==i+1||typeof p.etag!=='string'))return j({error:'Danh sách phần không hợp lệ.'},400);
      const o=await bucket.resumeMultipartUpload(key(id),m.uploadId).complete(parts);await bucket.delete(pending(id));if(o.size!==m.size){await bucket.delete(key(id));return j({error:'Kích thước video hoàn thành không hợp lệ.'},400);}return j({id,expiresAt:m.expiresAt});
    }
    if(path==='/api/videos/abort'&&method==='POST'){
      const {id}=await request.json(),m=await manifest(bucket,id);await bucket.resumeMultipartUpload(key(id),m.uploadId).abort();await bucket.delete(pending(id));return j({ok:true});
    }
    if(path==='/api/videos/download'&&method==='GET'){
      const id=u.searchParams.get('id');if(!validId(id))return j({error:'ID không hợp lệ.'},400);const o=await bucket.get(key(id));if(!o)return j({error:'Video không còn tồn tại.'},404);
      if((Number(o.customMetadata?.expiresAt)||o.uploaded.getTime()+TTL)<=Date.now()){await bucket.delete(key(id));return j({error:'Video đã hết hạn 48 giờ.'},410);}const headers=new Headers({'Cache-Control':'private, no-store','Content-Length':String(o.size)});o.writeHttpMetadata(headers);return new Response(o.body,{headers});
    }
    if(path==='/api/videos'&&method==='DELETE'){
      const id=u.searchParams.get('id');if(!validId(id))return j({error:'ID không hợp lệ.'},400);await bucket.delete(key(id));return j({ok:true});
    }return j({error:'Không tìm thấy.'},404);
  }catch(e){return j({error:e?.message||'Lỗi R2.'},400);}
}
