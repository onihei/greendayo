import { CAST, ENV, SWEPT } from "./shaders-things";
import { LIT, WOOD } from "./shaders";

// 黒板の上の壁と天井にある物のシェーダ。天井、時計、スピーカー、習字の貼り紙。
// 引いて見たときと、縦に長い画面でだけ目に入る。

/**
 * 天井。45cm x 91cm の吸音ボードと、窓と平行に並ぶ蛍光灯。目の高さは床から 1.5m に決めてあり、
 * 画面を上下に送っても、奥行きの見えかたは変わらない (建物の写真で、レンズをずらして撮るのと同じ)
 */
export const CEIL_FS = `
${LIT}
${WOOD}
uniform vec3 uEye;    // 目の x, y と、壁からの距離
uniform float uCeil;  // 壁と天井の境目の y
uniform float uOn;    // 蛍光灯がついている度合い
uniform float uPix; uniform float uDay;
in vec2 vW; out vec4 o;
const float TRIM=26.;
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
/** 幅 w の線が、1 画素 (幅 f) をおおう割合 */
float seam(float v, float per, float w, float f){
  float d=abs(fract(v/per+.5)-.5)*per; return clamp(min(d+f*.5,w*.5)-max(d-f*.5,-w*.5),0.,f)/f;
}
void main(){
  vec3 B,A; split(B,A);
  float y=vW.y-uCeil;
  if(y>TRIM){ float a=.22*exp(-(y-TRIM)/16.)+.17*exp(-(y-TRIM)/120.); o=vec4(0.,0.,0.,a); return; }
  if(y>0.){
    // 壁と天井のあいだの、木の見切り
    vec3 w=woodOf(vW.x,y*1.4,17.)*.92; float lip=smoothstep(TRIM,TRIM-3.,y);
    vec3 c=w*A*(.70+.34*lip)*(1.-.45*exp(-y/5.));
    o=vec4(enc(c)+dither(),1.); return;
  }
  #define TO(h) float((h)-uEye.y)/(vW.y-uEye.y)
  float t=TO(uCeil), z=uEye.z*(1.-t), x=uEye.x+(vW.x-uEye.x)*t;
  float dt=abs(t/(vW.y-uEye.y)), fz=uPix*uEye.z*dt, fx=uPix*(t+abs(vW.x-uEye.x)*dt);
  vec3 alb=vec3(.800,.785,.735)*(.95+.08*texture(uGrain,vec2(x,z)/1700.).g);
  alb*=.975+.045*hash(floor(vec2(x/607.,z/303.)))*smoothstep(260.,60.,fz);
  alb*=1.-.36*max(seam(x,607.,4.5,fx),seam(z,303.,4.5,fz));
  // 虫食いもようの細かい穴
  float hole=texture(uGrain,vec2(x,z)/150.).a; alb*=1.-.10*smoothstep(.60,.86,hole)*smoothstep(18.,3.,fz);
  // 窓ぎわ (左) ほど明るい。床に当たった日ざしが、下から照りかえす
  float side=smoothstep(-2600.,4200.,x);
  vec3 air=(A*mix(1.10,.84,side)+uDay*vec3(.200,.168,.112)*mix(1.,.45,side))*(1.-.40*exp(-z/240.));
  air*=1.+.30*uOn;
  // 蛍光灯。90cm おきではなく、2.5m の列が 3.4m おき。器具は天井から 7cm さがっている
  float t2=TO(uCeil+46.), z2=uEye.z*(1.-t2), x2=uEye.x+(vW.x-uEye.x)*t2;
  vec2 per=vec2(1680.,2260.), org=vec2(960.,1350.), half2=vec2(80.,418.);
  vec2 cell=vec2(floor((x2-org.x)/per.x+.5),max(0.,floor((z2-org.y)/per.y+.5))), q=vec2(x2,z2)-org-cell*per;
  vec2 cell1=vec2(floor((x-org.x)/per.x+.5),max(0.,floor((z-org.y)/per.y+.5))), e=abs(vec2(x,z)-org-cell1*per)-half2;
  float near=length(max(e,0.));
  vec3 c=alb*(air*(1.-.34*exp(-near/20.)*(1.-uOn))+uOn*vec3(.62,.60,.54)*(exp(-near/70.)*.9+exp(-near/420.)*.35));
  vec2 k=clamp((half2-abs(q))/vec2(fx,fz)+.5,0.,1.); float body=k.x*k.y;
  if(body>0.){
    // 富士山を逆さにした形の、白い反射板。左の面は窓を向き、右の面は日かげ
    float u=q.x/half2.x, tube=1.-smoothstep(.17,.17+fx/half2.x+.02,abs(u)), sock=smoothstep(.955,.975,abs(q.y)/half2.y);
    vec3 f=vec3(.86,.86,.83)*air*(u<0.?1.20:.80);
    f=mix(f,vec3(.93,.94,.92)*air*(1.12-.55*u*u*30.*(u>0.?1.:.3)),tube*(1.-sock));
    f=mix(f,vec3(.30,.30,.29)*air,tube*sock);
    f=mix(f,mix(vec3(.90,.88,.80)*(1.25-.45*abs(u)),vec3(2.4,2.35,2.15),tube*(1.-sock)),uOn);
    c=mix(c,f,body);
  }
  o=vec4(enc(c)+dither(),1.);
}`;

