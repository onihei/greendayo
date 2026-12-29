import { BOARD } from "../tuning";
import { CAM, LIT, QUAD_VS, WOOD } from "./shaders";

// 板に付いている物と、粉受けの上の物のシェーダ。写真・マグネット・黒板消し・チョーク・粉受け。
// 向きはどれも x = 右、y = 下、z = 手前。

export const ENV = `
// 教室の窓と蛍光灯の、つるつるした面への映りこみ
uniform float uDay;
vec3 envOf(vec3 R){
  vec2 d=R.xy/max(R.z,.08);
  float win=(smoothstep(-2.7,-2.5,d.x)-smoothstep(-.62,-.46,d.x))*(smoothstep(-1.15,-1.,d.y)-smoothstep(.42,.6,d.y));
  win*=1.-.75*(smoothstep(-1.62,-1.56,d.x)-smoothstep(-1.46,-1.40,d.x));
  float tube=(smoothstep(-1.5,-1.35,d.y)-smoothstep(-1.12,-1.,d.y))*smoothstep(2.2,1.2,abs(d.x));
  return vec3(.92,.97,1.)*win*3.2*uDay+vec3(1.,.96,.86)*tube*3.6*(1.-uDay)+vec3(.20,.20,.19)*(.35+.65*uDay);
}`;

/** 影。hard = まっすぐ来る光がさえぎられる割合、air = 回ってくる光がさえぎられる割合 */
export const CAST = `
vec3 castOf(float hard, float air){
  vec3 B,A; split(B,A); vec3 L=max(A+B,vec3(.001));
  return pow(clamp((A*(1.-air)+B*(1.-hard))/L,0.,1.),vec3(1./2.2));
}`;

/** 四角を、影ののびる向き k へ動かした跡までの距離。r は角の丸み */
export const SWEPT = `
float sbox(vec2 p, vec2 h, float r){ vec2 d=abs(p)-h+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; }
vec2 swept(vec2 p, vec2 h, float r, vec2 k){
  float a=0., b=1.;
  for(int i=0;i<9;i++){ float u=mix(a,b,.38), v=mix(a,b,.62); if(sbox(p-k*u,h,r)<sbox(p-k*v,h,r)) b=v; else a=u; }
  float t=(a+b)*.5; return vec2(sbox(p-k*t,h,r),t);
}`;

/** つやの無い面が受ける光。n = 面の向き、occ = すみの暗がり、sh = 日ざしの影 */
const MATTE = `
vec3 matte(vec3 alb, vec3 n, float occ, float sh, vec3 B, vec3 A){
  float hemi=.74+.26*dot(n,vec3(-.42,-.55,.72));
  return alb*(A*hemi*occ+B*min(max(dot(n,uKey),0.)/max(uKey.z,.2),2.3)*(1.-sh));
}`;

export const PRINT_VS = `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUv;
${CAM}
out vec3 vN; out vec2 vUv; out vec3 vP;
void main(){ vN=aN; vUv=aUv; vP=aP; gl_Position=clipOf(aP.xy,aP.z); }`;

export const PRINT_FS = `
${LIT}
${ENV}
${MATTE}
uniform vec4 uCam; uniform float uPix;
uniform sampler2D uImg;
uniform vec4 uPrint;  // 紙の幅, 高さ, ふち, 写真の高さ
uniform vec4 uFit;    // 写真の切り取り
uniform float uDev;
in vec3 vN; in vec2 vUv; in vec3 vP; out vec4 o;
void main(){
  vec3 N=normalize(vN); bool back=N.z<0.; if(back) N=-N;
  vec2 p=vUv*uPrint.xy; float aa=uPix;
  float fib=texture(uGrain,p/90.).g;
  vec3 alb=vec3(.850,.842,.808)*(.99+.02*fib);
  float gloss=.55;
  if(!back){
    vec2 a=vec2(uPrint.z), b=vec2(uPrint.x-uPrint.z,uPrint.z+uPrint.w);
    vec2 e=min(p-a,b-p); float ins=clamp(min(e.x,e.y)/aa+.5,0.,1.);
    vec2 q=(p-a)/(b-a);
    vec3 im=pow(texture(uImg,q*uFit.xy+uFit.zw).rgb,vec3(2.2))*.90+.010;
    // 現像。濃い茶から、だんだん像が浮く
    float g=dot(im,vec3(.3,.59,.11));
    vec3 un=vec3(.055,.060,.058);
    vec3 dv=mix(un,mix(vec3(g)*vec3(1.05,.98,.82),im,smoothstep(.45,1.,uDev)),smoothstep(0.,.75,uDev));
    alb=mix(alb,dv,ins); gloss=mix(gloss,1.,ins);
  } else {
    // 印画紙の裏。少し黄みのある白に、うすい網点
    vec2 t=mat2(.866,-.5,.5,.866)*p/3.2; float dot2=length(fract(t)-.5);
    alb=vec3(.800,.775,.700)*(1.-.035*(1.-smoothstep(.10,.24,dot2))*smoothstep(1.2,.3,uPix)); gloss=.16;
  }
  vec3 B,A; split(B,A); vec3 L=A+B;
  // 裏は、板との間に入った光だけを受ける
  vec3 c=back ? alb*(A*.72+B*(.16+.34*clamp(-dot(N,uKey)+.6,0.,1.))) : matte(alb,N,1.,0.,B,A);
  vec3 V=normalize(vec3((uCam.xy-vP.xy)*uCam.z,uCam.w));
  vec3 R=reflect(-V,N); float ndv=max(dot(N,V),0.);
  float F=.035+.72*pow(1.-ndv,5.);
  c+=envOf(R)*F*gloss*(.35+.65*dot(L,vec3(.333)))*.8;
  // 紙の厚みが、光の側だけ細く光る
  vec2 ed=min(p,uPrint.xy-p); c*=1.+.12*(1.-smoothstep(0.,1.1,min(p.x,p.y)))-.10*(1.-smoothstep(0.,1.1,min(uPrint.x-p.x,uPrint.y-p.y)));
  // 紙のふちを 1 画素でなだらかにする。画面が細かい端末では、機械まかせのなめらかさを切ってあるため
  vec2 k=clamp(ed/max(fwidth(p),vec2(1e-4)),0.,1.); float a=k.x*k.y;
  o=vec4((enc(c)+dither())*a,a);
}`;

