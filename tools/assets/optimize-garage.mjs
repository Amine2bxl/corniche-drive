import {NodeIO,PropertyType} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,weld,prune,meshopt,textureCompress,simplifyPrimitive,joinPrimitives,flatten} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptSimplifier,MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready;await MeshoptSimplifier.ready;await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const [,,inp,out,rules,err0,tex]=process.argv;const R=JSON.parse(rules);const texSize=+(tex||1024);
const doc=await io.read(inp);
for(const a of doc.getRoot().listAnimations())if(!R.__anim)a.dispose();
await doc.transform(dedup({propertyTypes:[PropertyType.ACCESSOR,PropertyType.TEXTURE,PropertyType.MATERIAL]}),weld());
let tot=0,tot0=0;const seen=new Set();
for(const node of doc.getRoot().listNodes()){const m=node.getMesh();if(!m||seen.has(m))continue;seen.add(m);
 const n=node.getName();let t=0;for(const p of m.listPrimitives())t+=(p.getIndices()?.getCount()||0)/3;
 let target=R[n]??R['*']??1e9; const pfx=Object.keys(R).filter(k=>k.endsWith('*')&&k!='*'&&n.startsWith(k.slice(0,-1))||k.startsWith('*')&&k!='*'&&n.endsWith(k.slice(1)));if(R[n]===undefined&&pfx.length)target=R[pfx[0]];
 const ratio=Math.min(1,target/t);let e=+(err0||.002);let after=0;
 for(const p of m.listPrimitives()){if(!R.__keepuv&&!p.getMaterial()?.getBaseColorTexture()&&!/screen|leather$|engine|plate|letter/.test(n)&&p.getAttribute('TEXCOORD_0'))p.setAttribute('TEXCOORD_0',null);for(const s of['TEXCOORD_1','TEXCOORD_2','COLOR_0','COLOR_1','TANGENT'])if(p.getAttribute(s)&&!(R.__color&&s=='COLOR_0'))p.setAttribute(s,null);}
 if(ratio<1){for(const p of m.listPrimitives()){for(let k=0;k<4;k++){const c=p.getIndices().getCount()/3;const g=target*(c/t);if(c<=target*(1/m.listPrimitives().length)*1.05&&k)break;simplifyPrimitive(p,{simplifier:MeshoptSimplifier,ratio:Math.min(1,target/(t)*(k?t/ (after||t):1)),error:e*(1+k)});break}}}
 for(const p of m.listPrimitives())after+=p.getIndices().getCount()/3;
 tot+=after;tot0+=t;if(t>9000||process.env.V)console.log(n.padEnd(24),t,'->',after);
}
await doc.transform(weld(),prune({keepAttributes:true,keepLeaves:true}),textureCompress({encoder:sharp,targetFormat:'webp',slots:/baseColor|emissive/,resize:[texSize,texSize],quality:82}),textureCompress({encoder:sharp,targetFormat:'webp',slots:/^(?!.*(baseColor|emissive))/,resize:[512,512],quality:82}),meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:+(process.env.QP||15),quantizeNormal:+(process.env.QN||10),quantizeTexcoord:13}));
await io.write(out,doc);console.log('TOTAL',tot0,'->',tot);