/** 学校の丸い時計。直径 35cm、厚み 4.5cm */
export const CLOCK_FS = `
${LIT}
${ENV}
${CAST}
uniform vec3 uAt;     // x, y, 半径
uniform vec2 uHands;  // 短い針と長い針の向き (12 時が 0、右まわり)
uniform vec4 uCam;
uniform sampler2D uFace; uniform float uPix;
in vec2 vW; out vec4 o;
/** 先の細い針までの距離 */
float hand(vec2 p, float a, float back, float len, float w){
  float al=p.x*sin(a)-p.y*cos(a), ac=p.x*cos(a)+p.y*sin(a);
  return max(abs(ac)-w*(1.-.38*clamp(al/len,0.,1.)),max(-back-al,al-len));
}
float hands(vec2 p, float R){ return min(min(hand(p,uHands.x,R*.12,R*.50,R*.040),hand(p,uHands.y,R*.15,R*.76,R*.028)),length(p)-R*.055); }
void main(){
  float R=uAt.z, UP=30., r, aa=uPix*.7; vec2 p=vW-uAt.xy; r=length(p);
  // 円柱の影は、円を影の向きへずらしていった跡
  vec2 k=uCast.xy*UP; float h=clamp(dot(p,k)/max(dot(k,k),1e-3),0.,1.), b=.7+uCast.z*UP*h*1.5;
  float hard=1.-smoothstep(-b,b,length(p-k*h)-R), air=.46*exp(-max(r-R,0.)/9.)+.14*exp(-max(r-R,0.)/30.);
  float dark=1.-dot(castOf(hard,min(air,.7)),vec3(.3333));
  float a=1.-smoothstep(R-aa,R+aa,r);
  if(a<.003){ if(dark<.004) discard; o=vec4(0.,0.,0.,dark); return; }
  vec3 B,A; split(B,A); vec3 L=A+B; vec2 dir=r>1e-3?p/r:vec2(0.);
  float in0=R*.895; vec3 c;
  // 文字盤。枠より 9px 奥にあり、枠の影が落ちる
  float sh=smoothstep(-1.,1.,length(p-uCast.xy*9.)-in0), hs=1.-smoothstep(-.9,.9,hands(p-uCast.xy*6.,R));
  float ink=texture(uFace,p/(R*2.)+.5).r;
  vec3 alb=mix(vec3(.870,.860,.815),vec3(.030,.031,.034),ink);
  c=alb*(A*(1.-.30*exp(-max(in0-r,0.)/7.))+B*(1.-max(sh,hs*.9)));
  c=mix(c,vec3(.024,.025,.028)*L,1.-smoothstep(-aa,aa,hands(p,R)));
  // ガラス。少しふくらんでいて、窓がうっすら映る
  vec3 N=normalize(vec3(dir*(r/R)*.13,1.)), V=normalize(vec3((uCam.xy-vW)*uCam.z,uCam.w));
  c+=envOf(reflect(-V,N))*.034;
  // 枠。半円の断面の、灰色のアルミ
  float s=clamp((r-in0)/(R-in0),0.,1.)*2.-1.; N=vec3(dir*s*.92,sqrt(1.-s*s*.846));
  vec3 H=normalize(uKey+vec3(0.,0.,1.));
  vec3 f=vec3(.400,.405,.400)*(A*(.72+.28*dot(N,vec3(-.42,-.55,.72)))+B*min(max(dot(N,uKey),0.)/max(uKey.z,.2),2.2));
  f+=(B*.55+A*.10)*pow(max(dot(N,H),0.),22.)+envOf(reflect(-V,N))*.10;
  c=mix(c,f,smoothstep(in0-aa,in0+aa,r));
  o=vec4((enc(c)+dither())*a,a+(1.-a)*dark);
}`;

