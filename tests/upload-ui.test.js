import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// Minimal DOM shim: verifies upload event, status, mapping and validation logic without a browser runtime.
class Node {
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.style={};this.checked=false;this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.listeners={};this.classList={toggle(){},add(){},remove(){}};}
  append(...nodes){for(const n of nodes){if(n?.tagName==='#FRAGMENT')this.children.push(...n.children);else this.children.push(n);}}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  addEventListener(name,fn){this.listeners[name]=fn;}
  setAttribute(){} removeAttribute(){} pause(){} load(){} click(){} showModal(){} close(){}
  querySelectorAll(query){const all=[];function walk(node){for(const c of node.children||[]){if(c instanceof Node){all.push(c);walk(c);}}}walk(this);if(query==='input:checked')return all.filter(e=>e.tagName==='INPUT'&&e.checked);return all.filter(e=>query.split(',').includes(e.tagName.toLowerCase()));}
  getContext(){return {canvas:this,save(){},restore(){},clearRect(){},drawImage(){},fillRect(){},translate(){},scale(){},beginPath(){},rect(){},clip(){}};}
}
test('upload status and A-Z table populate before CSV; durations map after CSV',async()=>{
  const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');const ids=new Map([...html.matchAll(/<([\w]+)[^>]*?\bid="([^"]+)"/g)].map(m=>[m[2],new Node(m[1])]));
  for(const [key,value] of Object.entries({ratio:'16:9',resolution:'1080',fps:'30',bitrate:'6',fit:'cover'}))ids.get(key).value=value;
  globalThis.document={getElementById:id=>ids.get(id),createElement:t=>new Node(t),createTextNode:t=>({textContent:t}),createDocumentFragment:()=>new Node('#fragment'),querySelectorAll:()=>[]};globalThis.cancelAnimationFrame=()=>{};globalThis.confirm=()=>true;globalThis.createImageBitmap=async()=>({width:320,height:180,close(){}});
  await import('../public/app.js');const file=(name,i)=>({name,type:'image/png',size:i*1000,lastModified:i});const picker=ids.get('images');picker.files=[file('003_image.png',3),file('001_image.png',1),file('002_image.png',2)];picker.onchange();
  assert.equal(ids.get('imageDropTitle').textContent,'✓ Đã nhận 3 ảnh');assert.match(ids.get('uploadNotice').textContent,/Đã thêm 3 ảnh/);assert.equal(ids.get('uploadNotice').hidden,false);assert.equal(ids.get('generate').disabled,true);
  const getRows=()=>ids.get('timelineRows').children.map(r=>[r.children[0].textContent,r.children[1].children[0].children[0].textContent,r.children[2].textContent,r.children[3].textContent]);
  assert.deepEqual(getRows(),[['1','001_image.png','—','Chờ CSV'],['2','002_image.png','—','Chờ CSV'],['3','003_image.png','—','Chờ CSV']]);
  const csv=ids.get('csv');csv.files=[{name:'timeline.csv',text:async()=> 'STT,Time,Timeline\n1,4.32,0–4.32\n2,5,4.32–9.32\n3,10,9.32–19.32'}];csv.onchange();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(getRows(),[['1','001_image.png','4.320s','Khớp'],['2','002_image.png','5.000s','Khớp'],['3','003_image.png','10.000s','Khớp']]);assert.equal(ids.get('generate').disabled,false);assert.equal(ids.get('timelineRows').children[0].children[4].textContent,'0–4.32');assert.match(ids.get('mappingSummary').textContent,/Đã khớp đầy đủ/);
  // Delete a middle file using the actual row action: mismatch is visible and Generate is disabled.
  const row=ids.get('timelineRows').children[1];row.children[1].children[0].children[1].onclick({stopPropagation(){}});assert.equal(ids.get('generate').disabled,true);assert.match(ids.get('validation').textContent,/Không khớp/);
  ids.get('clearCsv').onclick();assert.equal(ids.get('csvName').textContent,'Chọn file CSV');assert.equal(ids.get('timelineRows').children.length,2);assert.equal(ids.get('generate').disabled,true);
  // A slow CSV read must not re-populate a cleared/reset project.
  let finish;csv.files=[{name:'slow.csv',text:()=>new Promise(r=>finish=r)}];csv.onchange();ids.get('clearSources').onclick();finish('STT,Time,Timeline\n1,4,0-4');await new Promise(r=>setImmediate(r));assert.equal(ids.get('csvName').textContent,'Chọn file CSV');assert.equal(ids.get('sourceStatus').textContent,'0 ảnh');
  ids.get('ratio').value='9:16';ids.get('fps').value='60';await ids.get('resetAll').onclick();assert.equal(ids.get('ratio').value,'16:9');assert.equal(ids.get('fps').value,'30');assert.equal(ids.get('generate').disabled,true);assert.equal(ids.get('csvName').textContent,'Chọn file CSV');
});