/** 留まっている写真の影 */
export const RESTSHADOW_FS = `
${LIT}
${CAST}
uniform vec4 uAt; uniform vec4 uDim; uniform float uLift;
in vec2 vW; out vec4 o;
float restZ(vec2 uv){ float d=max(0.,(uv.y-uDim.w-.12)/(1.-uDim.w-.12)); float e=abs(uv.x*2.-1.); return .6+uDim.z*d*d*(3.5+9.*e*e)+uLift; }
vec2 loc(vec2 w){ vec2 d=w-uAt.xy; return vec2(d.x*uAt.z+d.y*uAt.w, -d.x*uAt.w+d.y*uAt.z); }
float bx(vec2 l){ vec2 d=abs(l)-uDim.xy*.5; return length(max(d,0.))+min(max(d.x,d.y),0.); }
void main(){
  float z=1.;
  for(int i=0;i<4;i++) z=restZ(clamp(loc(vW-uCast.xy*z)/uDim.xy+.5,0.,1.));
  float b=.45+z*(.03+uCast.z);
  float hard=1.-smoothstep(-b,b,bx(loc(vW-uCast.xy*z)));
  float q=.8+z*.8, air=.34*(1.-smoothstep(-q,q,bx(loc(vW-vec2(.55,.7)*z))))/(1.+uLift*.02);
  air=max(air,.36*exp(-max(bx(loc(vW)),0.)/2.4)*exp(-uLift/12.));
  if(hard<.003&&air<.003) discard;
  o=vec4(castOf(hard,air),1.);
}`;

/** 動いている紙の影。光の向きを少しずつずらして重ねる。r = 日ざし、g = 回ってくる光 */
export const SHADOWMAP_VS = `
layout(location=0) in vec3 aP;
uniform vec4 uBox; uniform vec2 uDir;
void main(){ vec2 w=aP.xy+uDir*aP.z; gl_Position=vec4((w-uBox.xy)/uBox.zw*2.-1.,0.,1.); }`;
export const SHADOWMAP_FS = `
uniform vec2 uStep; out vec4 o; void main(){ o=vec4(uStep,0.,0.); }`;
export const SHADOWDRAW_FS = `
${LIT}
${CAST}
uniform sampler2D uMap; in vec2 vW; in vec2 vUv; out vec4 o;
void main(){
  vec2 px=1./vec2(textureSize(uMap,0)), s=vec2(0.);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) s+=min(texture(uMap,vUv+vec2(x,y)*px).rg,1.);
  s/=9.; if(max(s.x,s.y)<.004) discard; o=vec4(castOf(s.x,s.y*.42),1.);
}`;

/** 枠に付いた、木の引き手。長さ 9cm の棒を、枠から 1.4cm 浮かせて付けてある */
export const PULL_FS = `
${LIT}
${CAST}
${WOOD}
uniform vec4 uPull;  // まん中の x, y、長さの半分、太さの半分
uniform vec2 uLook;  // 縦に付いているか、触れている度合い
uniform vec4 uBoard;
uniform float uPix;
in vec2 vW; out vec4 o;
/** 枠のおもてから、影の落ちる面までの深さ (x) と、そこに日ざしが届いているか (y)。枠の影の中に、引き手の影は重ならない */
vec2 below(){
  vec2 a=vW-uBoard.xy, b=uBoard.zw-vW, c=(uBoard.xy+uBoard.zw)*.5, h=(uBoard.zw-uBoard.xy)*.5+${BOARD.frame}.;
  if(min(min(a.x,a.y),min(b.x,b.y))>0.){
    vec2 k=uCast.xy*15.; float s=.6+uCast.z*15.;
    return vec2(15.,min(k.x>.5?smoothstep(k.x-s,k.x+s,a.x):1.,smoothstep(k.y-s,k.y+s,a.y)));
  }
  vec2 d=abs(vW-c)-h; if(max(d.x,d.y)<0.) return vec2(0.,1.);
  vec2 q=abs(vW-uCast.xy*27.-c)-h; float s=1.+uCast.z*34.;
  return vec2(27.,smoothstep(-s,s,max(q.x,q.y)));
}
float bar(vec2 p){
  // 指のかかるまん中が、少し細い
  float w=uPull.w*(.80+.20*smoothstep(.12,.85,abs(p.x)/uPull.z));
  vec2 d=abs(p)-vec2(uPull.z,w)+w*.72; return length(max(d,0.))+min(max(d.x,d.y),0.)-w*.72;
}
void main(){
  vec2 p=vW-uPull.xy, way=uCast.xy;
  if(uLook.x>.5){ p=p.yx; way=way.yx; }
  vec2 low=below(); float d=bar(p), up=uPull.w*1.25, b=.7+uCast.z*(up+low.x)*1.6;
  float hard=(1.-smoothstep(-b,b,bar(p-way*(up+low.x))))*low.y, air=(.46*exp(-max(d,0.)/(up*.45))+.12*exp(-max(d,0.)/(up*.8)))*(low.x>0.?.3:1.);
  vec3 under=castOf(hard*.94,min(air,.7));
  vec3 B,A; split(B,A);
  float e=.7; vec2 g=vec2(bar(p+vec2(e,0.))-bar(p-vec2(e,0.)),bar(p+vec2(0.,e))-bar(p-vec2(0.,e)))/(2.*e);
  float t=clamp(1.+d/(uPull.w*.95),0.,1.);
  vec2 n=g*t*t*.98; if(uLook.x>.5) n=n.yx;
  vec3 N=vec3(n,sqrt(max(1.-dot(n,n),.03)));
  // いつも触られているので、枠より少し濃く、つやがある
  vec3 wood=woodOf(p.x*1.7,p.y*1.3+31.,9.+uLook.x)*vec3(.98,.88,.76);
  float nl=max(dot(N,uKey),0.)/max(uKey.z,.2);
  vec3 c=wood*(A*(.66+.34*N.z-.24*dot(N.xy,vec2(.5,.7)))+B*min(nl,2.2));
  vec3 H=normalize(uKey+vec3(0.,0.,1.));
  c+=(B*.20+A*.05)*pow(max(dot(N,H),0.),30.);
  c*=1.+.30*uLook.y;
  float a=1.-smoothstep(-uPix*.7,uPix*.7,d), dark=1.-dot(under,vec3(.3333));
  o=vec4(enc(c)*a,a+(1.-a)*dark);
}`;

