// 黒板まわりのシェーダ。色はすべて光の量 (リニア) で計算し、最後に 1/2.2 乗して出す。
// 影や光のかけ算は、1/2.2 乗したあとの画面の上でもほぼそのまま成り立つので、重ね塗りの順を気にしなくてよい。

import { BOARD } from "../tuning";
import { CANOPY } from "./light";

const HASH = `
uint pcg(uint v){ uint s=v*747796405u+2891336453u; uint w=((s>>((s>>28u)+4u))^s)*277803737u; return (w>>22u)^w; }
float rnd(ivec2 p, uint s){ return float(pcg(uint(p.x)+pcg(uint(p.y)+pcg(s))))/4294967295.; }
`;

/** 板の座標 → 画面 */
export const CAM = `
uniform vec4 uCam;   // まん中の x, y, 倍率, 目までの距離
uniform vec2 uView;  // 画面 (CSS px)
vec4 clipOf(vec2 w, float z){
  float k = uCam.z/(1.-z*uCam.z/uCam.w);
  vec2 s = (w-uCam.xy)*k;
  return vec4(s.x/uView.x*2., -s.y/uView.y*2., 0., 1.);
}
`;

/** 光。どの絵も、ここを通して同じ光を受ける */
export const LIT = `
uniform sampler2D uLight;  // 光の量 / 2 の平方根。a は、そのうちまっすぐ来る光の割合
uniform sampler2D uGrain;
uniform vec2 uRes;   // 画面 (端末の px)
uniform vec3 uAmb;   // 空と部屋から回ってくる光の色
uniform vec3 uCast;  // まっすぐ来る光の影が、高さ 1px あたりにのびる x, y と、ぼけ
uniform vec3 uKey;   // その光の来る向き
const vec3 LUM=vec3(.30,.59,.11);
vec4 lightRaw(){ vec4 v=texture(uLight, gl_FragCoord.xy/uRes); return vec4(v.rgb*v.rgb*2., v.a); }
vec3 lightHere(){ return lightRaw().rgb; }
/** まっすぐ来る光 (影ができる) と、回ってくる光 (影がうすい) に分ける */
void split(out vec3 beam, out vec3 air){
  vec4 v=lightRaw(); air=min(v.rgb, uAmb*(dot(v.rgb,LUM)*(1.-v.a)/max(dot(uAmb,LUM),.001))); beam=v.rgb-air;
}
float dither(){ return (texelFetch(uGrain, ivec2(gl_FragCoord.xy)%512, 0).b-.5)/255.; }
/** 光の量を画面の値へ。.6 をこえる明るさは、白く飛ばないようにゆるく詰める */
vec3 enc(vec3 c){ c=max(c,0.); c=mix(c, 1.-.4*exp((.6-c)*2.5), step(.6,c)); return pow(c, vec3(1./2.2)); }
`;

/** 枠の木。x = 木目の向き、t = それに直角、id = どの板か */
export const WOOD = `
vec3 woodOf(float x, float t, float id){
  float g1=texture(uGrain,vec2(x*.00042+id*.37, t*.0125+id*.21)).a, g2=texture(uGrain,vec2(x*.0021+id*.7,t*.052+id*.4)).a, g3=texture(uGrain,vec2(x*.012,t*.16+id)).r;
  float ring=.5+.5*sin((t*.62+g1*7.5+x*.0016)*1.9);
  vec3 c=mix(vec3(.560,.330,.142),vec3(.700,.455,.225),smoothstep(.15,.9,g1*.65+ring*.35));
  return c*(.86+.20*g2)*(.93+.12*g3);
}`;

const DRAG = `
uniform vec4 uRect;
/** 引きずった粉の帯の濃さ。箱のはしでは消えていく */
float dragOf(vec3 left, float g, vec2 uv){
  vec2 e=min(uv,1.-uv)*(uRect.zw-uRect.xy);
  return min(max(left.r,max(left.g,left.b))*(.75+.5*g)*smoothstep(0.,14.,min(e.x,e.y))*.62,.30);
}`;

export const FULL_VS = `
layout(location=0) in vec2 q;
out vec2 vUv;
void main(){ vUv=q*.5+.5; gl_Position=vec4(q,0.,1.); }
`;

