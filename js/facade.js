// Facades. One layout plan, written twice: `plan()` places real geometry near the road, `PLAN` (GLSL) carves the same
// openings into every wall by ray tracing them per pixel, so recesses, reveals, sun shadows and rooms have true depth.
import { THREE, TX, patch, clamp } from './core.js';

export const TYPE = { villa: 0, belle: 1, loggia: 2, punched: 3, curtain: 4 };
export const KIND = { none: 0, win: 1, french: 2, shop: 3, door: 4, garage: 5, loggia: 6, ribbon: 7 };
/** Integer hash, bit-identical to `fh()` in the shader. */
export function fh(a, b, c) { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2246822519)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return (h ^ (h >>> 16)) >>> 0; }
export const byte = (h, k) => ((h >>> k) & 255) / 255;
/** Storeys and bays of one wall. Openings never get squeezed: short walls stay blank. */
export function grid(ty, H, L) {
  let gf = ty === 0 ? 3 : ty === 1 ? 3.9 : 3.8, f = ty === 0 ? 2.95 : ty === 1 ? 3.25 : 3.05; const top = ty === 1 ? .95 : ty === 4 ? 0 : .55;
  const n = clamp(ty === 4 ? Math.max(1, Math.round((H - gf) / 3.4)) : Math.floor((H - gf - top) / f + .12), 0, 250); if (n > 0) f = Math.min((H - gf - top) / n, f * 1.22); else gf = Math.max(2.6, Math.min(gf, H - .3));
  const bays = L < [2.3, 2.2, 3.4, 2.4, 1.2][ty] ? 0 : clamp(Math.round(L / [3.5, 2.95, 6.2, 3.7, 1.5][ty]), 1, 250); return { gf, fh: f, floors: n, bays };
}
/** Height of a storey floor above the building base. */
export const level = (g, fl) => fl >= 0 ? g.gf + fl * g.fh : (fl + 1) * g.fh;
/** Opening of bay `b` on storey `fl` (-1 = ground floor). cx and cy are the centre from the bay axis and the floor level. */
export function plan(ty, sd, va, b, bays, fl, floors, bw, f) {
  const h = fh(sd, b, fl + 1), b0 = byte(h, 0), b1 = byte(h, 8), o = { h, k: 0, cx: 0, cy: 0, hx: 0, hy: 0, d: .2 }; const set = (k, w, hh, cy, d) => { o.k = k; o.hx = w / 2; o.hy = hh / 2; o.cy = cy; o.d = d; return o; };
  const door = sd % bays === b;
  if (ty === 0) {
    const w = Math.min(1.05, bw * .5);
    if (fl < 0) { if (door && b1 < .603) return set(4, 1.05, 2.15, 1.10, .16); if (b0 < .103) return o; if (b0 < .381) return set(2, Math.min(1.5, bw * .6), 2.2, 1.12, .2); if (b0 < .463 && bw > 2.9) return set(5, 2.4, 2.2, 1.11, .14); return set(1, w, 1.4, 1.62, .2); }
    if (b0 < .083) return o; if (b0 < .303) return set(2, Math.min(1.15, bw * .5), 2.15, 1.10, .2); return set(1, w, 1.4, 1.62, .2);
  }
  if (ty === 1) { if (fl < 0) return door ? set(4, 1.35, 2.85, 1.43, .28) : set(3, bw * .8, 2.8, 1.45, .3); if (b0 < .033) return o; return fl === floors - 1 && floors > 2 ? set(1, 1.05, 1.35, 1.52, .22) : set(2, 1.15, 2.25, 1.14, .24); }
  if (fl < 0) return set(3, bw * .9, 2.85, 1.47, ty === 4 ? .1 : .35);
  if (ty === 2) return set(6, bw - .22, f - .26, .24 + (f - .26) / 2, 1.5);
  if (ty === 3) return va < .45 ? set(7, bw * .62, 2.2, 1.14, .18) : set(7, bw * .84, 1.6, 1.72, .18);
  return o;
}