/** 色のついた樹脂のふたをかぶせた、丸いマグネット */
export const MAGNET_FS = `
${LIT}
${ENV}
${MATTE}
uniform vec4 uAt;  // x, y, 半径, 浮き
uniform vec3 uCol; uniform vec2 uTilt; uniform float uPix; uniform float uFade;
in vec2 vW; out vec4 o;
// 天面はわずかにふくらみ、縁は半径の 1/3 をかけて丸く落ちる
vec3 capN(vec2 d){
  float r=length(d), k=clamp((r-.64)/.36,0.,1.); vec2 dir=r>1e-3?d/r:vec2(0.);
  return normalize(vec3(dir*(k*k*2.1+r*.11)+uTilt,1.));
}
void main(){
  vec2 d=(vW-uAt.xy)/uAt.z; float r=length(d); float aa=uPix/uAt.z;
  float a=1.-smoothstep(1.-aa,1.+aa,r); if(a<.003) discard;
  vec3 N=capN(d), B,A; split(B,A);
  // 指で磨かれた樹脂。粉は、ごくうすくかぶっている
  vec4 w=texture(uGrain,(vW+uAt.xy*3.)/71.);
  vec3 alb=mix(uCol*(.95+.07*w.r), vec3(.70,.68,.64), .03+.05*w.g+.05*smoothstep(.7,1.,r));
  vec3 c=matte(alb,N,1.-.35*smoothstep(.86,1.,r),0.,B,A);
  vec3 H=normalize(uKey+vec3(0.,0.,1.)); c+=(B*.10+A*.02)*pow(max(dot(N,H),0.),18.);
  // 窓が、縁の丸みに 1 つだけ映る。1 画素より細くなるので、画素の中を 6 か所に分けてならす
  vec3 e=vec3(0.);
  for(int i=0;i<6;i++){ float t=float(i)*2.39996+.5; e+=envOf(reflect(vec3(0.,0.,-1.),capN(d+vec2(cos(t),sin(t))*sqrt((float(i)+.5)/6.)*max(aa*.75,.035)))); }
  c+=max(e/6.-envOf(vec3(0.,0.,1.)),0.)*(.045+.4*pow(1.-N.z,4.))*(.25+.75*dot(A+B,vec3(.333)));
  a*=uFade;
  o=vec4((enc(c)+dither())*a,a);
}`;
export const MAGSHADOW_FS = `
${LIT}
${CAST}
uniform vec4 uAt; uniform float uFade; in vec2 vW; out vec4 o;
void main(){
  // 厚み 5px (7.5mm) の円柱の影を、底から天面まで重ねる
  float hard=0.;
  for(int i=0;i<6;i++){ float z=uAt.w+float(i); float b=.5+z*(.03+uCast.z); hard=max(hard,1.-smoothstep(uAt.z-b,uAt.z+b,length(vW-uAt.xy-uCast.xy*z))); }
  float air=.55*exp(-max(length(vW-uAt.xy-vec2(.6,.9))-uAt.z,0.)/2.2)*exp(-uAt.w/6.);
  if(hard<.003&&air<.003) discard;
  o=vec4(mix(vec3(1.),castOf(hard,air),uFade),1.);
}`;

// ---- 黒板消し ----

