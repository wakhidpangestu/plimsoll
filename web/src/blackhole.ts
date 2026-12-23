/**
 * A black hole, traced and not painted: every pixel follows a light path around a Schwarzschild black hole and picks up
 * the glow of the gas disk where it crosses it. The upper arc is the far side of the disk, bent into view.
 *
 * It is also the point of the product. Nobody sees inside. Everybody sees where the edge is.
 */
export const BLACKHOLE = `
precision highp float;
uniform vec2 uC; uniform float uH, uR, uDpr, uT, uRoll, uSteps, uGlow, uFine;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
/* noise that repeats after n cells in y, so it closes around the disk */
float pn(vec2 p,float n){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); float a=mod(i.y,n),b=mod(i.y+1.,n);
  return mix(mix(h21(vec2(i.x,a)),h21(vec2(i.x+1.,a)),f.x),mix(h21(vec2(i.x,b)),h21(vec2(i.x+1.,b)),f.x),f.y); }
const float RI=2.45, RO=7.4, TAU=6.2831853;
float gas(float r,float a){
  float s=0.; vec2 q=vec2(r*2.1,a/TAU*9.);
  s+=.42*pn(q,9.); s+=.27*pn(q*vec2(2.7,2.)+7.,18.); 
  /* the finest streaks are thinner than a pixel on a small one, where they would only flicker */
  s+=.19*mix(.5,pn(q*vec2(7.,3.)+3.,27.),smoothstep(.15,.5,uFine)); s+=.12*mix(.5,pn(q*vec2(17.,5.)+11.,45.),smoothstep(.5,1.,uFine));
  return s; }
vec4 disk(vec3 p,vec3 d){
  float r=length(p.xz); if(r<RI||r>RO) return vec4(0.);
  float u=(r-RI)/(RO-RI), a=atan(p.z,p.x), w=1.9*pow(r,-1.5);
  /* the gas shears as it orbits. Two copies, half a cycle apart, fade into each other before either winds up. */
  float c=uT/16., f1=fract(c), f2=fract(c+.5);
  float g=mix(gas(r,a+w*16.*(f1-.5)*1.6+r*.55),gas(r+31.,a+w*16.*(f2-.5)*1.6+r*.55),abs(2.*f1-1.));
  float ring=.78+.22*sin(r*13.+2.*g)*smoothstep(.2,.7,uFine);
  float dens=smoothstep(0.,.05,u)*pow(1.-u,1.15)*ring;
  float lit=dens*mix(.16,1.9,smoothstep(.28,.74,g));
  float v=sqrt(.5/(r-1.)); vec3 t=vec3(-p.z,0.,p.x)/r;
  float dop=sqrt(1.-1./r)*sqrt(1.-v*v)/(1.+v*dot(t,d));
  float I=lit*pow(dop,2.1)*mix(4.6,1.2,smoothstep(0.,.6,u));
  float k=smoothstep(.2,3.4,I);
  vec3 col=mix(vec3(.75,.055,.008),vec3(1.,.235,.045),smoothstep(0.,.55,I));
  col=mix(col,vec3(1.,.62,.34),k*k); col=mix(col,vec3(1.,.93,.84),smoothstep(2.4,5.,I));
  return vec4(col*I,clamp(dens*mix(.5,1.25,g)*1.5,0.,.97)); }
void main(){
  vec2 px=vec2(gl_FragCoord.x,uH*uDpr-gl_FragCoord.y)/uDpr-uC; vec2 q=vec2(px.x,-px.y)/uR; float far=length(q);
  if(far>1.) discard;
  float cr=cos(uRoll),sr=sin(uRoll); q=vec2(q.x*cr+q.y*sr,-q.x*sr+q.y*cr)*7.7;
  const float D=26.; float inc=.105; vec3 fw=vec3(0.,-sin(inc),-cos(inc)), up=vec3(0.,cos(inc),-sin(inc));
  vec3 o=-fw*D, d=normalize(fw*D+vec3(1.,0.,0.)*q.x+up*q.y);
  /* light is almost straight out there: jump to where it starts to bend */
  float b=dot(o,d), disc=b*b-dot(o,o)+100.; vec3 col=vec3(0.); float tr=1.; float cap=0.; float turn=1.;
  if(disc>0.){
    vec3 p=o+d*(-b-sqrt(disc)); vec3 hv=cross(p,d); float h2=dot(hv,hv);
    for(int i=0;i<220;i++){ if(float(i)>=uSteps) break;
      float r2=dot(p,p), r=sqrt(r2); if(r<1.02){cap=1.;break;} if(r>10.2) break;
      float st=clamp(r*.085,.05,.6)*min(1.,.45+.25*abs(p.y)+.02*r2); st*=130./uSteps;
      vec3 m=d-1.5*h2*p/(r2*r2*r)*st*.5; vec3 pm=p+d*st*.5; float m2=dot(pm,pm);
      vec3 n=p+m*st; vec3 e=d-1.5*h2*pm/(m2*m2*sqrt(m2))*st;
      if(p.y*n.y<0.){ vec4 g=disk(mix(p,n,p.y/(p.y-n.y)),normalize(d)); col+=tr*g.rgb*turn; tr*=1.-g.a*turn; if(g.a>0.) turn=turn>.9?.8:mix(.10,.35,uFine); if(tr<.02) break; }
      p=n; d=e;
    }
    if(cap<.5&&dot(p,p)<9.) cap=1.;
  }
  float edge=1.-smoothstep(.72,1.,far);
  float gd=length(q*vec2(1.,1.12)); float gl=exp(-pow(max(gd-3.6,0.)*.55,1.2))*smoothstep(2.7,4.,gd)*uGlow;
  col+=vec3(1.,.16,.03)*gl*.17*(1.-cap*.85)*edge;
  col=col/(1.+col*.34); col=pow(max(col,0.),vec3(.80));
  float a=max(max(cap,1.-tr),clamp(max(col.r,max(col.g,col.b)),0.,1.));
  gl_FragColor=vec4(min(col,vec3(1.)),a)*edge;
}`;
