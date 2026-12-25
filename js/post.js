// HDR pipeline. The scene renders at an internal size with a sub-pixel jitter; the temporal pass gathers
// those samples into a native-resolution image (up to 4K), so a still view converges to a supersampled picture.
//   scene (MSAA, internal) -> occlusion + contact shadows, reflections, scattered light (half internal) -> merge -> temporal resolve (native) -> bloom -> composite -> sharpen
import { THREE, Q, G, clamp, damp, lerp } from './core.js';
import { ssr, volume, merge } from './screenfx.js';
const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const mk = (fs, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...o });
const u = (v) => ({ value: v });
// Reversible range compression: bright pixels cannot dominate a filter, so highlights stay free of jaggies.
const TMX = `vec3 tmx(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))); } vec3 itm(vec3 c){ c=clamp(c,0.,.9985); return c/(1.-max(c.r,max(c.g,c.b))); }`;
const DEPTH = `uniform sampler2D tDepth; uniform mat4 uPI; uniform float uRev;
vec3 vpos(vec2 uv){ vec2 sz=vec2(textureSize(tDepth,0)); uv=(floor(uv*sz)+.5)/sz; float d=texture2D(tDepth,uv).x; vec4 p=uPI*vec4(uv*2.-1., uRev>.5?d:d*2.-1., 1.); return p.xyz/p.w; }`;