const ERBOX = `
uniform vec4 uAt;    // x, y, 向き, 浮き
uniform vec2 uHalf;  // 長い辺, 短い辺 (半分)
uniform float uStand; // 1 = 粉受けに寝かせて、手前上から見る / 0 = 板に当てて、正面から見る
float rrect(vec2 p, vec2 h, float r){ vec2 d=abs(p)-h+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; }
`;
/** 形は光線をたどって出す。長さは、短い辺の半分を 17 とした数 (1 = 2mm)。下 12 が布、上 14 が樹脂 */
export const ERASER_FS = `
${LIT}
${MATTE}
${ERBOX}
uniform float uPix; uniform float uFade; uniform vec3 uEye;  // 見る向き (手前へ)
in vec2 vW; out vec4 o;
float rb(vec3 p, vec3 h, float r){ vec3 d=abs(p)-h+r; return length(max(d,0.))+min(max(d.x,max(d.y,d.z)),0.)-r; }
vec3 toLoc(vec3 v){ vec3 u=uStand>.5?vec3(v.x,v.z,-v.y):v; float c=cos(uAt.z), s=sin(uAt.z); return vec3(u.x*c+u.y*s,-u.x*s+u.y*c,u.z); }
float body(vec3 p){ p.xy*=1.+.004*max(p.z-11.,0.); return rb(p-vec3(0.,0.,18.2),vec3(38.,17.,7.2),3.2); }
float felt(vec3 p){
  float rag=.7*sin(p.x*.41+1.)*sin(p.x*.23+p.y*.3)+.35*sin(p.x*1.7+p.y);
  return rb(p-vec3(0.,0.,6.2),vec3(36.4,15.6,6.6+.35*rag),2.4)-.12*sin(p.x*3.1+.6*sin(p.z*.6))-.10*sin(p.x*7.3+p.z*3.1)*sin(p.y*5.1+p.z*2.7);
}
float band(vec3 p){ return rb(p-vec3(1.,0.,18.6+.5*cos(p.y*.16)),vec3(6.6,17.8,7.5),2.6); }
float scene(vec3 p){ return min(min(body(p),felt(p)),band(p)); }
void main(){
  float K=uHalf.y/17.;
  vec3 dir=toLoc(uEye), key=toLoc(uKey), up=toLoc(vec3(-.42,-.55,.72));
  vec3 BM,AR; split(BM,AR);
  vec4 sum=vec4(0.);
  vec3 bh=vec3(39.6,18.8,27.4);
  for(int s=0;s<4;s++){
    vec2 j=(vec2(s==0?-.125:s==1?.375:s==2?.125:-.375, s==0?-.375:s==1?-.125:s==2?.375:.125))*uPix;
    vec2 w=vW+j-uAt.xy;
    vec3 ro=toLoc(vec3(w,0.))/K; if(uStand<.5) ro.z=0.;
    // 囲みの箱を抜ける所から、奥へたどる
    vec3 c=vec3(0.,0.,13.), iv=1./(abs(dir)+vec3(1e-4))*sign(dir+vec3(1e-6)), t1=(c-bh*vec3(1.,1.,.5)-ro)*iv, t2=(c+bh*vec3(1.,1.,.5)-ro)*iv;
    vec3 a=min(t1,t2), b=max(t1,t2); float t0=max(a.x,max(a.y,a.z)), t=min(b.x,min(b.y,b.z));
    if(t<=t0) continue;
    float len=length(dir), d=1.; vec3 p=ro;
    for(int i=0;i<30;i++){ p=ro+dir*t; d=scene(p); if(d<.05||t<t0) break; t-=d*.92/len; }
    if(t<t0||d>.3) continue;
    vec2 e=vec2(.18,-.18);
    vec3 n=normalize(e.xyy*scene(p+e.xyy)+e.yyx*scene(p+e.yyx)+e.yxy*scene(p+e.yxy)+e.xxx*scene(p+e.xxx));
    float fb=body(p), ff=felt(p), fs=band(p);
    vec3 alb; float shine=0.;
    float n1=texture(uGrain,p.xy/43.+p.z*.013).r, n2=texture(uGrain,vec2(p.x/90.,p.y/70.+p.z/60.)).g, sc=texture(uGrain,vec2(p.x/160.,p.y/7.+p.z/5.)).a;
    if(fs<fb&&fs<ff){
      // 手を通す帯。黒い織り
      alb=vec3(.030,.034,.034)*(.8+.5*n1)*(.86+.14*sin(p.y*4.2+p.z*4.2)); alb=mix(alb,vec3(.60,.59,.56),.05+.16*smoothstep(.55,.9,n1*.5+n2*.5));
    } else if(fb<ff){
      alb=vec3(.660,.150,.052)*(.95+.08*n2); shine=1.;
      // 角と上の面は、すれて粉をかぶっている
      float worn=smoothstep(1.4,.1,abs(length(n.xy)-.5))*0.+pow(1.-abs(max(abs(n.x),max(abs(n.y),abs(n.z)))),1.)*1.6;
      float dust=.06+.20*smoothstep(.45,.95,n1*.45+n2*.6)*max(n.z,.25)+.22*worn+.10*smoothstep(.66,.95,sc);
      alb=mix(alb,vec3(.74,.70,.65),clamp(dust,0.,.6)); shine-=dust;
      // 横の面の、黒い留め具
      float q=1e3; if(abs(n.y)>.7) q=min(abs(abs(p.x-1.)-14.6),abs(abs(p.x-1.)-28.)); if(abs(n.x)>.7) q=abs(p.y);
      float hole=length(vec2(q,p.z-17.6))-2.5;
      if(hole<.5){ alb=mix(alb,vec3(.018,.024,.021)+.05*n1,smoothstep(.35,-.35,hole)); shine*=.2; }
    } else {
      // 布。うねに粉がしみて、下へいくほど白い
      float rib=.5+.5*sin(p.x*3.1+.6*sin(p.z*.6));
      alb=mix(vec3(.105,.080,.092),vec3(.200,.155,.155),n2)*(.74+.34*rib)*(.8+.4*n1);
      float worn=texture(uGrain,vec2(p.x/75.,p.z/40.+p.y/90.)+.2).g;
      alb=mix(alb,vec3(.68,.66,.65),(.06+.40*smoothstep(8.5,0.,p.z)*smoothstep(.2,.8,worn))*(.45+.8*n1));
    }
    // すみの暗がり。樹脂のひさしの下と、置いた面のきわ
    float occ=clamp(.40+scene(p+n*1.6)/1.6*.60,0.,1.)*clamp(.5+scene(p+n*4.)/4.*.5,0.,1.);
    float low=p.z*K+uAt.w; occ*=mix(.35,1.,smoothstep(-1.,9.,low))*.4+.6;
    float hemi=.72+.28*dot(n,up);
    float nl=min(max(dot(n,key),0.)/max(uKey.z,.2),2.3)*smoothstep(.0,.5,scene(p+key*2.4)/2.4+.12);
    vec3 col=alb*(AR*hemi*occ+BM*nl);
    vec3 H=normalize(key+normalize(dir)); col+=(BM*.16+AR*.05)*pow(max(dot(n,H),0.),34.)*max(shine,0.);
    sum+=vec4(enc(col),1.);
  }
  sum*=.25*uFade; if(sum.a<.003) discard;
  o=vec4(sum.rgb+dither()*sum.a,sum.a);
}`;
export const ERSHADOW_FS = `
${LIT}
${CAST}
${ERBOX}
${SWEPT}
uniform float uFade; in vec2 vW; out vec4 o;
vec2 turn(vec2 d){ float c=cos(uAt.z), s=sin(uAt.z); return vec2(d.x*c+d.y*s,-d.x*s+d.y*c); }
void main(){
  // 高さ 50mm の箱を、光の向きへずらしながら掃いた形
  float K=uHalf.y/17., tall=25.*K;
  vec2 q=swept(turn(vW-uAt.xy-uCast.xy*uAt.w),uHalf,4.,turn(uCast.xy)*tall);
  float b=.6+(uAt.w+q.y*tall)*(.03+uCast.z), hard=1.-smoothstep(-b,b,q.x);
  float d=max(rrect(turn(vW-uAt.xy-vec2(1.5,3.)),uHalf-1.5*K,5.),0.);
  float air=(.46*exp(-d/(5.*K))+.18*exp(-d/(18.*K)))*exp(-uAt.w/12.);
  if(hard<.003&&air<.003) discard; o=vec4(mix(vec3(1.),castOf(hard,air),uFade),1.);
}`;

