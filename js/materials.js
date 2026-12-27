// Car material library: paint with flakes, carbon weave, leather, glass, metals.
import { THREE, G, TX, patch } from './core.js';
import { FINISH } from './catalog.js';
import { WATER } from './wet.js';
const P = THREE.MeshPhysicalMaterial;
const uf = (v) => ({ value: v });

const TRI = `
uniform sampler2D tTriN, tTriR; uniform float uTri;
vec3 triW(vec3 n){ vec3 w=pow(abs(n),vec3(6.)); return w/(w.x+w.y+w.z); }
vec3 triNormal(vec3 on, vec3 p, float k){ vec3 w=triW(on); // object-space detail normal (whiteout blend)
  vec3 a=texture2D(tTriN,p.zy).xyz*2.-1., b=texture2D(tTriN,p.xz).xyz*2.-1., c=texture2D(tTriN,p.xy).xyz*2.-1.;
  a.xy*=k; b.xy*=k; c.xy*=k;
  a=vec3(a.xy+on.zy,abs(a.z)*on.x); b=vec3(b.xy+on.xz,abs(b.z)*on.y); c=vec3(c.xy+on.xy,abs(c.z)*on.z);
  return normalize(a.zyx*w.x+b.xzy*w.y+c.xyz*w.z); }
float triR(vec3 on, vec3 p){ vec3 w=triW(on); return texture2D(tTriR,p.zy).g*w.x+texture2D(tTriR,p.xz).g*w.y+texture2D(tTriR,p.xy).g*w.z; }
uniform mat3 normalMatrix;`;

const CARBON = `
vec2 carbUV(vec3 p, vec3 n){ vec3 a=abs(n); return a.x>a.y&&a.x>a.z ? p.zy : (a.y>a.z ? p.xz : p.xy); }
// 2x2 twill: returns (shade, tilt.x, tilt.y, fade)
vec4 twill(vec2 uv){ float fade=clamp(1.6-max(fwidth(uv.x),fwidth(uv.y))*2.2,0.,1.); vec2 c=floor(uv), f=fract(uv)-.5;
  float h=step(mod(c.x+c.y,4.),1.5); vec2 t=h>.5?vec2(0.,f.y):vec2(f.x,0.); float along=h>.5?f.x:f.y; return vec4(h,t*1.5,fade)*vec4(1.,1.,1.,1.)+vec4(0.,h>.5?along*.35:0.,h>.5?0.:along*.35,0.); }
// Chopped fibre: narrow bundles a few millimetres wide thrown in every direction, three deep. Each one shines when the light runs across its threads, so the tones move with the eye.
vec4 chips(vec2 uv,float s){ float best=0.; vec4 o=vec4(-1.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),c=floor(uv)+g; float an=h12(c+s+3.1)*6.283,pr=h12(c+s+9.4)+.01; vec2 d=g+.25+.5*vec2(h12(c+s),h12(c+s+7.3))-fract(uv); d=mat2(cos(an),-sin(an),sin(an),cos(an))*d; d.y+=.06*sin(d.x*4.+an*3.); float w=.17+.12*h12(c+s+1.9),e=max(abs(d.x)-.70-.05*sin(d.y*40.+an),(abs(d.y)-w)*1.6); if(e<0.&&pr>best){ best=pr; o=vec4(h12(c+s+5.5),cos(an),-sin(an),1.-.45*smoothstep(-.07,0.,e)); } } return o; }
vec4 forged(vec2 uv){ float fade=clamp(1.5-max(fwidth(uv.x),fwidth(uv.y))*1.3,0.,1.); vec4 c=chips(uv,0.); if(c.x<0.) c=chips(uv*1.13+17.3,41.); if(c.x<0.) c=chips(uv*.9+5.7,83.); if(c.x<0.) c=vec4(.1,1.,0.,.6); float th=sin(dot(uv,vec2(-c.z,c.y))*60.)*.5+.5; return vec4((.30+.42*c.x)*c.w*mix(1.,.82+.36*th,clamp(1.4-fwidth(uv.x)*16.,0.,1.)),c.y*.2,c.z*.2,fade); }`;