/** くり返して使えるノイズの絵。R=チョークの乗りを決める板のざらつき G=大きなむら B=白色 A=すじ用 */
export const GRAIN_FS = `
${HASH}
in vec2 vUv; out vec4 o;
float vn(vec2 uv, int per, uint s){
  vec2 p=uv*float(per); ivec2 i=ivec2(floor(p)); vec2 f=fract(p);
  f=f*f*f*(f*(f*6.-15.)+10.);
  ivec2 a=ivec2((i.x%per+per)%per,(i.y%per+per)%per), b=ivec2((a.x+1)%per,(a.y+1)%per);
  return mix(mix(rnd(a,s),rnd(ivec2(b.x,a.y),s),f.x), mix(rnd(ivec2(a.x,b.y),s),rnd(b,s),f.x), f.y);
}
// 正規分布に近い和を 0..1 に均等にならす
float even(float v, float mean, float sd){ float x=(v-mean)/sd; return clamp(.5+.5*tanh(x*.8+.06*x*x*x),0.,1.); }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  float w=rnd(p,7u);
  float r=.16*w+.30*vn(vUv,256,1u)+.27*vn(vUv,128,2u)+.17*vn(vUv,64,3u)+.10*vn(vUv,32,4u);
  float g=.42*vn(vUv,8,11u)+.27*vn(vUv,16,12u)+.18*vn(vUv,32,13u)+.13*vn(vUv,64,14u);
  float a=.30*vn(vUv,32,21u)+.40*vn(vUv,64,22u)+.30*vn(vUv,128,23u);
  o=vec4(even(r,.5,.110), even(g,.5,.128), w, even(a,.5,.130));
}`;

/** 線を、太さのある筆あとにして焼く。1 本の節 = 1 インスタンス */
export const INK_VS = `
layout(location=0) in vec2 q;
layout(location=1) in vec4 aSeg;  // x0 y0 x1 y1
layout(location=2) in vec4 aWP;   // 太さの半分 x2, 力 x2
layout(location=3) in vec3 aU;    // 線の頭からの長さ x2, 種
uniform vec4 uBox;                // 焼く先の左上 x, y, 幅, 高さ (板の px)
uniform float uGrow;
out vec2 vP; flat out vec4 vSeg; flat out vec4 vWP; flat out vec3 vU;
void main(){
  vec2 d=aSeg.zw-aSeg.xy; float L=length(d); vec2 t=L>1e-4?d/L:vec2(1.,0.); vec2 n=vec2(-t.y,t.x);
  float r=max(aWP.x,aWP.y)*1.12+uGrow;
  vec2 w=(aSeg.xy+aSeg.zw)*.5+t*q.x*(L*.5+r)+n*q.y*r;
  vP=w; vSeg=aSeg; vWP=aWP; vU=aU;
  gl_Position=vec4((w-uBox.xy)/uBox.zw*2.-1.,0.,1.);
}`;

export const INK_FS = `
uniform sampler2D uGrain;
uniform vec3 uTint;
uniform float uMono;
uniform float uAa;
in vec2 vP; flat in vec4 vSeg; flat in vec4 vWP; flat in vec3 vU;
out vec4 o;
void main(){
  vec2 d=vSeg.zw-vSeg.xy; float L=length(d); vec2 t=L>1e-4?d/L:vec2(1.,0.);
  vec2 r=vP-vSeg.xy; float s=clamp(dot(r,t),0.,L);
  float k=L>1e-4?s/L:0.;
  float w=mix(vWP.x,vWP.y,k), p=mix(vWP.z,vWP.w,k);
  float u=mix(vU.x,vU.y,k);
  vec2 off=r-t*s; float dist=length(off);
  float v=dist/w*sign(off.x*t.y-off.y*t.x);
  // チョークの面は平らでないので、線に沿って 3 本ほどの筋が走る。押しつけられた縁のほうが、少し濃い
  float st=texture(uGrain, vec2(u*.0011+vU.z*3.1, v*.026+vU.z*7.7)).a;
  float sk=texture(uGrain, vec2(u*.0062+vU.z*1.7, vU.z)).g;
  p*=.60+.62*st; p*=.86+.22*smoothstep(.15,.8,abs(v)); p*=.86+.24*sk;
  // 縁はほぼまっすぐ (揺れは太さの ±4%) で、幅いっぱいまで同じ濃さ。かすれは、板の粒として中に出る
  float rag=(texture(uGrain, vec2(u*.011+vU.z*2.3, vU.z*3.3)).r-.5)*.08, e=uAa/w;
  p*=1.-smoothstep(.88-e,1.02+e,abs(v)+rag);
  o=uMono>.5 ? vec4(p) : vec4(uTint*p, p);
}`;