// ---- 粉受け (画面の下に固定) ----
// 目は粉受けより上にあるので、28 度見おろす。画面の y = 高さ (下向き) + 奥行き x K。

export const VIEW_K = 0.53;
/** 粉受けの形 (px)。奥の壁の高さ、底の奥行き、前の縁の高さと丸み */
export const TROUGH = { cap: 3, wall: 16, depth: 88, lip: 13, nose: 6 };

const ROD = `
const float VK=${VIEW_K.toFixed(2)};
/** 点 P から光 l の向きへ見て、棒 (中心 c, 軸 a, 半分の長さ h, 太さ r) がさえぎる割合 */
float rodShade(vec3 P, vec3 l, vec3 c, vec3 a, float h, float r, float blur){
  vec3 w=P-c; float b=dot(l,a), d=dot(l,w), e=dot(a,w);
  float u=clamp((e-b*d)/max(1.-b*b,1e-3),-h+r*.4,h-r*.4), s=max(b*u-d,0.);
  float g=length(P+l*s-c-a*u), k=.45+s*blur;
  return (1.-smoothstep(-k,k,g-r))*smoothstep(-.5,.5,s+r*.2);
}
/** 棒が、床の点から見た空をふさぐ割合。長い円柱なら r・H / (q² + H²) */
float rodOcc(vec3 P, vec3 c, vec3 a, float h, float r){
  // 立っている円柱は、太さぶんの短い棒とみなす
  vec3 w=c-P; float H=max(-w.y,.1), al=length(a.xz); vec2 ax=al>.05?a.xz/al:vec2(1.,0.);
  float s=dot(w.xz,ax), q=dot(w.xz,vec2(-ax.y,ax.x)), D=sqrt(q*q+H*H), hh=h*al+r*(1.-al);
  float end=.5*((s+hh)/sqrt((s+hh)*(s+hh)+D*D)-(s-hh)/sqrt((s-hh)*(s-hh)+D*D));
  return clamp(r*H/(D*D)*end,0.,1.);
}
/** 置いた箱 (まん中 x, 奥行き / 半分の幅, 奥行き、高さ H) が、P から光 l への線をさえぎる割合 */
float boxShade(vec3 P, vec3 l, vec2 c, vec2 h, float H, float blur){
  float a=0., b=max((H+P.y)/max(-l.y,.08),0.);
  #define BOXD(t) (length(max(abs(P.xz+l.xz*(t)-c)-h,0.))+min(max(abs(P.x+l.x*(t)-c.x)-h.x,abs(P.z+l.z*(t)-c.y)-h.y),0.))
  for(int i=0;i<9;i++){ float u=mix(a,b,.36), v=mix(a,b,.64); if(BOXD(u)<BOXD(v)) b=v; else a=u; }
  float t=(a+b)*.5, k=.5+t*blur;
  return 1.-smoothstep(-k,k,BOXD(t)+1.5);
}`;