/** Orientation of the nearest aluminium flake: jittered cells, so the grains are irregular instead of cubes. */
const FLAKE = `vec3 flake(vec3 p){ vec3 b=floor(p-.5),id=vec3(.5); float m=9.; for(int i=0;i<8;i++){ vec3 c=b+vec3(float(i&1),float((i>>1)&1),float(i>>2)),h=h33(c),q=c+.5+(h-.5)*.95-p; float d=dot(q,q); if(d<m){ m=d; id=h; } } return fract(id*vec3(7.31,11.17,5.93)); }`;
export function paint() {
  const u = { uFlake: uf(.5), uCol2: uf(new THREE.Color()), uPearl: uf(0), uCarb: uf(0), uDirt: uf(0) };
  const m = new P({ color: 0x888888, metalness: .5, roughness: .35, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: 1 });
  m.userData.u = u;
  return patch(m, { key: 'paint', lamps: 1, uniforms: u,
    head: `uniform float uFlake,uPearl,uCarb,uDirt; uniform vec3 uCol2; ${CARBON} ${FLAKE} ${WATER} vec3 gWt=vec3(0.),gWd=vec3(0.);`,
    color: `vec4 cw=vec4(0.); if(uCarb>.5){ vec2 cu=carbUV(vOPos,vONor)*(uCarb>1.5?70.:400.); cw=uCarb>1.5?forged(cu):twill(cu); diffuseColor.rgb=mix(vec3(.021),mix(vec3(.010),vec3(uCarb>1.5?.036:.045),cw.x),cw.w); }
      if(!gl_FrontFacing) diffuseColor.rgb=vec3(.012); float fdv=abs(dot(normalize(vViewPosition),normalize(vNormal)));
      if(uPearl>0.) diffuseColor.rgb=mix(diffuseColor.rgb,uCol2,uPearl*pow(1.-fdv,1.6));
      vec3 fr=vec3(.5); vec3 fp=vOPos*2400.; float ff=clamp(1.7-length(fwidth(fp))*.9,0.,1.); if(uFlake>0.&&ff>0.) fr=mix(fr,flake(fp),ff); // .4 mm flakes, gone before they reach the pixel size
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.23,.2,.17),uDirt*smoothstep(.75,.0,vOPos.y)*(.35+.65*fbm(vOPos.zy*9.))*.6);
      if(uRain>.01&&gl_FrontFacing){ vec3 an=abs(vONor); bool top=an.y>.62,sd=an.x>an.z; vec2 wp=top?vOPos.xz:sd?vOPos.zy:vOPos.xy; vec3 wx=!top&&sd?vec3(0.,0.,1.):vec3(1.,0.,0.),wy=top?vec3(0.,0.,1.):vec3(0.,1.,0.); gWt=addw(beads(wp,.0085,60.,5.),beads(wp+2.3,.017,60.,23.)); if(!top) gWt=addw(runs(wp,.045,60.),gWt); gWd=wx*gWt.x+wy*gWt.y;
        float br=dot(gWt.xy,gWt.xy); diffuseColor.rgb*=1.+gWt.z*(.30*(1.-br)-.55*br*(top?1.:.5+.5*gWt.y)); } // water focuses light under the middle of a bead and leaves its edge dark
`,
    rough: `if(uCarb>.5) roughnessFactor=mix(.42,.30,cw.w); roughnessFactor=mix(roughnessFactor,.75,uDirt*smoothstep(.7,.0,vOPos.y)*.7);`,
    normal: `if(uCarb>.5){ normal=normalize(normal+(viewMatrix*vec4(0.,cw.z*.5,cw.y*.5,0.)).xyz*cw.w*.8); } else if(uFlake>0.) normal=normalize(normal+(fr-.5)*uFlake*.42);`,
    // lacquer is never optically flat: 5 mm orange peel over longer waves. It only bends the reflection of the clear coat.
    ccnormal: `{ vec3 pq=vOPos*210.; float pf=clamp(1.5-length(fwidth(pq))*.9,0.,1.); vec3 pl=vOPos*26.; float lf=clamp(1.5-length(fwidth(pl))*.9,0.,1.); vec3 pe=(vec3(vn(pq.zy),vn(pq.xz+7.),vn(pq.xy+13.))-.5)*.0115*pf+(vec3(vn(pl.zy),vn(pl.xz+3.),vn(pl.xy+5.))-.5)*.0085*lf; clearcoatNormal=normalize(clearcoatNormal+(viewMatrix*vec4(pe,0.)).xyz); }
      if(gWt.z>0.) clearcoatNormal=normalize(clearcoatNormal+(normalMatrix*gWd)*gWt.z*1.5);`,
  });
}
export function setPaint(m, hex, finish, hex2) {
  const f = FINISH[finish] || FINISH.metal, u = m.userData.u;
  if (hex === 'carbon' || hex === 'forged') { u.uCarb.value = hex === 'carbon' ? 1 : 2; u.uFlake.value = 0; u.uPearl.value = 0; m.color.set('#080808'); m.metalness = .35; m.roughness = .35; m.clearcoat = 1; m.clearcoatRoughness = finish === 'mat' ? .45 : .02; if (finish === 'mat') m.clearcoat = .35; return; }
  u.uCarb.value = 0; m.color.set(hex); m.metalness = f.metal; m.roughness = f.rough; m.clearcoat = f.cc; m.clearcoatRoughness = f.ccr; u.uFlake.value = f.flake;
  if (f.metal > .3 && f.metal < 1) m.color.multiplyScalar(1.25);
  u.uPearl.value = hex2 ? .8 : 0; if (hex2) u.uCol2.value.set(hex2);
}
/** Generic hard surface: {color|'carbon'|'forged'|'wood'|'titan', metal, rough, cc} */
export function hard(o = {}) {
  const u = { uCarb: uf(0), uIn: uf(0) };
  const m = new P({ color: o.color || 0x101010, metalness: o.metal ?? 0, roughness: o.rough ?? .4, clearcoat: o.cc ?? 0, clearcoatRoughness: .04 });
  m.userData.u = u; if (o.side) m.side = o.side;
  return patch(m, { key: 'hard', lamps: 1, cabin: 1, uniforms: u, head: `uniform float uCarb; ${CARBON}`,
    color: `if(!gl_FrontFacing) diffuseColor.rgb=vec3(.012); vec4 cw=vec4(0.); if(uCarb>.5&&uCarb<2.5){ vec2 cu=carbUV(vOPos,vONor)*(uCarb>1.5?70.:400.); cw=uCarb>1.5?forged(cu):twill(cu); diffuseColor.rgb=mix(vec3(.02),mix(vec3(.010),vec3(uCarb>1.5?.036:.048),cw.x),cw.w); }
      else if(uCarb>2.5&&uCarb<3.5){ vec3 q=vOPos*vec3(9.,9.,2.2); float g=fbm(vec2(q.x*2.+fbm(q.zy*1.4)*2.2,q.y*3.+q.z*.6)); float r=.5+.5*sin((q.y+q.x*.3+g*1.3)*34.); diffuseColor.rgb=mix(vec3(.055,.024,.011),vec3(.20,.095,.042),r*.6+g*.4); }
      else if(uCarb>4.5){ vec2 q=carbUV(vOPos,vONor)*vec2(430.,496.); q.x+=mod(floor(q.y),2.)*.5; float fd=clamp(1.5-max(fwidth(q.x),fwidth(q.y))*1.6,0.,1.); diffuseColor.rgb*=1.-.93*mix(.32,smoothstep(.37,.29,length(fract(q)-.5)),fd); }
      else if(uCarb>3.5){ float t=clamp(vOPos.z*5.5+.5,0.,1.); vec3 a=vec3(.60,.57,.53),b=vec3(.46,.32,.42),c=vec3(.24,.30,.46),d=vec3(.60,.50,.33); diffuseColor.rgb=t<.33?mix(c,b,t*3.):t<.66?mix(b,d,(t-.33)*3.):mix(d,a,(t-.66)*3.); }`,
    normal: `if(uCarb>.5&&uCarb<2.5) normal=normalize(normal+(viewMatrix*vec4(0.,cw.z*.5,cw.y*.5,0.)).xyz*cw.w*.8);` });
}
export function setHard(m, c, bodyHex) {
  const k = c.c === 'body' ? bodyHex : c.c, id = { carbon: 1, forged: 2, wood: 3, titan: 4 }[k] || 0;
  m.userData.u.uCarb.value = id;
  if (id === 1 || id === 2) { m.color.set('#0a0a0a'); m.metalness = .35; m.roughness = .34; m.clearcoat = c.r > .5 ? .25 : 1; m.clearcoatRoughness = c.r > .5 ? .5 : .03; }
  else if (id === 3) { m.color.set('#fff'); m.metalness = 0; m.roughness = .55; m.clearcoat = .15; m.clearcoatRoughness = .4; }
  else if (id === 4) { m.color.set('#fff'); m.metalness = 1; m.roughness = .22; m.clearcoat = 0; }
  else { m.color.set(k || '#0a0a0b'); m.metalness = c.m ?? 0; m.roughness = c.r ?? .35; m.clearcoat = (c.m ?? 0) > .5 ? 0 : 1; m.clearcoatRoughness = .04; }
}
/** Leather / alcantara with triplanar grain, optional quilting. mode: 0 plain 1 diamond 2 honeycomb 3 perforated 4 alcantara 5 sport stripes */
export function leather(o = {}) {
  const u = { tTriN: uf(TX.leatherN), tTriR: uf(TX.leatherR), uTri: uf(o.scale || 5), uMode: uf(o.mode || 0), uStitch: uf(new THREE.Color('#a01010')), uAccent: uf(new THREE.Color('#a01010')), uAtlas: uf(o.atlas ? 1 : 0), uAlc: uf(0), uIn: uf(0), uDuo: uf(new THREE.Vector3(9, 9, 0)) };
  const m = new P({ color: o.color || 0x2b2b2d, roughness: .55, metalness: 0, sheen: .25, sheenRoughness: .5, sheenColor: new THREE.Color(.25, .25, .25), map: o.map || null });
  m.userData.u = u; if (o.side) m.side = o.side;
  return patch(m, { key: 'leather' + (o.map ? 'M' : ''), cabin: 1, uniforms: u,
    head: `${TRI} uniform float uMode,uAtlas,uAlc; uniform vec3 uStitch,uAccent,uDuo;
      // quilting: x = groove depth, yz = tilt, w = stitch
      vec4 quilt(vec3 p, vec3 n, float mode){ if(mode<.5||mode>3.5) return vec4(0.); vec3 a=abs(n); vec2 q=a.y>.75?p.xz:(a.z>a.x?p.xy:p.zy); if(a.x>.8) return vec4(0.);
        if(mode<1.5){ vec2 r=vec2(q.x+q.y,q.x-q.y)*23.; vec2 f=fract(r)-.5; vec2 d=.5-abs(f); float g=min(d.x,d.y); float s=smoothstep(.10,.0,g); float w=step(g,.043)*step(.022,g)*step(.34,fract((d.x<d.y?r.y:r.x)*9.)); vec2 t=d.x<d.y?vec2(sign(f.x),sign(f.x)):vec2(sign(f.y),-sign(f.y)); return vec4(s,t*s*.55+vec2(f.x+f.y,f.x-f.y)*.28,w); }
        if(mode<2.5){ vec2 r=q*25.; const vec2 s=vec2(1.,1.732); vec2 ha=mod(r,s)-s*.5, hb=mod(r-s*.5,s)-s*.5; vec2 g=dot(ha,ha)<dot(hb,hb)?ha:hb; vec2 ag=abs(g); float d=.5-max(dot(ag,normalize(s)),ag.x); float e=smoothstep(.09,.0,d); vec2 t=normalize(g+1e-4)*e*.6+g*.3; return vec4(e,t,step(d,.05)*step(.018,d)*step(.4,fract(atan(g.y,g.x)*6.))); }
        vec2 r=q*210.; vec2 c=mod(floor(r).yx,2.)*0.; vec2 f=fract(r+vec2(mod(floor(r.y),2.)*.5,0.))-.5; float h=smoothstep(.26,.16,length(f)); return vec4(h,0.,0.,0.); }`,
    color: `vec3 base=diffuse; float isAcc=0.;
      #ifdef USE_MAP
      { vec3 tx=sampledDiffuseColor.rgb; float sat=max(tx.r,max(tx.g,tx.b))-min(tx.r,min(tx.g,tx.b)); float red=smoothstep(.12,.3,tx.r-max(tx.g,tx.b)); float l=dot(tx,vec3(.333));
        base=mix(diffuse*clamp(l/.021,.35,1.6),vec3(l),smoothstep(.16,.3,l)); base=mix(base,uAccent*.82,red); isAcc=red; if(sat>.2&&red<.5) base=tx;
        // rows of stitches at the edge of the atlas: thread in the chosen colour, round and slightly shaded. Too coarse on the sun visor, which only has a plain hem.
        if(uAtlas>.5&&fract(vMapUv.y)<.084){ float th=smoothstep(.10,.42,l); vec3 lea=diffuse, cv=(uCarInv*vec4(vWPos,1.)).xyz; if(uIn>.5&&cv.z>.05&&cv.y>.9) th=0.; base=mix(lea*(1.-.35*smoothstep(.03,.10,l)*(1.-th)),uStitch*(.42+.40*smoothstep(.42,.85,l)),th); isAcc=th; } }
      #endif
      vec4 ql=quilt(vOPos,vONor,uMode); ql*=1.-isAcc; if(uIn>.5){ vec3 cq=(uCarInv*vec4(vWPos,1.)).xyz; if(cq.z>.18&&cq.y>.8) ql=vec4(0.); } // seats are quilted, sun visors are not
      float tw=clamp(1.4-length(fwidth(vOPos))*160.,0.,1.);
      if(uMode>4.5){ float s=smoothstep(.05,.052,abs(abs(vOPos.x)-.375)); vec3 st=mix(uAccent,base,smoothstep(.018,.0185,abs(abs(abs(vOPos.x)-.375)-.035))); if(vONor.z>.2||vONor.y>.6) base=st; }
      base*=1.-ql.x*(uMode>2.5?.8:.45); base=mix(base,uStitch*.72,ql.w*step(uMode,2.5)*tw);
      // two tones: above the belt line and on top of the dashboard, black leather that does not shine in the windscreen
      if(uDuo.z>.5){ vec3 cv=(uCarInv*vec4(vWPos,1.)).xyz; float a=max(cv.y-uDuo.y,min(cv.y-uDuo.x,cv.z-.34)),w=fwidth(a)+1e-5,k=smoothstep(-w,w,a); base=mix(base,vec3(.0135)*(isAcc>.5?6.:1.)*(1.-ql.x*.3),k); }
      diffuseColor.rgb=base; `,
    rough: `float lr=triR(normalize(vONor),vOPos*uTri); roughnessFactor=mix(clamp(lr*.75+.22,.3,.85),.95,uAlc);`,
    normal: `{ vec3 on=normalize(vONor); float k=mix(1.15,.35,uAlc); vec3 tn=triNormal(on,vOPos*uTri,k); if(ql.x+abs(ql.y)+abs(ql.z)>0.){ vec3 a=abs(on); vec3 t=a.y>.75?vec3(ql.y,0.,ql.z):(a.z>a.x?vec3(ql.y,ql.z,0.):vec3(0.,ql.z,ql.y)); tn=normalize(tn-t*(uMode>2.5?0.:1.)*.75); }
      vec3 vv=normalize(normalMatrix*tn); if(dot(vv,normal)>-.2) normal=vv*1.; }`,
  });
}
export function setLeather(m, hex, stitch, accent, mode) {
  const u = m.userData.u; m.color.set(hex); u.uStitch.value.set(stitch); u.uAccent.value.set(accent); u.uMode.value = { lisse: 0, losange: 1, nid: 2, perf: 3, alcan: 4, coque: 5 }[mode] ?? 0; u.uAlc.value = mode === 'alcan' ? 1 : 0;
  m.sheen = mode === 'alcan' ? 1 : .25; m.sheenColor.set(hex).multiplyScalar(.6).addScalar(.04);
}
/** Glass with premultiplied specular so reflections stay bright on transparent panes. */
export function glass(o = {}) {
  const m = new P({ color: o.color || 0x050607, metalness: 0, roughness: o.rough ?? .02, transparent: true, opacity: o.opacity ?? .35, envMapIntensity: 1, side: o.side ?? THREE.FrontSide, depthWrite: false });
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  // uSeat: 1 when looking out from the seat. A pane then mirrors the dark cabin, not the sky; only the drops on it still catch the light. uPane: 1 for the windscreen, cleared by the wipers.
  const u = { uSeat: uf(0) }; m.userData.u = u; if (o.rain) Object.assign(u, { uPane: uf(0), uOrg: uf(new THREE.Vector3()), uSl: uf(new THREE.Vector3(0, 1, 0)), uWp: uf([new THREE.Vector4(), new THREE.Vector4()]), uWa: uf([new THREE.Vector2(), new THREE.Vector2()]), uWt: uf(new THREE.Vector4(60, 120, 1, 0)) });
  return patch(m, { key: 'glass' + (o.rain ? 'R' : ''), lamps: 1, uniforms: u,
    head: `uniform float uSeat; float gDrop=0.;${o.rain ? `${WATER}
      uniform float uPane; uniform vec3 uOrg,uSl; uniform vec4 uWp[2],uWt; uniform vec2 uWa[2]; vec3 gW=vec3(0.),gTx,gTs;
      // seconds since a blade last went over this point
      float wiped(vec2 p,out float arc){ float t=60.; arc=0.; for(int i=0;i<2;i++){ if(float(i)>=uWt.w) break; vec2 d=p-uWp[i].xy; float r=length(d); if(r<uWp[i].z||r>uWp[i].w) continue; float a=(atan(d.y,-d.x)-uWa[i].x)/(uWa[i].y-uWa[i].x); if(a<0.||a>1.) continue; float f=acos(1.-2.*a)*.1591549*uWt.z,b=uWt.z-f,k=uWt.x>b?uWt.x-b:uWt.x>f?uWt.x-f:uWt.y-b; if(k<t){ t=k; arc=r; } } return t; }` : ''}`,
    normal: o.rain ? `if(uRain>.01){ vec3 bp=vOPos+uOrg; vec2 p; vec3 ts; float age=60.,arc=0.; if(uPane>.5){ p=vec2(bp.x,dot(bp,uSl)); ts=uSl; gTx=vec3(1.,0.,0.); age=wiped(p,arc); } else if(abs(vONor.x)>.55){ p=vec2(vOPos.z,vOPos.y); gTx=vec3(0.,0.,1.); ts=vec3(0.,1.,0.); } else { p=vec2(vOPos.x,vOPos.y-vOPos.z*.4); gTx=vec3(1.,0.,0.); ts=normalize(vec3(0.,.5,-.8)); }
      gTx=normalize(normalMatrix*gTx); gTs=normalize(normalMatrix*ts); gW=addw(beads(p,.0062,age,0.),beads(p+3.7,.0125,age,31.)); gW=addw(gW,beads(p+1.9,.021,age,67.)); gW=addw(runs(p,.034,age),gW);
      if(age<1.2){ float st=smoothstep(.62,.9,vn(vec2(arc*420.,floor(uTime*.7)))) * exp(-age*3.4)*.45; gW=addw(gW,vec3(.5,0.,st)); } // lines left by the lip, dry in a moment
      gDrop=gW.z; normal=normalize(normal+(gTx*gW.x+gTs*gW.y)*gDrop*.9); }` : '',
    // a drop is a small lens: it shows the surroundings upside down, with a dark rim
    out: `vec3 dro=vec3(0.); ${o.rain ? `
#ifdef USE_ENVMAP
      if(gDrop>.002){ vec3 dv=normalize(-vViewPosition),dw=inverseTransformDirection(normalize(dv-(gTx*gW.x+gTs*gW.y)*1.5),viewMatrix); float rr=dot(gW.xy,gW.xy); dro=textureLod(envMap,envMapRotation*dw,roughnessToMip(.12)).rgb*envMapIntensity*mix(1.,.22,smoothstep(.45,1.,rr)); }
#endif` : ''}
      vec3 gsp=totalSpecular*mix(1.,max(.07,gDrop*.8),uSeat); float gf=pow(1.-saturate(abs(dot(normal,normalize(vViewPosition)))),4.); float ga=mix(mix(diffuseColor.a,1.,gf*.55),.93,gDrop);`,
    outEnd: `gl_FragColor=vec4(totalDiffuse*ga*(1.-gDrop)+gsp+dro*gDrop+totalEmissiveRadiance,ga);` });
}
/** Lamp lens/emitter. Intensity is driven every frame through .emissiveIntensity */
export function emitter(color, base = 0x101010) {
  return patch(new THREE.MeshStandardMaterial({ color: base, emissive: new THREE.Color(color), emissiveIntensity: 0, roughness: .25, metalness: 0 }), { key: 'std' });
}
/** Indicator lamps: left and right are lit separately; `sweep` runs the light outwards like the RS6 sequential units. */
export function indicator() {
  const u = { uSide: uf(new THREE.Vector2()), uSweep: uf(1), uSpan: uf(new THREE.Vector2(0, 1)) }, m = emitter('#ff7a08', 0x5a3208); m.userData.u = u;
  return patch(m, { key: 'indicator', uniforms: u, head: 'uniform vec2 uSide,uSpan; uniform float uSweep;', emissive: 'totalEmissiveRadiance*=(vOPos.x>0.?uSide.x:uSide.y)*(1.-smoothstep(-.04,.04,(abs(vOPos.x)-uSpan.x)/(uSpan.y-uSpan.x)-uSweep*1.08));' });
}
export function rubber() {
  return patch(new THREE.MeshStandardMaterial({ color: 0x171718, roughness: .8 }), { key: 'rubber', lamps: 1, color: `{ float side=smoothstep(.35,.7,abs(normalize(vONor).x)); float gr=vn(vec2(atan(vOPos.y,vOPos.z)*220.,vOPos.x*260.)), du=vn(vec2(atan(vOPos.y,vOPos.z)*9.,vOPos.x*30.)); diffuseColor.rgb*=mix(.8+.5*gr,.92+.16*du,side); diffuseColor.rgb+=vec3(.010,.0095,.0085)*(1.-side)*du; /* tread: grain and road dust, sidewall: plain rubber */ }` });
}
export const cache = {};