/** Keep an opening above the ground: `dy` is how far the ground rises over this storey's floor. */
export function fit(o, dy) { const b = o.cy - o.hy, m = o.k === 1 || o.k === 7 ? .5 : .02; if (!o.k || dy + m <= b) return o; const t = o.cy + o.hy, n = dy + m; if (t - n < 1) { o.k = 0; return o; } o.cy = (t + n) / 2; o.hy = (t - n) / 2; return o; }

/** Opening of one bay of a real wall. `dy`: how far the ground there rises over this storey's floor. Doors and shops go where the pavement is, and step down with it. */
export function opening(ty, sd, va, b, g, fl, bw, dy) { const street = fl <= 1 && dy > -1.3 && dy < .85, o = plan(ty, sd, va, b, g.bays, street ? -1 : Math.max(fl, 0), g.floors, bw, g.fh); o.h = fh(sd, b, fl + 1); o.street = street; o.drop = street && dy < 0 && o.k > 1 && o.k < 6 ? dy : 0; o.cy += o.drop; return fit(o, dy); }

const PLAN = `
uint fh(uint a,uint b,uint c){ uint h=a*374761393u+b*668265263u+c*2246822519u; h=(h^(h>>13))*1274126177u; return h^(h>>16); }
float fb(uint h,int k){ return float((h>>k)&255u)/255.; }
struct Op{ int k; float cy; vec2 hs; float d; uint h; };
Op mk(uint h,int k,float w,float hh,float cy,float d){ return Op(k,cy,vec2(w,hh)*.5,d,h); }
Op plan(int ty,uint sd,float va,int b,int bays,int fl,int floors,float bw,float f){
  uint h=fh(sd,uint(b),uint(fl+1)); float b0=fb(h,0),b1=fb(h,8); Op o=mk(h,0,0.,0.,0.,.2); if(bays==0) return o; bool door=int(sd%uint(bays))==b;
  if(ty==0){ float w=min(1.05,bw*.5);
    if(fl<0){ if(door&&b1<.603) return mk(h,4,1.05,2.15,1.10,.16); if(b0<.103) return o; if(b0<.381) return mk(h,2,min(1.5,bw*.6),2.2,1.12,.2); if(b0<.463&&bw>2.9) return mk(h,5,2.4,2.2,1.11,.14); return mk(h,1,w,1.4,1.62,.2); }
    if(b0<.083) return o; if(b0<.303) return mk(h,2,min(1.15,bw*.5),2.15,1.10,.2); return mk(h,1,w,1.4,1.62,.2); }
  if(ty==1){ if(fl<0){ if(door) return mk(h,4,1.35,2.85,1.43,.28); return mk(h,3,bw*.8,2.8,1.45,.3); } if(b0<.033) return o; if(fl==floors-1&&floors>2) return mk(h,1,1.05,1.35,1.52,.22); return mk(h,2,1.15,2.25,1.14,.24); }
  if(fl<0) return mk(h,3,bw*.9,2.85,1.47,ty==4?.1:.35);
  if(ty==2) return mk(h,6,bw-.22,f-.26,.24+(f-.26)*.5,1.5);
  if(ty==3&&va<.45) return mk(h,7,bw*.62,2.2,1.14,.18); if(ty==3) return mk(h,7,bw*.84,1.6,1.72,.18);
  return o; }
void fit(inout Op o,float dy){ float b=o.cy-o.hs.y,m=o.k==1||o.k==7?.5:.02; if(o.k==0||dy+m<=b) return; float t=o.cy+o.hs.y,n=dy+m; if(t-n<1.){ o.k=0; return; } o.cy=(t+n)*.5; o.hs.y=(t-n)*.5; }`;