/** 校内放送のスピーカー。木の箱に、茶色の布が張ってある。39cm x 28cm、奥行き 12cm */
export const SPEAKER_FS = `
${LIT}
${CAST}
${WOOD}
${SWEPT}
uniform vec4 uAt;  // x, y, 半分の幅, 半分の高さ
uniform float uPix;
in vec2 vW; out vec4 o;
void main(){
  vec2 p=vW-uAt.xy, h=uAt.zw; float UP=78., aa=uPix*.7;
  vec2 s=swept(p,h,4.,uCast.xy*UP); float b=.8+uCast.z*UP*s.y*1.5, d=sbox(p,h,4.);
  float hard=1.-smoothstep(-b,b,s.x), air=.55*exp(-max(d,0.)/14.)+.18*exp(-max(d,0.)/44.);
  float dark=1.-dot(castOf(hard,min(air,.75)),vec3(.3333)), a=1.-smoothstep(-aa,aa,d);
  if(a<.003){ if(dark<.004) discard; o=vec4(0.,0.,0.,dark); return; }
  vec3 B,A; split(B,A);
  // 板の枠
  bool up=abs(p.x)/h.x>abs(p.y)/h.y&&h.x-abs(p.x)<15.;
  vec3 w=woodOf(up?p.y*1.6+400.:p.x*1.6,up?p.x*1.5:p.y*1.5,up?21.:23.)*vec3(.86,.80,.72);
  float edge=smoothstep(0.,3.,-d);
  vec3 c=w*(A*(.80+.20*edge)+B)*(1.+(1.-edge)*(dot(sign(p),vec2(-.10,-.16))));
  // 布。枠より 12px 奥
  float g=sbox(p,h-15.,2.), wv=texture(uGrain,p/vec2(9.,26.)).r*.5+texture(uGrain,p.yx/vec2(9.,26.)).r*.5;
  vec2 q=p-uCast.xy*12.; float sh=smoothstep(-1.,1.,sbox(q,h-15.,2.));
  vec3 cloth=vec3(.235,.185,.125)*mix(1.,.62+.76*wv,smoothstep(2.2,.5,uPix));
  // 布の向こうに、丸い口がうっすら見える
  cloth*=1.-.09*smoothstep(4.,-4.,length(p)-h.y*.62);
  cloth*=(1.-.45*exp(-max(-g,0.)/6.));
  c=mix(c,cloth*(A+B*(1.-sh)),1.-smoothstep(-aa,aa,g));
  // 学校の名札のような、小さな札
  float tag=sbox(p-vec2(0.,h.y-7.5),vec2(22.,3.6),1.); c=mix(c,vec3(.55,.53,.48)*(A+B),1.-smoothstep(-aa,aa,tag));
  o=vec4((enc(c)+dither())*a,a+(1.-a)*dark);
}`;

/** 習字の貼り紙 1 枚。半紙の下の角は、少し浮いている */
export const HANSHI_FS = `
${LIT}
${CAST}
uniform vec4 uAt;    // x, y と、傾きの cos, sin
uniform vec4 uDim;   // 半分の幅, 半分の高さ, 左下と右下の浮き
uniform vec4 uCell;  // 墨の絵の中の場所
uniform sampler2D uInk; uniform float uPix;
in vec2 vW; out vec4 o;
vec2 loc(vec2 w){ vec2 d=w-uAt.xy; return vec2(d.x*uAt.z+d.y*uAt.w,-d.x*uAt.w+d.y*uAt.z); }
float bx(vec2 l){ vec2 d=abs(l)-uDim.xy; return length(max(d,0.))+min(max(d.x,d.y),0.); }
float lift(vec2 l){ vec2 u=clamp(l/uDim.xy,-1.,1.); float f=smoothstep(.1,1.,u.y); return .7+f*f*mix(uDim.z,uDim.w,u.x*.5+.5)*(.45+.55*u.x*u.x); }
void main(){
  vec2 l=loc(vW); float aa=uPix*.7, d=bx(l), z=1.;
  for(int i=0;i<3;i++) z=lift(loc(vW-uCast.xy*z));
  float b=.5+z*(.05+uCast.z), hard=1.-smoothstep(-b,b,bx(loc(vW-uCast.xy*z)));
  float air=.30*exp(-max(d,0.)/(1.6+z*.8));
  float dark=1.-dot(castOf(hard,air),vec3(.3333)), a=1.-smoothstep(-aa,aa,d);
  if(a<.003){ if(dark<.004) discard; o=vec4(0.,0.,0.,dark); return; }
  vec3 B,A; split(B,A);
  vec2 u=l/uDim.xy*.5+.5; float e=1.5;
  vec2 g=vec2(lift(l+vec2(e,0.))-lift(l-vec2(e,0.)),lift(l+vec2(0.,e))-lift(l-vec2(0.,e)))/(2.*e);
  // 紙の細かいしわ
  float w0=texture(uGrain,l/520.+uAt.x*.013).g, w1=texture(uGrain,(l+vec2(2.,3.))/520.+uAt.x*.013).g; g+=vec2(.8,1.)*(w1-w0)*.75;
  vec3 N=normalize(vec3(-g,1.));
  float ink=texture(uInk,mix(uCell.xy,uCell.zw,u)).r;
  vec3 alb=mix(vec3(.880,.868,.820),vec3(.030,.029,.032),ink);
  vec3 c=alb*(A*(.82+.18*dot(N,vec3(-.42,-.55,.72))/.72)+B*min(max(dot(N,uKey),0.)/max(uKey.z,.2),1.6));
  // 四すみの画びょう
  vec2 t=abs(l)-uDim.xy+7.; float pin=length(t)-3.4;
  c=mix(c,vec3(.62,.47,.20)*(A*.8+B*1.1)*(1.1-.10*(t.x+t.y)),1.-smoothstep(-aa,aa,pin));
  o=vec4((enc(c)+dither())*a,a+(1.-a)*dark);
}`;