/** 黒板消しの通ったあと。両端は角ばっている。a = 拭きとった割合、rgb = 引きずって残った粉 */
export const WIPE_FS = `
uniform sampler2D uGrain; uniform sampler2D uMask;
uniform float uShort; uniform vec4 uBox; uniform float uMono; uniform float uDrag;
in vec2 vP; flat in vec4 vSeg; flat in vec4 vWP; flat in vec3 vU;
out vec4 o;
void main(){
  vec2 d=vSeg.zw-vSeg.xy; float L=length(d); vec2 t=L>1e-4?d/L:vec2(1.,0.);
  vec2 r=vP-vSeg.xy; float a=dot(r,t); float s=clamp(a,0.,L);
  // aWP.zw は、この節の頭 / しっぽが線の端かどうか
  float over=a<0.?-a:(a>L?a-L:0.);
  bool cap=(a<0.&&vWP.z>.5)||(a>L&&vWP.w>.5);
  float w=vWP.x;
  vec2 off=cap ? r-t*a : r-t*s;
  float v=length(off)/w*sign(off.x*t.y-off.y*t.x);
  float u=mix(vU.x,vU.y,L>1e-4?s/L:0.);
  float st=texture(uGrain, vec2(u*.00035+vU.z, v*.085+vU.z*5.3)).a;
  float m=1.-smoothstep(.95,1.01,abs(v));
  if(cap) m*=1.-smoothstep(uShort*.9,uShort*1.05,over);
  // 端はフェルトの押さえが弱く、すじ状に取り残す
  m*=mix(1., smoothstep(.15,.6,st+.25*(1.-abs(v))/.12), smoothstep(.88,1.,abs(v)));
  // 布がつかんだ粉は、消した向きに 30〜60mm 引きずられる
  vec4 k=vec4(0.); float n=0.;
  for(int i=0;i<10;i++){
    float l=1.5+float(i)*4.4+st*5., e=exp(-l/20.);
    k+=textureLod(uMask,(vP-t*l-uBox.xy)/uBox.zw,2.)*e; n+=e;
  }
  k/=n;
  o=vec4((uMono>.5?k.rrr:k.rgb)*(.45+1.1*st*st)*m*uDrag, m);
}`;

/** 端末の字の形 (絵文字など) を写しとる */
export const STAMP_VS = `
layout(location=0) in vec2 q;
uniform vec4 uBox; uniform vec4 uAt; // x, y, 大きさの半分, 角度
out vec2 vUv;
void main(){
  vUv=q*.5+.5; float c=cos(uAt.w), s=sin(uAt.w); vec2 r=q*uAt.z;
  vec2 w=uAt.xy+vec2(r.x*c-r.y*s, r.x*s+r.y*c);
  gl_Position=vec4((w-uBox.xy)/uBox.zw*2.-1.,0.,1.);
}`;
export const STAMP_FS = `
uniform sampler2D uSrc; uniform float uNib;  // 線の太さの半分 (写しの中の割合)
in vec2 vUv; out vec4 o;
void main(){
  // 絵文字を見ながら、1 本のチョークで描いた線画にする。輪郭と、中の色の境目だけをなぞる
  vec2 uv=vUv+.009*vec2(sin(vUv.y*8.+1.),sin(vUv.x*7.+4.));
  float a0=1.,a1=0.,l0=1.,l1=0.;
  for(int i=0;i<16;i++){
    float t=float(i)*2.39996, r=uNib*sqrt((float(i)+1.)/16.);
    vec4 c=texture(uSrc,uv+vec2(cos(t),sin(t))*r);
    a0=min(a0,c.a); a1=max(a1,c.a);
    if(c.a>.9){ float y=sqrt(dot(c.rgb/c.a,vec3(.3,.59,.11))); l0=min(l0,y); l1=max(l1,y); }
  }
  float line=max(smoothstep(.45,.8,a1-a0),smoothstep(.16,.34,l1-l0));
  vec4 c=texture(uSrc,uv);
  // 中は、明るい所だけを斜めにさっと塗る
  float hatch=smoothstep(.1,.7,sin((vUv.x*1.2+vUv.y)*62.));
  float fill=c.a*smoothstep(.45,.9,dot(c.rgb,vec3(.3,.59,.11)))*(.12+.22*hatch);
  o=vec4(max(line*.86,fill));
}`;

export const COPY_FS = `
uniform sampler2D uSrc; uniform vec4 uTint;
in vec2 vUv; out vec4 o;
void main(){ vec4 c=texture(uSrc,vUv); o=uTint.a>.5?vec4(uTint.rgb*c.r,c.r)*.96:c; }`;

/** 板いちめんの、拭きのこしのもや。1 本 = 黒板消しの 1 往復 */
export const HAZE_FS = `
uniform sampler2D uGrain;
in vec2 vP; flat in vec4 vSeg; flat in vec4 vWP; flat in vec3 vU;
out vec4 o;
void main(){
  vec2 d=vSeg.zw-vSeg.xy; float L=length(d); vec2 t=d/L;
  vec2 r=vP-vSeg.xy; float a=dot(r,t); vec2 off=r-t*a;
  float v=length(off)/vWP.x*sign(off.x*t.y-off.y*t.x);
  float st=texture(uGrain, vec2((vU.x+a)*.00022+vU.z, v*.10+vU.z*3.7)).a;
  float br=texture(uGrain, vec2((vU.x+a)*.0011+vU.z*2., vU.z*5.)).g;
  float m=(1.-smoothstep(.90,1.0,abs(v)));
  m*=smoothstep(-vWP.x*.35,vWP.x*.6,a)*(1.-smoothstep(L-vWP.x*.6,L+vWP.x*.35,a));
  float ridge=smoothstep(.86,.95,abs(v))*(1.-smoothstep(.95,1.,abs(v)));
  float val=vWP.z*(.35+.95*st)*(.55+.9*br)+ridge*.22*br;
  float al=m*vWP.w;
  o=vec4(clamp(val,0.,1.)*al, 0., 0., al);
}`;