const HEAD = `
uniform sampler2D tP,tPn,tSt,tStn;
flat varying vec4 vF; flat varying vec4 vG; flat varying vec2 vE; flat varying vec3 vC; flat varying vec4 vD; flat varying vec3 vWN; varying vec2 vS;
${PLAN}
// surface under the pixel, filled by facade(): albedo, normal, emission, roughness, direct light share, sky share, glass
vec3 gA,gN,gE; float gR,gS,gO,gGl;
float cv(float d,float w,float p){ return clamp((w-d)/p+.5,0.,1.); } // antialiased band of half width w around d=0
// louvred shutter panel, p from its centre
vec3 louvre(vec2 p,vec2 hs,vec3 col,vec2 px,out float tilt){ vec2 e=hs-abs(p); float fr=1.-step(.055,min(e.x,e.y)); fr=max(fr,cv(abs(p.y+hs.y*.08),.045,px.y)); float lod=smoothstep(.045,.012,px.y); float s=fract(p.y/.058); tilt=(1.-fr)*lod*.75; float g=mix(.74,mix(.38,1.08,smoothstep(.0,.55,s)),lod); return col*mix(g,1.,fr); }
// the room behind a pane: p on the pane from the bay axis, y above the floor
vec3 room(vec3 d,vec2 p,float fhgt,uint h,float shop,vec2 hs,float cy,out float lamp){
  vec3 sz=vec3(3.9,min(fhgt-.25,3.4),mix(4.2,6.5,shop)); vec3 o=vec3(p.x+sz.x*.5,clamp(p.y+cy,.02,sz.y-.02),0.); vec3 dd=vec3(abs(d.x)<1e-3?1e-3:d.x,abs(d.y)<1e-3?1e-3:d.y,max(d.z,.03));
  vec3 t=vec3(((dd.x>0.?sz.x:0.)-o.x)/dd.x,((dd.y>0.?sz.y:0.)-o.y)/dd.y,sz.z/dd.z); float k=min(t.x,min(t.y,t.z)); vec3 q=o+dd*k; float r=fb(h,16),r2=fb(h,24);
  vec3 wc=mix(mix(vec3(.60,.55,.47),vec3(.52,.56,.58),step(.5,r)),vec3(.62,.60,.57),step(.75,r)); vec3 c=wc; lamp=0.;
  if(k==t.y){ if(dd.y>0.){ c=vec3(.70); vec2 l=q.xz-vec2(sz.x*.5,sz.z*.45); lamp=smoothstep(.30,.22,length(l)); if(shop>.5) lamp=smoothstep(.10,.06,abs(fract(q.z/1.3)-.5)*1.3)*step(abs(q.x-sz.x*.5),1.5); } else { float pl=.8+.2*step(.04,fract(q.x/.14)); c=mix(vec3(.30,.19,.11)*pl,vec3(.42,.40,.37),step(.6,r2)); } }
  else if(k==t.z){ float u=q.x/sz.x; if(shop>.5){ float sh=step(.12,fract(q.y/.45)); vec2 id=vec2(floor(q.x/.19),floor(q.y/.45)); float bx=step(.18,fract(q.x/.19))*step(fract(q.y/.45),.35+.55*h12(id+r*40.)); c=mix(wc*.7,mix(vec3(.16,.10,.06),mix(vec3(.34,.30,.25),.5*fract(vec3(.61,.37,.83)*(h12(id+r*9.)*17.)),.35),bx*sh),step(q.y,2.05)); }
    else { float pic=step(abs(u-.35-.3*r2),.13)*step(abs(q.y-1.65),.32); float fr=step(abs(u-.35-.3*r2),.115)*step(abs(q.y-1.65),.27); c=mix(c,mix(vec3(.05),mix(vec3(.16,.26,.34),vec3(.50,.30,.18),r),fr),pic); c=mix(c,vec3(.20,.17,.15),step(q.y,.78)*step(abs(u-.5),.28)*step(.3,r2)); } }
  c*=mix(.30,1.,exp(-q.z*mix(.42,.22,shop)));
  return c; }
void facade(){
  int ty=int(vF.x+.5); uint sd=uint(vF.y+.5); float H=vF.z,L=vF.w,va=vD.w; int bays=int(vG.x+.5); float gf=vG.y,fhg=vG.z; int floors=int(vG.w+.5);
  vec3 T=vec3(-vWN.z,0.,vWN.x),V=normalize(vWPos-cameraPosition); vec3 d=vec3(dot(V,T),V.y,max(-dot(V,vWN),.03)); vec3 sl=vec3(dot(uSunDir,T),uSunDir.y,dot(uSunDir,vWN)); float sz=max(sl.z,.04);
  float x=vS.x,y=vS.y,cd=length(vViewPosition); vec2 px=max(fwidth(vS),vec2(1e-4)); float pm=max(px.x,px.y),lod=smoothstep(.30,.07,pm),far=smoothstep(.5,1.5,pm);
  float rb=fract(vF.y*.0137);
  if(uLite>.5){ // reflections and mirrors: wall colour, windows as one darker tone, bands of the storeys
    float cov=L>2.&&bays>0?.34:.0,by=fract((y-gf)/fhg); gA=vC*.95; gR=.9; gN=vec3(0.); gS=1.; gO=1.; gGl=0.; gE=vec3(0.); float in1=step(.3,by)*step(by,.85)*step(abs(fract(x/max(L/max(float(bays),1.),.5))-.5),.27)*step(y,gf+float(floors)*fhg)*step(.5,float(bays)); gA=mix(gA,vec3(.05,.055,.06),mix(in1,cov,smoothstep(.25,1.,pm))*.85); gE=in1*vec3(1.,.72,.42)*uNight*.35*step(.5,fract(sin(float(int(x/max(L/max(float(bays),1.),.5)))*12.9+floor((y-gf)/fhg)*78.2+vF.y)*43758.5)); return; }
  // ---- wall finish
 vec2 tu=vec2(x,y)*.5+rb*7.; vec3 pt=texture2D(tP,tu).rgb/vec3(.408,.367,.352); float nk=smoothstep(70.,8.,cd); vec2 gx=dFdx(vS)*exp2(uMip),gy=dFdy(vS)*exp2(uMip); vec3 pn=vec3(0.,0.,1.); if(nk>0.) pn=textureGrad(tPn,tu,gx*.5,gy*.5).xyz*2.-1.;
  float blot=fbm(vec2(x*.32+rb*70.,y*.21)); vec3 trim=mix(vC,vec3(.72,.69,.62),.62); vec3 wall=vC*mix(vec3(1.),pt,.62)*mix(.86,1.06,blot);
  float run=fbm(vec2(x*5.2+rb*31.,y*.24)),foot=fbm(vec2(x*1.7,y*2.1+rb*9.)),dirt=vn(vec2(x*2.3,rb*50.)); wall*=1.-.26*smoothstep(.45,.85,run)*smoothstep(H*.55,H,y)-.20*smoothstep(1.7,0.,y)*foot; gR=.9; gN=vec3(pn.x,pn.y,0.)*.55*nk; gS=1.; gO=1.; gGl=0.; gE=vec3(0.);
  float jn=0.; bool ground=y<gf;
  if(ty==1){
    if(ground){ float row=floor(y/.44),jy=abs(fract(y/.44)-.5)*.44,ox=x/1.02+mod(row,2.)*.5,jx=abs(fract(ox)-.5)*1.02; float j=max(cv(.22-jy,.016,px.y),cv(.51-jx,.016,px.x)); vec3 st=textureGrad(tP,vec2(x,y)*.33+.3,gx*.33,gy*.33).rgb/vec3(.408,.367,.352); wall=mix(trim,vC,.25)*st*(.92+.16*h12(vec2(floor(ox),row)+rb*50.)); jn=j*lod; wall*=1.-.55*jn; gN.y+=lod*.35*(smoothstep(.17,.205,jy)*(fract(y/.44)<.5?-1.:1.)); gN.x+=lod*.35*(smoothstep(.46,.495,jx)*(fract(ox)<.5?-1.:1.)); }
    else { float row=floor((y-gf)/.42),qx=mod(row,2.)<.5?.62:.40,ex=min(x,L-x); if(L>4.&&ex<qx&&va>.28){ float j=max(cv(.21-abs(fract((y-gf)/.42)-.5)*.42,.014,px.y),cv(abs(ex-qx),.012,px.x)); wall=trim*pt*(1.-.45*j*lod); }
      float bandy=fract((y-gf)/fhg)*fhg; if(va>.55&&y<gf+float(floors)*fhg) wall=mix(wall,trim*pt,cv(abs(bandy-.02),.07,px.y)); }
    float fz=y-(H-.62); if(fz>0.) wall=mix(wall,trim*pt,smoothstep(0.,px.y,fz)); wall=mix(wall,trim*pt*1.04,cv(abs(y-gf),.13,px.y));
  } else if(ty==0){ if(va<.52){ float e=.55+.10*dirt; float k=cv(y,e,px.y); if(k>0.){ vec2 su=vec2(x,y)*.5; vec3 sn=textureGrad(tStn,su,gx*.5,gy*.5).xyz*2.-1.; wall=mix(wall,textureGrad(tSt,su,gx*.5,gy*.5).rgb*1.05,k); gN=mix(gN,vec3(sn.xy,0.)*nk,k); } } }
  else if(ty==3){ float bandy=ground?gf-y:fract((y-gf)/fhg)*fhg; wall=mix(wall,trim*pt*.98,cv(abs(bandy),.11,px.y)*(1.-step(.62,va))); }
  // ---- opening under this pixel
  float bw=L/max(float(bays),1.); int bay=clamp(int(x/bw),0,max(bays-1,0)),fl=ground?-1:int((y-gf)/fhg); float fy=ground?y:y-gf-float(fl)*fhg; if(y<0.){ fl=-1-int(ceil(-y/fhg)); fy=y-float(fl+1)*fhg; } bool low=fl<-1,in0=bays>0&&fl<floors; float dy=mix(vE.x,vE.y,(float(bay)+.5)/float(max(bays,1)))-(fl<0?float(fl+1)*fhg:gf+float(fl)*fhg); if(low) ground=false;
  bool street=fl<=1&&dy>-1.3&&dy<.85; Op o=plan(ty,sd,va,bay,bays,street?-1:max(fl,0),floors,bw,fhg); o.h=fh(sd,uint(bay),uint(fl+1)); if(street&&dy<0.&&o.k>1&&o.k<6) o.cy+=dy; fit(o,dy); vec2 q=vec2(x-(float(bay)+.5)*bw,fy-o.cy); float b2=fb(o.h,16),b3=fb(o.h,24); vec2 e=abs(q)-o.hs; float m=max(e.x,e.y); gA=wall;
  if(ty==4&&!ground&&bays>0){ // curtain wall: reflective units, opaque spandrels
    vec2 cm=vec2(min(fract(x/bw),1.-fract(x/bw))*bw,min(fy,fhg-fy)); float mu=max(cv(cm.x,.03,px.x),cv(cm.y,.03,px.y)); float sp=step(fy,.85); uint ph=fh(sd,uint(bay),uint(fl+7)); gN=vec3(fb(ph,0)-.5,fb(ph,8)-.5,0.)*.012; float lamp; vec3 rc=room(d,vec2(q.x,fy),fhg,ph,0.,vec2(1.),0.,lamp); vec3 tint=mix(vec3(.015,.03,.035),vec3(.02,.022,.026),va);
    gA=mix(mix(tint,tint*2.6,sp),vec3(.10),mu*lod); gR=mix(.05,.35,mu*lod); gGl=1.-mu*lod; float on=step(.47,fb(ph,16)); gE=rc*(1.-sp)*(1.-mu)*mix(vec3(.05)*uSunCol.g,vec3(1.,.86,.64)*(rc*.8+lamp*3.)*on,uNight); return; }
  if(in0&&o.k>0&&m<0.){
    bool shut=(o.k==1||o.k==2)&&ty<2&&b3<.17; float D=shut?.05:o.d; if(o.k==3&&b3<.13) D=.10; vec2 dx=d.xy/d.z,lim=o.hs; float slab=0.;
    if(o.k==6){ // balcony parapet stands in the wall plane
      float ry=q.y+o.hs.y; float hr=cv(abs(ry-1.05),.028,px.y); if(va>=.38&&va<.70&&ry<1.05){ gA=trim*pt; gA*=1.-.25*cv(ry,.05,px.y); return; }
      if(hr>.5){ gA=vec3(.55); gR=.3; return; } if(va>=.70&&ry<1.05){ float c=cv(abs(fract(q.x/.115)-.5)*.115,.010,px.x); if(c>.5&&pm<.05){ gA=vec3(.16,.17,.18); gR=.4; return; } } }
    vec2 p=q+dx*D; vec3 n=vec3(0.); float z=D; bool back=all(lessThan(abs(p),lim));
    if(!back){ vec2 s=sign(dx),t=(s*lim-q)/(dx+s*1e-5); if(t.x<t.y){ z=t.x; n=vec3(-s.x,0.,-1.); } else { z=t.y; n=vec3(0.,-s.y,-1.); } p=q+dx*z; }
    vec2 so=lim-abs(p+sl.xy*(z/sz)); vec2 pen=vec2(z*.014+.004)+px*.7; vec2 lit=smoothstep(-pen,pen,so); gS=lit.x*lit.y*step(0.,sl.z); vec2 ed=lim-abs(p); gO=mix(1.,.42,clamp(z/(z+min(lim.x,lim.y)*.9)*1.55,0.,1.))*(1.-.38*exp(-min(ed.x,ed.y)/(.05+D*.22)));
    gN=n; gA=ty==2?mix(vC,vec3(.80),.35)*pt:trim*pt; gR=.88; vec3 metalc=va<.34?vec3(.055,.06,.065):va<.72?vec3(.62,.61,.58):vec3(.17,.12,.09); vec3 sash=ty<2?mix(vec3(.74,.72,.66),vD.rgb,step(.72,va)):metalc;
    if(o.k==6&&!back&&n.y>.5) gA=mix(vec3(.46,.40,.33),vec3(.50),va)*mix(.72,1.,step(.02,min(fract((p.x)/.6)*.6,fract(z/.6)*.6)));
    if(!back&&n.y>.5&&o.k<3) gA=trim*.95;
    if(back){ gN=vec3(0.);
      if(shut){ float tl; vec2 h2=vec2(lim.x*.5,lim.y); float sx=sign(p.x); gA=louvre(vec2(abs(p.x)-h2.x,p.y),h2-.012,vD.rgb,px,tl)*(1.-.7*cv(abs(p.x),.007,px.x)); gN=vec3(0.,tl,0.); gR=.62; gO=max(gO,.8); }
      else if(o.k==4){ vec2 h2=lim; float tr=ty==1?.62:0.; float gl=ty==1?step(h2.y-tr+.06,p.y)*step(abs(p.x),h2.x-.07)*step(p.y,h2.y-.07):0.; vec2 dp=vec2(abs(p.x),p.y+tr*.5); float leaf=ty==1?h2.x*.5:h2.x; vec2 c=vec2(ty==1?abs(p.x)-leaf:p.x,p.y+tr*.5); vec2 r=vec2(leaf-.13,(h2.y-tr*.5)*.5-.13); float yy=abs(abs(c.y)-(h2.y-tr*.5)*.5); float pane=max(abs(c.x)-r.x,yy-r.y); gA=vD.rgb*mix(.82,1.,smoothstep(0.,.02,abs(pane)))*(1.-.6*cv(abs(p.x),ty==1?.006:0.,px.x)); gN.y=lod*.4*(cv(abs(pane),.015,px.y))*sign(c.y); gR=.42; if(gl>.5){ gA=vec3(.02); gR=.06; gGl=1.; } if(length(vec2(p.x-(ty==1?.09:h2.x-.12),p.y+.12))<.035) { gA=vec3(.55,.42,.18); gR=.25; } }
      else if(o.k==5){ float pf=fract((p.y+lim.y)/.55)*.55; gA=mix(vec3(.70,.69,.66),vD.rgb,step(.55,b2))*(1.-.45*cv(min(pf,.55-pf),.007,px.y)); gR=.45; }
      else if(o.k==3&&b3<.13){ float s=fract(p.y/.09); float l2=smoothstep(.06,.02,px.y); gA=vec3(.50,.51,.51)*mix(.86,mix(.62,1.05,s),l2); gN.y=(s-.5)*.8*l2; gR=.5; gO=max(gO,.7); }
      else { // glazed: frame, bars, panes, then the room
        vec2 hw=lim; float xo=0.; bool pane=true; if(o.k==6){ float w=min(lim.x*.62,1.75); xo=(b2<.5?-1.:1.)*(lim.x-w-.35); hw=vec2(w,1.09); vec2 c=vec2(p.x-xo,p.y+lim.y-1.10); if(abs(c.x)>hw.x||abs(c.y)>hw.y){ pane=false; gA=mix(vC,vec3(.78),.3)*pt; } else p=c; }
        if(pane){ vec2 f=hw-abs(p); float fw=o.k==3?.045:.052; float fr=max(cv(f.x,fw,px.x),cv(f.y,fw,px.y));
          if(o.k==1||o.k==2){ fr=max(fr,cv(abs(p.x),.042,px.x)); float ty1=ty==1&&o.k==2?hw.y-.52:1e3; fr=max(fr,cv(abs(p.y-ty1),.035,px.y)); float n1=o.k==2?3.:2.; if(ty==0||va<.5){ float gy=abs(fract((p.y+hw.y)/(2.*hw.y)*n1+.5)-.5)*2.*hw.y/n1; fr=max(fr,cv(gy,.014,px.y)*lod); } if(o.k==2) fr=max(fr,cv(p.y+hw.y,.30,px.y)*step(.35,va)*.999); }
          else if(o.k==3){ float n1=max(2.,floor(hw.x*2./1.35)); float gx=abs(fract((p.x+hw.x)/(2.*hw.x)*n1+.5)-.5)*2.*hw.x/n1; fr=max(fr,cv(gx,.026,px.x)); fr=max(fr,cv(abs(p.y-hw.y+.62),.03,px.y)); fr=max(fr,cv(p.y+hw.y,.22,px.y)); }
          else { float n1=o.k==6?2.:max(2.,floor(hw.x*2./1.15)); float gx=abs(fract((p.x+hw.x)/(2.*hw.x)*n1+.5)-.5)*2.*hw.x/n1; fr=max(fr,cv(gx,.032,px.x)); }
          float bl=ty>=2&&b3>.45?(b3-.45)*1.7*2.*hw.y*step(b2,.8):0.; float blind=step(hw.y-p.y,bl)*(o.k==3?0.:1.); float lamp; float shop=o.k==3?1.:0.; float cyy=o.k==6?1.10:o.cy; vec3 rc=room(d,p,ground?gf:fhg,o.h,shop,hw,cyy,lamp);
          float cur=shop>.5?0.:step(.22,b2)*step(hw.x*mix(.45,.80,fract(b2*7.)),abs(p.x))*(1.-blind); float fold=.72+.28*sin(p.x*70.+b2*9.); vec3 cc=mix(vec3(.74,.70,.62),mix(vec3(.52,.44,.36),vec3(.42,.48,.52),step(.6,b3)),step(.6,b2))*fold;
          float g=1.-fr; uint ph=o.h+uint(p.x>0.?1:0)*977u; gN=vec3(fb(ph,3)-.5,fb(ph,11)-.5,0.)*.014*g; gA=mix(mix(vec3(.010,.013,.015),sash,fr),vec3(.68,.67,.64)*(.86+.14*step(.10,fract(p.y/.05)*lod)),blind*g); gA=mix(gA,cc*.35,cur*g); gR=mix(mix(.045,.55,fr),.5,blind*g); gGl=g*(1.-blind);
          float on=step(shop>.5?.22:.50,fb(o.h,20)); vec3 warm=mix(vec3(1.,.72,.42),vec3(1.,.88,.70),b2); vec3 day=(mix(rc,cc,cur))*(.10*uSunCol.g*(.35+.65*gS)+.035)*mix(1.,1.7,shop); vec3 nig=mix(rc*rc*1.5,cc*cc*.45,cur)*warm*on*mix(.34+.30*fb(o.h,9),.95,shop)+warm*on*lamp*2.6; nig+=on*blind*warm*.16; gE=mix(day,nig,uNight)*g*(1.-blind*.6*(1.-uNight)); gE*=mix(1.,.9,far); } } }
    if(o.k==6){ float ry=q.y+o.hs.y; if(va<.38&&ry<1.05){ gA=mix(gA,vec3(.30,.42,.42),.22); gE*=.8; gGl=max(gGl,.6); gR=mix(gR,.06,.75); gN*=.3; } if(va>=.70&&ry<1.05&&pm>=.05) gA=mix(gA,vec3(.16),.17);
      if(fb(o.h,20)>.78){ float drop=.55+.5*b2; if(o.hs.y-q.y<drop){ float st=step(.5,fract(q.x/.32)); gA=mix(vec3(.80,.77,.70),vD.rgb,st*step(.4,va)); gN=vec3(0.,.35,0.); gS=1.; gO=1.; gR=.85; gE=gA*uSunCol*.05*(1.-uNight); gGl=0.; } } }
  } else if(in0&&o.k>0){ // wall around the opening
    float sur=ty==1&&!ground?.15:(ty==0&&va>.40?.11:0.); if(sur>0.&&o.k!=5){ float s=cv(m,sur,pm); gA=mix(gA,trim*pt*1.03,s); gA*=1.-.35*cv(abs(m-sur),.012,pm)*lod; }
    if((o.k==1||(o.k==2&&ty<2))&&bw>o.hs.x*4.+.18&&(ty==1||b2<.86)&&b3>=.17){ vec2 h2=vec2(o.hs.x*.5,o.hs.y); vec2 c=vec2(abs(q.x)-o.hs.x-h2.x-.03,q.y); if(abs(c.x)<h2.x&&abs(c.y)<h2.y){ float tl; gA=louvre(c,h2,vD.rgb,px,tl); gN=vec3(0.,tl,0.); gR=.62; } }
  }
  // cornice and slab shadows for facades too far for real geometry
  float drop=(ty==1?.50:ty==0?.42:.0)*max(sl.y,0.)/sz; gS*=1.-smoothstep(0.,.06+pm,y-(H-.12-drop))*step(.001,drop)*step(0.,sl.z);
  if(far>0.&&in0&&o.k>0&&ty!=2){ float cover=4.*o.hs.x*o.hs.y/(bw*(ground?gf:fhg)); gA=mix(gA,mix(wall,vec3(.05,.055,.06),clamp(cover,0.,.8)*.85),far*.75); }
}`;