export const TRAY_FS = `
${LIT}
${MATTE}
${ROD}
uniform vec4 uRect; uniform float uPix;
uniform vec2 uTop;    // 粉受けの上のふちと、下のはしの y
uniform vec4 uC[7]; uniform vec4 uD[7]; uniform vec3 uDye[7];  // 棒: 中心と半分の長さ / 軸と太さ / 粉の色
uniform vec4 uEr;     // 黒板消し: x, 奥行き, 半分の長さ, 半分の幅 (0 なら無い)
uniform vec4 uSnA; uniform vec4 uSnB;  // 立てかけた写真: 下のふちの x, 奥行き, 半分の幅, 高さ / 上のふちの奥行き
in vec2 vW; out vec4 o;
vec3 wood(vec2 p, float id){
  float g1=texture(uGrain,vec2(p.x*.00040+id*.37,p.y*.0105+id*.21)).a, g2=texture(uGrain,vec2(p.x*.0019+id*.7,p.y*.047+id*.4)).a, g3=texture(uGrain,vec2(p.x*.011,p.y*.15+id)).r;
  float ring=.5+.5*sin((p.y*.55+g1*7.+p.x*.0014)*1.7);
  vec3 w=mix(vec3(.560,.330,.142),vec3(.700,.455,.225),smoothstep(.15,.9,g1*.65+ring*.35));
  float pore=smoothstep(.80,.95,texture(uGrain,vec2(p.x*.0045+id,p.y*.21+id*.3)).a);
  return w*(.86+.20*g2)*(.93+.12*g3)*(1.-.20*pore*smoothstep(1.4,.4,uPix));
}
void main(){
  const float W=${TROUGH.wall.toFixed(1)}, CAP=${TROUGH.cap.toFixed(1)}, D=${TROUGH.depth.toFixed(1)}, LIP=${TROUGH.lip.toFixed(1)}, R=${TROUGH.nose.toFixed(1)};
  float top=vW.y-uTop.x;
  if(top<0.){
    // 粉受けが板の前にせり出しているぶんの、うすい暗がり
    o=vec4(0.,0.,0.,.52*exp(top/2.6)+.20*exp(top/11.)); return;
  }
  vec3 B,A; split(B,A);
  float y=top-CAP-W;  // 0 = 奥の壁と底の境目
  float yc=-LIP+R+VK*(D+R), lead=sqrt(1.+VK*VK), edge=yc-R*lead;
  vec3 P, N; vec3 alb; float occ=1., sh=0.;
  vec3 pw=vec3(.70,.69,.66);
  float film=texture(uGrain,vec2(vW.x/900.,vW.y/160.)).a, fine=smoothstep(1.4,.35,uPix);
  if(y<edge){
    bool wall=y<0.;
    if(top<CAP+1.5){ // 奥の壁の上の角
      float t=clamp(top/(CAP+1.5),0.,1.); N=normalize(vec3(0.,-1.4+1.5*t,.55+t)); P=vec3(vW.x,-W,1.); alb=wood(vW,1.); occ=.92;
    } else if(wall){ P=vec3(vW.x,y,0.); N=vec3(0.,0.,1.); alb=wood(vW,1.)*.92; occ=1.-.72*exp(y/6.5); }
    else {
      P=vec3(vW.x,0.,y/VK); N=vec3(0.,-1.,0.); alb=wood(vec2(vW.x,P.z*1.3),2.)*vec3(.62,.575,.54);
      float front=D-P.z;
      // 底は、後ろの板と前の縁にはさまれていて、空が半分しか見えない
      occ=mix(.62,.96,smoothstep(0.,60.,P.z))*(1.-.66*exp(-P.z/8.))*(1.-.42*exp(-max(front-LIP*1.5,0.)/9.));
      sh=smoothstep(-2.,2.,LIP/max(uCast.y,.05)-front);
      // 積もった粉。すみに寄り、黒板消しを引いた向きにすじが付く
      float n=texture(uGrain,vec2(vW.x/61.,P.z/61.)).r*.6+texture(uGrain,vec2(vW.x/23.,P.z/23.)+.3).r*.4, wav=texture(uGrain,vec2(vW.x/260.,.3)).g;
      float d=.04+.13*film*film+.55*exp(-P.z/(4.+7.*wav))+.42*exp(-max(front-LIP*1.7,0.)/(4.+8.*(1.-wav)));
      d*=.45+.75*n; d+=.16*smoothstep(.70,.92,n)*(.3+film);
      for(int i=0;i<5;i++){
        vec3 c=uC[i].xyz; vec2 q=vec2(vW.x-c.x,(P.z-c.z)*.8)/vec2(uC[i].w*1.25+3.,15.); float k=exp(-dot(q,q)*1.7)*step(.01,uD[i].w);
        d+=k*(.05+.34*smoothstep(.44,.84,n)); pw=mix(pw,uDye[i]*.86+.05,k*.8);
      }
      alb=mix(alb,pw,clamp(d,0.,.86));
      // こぼれた粒
      vec4 k2=texture(uGrain,vec2(vW.x,P.z*VK)/83.+.61), k3=texture(uGrain,vW/300.+.17);
      float bit=smoothstep(.83,.90,k2.r*.74+.20*exp(-P.z/9.)+.17*exp(-max(front-LIP*1.7,0.)/9.)+.10*k3.g)*fine;
      vec3 hue=k3.b<.45?vec3(.86,.85,.80):k3.b<.56?vec3(.86,.70,.16):k3.b<.64?vec3(.84,.34,.38):k3.b<.8?vec3(.32,.56,.80):vec3(.46,.72,.30);
      alb=mix(alb,hue,bit*.8);
    }
    // 置いてある物の影
    float blur=.03+uCast.z*.8;
    for(int i=0;i<7;i++){
      if(uD[i].w<.01||abs(vW.x-uC[i].x)>uC[i].w+74.) continue;
      sh=max(sh,rodShade(P,uKey,uC[i].xyz,uD[i].xyz,uC[i].w,uD[i].w,blur));
      occ*=1.-.94*rodOcc(P+vec3(0.,wall?-2.:0.,0.),uC[i].xyz,uD[i].xyz,uC[i].w,uD[i].w)*(wall?.4:1.);
    }
    if(uEr.w>.5&&abs(vW.x-uEr.x)<uEr.z+80.){
      vec2 h=uEr.zw; float H=h.y*1.47;
      sh=max(sh,boxShade(P,uKey,uEr.xy,h,H,blur));
      vec2 e=abs(vec2(vW.x-uEr.x,P.z-uEr.y))-h; float g=length(max(e,vec2(0.)));
      occ*=1.-(wall?.50:.86)*exp(-g/(H*.30));
    }
    if(uSnA.z>.5&&abs(vW.x-uSnA.x)<uSnA.z+70.){
      // 写真の板をななめの面として、光の線との交わりを見る
      vec3 e0=vec3(uSnA.x,0.,uSnA.y), v=normalize(vec3(0.,-uSnA.w,uSnB.x-uSnA.y)), m=normalize(vec3(0.,uSnB.x-uSnA.y,uSnA.w)); float hgt=length(vec2(uSnA.w,uSnB.x-uSnA.y));
      float dn=dot(uKey,m), s=dot(e0-P,m)/(abs(dn)<.05?.05:dn); vec3 q=P+uKey*max(s,0.)-e0; float up=dot(q,v), b=.7+max(s,0.)*blur;
      float hit=smoothstep(-b,b,uSnA.z-abs(q.x))*smoothstep(-b,b,up+1.)*smoothstep(-b,b,hgt-up)*step(.0,s);
      sh=max(sh,hit);
      // 奥の壁は写真から離れているので、暗がりは広くて薄い
      float side=abs(vW.x-uSnA.x)-uSnA.z, g=max(side,0.);
      occ*=1.-(wall?.34*smoothstep(15.,-13.,side)*(.55+.45*smoothstep(-16.,0.,P.y)):.60*smoothstep(uSnA.y+9.,uSnA.y-2.,P.z)*smoothstep(10.,-7.,side));
      occ*=1.-(wall?0.:.70)*exp(-length(vec2(g,max(P.z-uSnA.y,0.)))/4.2);
    }
  } else {
    // 前の縁。丸い木の角と、その下の面
    float e=(y-yc)/(R*lead), fi=e<VK/lead?acos(clamp(-e,-1.,1.))-atan(VK):1.5708;
    N=vec3(0.,-cos(fi),sin(fi)); float arc=fi*R+max(y-yc-R*VK,0.);
    P=vec3(vW.x,-LIP,D); alb=wood(vec2(vW.x+300.,arc+40.),3.);
    // 手と袖でこすれる角は、塗りがはげて粉でうっすら白い
    float n=texture(uGrain,vec2(vW.x/61.,arc/30.)).r, wear=exp(-pow((fi-.35)*1.6,2.));
    alb=mix(alb,vec3(.78,.70,.56),wear*(.10+.26*smoothstep(.45,.9,n*.6+film*.5)));
    float below=max(uTop.y-vW.y,0.); occ=(1.-.42*exp(-below/5.))*mix(1.12,.86,smoothstep(.5,1.5,fi));
  }
  vec3 c=matte(alb,N,occ,sh,B,A);
  // 底は、日が低くてもそれなりに明るい (窓の空がじかに見える)
  if(N.y<-.9&&y<edge) c+=alb*A*.12*occ;
  vec3 H=normalize(uKey+normalize(vec3(0.,-VK,1.))); c+=(B*.10+A*.02)*pow(max(dot(N,H),0.),30.)*(y<edge?.35:1.);
  o=vec4(enc(c)+dither(),1.);
}`;