export const QUAD_VS = `
layout(location=0) in vec2 q;
${CAM}
uniform vec4 uRect;  // 左, 上, 右, 下
out vec2 vW; out vec2 vUv;
void main(){ vUv=q*.5+.5; vW=mix(uRect.xy,uRect.zw,vUv); gl_Position=clipOf(vW,0.); }
`;

/** 板 1 枚 */
export const PANEL_FS = `
${LIT}
uniform vec4 uRect; uniform vec4 uBoard; uniform vec4 uCam;
uniform sampler2D uHaze;
uniform vec4 uTone;    // 種, 新しさ, 0, 0
uniform vec4 uSheen;   // 照り返しの x, y, 広がり, 強さ
uniform float uPix;
in vec2 vW; out vec4 o;
float grainAt(vec2 w){ return texture(uGrain,w/74.).r; }
void main(){
  vec3 B,A; split(B,A); vec3 L=A+B;
  vec2 hz=(vW+vec2(uTone.x*913.,uTone.x*477.))/1900.;
  float haze=texture(uHaze,hz).r;
  haze=mix(haze, texture(uHaze,hz*.47+.31).r, .38);
  float g=grainAt(vW), big=texture(uGrain,vW/2300.+uTone.x).g, mid=texture(uGrain,vW/610.+uTone.x*2.).g;
  // 緑の塗装。新しい板は少し青みが残っていて、もやも薄い
  vec3 base=mix(vec3(.0195,.0760,.0520), vec3(.0170,.0800,.0580), uTone.y);
  base*=.93+.10*big+.05*mid;
  float fine=smoothstep(1.6,.25,uPix);
  base*=1.+(g-.5)*.10*fine;
  float dust=(.004+haze*.056)*(1.-.45*uTone.y);
  dust*=1.+(g-.5)*.8*fine;
  vec3 c=mix(base, vec3(.80,.84,.80), dust);
  // 枠が板に落とす影。枠の厚みは 15px (22mm)
  vec2 a=vW-uBoard.xy, b=uBoard.zw-vW, k=uCast.xy*15.; float s=.6+uCast.z*15.;
  float hard=min(k.x>.5?smoothstep(k.x-s,k.x+s,a.x):1., smoothstep(k.y-s,k.y+s,a.y));
  float near=min(min(a.x,b.x),min(a.y,b.y));
  // 回ってくる光も、枠のきわでは半分さえぎられる
  float air=(1.-.42*exp(-max(near,0.)/6.))*(1.-.30*exp(-max(a.x,0.)/20.))*(1.-.34*exp(-max(a.y,0.)/22.));
  c*=A*air+B*hard;
  // 窓や灯りの照り返し。目の位置につれて動く
  vec2 e=(vW-uSheen.xy)/uSheen.z; float sp=exp(-dot(e*vec2(1.,.62),e*vec2(1.,.62)));
  c+=vec3(1.,.985,.95)*sp*uSheen.w*(.72+.5*mid)*(1.-haze*.5);
  // 継ぎ目。2px の溝と、光を受ける右と下の角
  vec2 j=min(vW-uRect.xy,uRect.zw-vW), f=vW-uRect.xy;
  bool inX=min(a.x,b.x)>j.x+.5, inY=min(a.y,b.y)>j.y+.5;
  float jd=min(inX?j.x:99., inY?j.y:99.), lit=min(inX&&f.x<30.?f.x:99., inY&&f.y<30.?f.y:99.);
  float w=max(1.,uPix*.8);
  c*=1.-.80*(1.-smoothstep(w*.7,w*1.3,jd));
  c+=L*.045*smoothstep(w*.9,w*1.4,lit)*(1.-smoothstep(w*1.8,w*2.4,lit));
  o=vec4(enc(c)+dither(),1.);
}`;

