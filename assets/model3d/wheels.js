/* Assemble standard, authorized glTF components in memory, without altering
 * the original body or wheel files. Shared wheels use their rest-pose mesh.
 * The supplied wheel centres are converted from Z-up to glTF Y-up by the audit. */
const dec=new TextDecoder(),enc=new TextEncoder();
const align=n=>(n+3)&~3;
function parse(buffer){
 const v=new DataView(buffer);
 if(v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==buffer.byteLength)throw Error('Invalid GLB');
 const n=v.getUint32(12,true),o=20+n;
 return {doc:JSON.parse(dec.decode(new Uint8Array(buffer,20,n))),bin:new Uint8Array(buffer,o+8,v.getUint32(o,true))};
}
function absoluteImages(doc,root){
 for(const i of doc.images||[]){
  if(!i.uri||i.uri.startsWith('data:'))continue;
  const match=i.uri.match(/^(?:\.\.\/\.\.\/shared\/|\.\.\/)textures\/([a-f0-9]{16}(?:_lit)?\.webp)$/);
  if(!match)throw Error('Invalid shared texture');
  i.uri=root+'shared/textures/'+match[1];
 }
}
async function fetchGlb(url,signal){
 const r=await fetch(url,{signal});if(!r.ok)throw Error('GLB '+r.status);
 return parse(await r.arrayBuffer());
}
function mergePart(doc,part,bins,root){
 const s=part.doc;absoluteImages(s,root);
 const offsets={};
 for(const key of ['bufferViews','accessors','images','samplers','textures','materials','meshes','nodes']){
  doc[key]??=[];offsets[key]=doc[key].length;
 }
 const bo=bins.reduce((a,b)=>a+align(b.length),0);bins.push(part.bin);
 for(const v of s.bufferViews)doc.bufferViews.push({...v,buffer:0,byteOffset:bo+(v.byteOffset||0)});
 for(const a of s.accessors)doc.accessors.push({...a,bufferView:a.bufferView+offsets.bufferViews});
 for(const i of s.images)doc.images.push({...i,...(i.bufferView!=null?{bufferView:i.bufferView+offsets.bufferViews}:{})});
 doc.samplers.push(...s.samplers);
 for(const t of s.textures)doc.textures.push({...t,source:t.source+offsets.images,...(t.sampler!=null?{sampler:t.sampler+offsets.samplers}:{})});
 function material(x){
  if(Array.isArray(x))return x.map(material);
  if(!x||typeof x!=='object')return x;
  const y={};
  for(const [k,v] of Object.entries(x))y[k]=k.endsWith('Texture')&&v&&Number.isInteger(v.index)?{...v,index:v.index+offsets.textures}:k==='extras'?v:material(v);
  return y;
 }
 doc.materials.push(...s.materials.map(m=>{
  const result=material(m),pbr=result.pbrMetallicRoughness;
  const base=m.pbrMetallicRoughness?.baseColorTexture;
  // This shared stripe image is a palette lookup, not an albedo UV map.
  // Preserve the original normal atlas and use a neutral rubber preview.
  if(m.extras?.shader_name==='standard_vehicle_2lyr_tyre_inst'&&base&&
     s.images[s.textures[base.index].source].uri.endsWith('/fbc2b8d31c2f4684.webp')){
    delete pbr.baseColorTexture;pbr.baseColorFactor=[.035,.035,.035,1];
  }
  return result;
 }));
 for(const m of s.meshes){
  doc.meshes.push({...m,primitives:m.primitives.map(p=>{
   // The wheel exporter stores game shader masks in COLOR_0 (red/green/blue),
   // not diffuse vertex paint. Keep the supplied PBR and texture colors.
   const attrs={};for(const [k,v] of Object.entries(p.attributes))if(!k.startsWith('JOINTS_')&&!k.startsWith('WEIGHTS_')&&k!=='COLOR_0')attrs[k]=v+offsets.accessors;
   return {...p,attributes:attrs,...(p.indices!=null?{indices:p.indices+offsets.accessors}:{}),...(p.material!=null?{material:p.material+offsets.materials}:{})};
  })});
 }
 return offsets.meshes;
}
export async function assemble(entry,quality,signal){
 const c=entry.wheel,root=entry.assetRoot;
 const ids=[...new Set([c.rim,c.tyre].filter(Boolean))];
 const [body,...parts]=await Promise.all([fetchGlb(root+entry[quality].path,signal),...ids.map(id=>fetchGlb(root+entry.components[id].path,signal))]);
 const doc=body.doc,bins=[body.bin],base=doc.scenes[doc.scene||0].nodes;
 absoluteImages(doc,root);
 const indices=Object.fromEntries(ids.map((id,i)=>[id,mergePart(doc,parts[i],bins,root)]));
 for(const m of c.mounts){
  for(const id of ids){
   const a=entry.components[id],rim=id===c.rim;
   const [lo,hi]=a.bounds;
   const nativeR=Math.max(Math.abs(lo[1]),Math.abs(hi[1]),Math.abs(lo[2]),Math.abs(hi[2]));
   const nativeW=(hi[0]-lo[0])/2;
   const targetR=rim&&c.tyre?(c.ratio?m.radius*c.ratio:Math.min(m.radius,c.wheelScale)):m.radius;
   const w=m.halfWidth/nativeW,r=targetR/nativeR;
   // The original LF part faces out on the left. Rotate the right part
   // around its vertical axis; use actual supplied wheel radius and width.
   const right=m.side==='R';
   const mid=(lo[0]+hi[0])/2;
   const t=[m.centre[0]+(right?1:-1)*mid*w,m.centre[1],m.centre[2]];
   const node={name:'assembled_'+m.bone+'_'+id,mesh:indices[id],translation:t,rotation:right?[0,1,0,0]:[0,0,0,1],scale:[w,r,r]};
   base.push(doc.nodes.length);doc.nodes.push(node);
  }
 }
 const length=bins.reduce((a,b)=>a+align(b.length),0);doc.buffers[0].byteLength=length;
 const json=enc.encode(JSON.stringify(doc)),jlen=align(json.length),head=new Uint8Array(20+jlen+8);
 const v=new DataView(head.buffer);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,head.length+length,true);
 v.setUint32(12,jlen,true);v.setUint32(16,0x4e4f534a,true);head.fill(32,20,20+jlen);head.set(json,20);
 v.setUint32(20+jlen,length,true);v.setUint32(24+jlen,0x004e4942,true);
 return URL.createObjectURL(new Blob([head,...bins.flatMap(b=>[b,new Uint8Array(align(b.length)-b.length)])],{type:'model/gltf-binary'}));
}