/** 粉受けのチョーク 1 本。端の平らな円柱で、書いた側だけ斜めに減っている。短くて平たい円柱はマグネット */
export const STICK_FS = `
${LIT}
${MATTE}
const float VK=${VIEW_K.toFixed(2)};
uniform float uOrg;   // 床と奥の壁の境目の、画面の y
uniform vec4 uC; uniform vec4 uD;  // 中心と半分の長さ / 軸 (書く側へ) と太さ
uniform vec4 uCut;    // 減った面の向きと、切りこみの深さ (0 なら新しい)
uniform vec3 uCol; uniform float uPix; uniform float uSeed; uniform float uWax;  // 1 = 樹脂 (マグネット)
in vec2 vW; out vec4 o;
void main(){
  vec3 a=uD.xyz, dir=vec3(0.,-VK,1.); float h=uC.w, R=uD.w;
  vec3 BM,AR; split(BM,AR); vec4 sum=vec4(0.);
  float A=dot(dir,dir)-dot(a,dir)*dot(a,dir), ad=dot(a,dir);
  for(int s=0;s<4;s++){
    vec2 j=(vec2(s==0?-.125:s==1?.375:s==2?.125:-.375, s==0?-.375:s==1?-.125:s==2?.375:.125))*uPix;
    vec3 oc=vec3(vW.x+j.x,vW.y+j.y-uOrg,0.)-uC.xyz; float ao=dot(a,oc);
    float b=dot(oc,dir)-ao*ad, c=dot(oc,oc)-ao*ao-R*R, q=b*b-A*c; if(q<0.) continue;
    q=sqrt(q); float t0=(-b-q)/A, t1=(-b+q)/A; vec3 n=vec3(0.); float kind=0.;
    // 両端の平らな面で切る
    float e0=(-h-ao)/(abs(ad)<1e-4?1e-4:ad), e1=(h-ao)/(abs(ad)<1e-4?1e-4:ad); if(e0>e1){ float x=e0; e0=e1; e1=x; }
    if(e1<t1){ t1=e1; n=ad>0.?a:-a; kind=1.; } t0=max(t0,e0);
    if(uCut.w>0.){
      // 書いてすり減った、斜めの面
      float md=dot(uCut.xyz,dir), mo=uCut.w-dot(uCut.xyz,oc); float x=mo/(abs(md)<1e-4?1e-4:md);
      if(md>0.){ if(x<t1){ t1=x; n=uCut.xyz; kind=2.; } } else t0=max(t0,x);
    }
    if(t1<=t0) continue;
    vec3 p=oc+dir*t1; float ax=dot(p,a); vec3 rad=(p-a*ax)/R; if(kind<.5) n=rad;
    vec3 u=normalize(cross(a,vec3(.1,1.,.2))), v=cross(a,u); float th=atan(dot(rad,v),dot(rad,u));
    float n1=texture(uGrain,vec2(ax/38.+uSeed,th*.17+uSeed)).r, n2=texture(uGrain,vec2(ax*.012+uSeed*3.,th*.09+uSeed)).g;
    vec3 alb=uCol*(.93+.10*n1);
    float rim=kind<.5?min(h-abs(ax),9.):(1.-length(rad))*R;
    if(uWax<.5){
      // 指でこすれて、ほかの色の粉がうつる。角は欠けて明るい
      if(kind<.5) alb=mix(alb,vec3(.78,.76,.72),.16*smoothstep(.62,1.,n2)*(.4+n1));
      if(kind>1.5) alb=mix(alb,uCol*.72+.24,.5);
      alb=mix(alb,uCol*.8+.2,.5*smoothstep(.9,.0,rim));
      alb*=1.-.10*smoothstep(.80,.95,texture(uGrain,vec2(ax/17.,th*.5)+uSeed*7.).r);
    }
    float hgt=-(uC.y+p.y);  // 床からの高さ
    float occ=mix(.30,1.,smoothstep(-.4*R,1.7*R,hgt+n.y*-R*.9));
    vec3 col=matte(alb,n,occ,0.,BM,AR);
    col+=alb*(AR*.10+BM*.10)*vec3(1.,.86,.66)*max(n.y,0.);  // 底の木からの照り返し
    if(uWax>.5){ vec3 H=normalize(uKey+normalize(dir)); col+=(BM*.10+AR*.02)*pow(max(dot(n,H),0.),18.); }
    sum+=vec4(enc(col),1.);
  }
  sum*=.25; if(sum.a<.003) discard;
  o=vec4(sum.rgb+dither()*sum.a,sum.a);
}`;