/** 壁と枠 */
export const ROOM_FS = `
${LIT}
${WOOD}
uniform vec4 uBoard; uniform float uFrame; uniform float uPix;
in vec2 vW; out vec4 o;
float box(vec2 p, vec4 r, float k){ vec2 c=(r.xy+r.zw)*.5, h=(r.zw-r.xy)*.5-k; vec2 d=abs(p-c)-h; return length(max(d,0.))+min(max(d.x,d.y),0.)-k; }
void main(){
  vec3 B,A; split(B,A); vec3 L=A+B;
  vec4 outer=uBoard+vec4(-uFrame,-uFrame,uFrame,uFrame);
  float dOut=box(vW,outer,5.);
  float aa=uPix*.7;
  // 壁。ローラーで塗ったペンキの、細かいゆず肌
  float n1=texture(uGrain,vW/120.).g, n2=texture(uGrain,(vW+vec2(.8,1.1))/120.).g;
  float m1=texture(uGrain,vW/41.).a, m2=texture(uGrain,(vW+vec2(.4,.55))/41.).a;
  float bump=((n2-n1)*.5+(m2-m1)*.42)*smoothstep(2.4,.5,uPix);
  float big=texture(uGrain,vW/2700.).g;
  vec3 wall=vec3(.785,.690,.505)*(.95+.09*big)*(1.+bump*.16);
  // 板は壁から 27px (40mm) 手前にある
  vec2 off=uCast.xy*27.; float sb=1.+uCast.z*34.;
  float hard=smoothstep(-sb,sb,box(vW-off,outer,6.));
  float air=1.-.50*exp(-max(dOut,0.)/7.)-.24*exp(-max(box(vW-vec2(9.,12.),outer,12.),0.)/22.);
  vec3 c=wall*(A*max(air,0.)+B*hard);
  // 枠。明るい木
  vec2 dv=max(uBoard.xy-vW,vW-uBoard.zw);
  bool vert=dv.x>dv.y;
  float t=max(dv.x,dv.y);
  float side=vert?(vW.x<uBoard.x?-1.:1.):(vW.y<uBoard.y?-1.:1.);
  float along=vert?vW.y:vW.x;
  float id=(vert?2.:5.)+side;
  float g2=texture(uGrain,vec2(along*.0021+id*.7,t*.052+id*.4)).a;
  vec3 wood=woodOf(along,t,id);
  float inn=smoothstep(0.,3.4,t), ot=smoothstep(uFrame,uFrame-4.2,t);
  float slope=(1.-inn)*-1.+(1.-ot)*1.;
  vec3 N=normalize(vec3(vert?vec2(slope*side,0.):vec2(0.,slope*side),1.15));
  float nl=max(dot(N,uKey),0.)/max(uKey.z,.2);
  vec3 f=wood*(A*(.80+.20*N.z-.16*dot(N.xy,vec2(.5,.7)))+B*min(nl,2.2))*(.42+.58*inn);
  vec3 H=normalize(uKey+vec3(0.,0.,1.)); f+=(B*.10+A*.02)*pow(max(dot(N,H),0.),26.)*(.6+.6*g2);
  // 留め継ぎ (角の 45 度の線)
  float mitre=abs(dv.x-dv.y)*.7071; bool corner=min(dv.x,dv.y)>-1.;
  if(corner) f*=1.-.42*(1.-smoothstep(aa,aa+.9,mitre));
  f*=1.-.35*smoothstep(2.,0.,uFrame-t);
  c=mix(f,c,smoothstep(-aa,aa,dOut));
  o=vec4(enc(c)+dither(),1.);
}`;

/** 書きこみ 1 件 */
export const CHALK_FS = `
${LIT}
${DRAG}
uniform sampler2D uMask; uniform sampler2D uWipe;
uniform vec4 uTint;    // チョークの色と、1 色かどうか
uniform float uFade; uniform float uPix; uniform float uLod; uniform float uGhost; uniform vec4 uCam;
uniform float uDrag;   // 引きずった粉を、ここで描くか (くもりへ移したあとは描かない)
in vec2 vW; in vec2 vUv; out vec4 o;
void main(){
  vec4 m=texture(uMask,vUv);
  vec4 h=textureLod(uMask,vUv,uLod);
  float p=uTint.a>.5?m.r:m.a, halo=uTint.a>.5?h.r:h.a;
  vec3 col=uTint.a>.5?uTint.rgb:(m.a>.004?m.rgb/m.a:(h.a>.002?h.rgb/h.a:vec3(1.)));
  vec4 left=texture(uWipe,vUv); float wipe=left.a;
  if(p<.004&&halo<.004&&wipe<.004) discard;
  // 粉の粒 (0.4mm) と、そのかたまり (2mm)。寄って見るほど、もっと細かい粒 (0.15mm) が見えてくる
  float near=smoothstep(.42,.14,uPix);
  float g=texture(uGrain,vW/47.).r*.64+texture(uGrain,vW/163.+.37).r*.36;
  g=mix(g, g*.46+texture(uGrain,vW/15.+.61).r*.54, near);
  g=clamp((g-.5)*mix(1.34,1.7,near)+.5,0.,1.);
  // 引いて見ると、粒は目に見えず平均の濃さになる
  float soft=clamp(uPix*.62,.15,.5);
  float keep=1.-smoothstep(.12,.88,wipe);
  // 引いて見るほど、線をしっかり乗せる。等倍の画面では 1 画素より細くなるので、そのぶんも足す
  float far=smoothstep(.9,1.9,1./uCam.z)*(.16+.15*smoothstep(.9,1.8,uPix));
  float q=(p*.94+far*smoothstep(0.,.5,p))*keep-(1.-keep)*.5;
  float cover=smoothstep(g-soft,g+soft,q)*step(.01,q);
  float thick=mix(mix(.80,.66,near),mix(1.06,1.12,near),smoothstep(-.06,mix(.42,.62,near),q-g));
  float dust=halo*.115*keep;
  float drag=dragOf(left.rgb,g,vUv)*uDrag;
  if(uTint.a<.5&&drag>.003&&p<.01) col=left.rgb/max(left.r,max(left.g,left.b));
  dust=max(dust,drag);
  // 粒のあいだのくぼみにも、うすく粉がのる
  cover=max(cover*.965,smoothstep(.18,.80,p)*mix(.26,.30*(1.2-g),near)*keep);
  // 消したあとに、うすく残る形
  cover=max(cover,p*(1.-keep)*.045);
  float a=clamp(cover+dust*(1.-cover),0.,1.)*uFade;
  a=mix(a, clamp(p*.5+halo*.25,0.,1.)*.55, uGhost);
  vec3 c=col*thick*lightHere();
  o=vec4((enc(c)+dither())*a,a);
}`;