/** The wall material. Attributes: aF (seed, height, length), aE (ground at both ends, from the base), aI (type, bays, storeys), aC wall colour (square root), aD shutter colour (square root) + variant. */
export function facadeMaterial() {
  return patch(new THREE.MeshStandardMaterial({ roughness: .9, metalness: 0 }), { key: 'facade2', uniforms: { tP: { value: TX.plaster2_d }, tPn: { value: TX.plaster2_n }, tSt: { value: TX.ashlar_d }, tStn: { value: TX.ashlar_n } },
    vhead: `attribute vec3 aF; attribute vec2 aE; attribute vec4 aI; attribute vec4 aC; attribute vec4 aD; flat varying vec4 vF; flat varying vec4 vG; flat varying vec2 vE; flat varying vec3 vC; flat varying vec4 vD; flat varying vec3 vWN; varying vec2 vS;`,
    vend: `{ int ty=int(aI.x+.5); float n=aI.z,H=aF.y; float g=ty==0?3.:ty==1?3.9:3.8,f=ty==0?2.95:ty==1?3.25:3.05,tp=ty==1?.95:ty==4?0.:.55; if(n>.5) f=min((H-g-tp)/n,f*1.22); else g=max(2.6,min(g,H-.3)); vF=vec4(aI.x,aF.x,H,aF.z); vG=vec4(aI.y,g,f,n); vE=aE; vC=aC.rgb*aC.rgb; vD=vec4(aD.rgb*aD.rgb,aD.a); vS=uv; vWN=normalize(normal); }`,
    head: HEAD, color: 'facade(); diffuseColor.rgb=gA*mix(1.,.80,uWet*step(gGl,.5));', rough: 'roughnessFactor=mix(gR,gR*.75,uWet);',
    normal: `{ vec3 tg=vec3(-vWN.z,0.,vWN.x); vec3 wn=gN.z<-.5?tg*gN.x+vec3(0.,gN.y,0.):normalize(vWN+tg*gN.x+vec3(0.,gN.y,0.)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }`,
    emissive: 'totalEmissiveRadiance+=gE; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.70,.40)*.16*uNight*smoothstep(9.,0.,vS.y)*gO;',
    after: `{ float day=1.-uNight; reflectedLight.directDiffuse*=mix(1.,gS,day); reflectedLight.directSpecular*=mix(1.,gS,day); float gr=mix(.62,1.,smoothstep(0.,12.,vS.y)); reflectedLight.indirectDiffuse*=gO*gr; reflectedLight.indirectSpecular*=mix(gO,mix(1.,.75,1.-gO)*2.1,gGl)*mix(gr,1.,.4); }` });
}
