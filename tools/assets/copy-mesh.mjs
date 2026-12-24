// Take named meshes from the high-tier file: simplification destroyed small emblems in the standard one.
import {NodeIO} from '@gltf-transform/core'; import {ALL_EXTENSIONS} from '@gltf-transform/extensions'; import {prune} from '@gltf-transform/functions'; import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const [src,dst,...names]=process.argv.slice(2); const A=await io.read(src), B=await io.read(dst); const buf=B.getRoot().listBuffers()[0]; const T=(m)=>m.listPrimitives().reduce((s,p)=>s+p.getIndices().getCount()/3,0);
const by=(d,n)=>d.getRoot().listNodes().filter(x=>x.getName()===n&&x.getMesh());
for(const n of names){ const a=by(A,n), b=by(B,n); console.log(n,'nodes',a.length,b.length,'tris',T(a[0].getMesh()),'<-',T(b[0].getMesh())); if(a.length!==1||b.length!==1) throw new Error('ambiguous '+n);
 const mat=b[0].getMesh().listPrimitives()[0].getMaterial(), mesh=B.createMesh(n); for(const p of a[0].getMesh().listPrimitives()){ const q=B.createPrimitive().setMaterial(mat).setMode(p.getMode()); const cp=(x)=>B.createAccessor().setType(x.getType()).setArray(x.getArray().slice()).setNormalized(x.getNormalized()).setBuffer(buf); q.setIndices(cp(p.getIndices())); for(const s of p.listSemantics()) q.setAttribute(s,cp(p.getAttribute(s))); mesh.addPrimitive(q); }
 b[0].setMesh(mesh).setTranslation(a[0].getTranslation()).setRotation(a[0].getRotation()).setScale(a[0].getScale()); }
await B.transform(prune({keepLeaves:true,keepAttributes:true,keepExtras:true})); await io.write(dst,B);