/** 粉受けに立てかけた、これから貼る写真。板に貼ってあるものと同じ、つやのある印画紙 */
export const SNAP_FS = `
${LIT}
${ENV}
${MATTE}
const float VK=${VIEW_K.toFixed(2)};
uniform float uOrg; uniform vec3 uAt; uniform vec3 uU; uniform vec3 uV; uniform vec2 uHalf; uniform float uPix;
uniform sampler2D uShots; uniform float uKind;  // 左の絵か、右の絵か
uniform vec4 uOver; uniform vec3 uOverU; uniform vec3 uOverV;  // 手前に重なる写真 (w が 0 なら無い)
in vec2 vW; out vec4 o;
float sheet(vec3 q){ vec3 d=q-uOver.xyz; vec2 e=abs(vec2(dot(d,uOverU),dot(d,uOverV)))-uHalf; return length(max(e,0.))+min(max(e.x,e.y),0.); }
void main(){
  vec3 m=normalize(cross(uU,uV)), dir=vec3(0.,-VK,1.), ro=vec3(vW.x,vW.y-uOrg,0.)-uAt;
  if(dot(m,dir)<0.) m=-m;
  vec3 q=ro-dir*(dot(ro,m)/dot(dir,m)); vec2 p=vec2(dot(q,uU),dot(q,uV)), f=max(fwidth(p),vec2(1e-3));
  vec2 ih=uHalf-1.7, u=clamp(p/ih*.5+.5,.008,.992);
  vec3 im=pow(texture(uShots,vec2((u.x+uKind)*.5,u.y),-.4).rgb,vec3(2.2))*.90+.010;
  vec2 k=clamp((uHalf-abs(p))/f+.5,0.,1.); float a=k.x*k.y; if(a<.003) discard;
  vec2 g=clamp((ih-abs(p))/f+.5,0.,1.); float ins=g.x*g.y;
  vec3 alb=mix(vec3(.850,.842,.808),im,ins);
  // 立てかけると、紙はゆるくそる
  vec3 n=normalize(m+uV*(.13*p.y/uHalf.y)+uU*(.06*p.x/uHalf.x));
  vec3 B,A; split(B,A);
  float occ=.62+.38*smoothstep(0.,8.,-(uAt.y+q.y)), sh=0.;
  if(uOver.w>.5){
    vec3 w=uAt+q, on=normalize(cross(uOverU,uOverV)); float dn=dot(uKey,on), s=dot(uOver.xyz-w,on)/(abs(dn)<.05?.05:dn), b=.5+max(s,0.)*(.03+uCast.z);
    sh=(1.-smoothstep(-b,b,sheet(w+uKey*max(s,0.))))*step(0.,s); occ*=1.-.58*exp(-max(sheet(w),0.)/2.2);
  }
  vec3 c=matte(alb,n,occ,sh,B,A);
  vec3 V=normalize(dir); c+=envOf(reflect(-V,n))*(.035+.72*pow(1.-max(dot(n,V),0.),5.))*mix(.5,1.,ins)*(.35+.65*dot(A+B,vec3(.333)))*.8*occ;
  // 紙の厚み。光の側だけ、ふちが細く光る
  c*=1.+.12*smoothstep(1.2,.1,min(uHalf.x+p.x,uHalf.y+p.y))-.12*smoothstep(1.2,.1,uHalf.x-p.x);
  o=vec4((enc(c)+dither())*a,a);
}`;

export { QUAD_VS };
