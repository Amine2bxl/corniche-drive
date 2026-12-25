// Screen-space lighting: reflections, light in the air, light bounced from one surface to the next, and the code that adds them to the scene.
// The opaque scene stores its gloss in the alpha channel of the HDR target: alpha 1 = matte, 0 = mirror. Fresnel, roughness and occlusion are worked out here.
import { THREE } from './core.js';
const u = (v) => ({ value: v }), V2 = THREE.Vector2, V3 = THREE.Vector3, M4 = THREE.Matrix4;
const IGN = 'float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }';

/** Reflections of what the camera sees: ray march in screen space with perspective-correct depth, then bisection. rgb is premultiplied by the weight in alpha. */
export const ssr = (mk, DEPTH, D) => mk(`varying vec2 vUv; uniform sampler2D tC; uniform mat4 uP; uniform vec2 uIn; uniform float uF; uniform int uN; ${DEPTH} ${IGN}
  void main(){ ivec2 ip=ivec2(vUv*uIn); float g=1.-texelFetch(tC,ip,0).a; if(g<.02){ gl_FragColor=vec4(0.); return; }
    vec2 px=1./uIn, U0=(vec2(ip)+.5)*px; vec3 p=vpos(U0); if(-p.z>320.){ gl_FragColor=vec4(0.); return; }
    vec3 r=vpos(U0+vec2(px.x,0.)),l=vpos(U0-vec2(px.x,0.)),t0=vpos(U0+vec2(0.,px.y)),b0=vpos(U0-vec2(0.,px.y)); vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l, dy=abs(t0.z-p.z)<abs(p.z-b0.z)?t0-p:p-b0; vec3 n=normalize(cross(dx,dy)), v=normalize(p);
    float r1=ign(gl_FragCoord.xy+uF*5.588238), r2=ign(gl_FragCoord.yx*1.7+uF*3.71), r3=ign(gl_FragCoord.xy+vec2(47.,17.)+uF*2.13), ro=1.-g; float F=.022+.978*pow(1.-clamp(dot(n,-v),0.,1.),5.);
    vec3 rd=reflect(v,normalize(n+(vec3(r1,r2,r3)-.5)*ro*ro*.42)); if(dot(rd,n)<.002){ rd=normalize(rd+n*(.004-dot(rd,n))); }
    float L=rd.z>0.?min(260.,(-p.z-.12)/rd.z):260.; vec3 p0=p+n*(.004-p.z*.0006), e=p0+rd*L; vec4 c0=uP*vec4(p0,1.), c1=uP*vec4(e,1.); vec3 a=vec3(c0.xy/c0.w,1./c0.w), b=vec3(c1.xy/c1.w,1./c1.w); vec2 d=b.xy-a.xy; vec2 tm=(sign(d)-a.xy)/(d+vec2(equal(d,vec2(0.)))*1e-6); float tx=min(1.,min(abs(tm.x),abs(tm.y)));
    float j=ign(gl_FragCoord.xy+vec2(11.,83.)+uF*7.31), tp=0., t=0., zp=-p.z; bool hit=false; float fn=float(uN);
    for(int i=0;i<uN;i++){ t=tx*pow((float(i)+.25+.75*j)/fn,1.6); vec3 q=mix(a,b,t); float zr=1./q.z, zs=-vpos(q.xy*.5+.5).z, dz=zr-zs; if(dz>.006+zr*.0012&&dz<.30+abs(zr-zp)*1.6+zr*.012){ hit=true; break; } tp=t; zp=zr; }
    vec2 uv; float w=1.; if(hit){ float lo=tp,hi=t; for(int i=0;i<5;i++){ float m=(lo+hi)*.5; vec3 q=mix(a,b,m); if(1./q.z+vpos(q.xy*.5+.5).z>0.) hi=m; else lo=m; } uv=mix(a,b,hi).xy*.5+.5; }
    else { vec3 q=mix(a,b,tx); uv=q.xy*.5+.5; w=tx<.999?0.:step(1./q.z,-vpos(uv).z); }
    vec2 ed=smoothstep(vec2(0.),vec2(.07,.05),uv)*smoothstep(vec2(1.),vec2(.93,.90),uv); w*=ed.x*ed.y*F*smoothstep(.02,.22,g)*smoothstep(320.,180.,-p.z); vec3 c=min(textureLod(tC,uv,0.).rgb,vec3(40.)); c*=min(1.,mix(3.,40.,g*g)/max(dot(c,vec3(.33)),1e-3)); /* a lamp seen by a rough surface is spread wide: no single ray may carry all of it */ gl_FragColor=vec4(c*w,w); }`,
  { ...D, tC: u(null), uP: u(new M4()), uIn: u(new V2()), uF: u(0), uN: u(24) });