/** 板に白いペンキで書いてある字と枠 */
export const PAINT_FS = `
${LIT}
uniform sampler2D uMask; uniform float uPix;
in vec2 vW; in vec2 vUv; out vec4 o;
void main(){
  float m=texture(uMask,vUv).r; if(m<.004) discard;
  float g=texture(uGrain,vW/58.).r, b=texture(uGrain,vec2(vW.x/420.,vW.y/150.)).g;
  // はげているのは、ごくわずか (面積の 3% まで)
  float worn=smoothstep(.80,.92,g*.42+b*.66)*smoothstep(1.8,.4,uPix);
  float a=m*(.93-.55*worn);
  o=vec4(enc(vec3(.80,.80,.76)*lightHere())*a,a);
}`;

/** 黒板消しが通った帯に残る粉。くもりの絵へ焼く。rgb = 粉の色 x 濃さ x 3 */
export const SWEEP_VS = `
layout(location=0) in vec2 aP; layout(location=1) in vec2 aQ; layout(location=2) in float aL;
uniform vec4 uBox;
out vec2 vP; out vec2 vQ; out float vL;
void main(){ vP=aP; vQ=aQ; vL=aL; gl_Position=vec4((aP-uBox.xy)/uBox.zw*2.-1.,0.,1.); }`;
export const SWEEP_FS = `
uniform sampler2D uGrain; uniform vec3 uTint; uniform float uSeed;
in vec2 vP; in vec2 vQ; in float vL; out vec4 o;
void main(){
  float v=vQ.y, w=abs(v);
  // すじは布のどこが通ったかで決まり、道に沿ってゆっくり変わる
  float st=texture(uGrain,vec2(vQ.x*.00020+uSeed,v*.046+uSeed*3.1)).a, fine=texture(uGrain,vec2(vQ.x*.00045+uSeed*1.7,v*.15+uSeed*5.3)).a;
  float cloud=texture(uGrain,vP/760.+uSeed).g*.6+texture(uGrain,vP/310.+uSeed*3.).g*.4;
  float m=1.-smoothstep(.80,1.,w+.10*(st-.5));
  // 布の端には、押し出された粉が細く寄る
  float d=(.014+.082*st*st+.056*fine*fine+.024*smoothstep(.66,.84,w)*(.3+fine))*(.62+.76*cloud);
  o=vec4(uTint*min(d*vL*3.,1.),1.)*m;
}`;

/** 書きこみのそばに引きずられた粉を、同じ濃さのまま、くもりの絵へ移す */
export const SETTLE_VS = `
layout(location=0) in vec2 q;
uniform vec4 uBox; uniform vec4 uRect;
out vec2 vUv; out vec2 vW;
void main(){ vUv=q*.5+.5; vW=mix(uRect.xy,uRect.zw,vUv); gl_Position=vec4((vW-uBox.xy)/uBox.zw*2.-1.,0.,1.); }`;
export const SETTLE_FS = `
${DRAG}
uniform sampler2D uWipe; uniform sampler2D uGrain; uniform vec4 uTint;
in vec2 vUv; in vec2 vW; out vec4 o;
void main(){
  vec3 k=texture(uWipe,vUv).rgb; float top=max(k.r,max(k.g,k.b)); if(top<.004) discard;
  float g=texture(uGrain,vW/47.).r*.64+texture(uGrain,vW/163.+.37).r*.36;
  o=vec4((uTint.a>.5?uTint.rgb:k/top*.86)*dragOf(k,g,vUv)*3.,0.);
}`;