const SHUTTER = .0085; // seconds the shutter stays open, whatever the picture rate: at 240 per second the blur spans two pictures
export class Post {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.mesh = new THREE.Mesh(tri, null); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
    this.rev = renderer.capabilities.reversedDepthBuffer ? 1 : 0; this.w = this.h = 0; this.prevVP = new THREE.Matrix4(); this.first = true; this.exposure = 1; this.opt = { mblur: 0, dof: 0, grain: 0, lens: 0 }; /* set from the player's options */ this.world = null; /* lamps, exhaust heat and wheels of the driven car */ this.fx = { slow: 0, blur: 1, vig: .16, sat: 1.06, con: 1.04, dof: 0, focus: 5, speed: 0, fade: 1, warm: 0 };
    this.mAO = mk(`varying vec2 vUv; uniform vec2 uPx; uniform float uK,uF; uniform vec2 uProj; uniform vec4 uL; uniform mat4 uP; ${DEPTH}
      float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
      void main(){ vec2 U0=vUv+.25*uPx; vec3 p=vpos(U0); if(-p.z>900.){ gl_FragColor=vec4(1.); return; }
        vec3 r=vpos(U0+vec2(uPx.x,0.)),l=vpos(U0-vec2(uPx.x,0.)),t=vpos(U0+vec2(0.,uPx.y)),b=vpos(U0-vec2(0.,uPx.y));
        vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l, dy=abs(t.z-p.z)<abs(p.z-b.z)?t-p:p-b; vec3 n=normalize(cross(dx,dy)), v=normalize(-p);
        float rad=clamp(-p.z*.10,.10,1.6); float sr=min(rad*uProj.y/-p.z*.5,.22); float a0=(ign(gl_FragCoord.xy)+uF*.618)*3.14159; float j=fract(ign(gl_FragCoord.yx+17.3)+uF*.755); float occ=0.;
        for(int i=0;i<3;i++){ float a=a0+float(i)*1.0472; vec2 d=vec2(cos(a),sin(a)); 
          vec3 sd=vec3(d,0.); vec3 od=normalize(sd-v*dot(sd,v)); vec3 ax=normalize(cross(od,v)); vec3 pn=n-ax*dot(n,ax); float pl=length(pn)+1e-4; float cn=clamp(dot(pn,v)/pl,-1.,1.); float g=sign(dot(pn,od))*acos(cn);
          float h1=-1.,h2=-1.; for(int s=1;s<=5;s++){ float k=pow((float(s)-.5+j*.8)/5.2,1.6)*sr+uPx.y*1.5; vec2 o=d*vec2(uPx.x/uPx.y,1.)*k;
            vec3 q=vpos(U0+o)-p; float ql=length(q); h1=max(h1,mix(dot(q/ql,v),-1.,clamp((ql-rad*.6)/(rad*.7),0.,1.))); q=vpos(U0-o)-p; ql=length(q); h2=max(h2,mix(dot(q/ql,v),-1.,clamp((ql-rad*.6)/(rad*.7),0.,1.))); }
          float a1=acos(clamp(h1,-1.,1.)), a2=-acos(clamp(h2,-1.,1.)); a1=g+min(a1-g,1.5708); a2=g+max(a2-g,-1.5708);
          occ+=pl*.25*((-cos(2.*a1-g)+cn+2.*a1*sin(g))+(-cos(2.*a2-g)+cn+2.*a2*sin(g))); }
        float ao=clamp(occ/3.,0.,1.); ao=mix(ao,1.,smoothstep(300.,900.,-p.z)); float cs=1.;
        // contact shadows: a short march towards the sun picks up what the shadow map is too coarse for
        if(uL.w>0.&&-p.z<90.&&dot(n,uL.xyz)>.02){ float len=clamp(-p.z*.045,.10,1.1), bi=.004-p.z*.0011, h=0.; vec3 o=p+n*bi; for(int i=0;i<12;i++){ vec3 q=o+uL.xyz*len*(float(i)+j)/12.; vec4 c=uP*vec4(q,1.); vec2 s=c.xy/c.w*.5+.5; if(min(s.x,s.y)<0.||max(s.x,s.y)>1.) break; float dz=vpos(s).z-q.z; if(dz>bi&&dz<.10+len*.35){ h=1.-float(i)/14.; break; } } cs=1.-h*uL.w*smoothstep(90.,45.,-p.z)*smoothstep(.02,.18,dot(n,uL.xyz)); }
        gl_FragColor=vec4(pow(ao,uK),cs,0.,1.); }`,
      { tDepth: u(null), uPI: u(new THREE.Matrix4()), uRev: u(this.rev), uPx: u(new THREE.Vector2()), uProj: u(new THREE.Vector2()), uK: u(1.35), uF: u(0), uL: u(new THREE.Vector4()), uP: u(new THREE.Matrix4()) });
    this.mSSR = ssr(mk, DEPTH, this.rev, this.mAO.uniforms.uPI); this.mVol = volume(mk, DEPTH, this.rev, this.mAO.uniforms.uPI); this.mLit = merge(mk);
    this.mBlur = mk(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uD; ${DEPTH}
      void main(){ float z=vpos(vUv+.25/vec2(textureSize(tDepth,0))).z; vec2 s=texture2D(tA,vUv).rg*.25; float w=.25; for(int i=1;i<=4;i++) for(int k=-1;k<=1;k+=2){ vec2 q=vUv+uD*float(i*k); float zz=vpos(q+.25/vec2(textureSize(tDepth,0))).z; float g=exp(-float(i*i)*.09)*max(0.,1.-abs(zz-z)/(abs(z)*.03+.02)); s+=texture2D(tA,q).rg*g*.25; w+=g*.25; } gl_FragColor=vec4(s/w,0.,1.); }`,
      { tA: u(null), tDepth: u(null), uPI: this.mAO.uniforms.uPI, uRev: u(this.rev), uD: u(new THREE.Vector2()) });
    this.mDown = mk(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uPx; uniform float uFirst; ${TMX} vec3 S(vec2 o){ vec3 c=texture2D(tA,vUv+o*uPx).rgb; if(uFirst>.5) c=itm(c); return min(max(c,0.),vec3(60.)); } vec3 K(vec3 a,vec3 b,vec3 c,vec3 d){ if(uFirst<.5) return (a+b+c+d)*.25; vec4 w=1./(1.+vec4(dot(a,vec3(.33)),dot(b,vec3(.33)),dot(c,vec3(.33)),dot(d,vec3(.33)))); return (a*w.x+b*w.y+c*w.z+d*w.w)/dot(w,vec4(1.)); }
      void main(){ vec3 a=S(vec2(-2,2)),b=S(vec2(0,2)),c=S(vec2(2,2)),d=S(vec2(-2,0)),e=S(vec2(0)),f=S(vec2(2,0)),g=S(vec2(-2,-2)),h=S(vec2(0,-2)),i=S(vec2(2,-2)),j=S(vec2(-1,1)),k=S(vec2(1,1)),l=S(vec2(-1,-1)),m=S(vec2(1,-1));
        gl_FragColor=vec4(K(j,k,l,m)*.5+K(a,b,d,e)*.125+K(b,c,e,f)*.125+K(d,e,g,h)*.125+K(e,f,h,i)*.125,1.); }`, { tA: u(null), uPx: u(new THREE.Vector2()), uFirst: u(0) });
    // The eye: average brightness of the picture, weighted towards its centre, followed over time. It opens slowly in the dark and closes fast in the light. Never read back by the processor.
    this.mEye = mk(`varying vec2 vUv; uniform sampler2D tA,tP; uniform float uE,uKey,uK,uDt,uLo,uHi;
      void main(){ float s=0.,w=0.; for(int y=0;y<8;y++) for(int x=0;x<12;x++){ vec2 p=(vec2(x,y)+.5)/vec2(12.,8.); float g=mix(.3,1.,smoothstep(.62,.12,length((p-vec2(.5,.46))*vec2(1.,1.15)))); float l=dot(textureLod(tA,p,0.).rgb,vec3(.2126,.7152,.0722))*uE; s+=log2(clamp(l,.003,5.))*g; w+=g; } float L=exp2(s/w), to=clamp(pow(uKey/L,uK),uLo,uHi), was=texelFetch(tP,ivec2(0),0).x, v=to; if(uDt<9.&&was>.05) v=was*pow(to/was,1.-exp(-uDt*(to<was?3.4:1.5))); gl_FragColor=vec4(v,L,to,1.); }`,
      { tA: u(null), tP: u(null), uE: u(1), uKey: u(.18), uK: u(.5), uDt: u(99), uLo: u(.7), uHi: u(1.9) }); this.eye = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false })); this.eyeSet = 1;
    this.mUp = mk(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uPx; uniform float uK; void main(){ vec3 s=vec3(0.); s+=texture2D(tA,vUv).rgb*4.; for(int x=-1;x<=1;x+=2){ s+=texture2D(tA,vUv+vec2(x,0)*uPx).rgb*2.+texture2D(tA,vUv+vec2(0,x)*uPx).rgb*2.; for(int y=-1;y<=1;y+=2) s+=texture2D(tA,vUv+vec2(x,y)*uPx).rgb; } gl_FragColor=vec4(s/16.*uK,1.); }`,
      { tA: u(null), uPx: u(new THREE.Vector2()), uK: u(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.mComp = mk(`varying vec2 vUv; uniform sampler2D tC,tB,tEye,tH; uniform vec2 uPx; uniform float uExp,uBloom,uVig,uGrain,uSat,uCon,uTime,uMB,uFade,uDof,uFocus,uWarm; uniform mat4 uReproj,uCarV,uWv[4],uWc[4]; uniform vec3 uBox,uSunUv; uniform vec4 uWs[4],uHeat[2]; uniform float uLens,uSlow; ${DEPTH}
      float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); } float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      // AgX (Troy Sobotka) approximation by Benjamin Wrensch, with a punchier look
      vec3 agxC(vec3 x){ vec3 x2=x*x,x4=x2*x2; return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232; }
      vec3 agx(vec3 c){ const mat3 I=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
        const mat3 O=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
        c=I*c; c=clamp(log2(max(c,1e-10)),-12.47393,4.026069); c=(c+12.47393)/16.5; c=agxC(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=pow(max(c,0.),vec3(1.16)); c=l+1.28*(c-l); return O*c; }
      ${TMX} vec3 fetch(vec2 uv){ return itm(texture2D(tC,uv).rgb); }
      bool own(vec3 v){ return all(lessThan(abs((uCarV*vec4(v,1.)).xyz),uBox)); }
      void main(){ vec2 U=vUv, c=vUv-.5; vec3 vp=vpos(vUv);
        // hot air behind the exhaust tips bends the light of whatever lies further away
        for(int i=0;i<2;i++) if(uHeat[i].w>0.&&-vp.z>uHeat[i].z){ vec2 d=(vUv-uHeat[i].xy)*vec2(uPx.y/uPx.x,1.)*uHeat[i].z; float m=exp(-dot(d*vec2(1.7,d.y>0.?.75:2.6),d*vec2(1.7,d.y>0.?.75:2.6))*7.); if(m>.02){ vec2 q=d*15.; U+=(vec2(vn(q+vec2(0.,-uTime*7.)),vn(q+vec2(31.,-uTime*6.)))-.5)*m*uHeat[i].w*.030/uHeat[i].z; } }
        bool mine=own(vp); vec3 col; float n0=fract(52.9829189*fract(dot(gl_FragCoord.xy+floor(fract(uTime)*60.)*5.588238,vec2(.06711056,.00583715)))); bool done=false;
        if(uMB>0.){ if(mine){ // spinning wheels: average along the arc that each point travels while the shutter is open
            for(int k=0;k<4;k++){ vec3 q=(uWv[k]*vec4(vp,1.)).xyz; float r=length(q.yz); if(abs(uWs[k].x)>.012&&r<uWs[k].y&&abs(q.x)<uWs[k].z){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<14;i++){ float a=((float(i)+n0)/14.-.5)*clamp(uWs[k].x,-1.25,1.25); float ca=cos(a),sa=sin(a); vec4 z=uWc[k]*vec4(q.x,ca*q.y-sa*q.z,sa*q.y+ca*q.z,1.); vec2 g=z.xy/z.w*.5+.5; float gz=(uWv[k]*vec4(vpos(g),1.)).x; float ok=step(abs(gz),uWs[k].z)+.0001; s+=fetch(g)*ok; w+=ok; } col=s/w; done=true; break; } } }
          else { vec4 q=uReproj*vec4(vp,1.); vec2 vel=clamp((vUv-(q.xy/q.w*.5+.5))*uMB,-.045,.045); if(dot(vel,vel)>1.5e-6){ vec3 s=fetch(U); float w=1.; for(int i=0;i<10;i++){ vec2 g=U+vel*((float(i)+n0)/10.-.5); float ok=own(vpos(g))?0.:1.; s+=fetch(g)*ok; w+=ok; } col=s/w; done=true; } } }
        if(!done){ col=fetch(U); if(uLens>0.){ float e=dot(c,c); if(e>.05){ vec2 o=c*e*.0042*uLens; col=vec3(fetch(U+o).r,col.g,fetch(U-o).b); } } }
        if(uDof>0.){ float coc=clamp(max(abs(-vp.z-uFocus)-min(1.6,uFocus*.28),0.)/max(-vp.z,.1)*uDof,0.,.014); if(coc>.0006){ float hk=smoothstep(.0008,.0035,coc), w=1.-.9*hk; vec3 s=col*w; /* wide blurs read a half-size copy: wide gaps between samples would leave grain */ for(int i=0;i<22;i++){ float a=float(i)*2.39996+n0*6.28, r=sqrt((float(i)+.5)/22.)*coc; vec2 q=vUv+vec2(cos(a)*uPx.x/uPx.y,sin(a))*r; float qz=-vpos(q).z; float g=step(uFocus*.98,qz)*1.+.05; vec3 a3=texture2D(tH,q).rgb; if(hk<1.) a3=mix(fetch(q),a3,hk); s+=a3*g; w+=g; } col=s/w; } }
        
        vec3 bl=texture2D(tB,vUv).rgb;
        if(uSlow>0.){ // slow motion: the lens lets go of the scene, more towards the edges, streaked away from the middle, then the finest bloom level fills the gaps between samples
          vec2 as=vec2(uPx.x/uPx.y,1.); float e=length(c*vec2(1.,.8)), m=uSlow*(.20+.80*smoothstep(.10,.60,e)), R=.0135*m, hk=smoothstep(.05,.30,m), w=1.-.9*hk; vec3 s=col*w; for(int i=0;i<30;i++){ float a=float(i)*2.39996+n0*6.28, r=sqrt((float(i)+.5)/30.); vec2 q=vUv+vec2(cos(a),sin(a))*as*r*R+c*(fract(float(i)*.61803+n0)-.5)*.075*m; q=clamp(q,.001,.999); vec3 a3=texture2D(tH,q).rgb; if(hk<1.) a3=mix(fetch(q),a3,hk); s+=a3; w+=1.; } col=mix(s/w,bl,.34*m)*(1.-.52*uSlow); }
        col=mix(col,bl,uBloom);
        if(uLens>0.&&uSunUv.z>0.){ // two faint ghosts and a wide halo when the sun itself is in the frame
          float vs=0.; for(int i=0;i<5;i++){ vec2 o=vec2(float(i)-2.,mod(float(i)*2.,5.)-2.)*uPx*3.; vec4 q=texture2D(tDepth,clamp(uSunUv.xy+o,0.,1.)); vs+=uRev>.5?step(q.x,1e-6):step(.999999,q.x); } vs*=.2*uSunUv.z; if(vs>0.){ vec2 as=vec2(uPx.y/uPx.x,1.), sc=(uSunUv.xy-.5); vec3 fl=vec3(0.); float d=length((c+sc*.45)*as); fl+=vec3(.9,.55,.3)*smoothstep(.055,.045,d)*.35; d=length((c+sc*.95)*as); fl+=vec3(.35,.6,.8)*smoothstep(.11,.085,d)*smoothstep(.06,.10,d)*.35; d=length((c-sc)*as); fl+=vec3(1.,.8,.6)*exp(-d*7.)*.55; col+=fl*vs*.10*uLens; } } 
        col*=uExp*texelFetch(tEye,ivec2(0),0).x; col*=1.-uVig*pow(dot(c,c)*2.1,1.25); col=mix(col,col*vec3(1.06,1.,.92),uWarm);
        col=agx(col); col=clamp(col,0.,1.); col=pow(col,vec3(2.2)); float l=dot(col,vec3(.2126,.7152,.0722)); col=max(mix(vec3(l),col,uSat),0.); col=mix(vec3(.18),col,uCon); col=max(col,0.);
        col=mix(col*12.92,1.055*pow(col,vec3(1./2.4))-.055,step(.0031308,col)); float g=h(gl_FragCoord.xy*1.1+fract(uTime*1.37)*91.)+h(gl_FragCoord.yx*.9+fract(uTime*.77)*53.)-1.; col+=g*uGrain*(1.-.6*l); gl_FragColor=vec4(col*uFade,1.); }`,
      { tC: u(null), tB: u(null), tH: u(null), tEye: u(null), tDepth: u(null), uPI: this.mAO.uniforms.uPI, uRev: u(this.rev), uPx: u(new THREE.Vector2()), uExp: u(1), uBloom: u(.045), uVig: u(.3), uGrain: u(.03), uSat: u(1), uCon: u(1), uTime: u(0), uMB: u(0), uFade: u(1), uDof: u(0), uFocus: u(5), uWarm: u(0), uReproj: u(new THREE.Matrix4()), uCarV: u(new THREE.Matrix4()), uBox: u(new THREE.Vector3(0, 0, 0)), uWv: u([0, 1, 2, 3].map(() => new THREE.Matrix4())), uWc: u([0, 1, 2, 3].map(() => new THREE.Matrix4())), uWs: u([0, 1, 2, 3].map(() => new THREE.Vector4())), uHeat: u([new THREE.Vector4(), new THREE.Vector4()]), uSunUv: u(new THREE.Vector3()), uLens: u(0), uSlow: u(0) });
    // Temporal resolve. tH.rgb = tone-compressed history, tH.a = accumulated sample weight.
    this.mTA = mk(`varying vec2 vUv; uniform sampler2D tC,tH,tAO,tFX; uniform float uFX; uniform vec2 uIn,uOut,uJ; uniform mat4 uP0,uMS,uMC,uMB; uniform vec3 uBox; uniform float uReset,uAO; ${DEPTH} ${TMX}
      vec3 yc(vec3 c){ return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0.,-.5)),dot(c,vec3(-.25,.5,-.25))); } vec3 rg(vec3 c){ return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z); }
      vec4 hist(vec2 uv){ vec2 p=uv*uOut, c=floor(p-.5)+.5, f=p-c; vec2 w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w12=w1+w2, a=(c-1.)/uOut, b=(c+w2/w12)/uOut, d=(c+2.)/uOut;
        vec4 r=texture2D(tH,vec2(b.x,a.y))*w12.x*w0.y+texture2D(tH,vec2(a.x,b.y))*w0.x*w12.y+texture2D(tH,b)*w12.x*w12.y+texture2D(tH,vec2(d.x,b.y))*w3.x*w12.y+texture2D(tH,vec2(b.x,d.y))*w12.x*w3.y;
        return vec4(max(r.rgb/(w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y),0.),texture2D(tH,uv).a); }
      void main(){ vec2 pp=vUv*uIn+uJ; ivec2 cc=ivec2(floor(pp)), mx=ivec2(uIn)-1; float r2=max(1.,uOut.x/uIn.x); r2*=r2;
        vec3 s=vec3(0.),m1=vec3(0.),m2=vec3(0.),lo=vec3(9.),hi=vec3(-9.); float w=0.,near=9.,zb=uRev>.5?-1.:2.; ivec2 zc=cc; vec2 a2=texture2D(tAO,pp/uIn).rg; float ao=mix(1.,a2.r,uAO), cs=mix(1.,a2.g,uAO); vec4 fx=uFX>.5?texture2D(tFX,pp/uIn):vec4(0.);
        for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ ivec2 q=clamp(cc+ivec2(x,y),ivec2(0),mx); vec3 c=max(texelFetch(tC,q,0).rgb,0.); float l0=dot(c,vec3(.3333)); c=yc(tmx(min(c,vec3(400.))*mix(ao,1.,clamp(l0*.10,0.,.55))*cs*(1.-fx.a)+fx.rgb)); vec2 d=vec2(q)+.5-pp; float dd=dot(d,d), g=exp(-2.29*dd); s+=c*g; w+=g; near=min(near,dd); m1+=c; m2+=c*c; lo=min(lo,c); hi=max(hi,c);
          float z=texelFetch(tDepth,q,0).x; if(uRev>.5?z>zb:z<zb){ zb=z; zc=q; } }
        s/=w; m1/=9.; m2=sqrt(max(m2/9.-m1*m1,0.));
        vec3 vp=vpos((vec2(zc)+.5)/uIn); vec4 v1=vec4(vp,1.); bool onCar=all(lessThan(abs((uMB*v1).xyz),uBox));
        vec4 a=uP0*v1, b=(onCar?uMC:uMS)*v1; vec2 vel=(a.xy/a.w-b.xy/b.w)*.5, hu=vUv-vel; float mv=length(vel*uOut), still=1.-smoothstep(.05,1.5,mv);
        float conf=exp(-near*r2*1.1); bool bad=uReset>.5||hu.x<0.||hu.y<0.||hu.x>1.||hu.y>1.||b.w<=0.;
        if(bad){ gl_FragColor=vec4(rg(s),.35); return; }
        vec4 h=hist(hu); vec3 H=yc(h.rgb); float k=mix(1.05,2.1,still); vec3 bl=min(m1-m2*k,mix(s,lo,still)), bh=max(m1+m2*k,mix(s,hi,still)); vec3 ce=.5*(bl+bh), ex=.5*(bh-bl)+1e-4, v=(H-ce)/ex; float t=max(1.,max(abs(v.x),max(abs(v.y),abs(v.z)))); H=ce+(H-ce)/t;
        float W=min(h.a*mix(1.,.55,clamp((t-1.)*1.2,0.,1.)),mix(9.,48.,still)); float wn=max(conf,.04); vec3 o=mix(H,s,wn/(W+wn)); gl_FragColor=vec4(max(rg(o),0.),W+wn); }`,
      { tC: u(null), tH: u(null), tAO: u(null), tFX: u(null), uFX: u(0), tDepth: u(null), uPI: this.mAO.uniforms.uPI, uRev: u(this.rev), uIn: u(new THREE.Vector2()), uOut: u(new THREE.Vector2()), uJ: u(new THREE.Vector2()), uP0: u(new THREE.Matrix4()), uMS: u(new THREE.Matrix4()), uMC: u(new THREE.Matrix4()), uMB: u(new THREE.Matrix4()), uBox: u(new THREE.Vector3()), uReset: u(1), uAO: u(1) });
    // Contrast-adaptive sharpening (after AMD FidelityFX RCAS, MIT) + 1-LSB dither against banding in skies.
    this.mSh = mk(`varying vec2 vUv; uniform sampler2D tA; uniform float uK,uTime; float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy), m=textureSize(tA,0)-1; vec3 e=texelFetch(tA,p,0).rgb, b=texelFetch(tA,clamp(p+ivec2(0,-1),ivec2(0),m),0).rgb, d=texelFetch(tA,clamp(p+ivec2(-1,0),ivec2(0),m),0).rgb, f=texelFetch(tA,clamp(p+ivec2(1,0),ivec2(0),m),0).rgb, g=texelFetch(tA,clamp(p+ivec2(0,1),ivec2(0),m),0).rgb;
        vec3 mn=min(min(b,d),min(f,g)), mx=max(max(b,d),max(f,g)); vec3 a=min(mn,e)/(4.*mx+1e-4), c=(1.-max(mx,e))/(4.*mn-4.-1e-4); vec3 l3=max(-a,c); float l=max(-.1875,min(max(l3.r,max(l3.g,l3.b)),0.))*uK; vec3 o=(l*(b+d+f+g)+e)/(4.*l+1.);
        float n=h(gl_FragCoord.xy+fract(uTime)*37.)+h(gl_FragCoord.yx+fract(uTime*1.7)*53.)-1.; gl_FragColor=vec4(o+n/255.,1.); }`, { tA: u(null), uK: u(.6), uTime: u(0) });
  }
  /** Hands every program of the picture to the driver, which links them while the files arrive. */
  warm() { const r = this.r, was = r.getRenderTarget(), rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }), all = Object.values(this).filter((m) => m?.isShaderMaterial && (Q.ssr || m !== this.mSSR) && (Q.vol || m !== this.mVol) && (Q.ao || (m !== this.mAO && m !== this.mBlur))); for (const m of all) { this.mesh.material = m; r.setRenderTarget(m === this.mSh ? null : rt); r.compile(this.scene, this.cam); } r.setRenderTarget(was); rt.dispose(); }
  /** w,h: size on screen in device pixels. in/out: internal render size, chosen by the quality tier. */
  setSize(w, h, iw = w, ih = h) {
    w = Math.max(2, w | 0); h = Math.max(2, h | 0); iw = Math.min(w, Math.max(2, iw | 0)); ih = Math.min(h, Math.max(2, ih | 0));
    const HF = THREE.HalfFloatType, o = { type: HF, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    if (w !== this.ow || h !== this.oh) {
      this.ow = w; this.oh = h; for (const t of [this.hA, this.hB, this.ldr, this.half, ...(this.mips || [])]) t?.dispose(); this.half = null;
      this.hA = new THREE.WebGLRenderTarget(w, h, o); this.hB = new THREE.WebGLRenderTarget(w, h, o); this.ldr = new THREE.WebGLRenderTarget(w, h, { ...o, type: THREE.UnsignedByteType });
      this.mips = []; let mw = w, mh = h; const n = Math.max(6, Math.round(Math.log2(h / 17))); for (let i = 0; i < n; i++) { mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1); this.mips.push(new THREE.WebGLRenderTarget(mw, mh, o)); } this.first = true;
    }
    if (iw !== this.w || ih !== this.h || this.ms !== Q.msaa) {
      this.w = iw; this.h = ih; this.ms = Q.msaa; for (const t of [this.rt, this.ao1, this.ao2, this.sr, this.vo, this.lit, this.air]) { t?.depthTexture?.dispose(); t?.dispose(); }
      const dt = new THREE.DepthTexture(iw, ih, THREE.FloatType); this.rt = new THREE.WebGLRenderTarget(iw, ih, { type: HF, samples: Q.msaa, depthTexture: dt, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      const aw = Math.max(1, iw >> 1), ah = Math.max(1, ih >> 1); this.ao1 = new THREE.WebGLRenderTarget(aw, ah, { ...o, type: THREE.UnsignedByteType, format: THREE.RGFormat }); this.ao2 = this.ao1.clone(); this.sr = new THREE.WebGLRenderTarget(aw, ah, o); this.vo = new THREE.WebGLRenderTarget(aw, ah, o); { const k = Q.id === 'ultra' || Q.id === 'cine' ? 1 : .5; this.air = new THREE.WebGLRenderTarget(Math.max(1, iw * k | 0), Math.max(1, ih * k | 0), o); } this.lit = new THREE.WebGLRenderTarget(iw, ih, { ...o, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    }
  }
  /** What the eye sees right now: exposure factor, average brightness, goal. For tests only, it stalls the GPU. */
  look() { const b = new Uint16Array(4); this.r.readRenderTargetPixels(this.eye[1], 0, 0, 1, 1, b); return [...b].slice(0, 3).map(THREE.DataUtils.fromHalfFloat); }
  pass(m, target) { this.mesh.material = m; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  /** Shift the projection by a fraction of an internal pixel. Undone at the end of run(). */
  jitter(camera) {
    const vp = this._vp ||= new THREE.Matrix4(); vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); (this._p0 ||= new THREE.Matrix4()).copy(camera.projectionMatrix); const r = this.ow / this.w, n = Math.min(32, Math.ceil(8 * r * r)), hal = (i, b) => { let f = 1, v = 0; while (i > 0) { f /= b; v += f * (i % b); i = Math.floor(i / b); } return v; };
    this.fn = (this.fn || 0) + 1; const i = this.fn % n + 1, jx = hal(i, 2) - .5, jy = hal(i, 3) - .5, e = camera.projectionMatrix.elements; this._p8 = e[8]; this._p9 = e[9]; e[8] -= 2 * jx / this.w; e[9] -= 2 * jy / this.h; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); this.mTA.uniforms.uJ.value.set(jx, jy);
  }
  /** Per-frame data of the composite: wheel arcs, hot air, sun position. */
  lensOf(camera, U, dt) {
    const W = this.world, c4 = this._c5 ||= new THREE.Vector4(), pv = this._pv ||= new THREE.Matrix4(); pv.copy(this._p0).multiply(camera.matrixWorldInverse); for (let i = 0; i < 2; i++) { const h = W?.heat[i], u4 = U.uHeat.value[i]; u4.w = 0; if (h && h.w > .02) { c4.set(h.x, h.y, h.z, 1).applyMatrix4(pv); if (c4.w > .4) u4.set(c4.x / c4.w * .5 + .5, c4.y / c4.w * .5 + .5, c4.w, h.w); } }
    for (let i = 0; i < 4; i++) { const w = W?.wheels[i], s = U.uWs.value[i]; if (!w || !U.uMB.value) { s.x = 0; continue; } const m = this._wm ||= new THREE.Matrix4(); m.copy(w.m); U.uWc.value[i].copy(pv).multiply(m); U.uWv.value[i].copy(m).invert().multiply(camera.matrixWorld); s.set(w.w * SHUTTER, w.R, w.W, 0); }
    c4.set(G.uSunDir.value.x, G.uSunDir.value.y, G.uSunDir.value.z, 0).applyMatrix4(pv); const x = c4.x / c4.w * .5 + .5, y = c4.y / c4.w * .5 + .5; U.uSunUv.value.set(x, y, W && c4.w > 0 && x > 0 && x < 1 && y > 0 && y < 1 && G.uNight.value < .6 ? 1 - G.uWet.value * .9 : 0); void dt;
  }
  /** Reflections and scattered light. Returns the lit scene, or the plain one when nothing applies. */
  light(camera) {
    const W = this.world, D = this.rt.depthTexture; if (!W) return this.rt.texture; const M = this.mLit.uniforms; let on = 0;
    if (Q.ssr) { const s = this.mSSR.uniforms; s.tC.value = this.rt.texture; s.tDepth.value = D; s.uP.value.copy(camera.projectionMatrix); s.uIn.value.set(this.w, this.h); s.uF.value = this.fn % 32; s.uN.value = Q.ssr; this.pass(this.mSSR, this.sr); on = 1; }
    let vol = 0; if (Q.vol) {
      const v = this.mVol.uniforms, sv = this._sv2 ||= new THREE.Vector3(), c4 = this._c4 ||= new THREE.Vector4(), nt = G.uNight.value; sv.copy(G.uSunDir.value).transformDirection(camera.matrixWorldInverse); c4.set(sv.x, sv.y, sv.z, 0).applyMatrix4(camera.projectionMatrix); const x = c4.w > 0 ? c4.x / c4.w * .5 + .5 : 9, y = c4.w > 0 ? c4.y / c4.w * .5 + .5 : 9, off = Math.max(Math.abs(x - .5), Math.abs(y - .5)), k = c4.w > 0 && !W.tun ? clamp(2.2 - off * 1.6, 0, 1) * clamp(1 - nt * 1.4, 0, 1) * (1 - G.uWet.value * .85) : 0; v.uSun.value.set(x, y, k * .11, 0); v.uSunV.value.copy(sv); v.uSunC.value.set(G.uSunCol.value.r, G.uSunCol.value.g, G.uSunCol.value.b);
      const b = W.low * W.haze; v.uBeam.value.set(b > .002 ? b : 0, W.high); if (k > .01 || b > .002) { v.tDepth.value = D; v.uF.value = this.fn % 32; v.uCar.value.copy(W.inv).multiply(camera.matrixWorld); v.uLamp.value.copy(W.lamp); v.uLampC.value.copy(W.lampC); this.pass(this.mVol, this.vo); vol = 1; } }
    if (!on && !vol) return this.rt.texture; M.tC.value = this.rt.texture; M.tS.value = this.sr.texture; M.tV.value = this.vo.texture; M.uH.value.set(2 / this.w, 2 / this.h); M.uS.value = on; M.uV.value = vol; this.pass(this.mLit, this.lit); return this.lit.texture;
  }
  /** Scene must already be rendered in this.rt, with jitter() applied to the camera. */
  run(camera, dt, time, carBox) {
    const r = this.r, U = this.mComp.uniforms, f = this.fx, ac = r.autoClear; r.autoClear = false; const D = this.rt.depthTexture; this.mAO.uniforms.uPI.value.copy(camera.projectionMatrixInverse); this.mAO.uniforms.tDepth.value = this.mBlur.uniforms.tDepth.value = U.tDepth.value = D;
    if (Q.ao) { const a = this.mAO.uniforms, b = this.mBlur.uniforms; a.uF.value = this.fn % 16; a.uPx.value.set(1 / this.w, 1 / this.h); a.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]); a.uP.value.copy(camera.projectionMatrix); { const sv = this._sv ||= new THREE.Vector3(); sv.copy(G.uSunDir.value).transformDirection(camera.matrixWorldInverse); a.uL.value.set(sv.x, sv.y, sv.z, Q.cs && this.world ? .62 * clamp(1 - G.uNight.value * 1.6, 0, 1) * (1 - G.uWet.value * .8) * (this.world.tun ? 0 : 1) : 0); } this.pass(this.mAO, this.ao1); b.tA.value = this.ao1.texture; b.uD.value.set(2 / this.w, 0); this.pass(this.mBlur, this.ao2); b.tA.value = this.ao2.texture; b.uD.value.set(0, 2 / this.h); this.pass(this.mBlur, this.ao1); }
    const scn = this.light(camera), puffs = this.world?.air; let fx = 0; if (puffs && puffs.mesh.visible) { const s = puffs.u, cc = this._cc ||= new THREE.Color(), ca = r.getClearAlpha(); s.tDepth.value = D; s.uPI.value.copy(camera.projectionMatrixInverse); s.uRev.value = this.rev; r.getClearColor(cc); r.setClearColor(0, 0); r.setRenderTarget(this.air); r.clear(); r.render(puffs.mesh.parent, camera); r.setClearColor(cc, ca); fx = 1; } this.mTA.uniforms.uFX.value = fx; this.mTA.uniforms.tFX.value = this.air.texture;
    // temporal resolve to native size
    const T = this.mTA.uniforms, vp = this._vp; T.tC.value = scn; T.tAO.value = this.ao1.texture; T.tDepth.value = D; T.tH.value = this.hB.texture; T.uIn.value.set(this.w, this.h); T.uOut.value.set(this.ow, this.oh); const pvp = this.first ? vp : this.prevVP; T.uP0.value.copy(this._p0); T.uMS.value.copy(pvp).multiply(camera.matrixWorld); // composed on the CPU in double precision: world coordinates reach several kilometres
    T.uReset.value = this.first ? 1 : 0; T.uAO.value = Q.ao;
    const pi = this._pi ||= new THREE.Matrix4(); if (carBox) { T.uMB.value.copy(carBox.inv).multiply(camera.matrixWorld); T.uMC.value.copy(this.first || !this.hadBox ? carBox.inv : pi).invert().premultiply(pvp).multiply(T.uMB.value); pi.copy(carBox.inv); T.uBox.value.copy(carBox.half); } else T.uBox.value.set(0, 0, 0); this.hadBox = !!carBox;
    this.pass(this.mTA, this.hA); const cur = this.hA; this.hA = this.hB; this.hB = cur;
    let src = cur; const d = this.mDown.uniforms; if ((this.opt.dof && f.dof) || f.slow) { if (!this.half) { const m = this.mips[0]; this.half = new THREE.WebGLRenderTarget(m.width, m.height, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }); } d.tA.value = cur.texture; d.uPx.value.set(1 / cur.width, 1 / cur.height); d.uFirst.value = 1; this.pass(this.mDown, this.half); } this.mips.forEach((m, i) => { d.tA.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; this.pass(this.mDown, m); src = m; });
    { const e = this.mEye.uniforms, n = this.world ? G.uNight.value : 0, [a, b] = this.eye; e.tA.value = this.mips[Math.max(0, this.mips.length - 3)].texture; e.tP.value = b.texture; e.uE.value = this.exposure; e.uK.value = this.world ? .55 : 0; e.uKey.value = this.key || .17; e.uLo.value = lerp(.72, .82, n); e.uHi.value = lerp(1.9, 1.35, n); e.uDt.value = this.eyeSet ? 99 : dt; this.eyeSet = 0; this.pass(this.mEye, a); this.eye = [b, a]; U.tEye.value = a.texture; }
    const p = this.mUp.uniforms; for (let i = this.mips.length - 1; i > 0; i--) { p.tA.value = this.mips[i].texture; p.uPx.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); p.uK.value = 1; this.pass(this.mUp, this.mips[i - 1]); }
    U.uReproj.value.copy(this.first ? vp : this.prevVP).multiply(camera.matrixWorld); this.prevVP.copy(vp); this.first = false;
    U.tC.value = cur.texture; U.tB.value = this.mips[0].texture; U.tH.value = (this.half || this.mips[0]).texture; U.uPx.value.set(1 / this.ow, 1 / this.oh); U.uExp.value = this.exposure; U.uBloom.value = this.fx.bloom ?? .010; const sl = U.uSlow.value = f.slow || 0; U.uVig.value = f.vig + .55 * sl; U.uGrain.value = this.opt.grain ? .014 : 0; U.uSat.value = f.sat * (1 - .62 * sl); U.uCon.value = f.con + .05 * sl; U.uTime.value = time % 97; U.uMB.value = this.opt.mblur && f.blur ? Math.min(4, SHUTTER / Math.max(dt, .002)) * f.blur : 0; U.uFade.value = f.fade; U.uDof.value = this.opt.dof ? f.dof : 0; this.foc = f.cut || !this.foc ? f.focus : damp(this.foc, f.focus, 5, dt); U.uFocus.value = this.foc; U.uLens.value = this.opt.lens; U.uWarm.value = f.warm;
    if (carBox) { U.uCarV.value.copy(carBox.inv).multiply(camera.matrixWorld); U.uBox.value.copy(carBox.half); } else U.uBox.value.set(0, 0, 0); this.lensOf(camera, U, dt);
    this.pass(this.mComp, this.ldr); this.mSh.uniforms.tA.value = this.ldr.texture; this.mSh.uniforms.uK.value = this.w < this.ow ? .8 : .55; this.mSh.uniforms.uTime.value = time % 61; this.pass(this.mSh, null); r.autoClear = ac;
    const e = camera.projectionMatrix.elements; e[8] = this._p8; e[9] = this._p9; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
}