/** Light scattered by the air: sun shafts between the buildings and trees, and the cones of the car's own headlights. */
export const volume = (mk, DEPTH, D, FAR) => mk(`varying vec2 vUv; uniform vec4 uSun; uniform vec3 uSunV,uSunC,uLamp,uLampC; uniform mat4 uCar; uniform vec2 uBeam; uniform float uF; ${DEPTH} ${IGN}
  float beam(vec3 q){ float s=0.; for(int i=0;i<2;i++){ vec3 d=q-vec3(i==0?uLamp.x:-uLamp.x,uLamp.y,uLamp.z); if(d.z<=.02) continue; float r2=dot(d,d); vec3 n=d*inversesqrt(r2); float el=n.y/n.z, az=abs(n.x/n.z); float low=smoothstep(.030,-.035,el)*smoothstep(-.42,-.06,el)*smoothstep(.62,.05,az), hi=smoothstep(.17,.0,length(vec2(el-.01,az))); s+=(low+hi*uBeam.y*1.8)/(r2+.12); } return s; }
  void main(){ vec3 p=hpos(vUv), col=vec3(0.); float dist=length(p); vec3 v=p/dist; float j=ign(gl_FragCoord.xy+uF*5.588238);
    if(uSun.z>0.){ vec2 st=(uSun.xy-vUv)/18.; vec2 q=vUv+st*j; float m=0.,w=1.,tw=0.; for(int i=0;i<18;i++){ vec2 c=clamp(q,vec2(.002),vec2(.998)); m+=step(${FAR}.,textureLod(tZ,c,0.).x)*w; tw+=w; w*=.94; q+=st; } float cs=max(dot(v,uSunV),0.); float air=1.-exp(-min(dist,900.)*.0032); col+=uSunC*uSun.z*(m/tw)*(pow(cs,24.)*.55+pow(cs,5.)*.22)*air*(dist>5000.?.12:1.); }
    if(uBeam.x>0.){ vec3 o=(uCar*vec4(0.,0.,0.,1.)).xyz, rd=mat3(uCar)*v; vec3 lo=vec3(-9.,-1.2,uLamp.z), hi=vec3(9.,4.,uLamp.z+46.); vec3 iv=1./(rd+vec3(equal(rd,vec3(0.)))*1e-5), t0=(lo-o)*iv, t1=(hi-o)*iv, mn=min(t0,t1), mx=max(t0,t1); float a=max(max(mn.x,mn.y),max(mn.z,0.)), b=min(min(mx.x,mx.y),min(mx.z,dist)); if(b>a){ float s=0., dt=(b-a)/18.; for(int i=0;i<18;i++){ float f=(float(i)+j)/18.; s+=beam(o+rd*(a+(b-a)*f)); } float fw=max(-rd.z,0.); col+=uLampC*uBeam.x*s*dt*(.35+1.6*fw*fw*fw); } }
    gl_FragColor=vec4(min(col,vec3(30.)),1.); }`,
  { ...D, uSun: u(new THREE.Vector4()), uSunV: u(new V3()), uSunC: u(new V3()), uLamp: u(new V3()), uLampC: u(new V3(1, 1, 1)), uCar: u(new M4()), uBeam: u(new V2()), uF: u(0) });

/** Adds the three to the scene, before the temporal pass so that their noise is averaged out. */
export const MERGE = `uniform sampler2D tS,tV,tG; uniform vec2 uH; uniform float uS,uV,uG;
  vec3 merged(vec4 c){ vec3 o=c.rgb; float g=1.-c.a; if(uG>0.){ vec3 a=o/(max(o.r,max(o.g,o.b))+.04); o+=texture2D(tG,vUv).rgb*a*a*uG; }
    if(uS>.5&&g>.02){ float r=1.+2.4*(1.-g); vec4 s=vec4(0.), hi=vec4(0.); float hl=-1.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec4 q=texture2D(tS,vUv+vec2(x,y)*r*uH); float l=dot(q.rgb,vec3(1.)); s+=q; if(l>hl){ hl=l; hi=q; } } s=(s-hi)/8.; hi*=min(1.,(dot(s.rgb,vec3(1.))*2.5+.002)/max(hl,1e-5)); s=(s*8.+hi)/9.; /* three by three: the period over which the sampling noise averages out. A lone bright sample is brought down to its neighbours, or it would show as a dotted square */ o=o*(1.-s.a)+s.rgb; }
    if(uV>.5) o+=texture2D(tV,vUv).rgb; return o; }`;

/** One bounce of light between the surfaces the camera sees: the same march as the occlusion, which also picks up the colour of whatever raises the horizon. Sunlit ground lights the wall next to it, paint tints the road. */
export const bounce = (mk, DEPTH, D) => mk(`varying vec2 vUv; uniform sampler2D tC; uniform vec2 uPx,uProj; uniform float uF; ${DEPTH} ${IGN}
  void main(){ vec2 U0=vUv+.25*uPx; vec3 p=vpos(U0); if(-p.z>220.){ gl_FragColor=vec4(0.); return; } vec3 r=vpos(U0+vec2(uPx.x,0.)),l=vpos(U0-vec2(uPx.x,0.)),t=vpos(U0+vec2(0.,uPx.y)),b=vpos(U0-vec2(0.,uPx.y));
    vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l, dy=abs(t.z-p.z)<abs(p.z-b.z)?t-p:p-b, n=normalize(cross(dx,dy)), v=normalize(-p), s=vec3(0.); float R=clamp(-p.z*.45,.8,7.), sr=min(R*uProj.y/-p.z*.5,.35), a0=(ign(gl_FragCoord.xy+31.)+uF*.618)*3.14159, j=fract(ign(gl_FragCoord.yx+7.7)+uF*.755);
    for(int i=0;i<2;i++){ float a=a0+float(i)*1.5708; vec2 d=vec2(cos(a)*uPx.x/uPx.y,sin(a)); for(int k=-1;k<=1;k+=2){ float top=0.; for(int m=0;m<5;m++){ vec2 q=U0+d*float(k)*(pow((float(m)+j)/5.,1.7)*sr+uPx.y*2.); if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) break; vec3 e=hpos(q)-p; float le=length(e), c=dot(e/le,n); if(c>top+.02){ vec3 h=min(textureLod(tC,q,0.).rgb,vec3(12.)); s+=h*(c-top)*max(0.,1.-le/(R*1.6)); top=c; } } } }
    gl_FragColor=vec4(s*.25*smoothstep(220.,120.,-p.z),1.); }`, { ...D, tC: u(null), uPx: u(new V2()), uProj: u(new V2()), uF: u(0) });