/** 消した跡のくもり */
export const SMEAR_FS = `
${LIT}
uniform sampler2D uMask; uniform float uFade;
in vec2 vW; in vec2 vUv; out vec4 o;
void main(){
  vec3 t=texture(uMask,vUv).rgb; float top=max(t.r,max(t.g,t.b)); if(top<.004) discard;
  float a=min(top/2.58*(.86+.28*texture(uGrain,vW/120.).r),1.)*uFade;
  o=vec4((enc(t/top*.69*lightHere())+dither())*a,a);
}`;

/** 葉と枝と、すきまを抜けた太陽の像。1 枚 = 1 インスタンス */
export const LEAF_VS = `
layout(location=0) in vec2 q;
layout(location=1) in vec4 aA;  // x, y, 角度, 長さの半分
layout(location=2) in vec4 aB;  // 幅の半分, 種類 (0=葉 1=枝 2=太陽の像), しなり, 位相
uniform vec2 uSize; uniform float uT; uniform float uGust;
uniform vec3 uLean;             // 光が斜めに当たって、像がのびる向き x, y と倍率
out vec2 vQ; flat out float vKind; flat out float vGlow;
void main(){
  float f=aB.z, ph=mod(aB.w,10.);
  // 反対がわに置いた同じ葉が、同じように揺れるように、揺れは元の場所で決める
  vec2 at=mod(aA.xy,uSize);
  // 枝先ほど大きく (6〜14px)、2〜4 秒で行き来する。近くの葉どうしはそろって揺れる
  float g=uGust*(.7+.6*sin(uT*.61+at.x*.0021));
  vec2 sway=vec2(sin(uT*1.9+ph*.35+at.x*.0031)+.42*sin(uT*3.05+ph*.8+at.y*.006), .55*sin(uT*2.25+ph*.4+at.y*.004))*(6.+15.*g)*f+vec2(26.,5.)*g*f;
  float fl=aB.y<.5?sin(uT*(3.1+ph*.4)+ph*11.)*(.12+.42*g):0.;
  float a=aA.z+fl+g*f*.10;
  float wd=aB.x*(aB.y<.5?(.72+.28*cos(uT*(2.3+ph*.3)+ph*5.)*(.4+g)):1.);
  vec2 r=vec2(q.x*aA.w,q.y*wd); float c=cos(a), s=sin(a);
  if(aB.y>1.5){ r.x*=uLean.z; c=uLean.x; s=uLean.y; }
  vec2 w=aA.xy+sway+vec2(r.x*c-r.y*s,r.x*s+r.y*c);
  vQ=q; vKind=aB.y;
  // すきまは、葉が揺れるたびに開いたり閉じたりする
  vGlow=(.22+.20*floor(aB.w/10.))*clamp(.72+.5*sin(uT*(1.6+ph*.21)+ph*7.),.0,1.);
  gl_Position=vec4(w/uSize*2.-1.,0.,1.);
}`;
export const LEAF_FS = `
in vec2 vQ; flat in float vKind; flat in float vGlow; out vec4 o;
void main(){
  if(vKind>1.5){ o=vec4(0., vGlow*(1.-smoothstep(.70,1.,length(vQ))), 0., 0.); return; }
  float d=vKind<.5 ? abs(vQ.y)-(1.-vQ.x*vQ.x)*(1.-.25*vQ.x) : abs(vQ.y)-1.;
  float a=1.-smoothstep(-fwidth(d),fwidth(d)*.5,d);
  o=vec4(0.,0.,0.,a*(vKind<.5?.93:1.));
}`;

/** 太陽の丸さのぶんだけ、影をぼかす。r = 近い枝の影と太陽の像、g = 遠い枝の影 */
export const SUNBLUR_FS = `
uniform sampler2D uSrc; uniform vec2 uA; uniform vec2 uB; uniform float uFar;  // ぼけの丸の 2 つの軸と、遠い枝の倍率
in vec2 vUv; out vec4 o;
void main(){
  float a=0.,b=0.; const float G=2.39996323;
  for(int i=0;i<22;i++){ float r=sqrt((float(i)+.5)/22.), t=float(i)*G; a+=texture(uSrc,vUv+(uA*cos(t)+uB*sin(t))*r).r; }
  for(int i=0;i<14;i++){ float r=sqrt((float(i)+.5)/14.), t=float(i)*G; b+=texture(uSrc,vUv+(uA*cos(t)+uB*sin(t))*r*uFar).r; }
  float s=min(texture(uSrc,vUv).g,1.);
  o=vec4(1.-(1.-a/22.)*(1.-s), b/14., 0., 1.);
}`;

