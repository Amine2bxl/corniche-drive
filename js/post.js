// HDR pipeline: MSAA scene target -> half-res AO -> bloom pyramid -> composite (motion blur, tone map, grade, grain) -> FXAA.
import { THREE, Q } from './core.js';
const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const mk = (fs, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...o });
const u = (v) => ({ value: v });
const DEPTH = `uniform sampler2D tDepth; uniform mat4 uPI; uniform float uRev;
vec3 vpos(vec2 uv){ vec2 sz=vec2(textureSize(tDepth,0)); uv=(floor(uv*sz)+.5)/sz; float d=texture2D(tDepth,uv).x; vec4 p=uPI*vec4(uv*2.-1., uRev>.5?d:d*2.-1., 1.); return p.xyz/p.w; }`;

export class Post {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.mesh = new THREE.Mesh(tri, null); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
    this.rev = renderer.capabilities.reversedDepthBuffer ? 1 : 0; this.w = this.h = 0; this.prevVP = new THREE.Matrix4(); this.first = true; this.exposure = 1; this.fx = { blur: 1, vig: .22, grain: .018, ca: .0006, sat: 1.06, con: 1.04, dof: 0, focus: 5, speed: 0, fade: 1, warm: 0 };
    this.mAO = mk(`varying vec2 vUv; uniform vec2 uPx; uniform float uK; uniform vec2 uProj; ${DEPTH}
      float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
      void main(){ vec2 U0=vUv+.25*uPx; vec3 p=vpos(U0); if(-p.z>900.){ gl_FragColor=vec4(1.); return; }
        vec3 r=vpos(U0+vec2(uPx.x,0.)),l=vpos(U0-vec2(uPx.x,0.)),t=vpos(U0+vec2(0.,uPx.y)),b=vpos(U0-vec2(0.,uPx.y));
        vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l, dy=abs(t.z-p.z)<abs(p.z-b.z)?t-p:p-b; vec3 n=normalize(cross(dx,dy)), v=normalize(-p);
        float rad=clamp(-p.z*.10,.10,1.6); float sr=min(rad*uProj.y/-p.z*.5,.22); float a0=ign(gl_FragCoord.xy)*3.14159; float j=ign(gl_FragCoord.yx+17.3); float occ=0.;
        for(int i=0;i<3;i++){ float a=a0+float(i)*1.0472; vec2 d=vec2(cos(a),sin(a)); 
          vec3 sd=vec3(d,0.); vec3 od=normalize(sd-v*dot(sd,v)); vec3 ax=normalize(cross(od,v)); vec3 pn=n-ax*dot(n,ax); float pl=length(pn)+1e-4; float cn=clamp(dot(pn,v)/pl,-1.,1.); float g=sign(dot(pn,od))*acos(cn);
          float h1=-1.,h2=-1.; for(int s=1;s<=5;s++){ float k=pow((float(s)-.5+j*.8)/5.2,1.6)*sr+uPx.y*1.5; vec2 o=d*vec2(uPx.x/uPx.y,1.)*k;
            vec3 q=vpos(U0+o)-p; float ql=length(q); h1=max(h1,mix(dot(q/ql,v),-1.,clamp((ql-rad*.6)/(rad*.7),0.,1.))); q=vpos(U0-o)-p; ql=length(q); h2=max(h2,mix(dot(q/ql,v),-1.,clamp((ql-rad*.6)/(rad*.7),0.,1.))); }
          float a1=acos(clamp(h1,-1.,1.)), a2=-acos(clamp(h2,-1.,1.)); a1=g+min(a1-g,1.5708); a2=g+max(a2-g,-1.5708);
          occ+=pl*.25*((-cos(2.*a1-g)+cn+2.*a1*sin(g))+(-cos(2.*a2-g)+cn+2.*a2*sin(g))); }
        float ao=clamp(occ/3.,0.,1.); ao=mix(ao,1.,smoothstep(300.,900.,-p.z)); gl_FragColor=vec4(pow(ao,uK),0.,0.,1.); }`,
      { tDepth: u(null), uPI: u(new THREE.Matrix4()), uRev: u(this.rev), uPx: u(new THREE.Vector2()), uProj: u(new THREE.Vector2()), uK: u(1.35) });
    this.mBlur = mk(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uD; ${DEPTH}
      void main(){ float z=vpos(vUv+.25/vec2(textureSize(tDepth,0))).z; float s=texture2D(tA,vUv).r*.25,w=.25; for(int i=1;i<=4;i++) for(int k=-1;k<=1;k+=2){ vec2 q=vUv+uD*float(i*k); float zz=vpos(q+.25/vec2(textureSize(tDepth,0))).z; float g=exp(-float(i*i)*.09)*max(0.,1.-abs(zz-z)/(abs(z)*.03+.02)); s+=texture2D(tA,q).r*g*.25; w+=g*.25; } gl_FragColor=vec4(s/w,0.,0.,1.); }`,
      { tA: u(null), tDepth: u(null), uPI: this.mAO.uniforms.uPI, uRev: u(this.rev), uD: u(new THREE.Vector2()) });
    this.mDown = mk(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uPx; uniform float uFirst; vec3 S(vec2 o){ vec3 c=texture2D(tA,vUv+o*uPx).rgb; return min(max(c,0.),vec3(60.)); } vec3 K(vec3 a,vec3 b,vec3 c,vec3 d){ if(uFirst<.5) return (a+b+c+d)*.25; vec4 w=1./(1.+vec4(dot(a,vec3(.33)),dot(b,vec3(.33)),dot(c,vec3(.33)),dot(d,vec3(.33)))); return (a*w.x+b*w.y+c*w.z+d*w.w)/dot(w,vec4(1.)); }
      void main(){ vec3 a=S(vec2(-2,2)),b=S(vec2(0,2)),c=S(vec2(2,2)),d=S(vec2(-2,0)),e=S(vec2(0)),f=S(vec2(2,0)),g=S(vec2(-2,-2)),h=S(vec2(0,-2)),i=S(vec2(2,-2)),j=S(vec2(-1,1)),k=S(vec2(1,1)),l=S(vec2(-1,-1)),m=S(vec2(1,-1));
        gl_FragColor=vec4(K(j,k,l,m)*.5+K(a,b,d,e)*.125+K(b,c,e,f)*.125+K(d,e,g,h)*.125+K(e,f,h,i)*.125,1.); }`, { tA: u(null), uPx: u(new THREE.Vector2()), uFirst: u(0) });
    this.mUp = mk(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uPx; uniform float uK; void main(){ vec3 s=vec3(0.); s+=texture2D(tA,vUv).rgb*4.; for(int x=-1;x<=1;x+=2){ s+=texture2D(tA,vUv+vec2(x,0)*uPx).rgb*2.+texture2D(tA,vUv+vec2(0,x)*uPx).rgb*2.; for(int y=-1;y<=1;y+=2) s+=texture2D(tA,vUv+vec2(x,y)*uPx).rgb; } gl_FragColor=vec4(s/16.*uK,1.); }`,
      { tA: u(null), uPx: u(new THREE.Vector2()), uK: u(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.mComp = mk(`varying vec2 vUv; uniform sampler2D tC,tAO,tB,tS; uniform vec2 uPx; uniform float uExp,uBloom,uAO,uVig,uGrain,uCA,uSat,uCon,uTime,uMB,uFade,uDof,uFocus,uSpeed,uWarm,uStreak; uniform mat4 uReproj,uCarInv; uniform vec3 uBox; uniform mat4 uCamW; ${DEPTH}
      float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      // AgX (Troy Sobotka) approximation by Benjamin Wrensch, with a punchier look
      vec3 agxC(vec3 x){ vec3 x2=x*x,x4=x2*x2; return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232; }
      vec3 agx(vec3 c){ const mat3 I=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
        const mat3 O=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
        c=I*c; c=clamp(log2(max(c,1e-10)),-12.47393,4.026069); c=(c+12.47393)/16.5; c=agxC(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=pow(max(c,0.),vec3(1.16)); c=l+1.28*(c-l); return O*c; }
      vec3 fetch(vec2 uv){ return max(texture2D(tC,uv).rgb,0.); }
      void main(){ vec2 c=vUv-.5; vec3 vp=vpos(vUv); vec3 wp=(uCamW*vec4(vp,1.)).xyz; vec3 lp=(uCarInv*vec4(wp,1.)).xyz; float inCar=step(abs(lp.x),uBox.x)*step(abs(lp.y),uBox.y)*step(abs(lp.z),uBox.z);
        vec3 col; vec2 vel=vec2(0.); if(uMB>0.&&inCar<.5){ vec4 q=uReproj*vec4(vp,1.); vec2 pu=q.xy/q.w*.5+.5; vel=clamp((vUv-pu)*uMB,-.045,.045); }
        float n0=h(gl_FragCoord.xy+fract(uTime)*61.7);
        if(dot(vel,vel)>1.5e-6){ col=vec3(0.); float w=0.; for(int i=0;i<9;i++){ float t=(float(i)+n0)/9.-.5; vec2 q=vUv+vel*t; col+=fetch(q); w+=1.; } col/=w; } else { vec2 o=c*dot(c,c)*uCA*8.; col=vec3(fetch(vUv+o).r,fetch(vUv).g,fetch(vUv-o).b); }
        if(uDof>0.){ float coc=clamp(abs(-vp.z-uFocus)/max(-vp.z,.1)*uDof,0.,.014); if(coc>.0006){ vec3 s=col; float w=1.; for(int i=0;i<22;i++){ float a=float(i)*2.39996+n0*6.28, r=sqrt((float(i)+.5)/22.)*coc; vec2 q=vUv+vec2(cos(a)*uPx.x/uPx.y,sin(a))*r; float qz=-vpos(q).z; float g=step(uFocus*.98,qz)*1.+.05; s+=fetch(q)*g; w+=g; } col=s/w; } }
        float ao=mix(1.,texture2D(tAO,vUv).r,uAO); float l0=dot(col,vec3(.3333)); col*=mix(ao,1.,clamp(l0*.10,0.,.55));
        vec3 bl=texture2D(tB,vUv).rgb; col=mix(col,bl,uBloom); 
        col*=uExp; col*=1.-uVig*pow(dot(c,c)*2.1,1.25); col=mix(col,col*vec3(1.06,1.,.92),uWarm);
        col=agx(col); col=clamp(col,0.,1.); col=pow(col,vec3(2.2)); float l=dot(col,vec3(.2126,.7152,.0722)); col=max(mix(vec3(l),col,uSat),0.); col=mix(vec3(.18),col,uCon); col=max(col,0.);
        col=mix(col*12.92,1.055*pow(col,vec3(1./2.4))-.055,step(.0031308,col)); float g=h(gl_FragCoord.xy*1.1+fract(uTime*1.37)*91.)+h(gl_FragCoord.yx*.9+fract(uTime*.77)*53.)-1.; col+=g*uGrain*(1.-.6*l); gl_FragColor=vec4(col*uFade,1.); }`,
      { tC: u(null), tAO: u(null), tB: u(null), tS: u(null), tDepth: u(null), uPI: this.mAO.uniforms.uPI, uRev: u(this.rev), uPx: u(new THREE.Vector2()), uExp: u(1), uBloom: u(.045), uAO: u(1), uVig: u(.3), uGrain: u(.03), uCA: u(.001), uSat: u(1), uCon: u(1), uTime: u(0), uMB: u(0), uFade: u(1), uDof: u(0), uFocus: u(5), uSpeed: u(0), uWarm: u(0), uStreak: u(0), uReproj: u(new THREE.Matrix4()), uCarInv: u(new THREE.Matrix4()), uBox: u(new THREE.Vector3(0, 0, 0)), uCamW: u(new THREE.Matrix4()) });
    this.mAA = mk(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uPx; float L(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
      void main(){ vec3 m=texture2D(tA,vUv).rgb; float nw=L(texture2D(tA,vUv+vec2(-1,1)*uPx).rgb),ne=L(texture2D(tA,vUv+vec2(1,1)*uPx).rgb),sw=L(texture2D(tA,vUv+vec2(-1,-1)*uPx).rgb),se=L(texture2D(tA,vUv+vec2(1,-1)*uPx).rgb),lm=L(m);
        float mn=min(lm,min(min(nw,ne),min(sw,se))),mx=max(lm,max(max(nw,ne),max(sw,se))); if(mx-mn<max(.04,mx*.1)){ vec3 b=(texture2D(tA,vUv+vec2(0,1)*uPx).rgb+texture2D(tA,vUv-vec2(0,1)*uPx).rgb+texture2D(tA,vUv+vec2(1,0)*uPx).rgb+texture2D(tA,vUv-vec2(1,0)*uPx).rgb)*.25; gl_FragColor=vec4(m+(m-b)*.22,1.); return; }
        vec2 d=vec2(-((nw+ne)-(sw+se)),((nw+sw)-(ne+se))); float r=max((nw+ne+sw+se)*.03125,.0078125); float k=1./(min(abs(d.x),abs(d.y))+r); d=clamp(d*k,-8.,8.)*uPx;
        vec3 a=.5*(texture2D(tA,vUv+d*(1./3.-.5)).rgb+texture2D(tA,vUv+d*(2./3.-.5)).rgb); vec3 b=a*.5+.25*(texture2D(tA,vUv-d*.5).rgb+texture2D(tA,vUv+d*.5).rgb); float lb=L(b); gl_FragColor=vec4(lb<mn||lb>mx?a:b,1.); }`, { tA: u(null), uPx: u(new THREE.Vector2()) });
  }
  setSize(w, h) {
    w = Math.max(2, w | 0); h = Math.max(2, h | 0); if (w === this.w && h === this.h && this.ms === Q.msaa) return; this.w = w; this.h = h; this.ms = Q.msaa; this.dispose();
    const HF = THREE.HalfFloatType, o = { type: HF, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    const dt = new THREE.DepthTexture(w, h, THREE.FloatType); this.rt = new THREE.WebGLRenderTarget(w, h, { type: HF, samples: Q.msaa, depthTexture: dt, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const aw = Math.max(1, w >> 1), ah = Math.max(1, h >> 1); this.ao1 = new THREE.WebGLRenderTarget(aw, ah, { ...o, type: THREE.UnsignedByteType, format: THREE.RedFormat }); this.ao2 = this.ao1.clone(); this.mips = []; let mw = w, mh = h;
    for (let i = 0; i < 6; i++) { mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1); this.mips.push(new THREE.WebGLRenderTarget(mw, mh, o)); }
    this.ldr = new THREE.WebGLRenderTarget(w, h, { ...o, type: THREE.UnsignedByteType }); this.first = true;
  }
  dispose() { for (const t of [this.rt, this.ao1, this.ao2, this.ldr, ...(this.mips || [])]) t?.dispose(); }
  pass(m, target) { this.mesh.material = m; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  /** Scene must already be rendered in this.rt. */
  run(camera, dt, time, carBox) {
    const r = this.r, U = this.mComp.uniforms, f = this.fx; const ac = r.autoClear; r.autoClear = false; const D = this.rt.depthTexture; this.mAO.uniforms.uPI.value.copy(camera.projectionMatrixInverse); this.mAO.uniforms.tDepth.value = this.mBlur.uniforms.tDepth.value = U.tDepth.value = D;
    if (Q.ao) { this.mAO.uniforms.uPx.value.set(1 / this.w, 1 / this.h); this.mAO.uniforms.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]); this.pass(this.mAO, this.ao1); this.mBlur.uniforms.tA.value = this.ao1.texture; this.mBlur.uniforms.uD.value.set(2 / this.w, 0); this.pass(this.mBlur, this.ao2); this.mBlur.uniforms.tA.value = this.ao2.texture; this.mBlur.uniforms.uD.value.set(0, 2 / this.h); this.pass(this.mBlur, this.ao1); }
    let src = this.rt; const d = this.mDown.uniforms; this.mips.forEach((m, i) => { d.tA.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; this.pass(this.mDown, m); src = m; });
    const p = this.mUp.uniforms; for (let i = this.mips.length - 1; i > 0; i--) { p.tA.value = this.mips[i].texture; p.uPx.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); p.uK.value = 1; this.pass(this.mUp, this.mips[i - 1]); }
    const vp = this._vp ||= new THREE.Matrix4(); vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (this.first) { this.prevVP.copy(vp); this.first = false; }
    U.uReproj.value.copy(this.prevVP).multiply(camera.matrixWorld); this.prevVP.copy(vp); U.uCamW.value.copy(camera.matrixWorld);
    U.tC.value = this.rt.texture; U.tAO.value = this.ao1.texture; U.tB.value = this.mips[0].texture; U.uPx.value.set(1 / this.w, 1 / this.h); U.uExp.value = this.exposure; U.uBloom.value = this.fx.bloom ?? .012; U.uAO.value = Q.ao; U.uVig.value = f.vig; U.uGrain.value = f.grain; U.uCA.value = f.ca; U.uSat.value = f.sat; U.uCon.value = f.con; U.uTime.value = time % 97; U.uMB.value = Q.mblur && f.blur ? Math.min(1, .0085 / Math.max(dt, .004)) * f.blur : 0; U.uFade.value = f.fade; U.uDof.value = f.dof; U.uFocus.value = f.focus; U.uWarm.value = f.warm;
    if (carBox) { U.uCarInv.value.copy(carBox.inv); U.uBox.value.copy(carBox.half); } else U.uBox.value.set(0, 0, 0);
    this.pass(this.mComp, this.ldr); this.mAA.uniforms.tA.value = this.ldr.texture; this.mAA.uniforms.uPx.value.set(1 / this.w, 1 / this.h); this.pass(this.mAA, null); r.autoClear = ac;
  }
}