/** 画面に見えている範囲の、光の当たりかた */
export const LIGHT_FS = `
uniform vec4 uCam; uniform vec2 uView;
uniform vec3 uSun; uniform vec3 uAmb; uniform vec3 uLamp;
uniform vec4 uBoard; uniform vec4 uWin; uniform float uSoft; uniform float uLod;
uniform sampler2D uLeaf; uniform sampler2D uNext; uniform float uMix;  // 前後 2 枚の揺れと、そのあいだのどこか
in vec2 vUv; out vec4 o;
vec2 leaves(vec2 p){ return mix(textureLod(uLeaf,p,uLod).rg, textureLod(uNext,p,uLod).rg, uMix); }
float band(float x,float a,float b,float s){ return smoothstep(a-s,a+s,x)-smoothstep(b-s,b+s,x); }
float sash(float x,float s){ return band(x,0.,548.,s)+band(x,584.,1132.,s); }
void main(){
  vec2 W=uCam.xy+(vec2(vUv.x,1.-vUv.y)-.5)*uView/uCam.z;
  float bw=uBoard.z-uBoard.x;
  // 窓は左の壁に、上下 2 段で続く。桟の横の影だけが、日ざしの向きに右下がりになる
  float qx=(W.x-uWin.x)/uWin.w, qy=W.y-uWin.y-uWin.z*(W.x-uWin.x);
  const float P=1240., Q=1660.;
  // 数え始めは、窓と窓のあいだの壁のまん中。ここは影の中なので、となりの窓へ移る所が見えない
  float n=floor((qx+54.)/P), m=floor((qy+325.)/Q), x=qx-n*P, y=qy-m*Q;
  float s=uSoft*1.3;
  float panes=sash(x,s);
  float rows=band(y,0.,262.,s)+band(y,306.,1010.,s);
  // 正面の窓 3 つには同じ木がつづけて映り、その外の窓には木の別の所が映る。切りかわりは、窓のあいだの壁の影にかくれる
  vec2 uv=(W-vec2(${CANOPY.x}.,${CANOPY.y}.))/vec2(${CANOPY.w}.,${CANOPY.h}.);
  if(abs(n)>1.5||abs(m)>.5) uv+=fract(vec2(n*.381966+m*.7247, n*.5698+m*.2361));
  float leaf=leaves(uv).r*mix(1.,leaves(uv*vec2(.83,.9)+vec2(.41,.17)).g,.35);
  // 板よりずっと上に来る窓は、日よけが下りている。天井にも日は当たらない
  float yc=uWin.y+m*Q+505.+uWin.z*uWin.w*(n*P+566.)-uBoard.y;
  float sun=panes*rows*leaf*smoothstep(-960.,-620.,yc)*step(uBoard.y-${BOARD.frame + BOARD.ceiling}.,W.y);
  // 部屋の明るさ。窓ぎわほど明るい
  float k=clamp((W.x-uBoard.x)/max(bw,1.),-.2,1.2);
  vec3 A=uAmb*mix(1.14,.84,smoothstep(-.1,1.1,k));
  A*=mix(1.05,.94,smoothstep(uBoard.y,uBoard.w,W.y));
  vec3 B=uSun*sun;
  // 黒板灯。上のふちの 20cm 上、45cm 手前に並ぶ蛍光灯
  float dy=(W.y-uBoard.y+135.)/620.;
  float per=1150., lx=abs(fract((W.x-uBoard.x)/per)-.5)*2.;
  B+=uLamp*(1./(1.+dy*dy))*mix(1.,.80,smoothstep(.55,1.,lx))*smoothstep(-300.,120.,W.x-uBoard.x)*smoothstep(-300.,120.,uBoard.z-W.x);
  vec3 L=A+B; const vec3 Y=vec3(.30,.59,.11);
  o=vec4(sqrt(clamp(L*.5,0.,1.)), clamp(dot(B,Y)/max(dot(L,Y),.001),0.,1.));
}`;

/** ちいさな粉 */
export const DUST_VS = `
layout(location=0) in vec2 q;
layout(location=1) in vec4 aP;  // x, y, 大きさ, 濃さ
layout(location=2) in vec3 aC;
${CAM}
out vec2 vQ; out float vA; out vec3 vC;
void main(){ vQ=q; vA=aP.w; vC=aC; gl_Position=clipOf(aP.xy+q*aP.z,6.); }`;
export const DUST_FS = `
${LIT}
in vec2 vQ; in float vA; in vec3 vC; out vec4 o;
void main(){ float a=(1.-smoothstep(.35,1.,length(vQ)))*vA; o=vec4(enc(vC*lightHere())*a,a); }`;
