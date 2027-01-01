// The painted water and everything floating on it, for the desktop and the popup. A page sets WATER, then calls setWater.
// One WebGL canvas: the water is painted at half size and scaled up, then the floating things go on top as sprites.
// zoom: pixels painted per point. crowd: how many floating things. glaze: how solid they are. duck: its size, 0 for none.
// lane: the stretch of the width that the duck keeps to. The popup changes some of these when it becomes the mini.
let {zoom=1,opacity=.78,fps=30,crowd=4,glaze=1,duck:duckSize=0,lane=[0,1]}=WATER;
const TAU=2*Math.PI;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),ease=v=>{v=clamp(v);return v*v*(3-2*v)},lerp=(a,b,k)=>a+(b-a)*k;
const rand=(a,b)=>a+(b-a)*Math.random();
// level is where the water is, goal is where it should be, 1 = nearly the top.
let level=0,goal=0,timer=0,prev=0,asleep=false;
// wave comes from the clock. flow, ripple and swim are added to every frame.
let wave=0,flow=0,ripple=0,swim=0;
const canvas=document.querySelector('canvas');
let W=innerWidth*zoom,H=innerHeight*zoom,gl=null,plain=null;                    // plain: a 2D canvas that exists only while WebGL doesn't work
function size(){W=innerWidth*zoom;H=innerHeight*zoom;for(const k of [canvas,plain?.canvas])if(k){k.width=W;k.height=H}if(gl)sizeWater()}

// ---- shape of the water, shared by the shader and the sprites
const WAVES=[[.0062,.8,10],[.0137,-1.1,5],[.031,1.7,1.6]];   // frequency, speed, height
const surf=x=>WAVES.reduce((y,[f,s,h])=>y+Math.sin(x*f+wave*s)*h,0);
// The water is a flat pond seen at a slant. d is pixels below its far edge, the result is a spot on the pond.
const NEAR=900,EYE=300,TILT=1700;
const pond=(x,d)=>[(x-W/2)*NEAR/(d+EYE),-NEAR*TILT/(d+EYE)],nearness=d=>(d+EYE)/NEAR;

// ---- the water shader
const RINGS=6;
const FRAG=`uniform sampler2D paint,field,dice;
uniform vec2 view;uniform vec4 ring[${RINGS}];
uniform float top,body,wave,flow,ripple;
out vec4 color;
const float TAU=6.2831853;
float surf(float x){return ${WAVES.map(([f,s,h])=>`sin(x*${f.toFixed(5)}+wave*${s.toFixed(3)})*${h.toFixed(2)}`).join('+')};}
// soft patches of colour over the pond
vec3 pigment(vec2 p){
 vec4 f=textureLod(field,p/2900.+vec2(.13,.4),0.),g=textureLod(field,p.yx/3700.+vec2(.7,.21),0.);
 vec3 c=mix(vec3(.38,.69,.73),vec3(.56,.85,.84),smoothstep(.16,.5,f.b));
 c=mix(c,vec3(.74,.93,.85),smoothstep(.48,.78,f.b));
 c=mix(c,vec3(.55,.78,.91),smoothstep(.5,.72,g.b)*.8);
 c=mix(c,vec3(.93,.95,.77),smoothstep(.52,.8,g.a)*.6);
 return mix(c,vec3(.88,.94,.96),smoothstep(.34,.1,f.a)*.6);}
float span;vec2 lean;                                      // pond depth covered by one pixel, and which way strokes run here
// One coat of brush dabs, one to a cell. Each has one colour, and fades in, drifts and fades out in its own time.
// size: how far apart they sit. fat: half their width. white: how many are off-white, which col.a counts.
vec4 coat(vec4 col,vec2 p,int id,float size,float fat,float strength,float white){
 vec2 cell=size*vec2(1.5,.55),at=p/cell;float lod=log2(max(span*26./(size*fat),1.));
 for(int m=0;m<6;m++){                                   // the nearest two in each of three rows, every row shifted along
  float row=floor(at.y)+float(m/2-1),shift=row*.618;
  vec2 c=vec2(floor(at.x+shift-.5)+float(m&1),row);ivec2 n=ivec2(c)+id*ivec2(171,97);
  vec4 a=texelFetch(dice,n&511,0);
  float age=flow*(.05+.04*a.x)+a.y,life=floor(age);age-=life;
  vec3 r=fract(vec3(a.zw,a.x*7.3)+life*vec3(.618,.414,.732));  // a new place and slant in each life
  c=(c+.5+(r.xy-.5)*.5-vec2(shift,0))*cell;vec2 e=p-c;e.x-=(age-.5)*size*.22;
  vec2 way=lean+vec2(-lean.y,lean.x)*(r.z-.5)*.6;
  float u=dot(e,way),v=dot(e,vec2(-way.y,way.x));
  if(abs(u)>size*.82||abs(v)>size*(fat*1.6+.15))continue;      // most cells stop here
  vec4 b=texelFetch(dice,(n+int(life)*ivec2(37,91)+ivec2(211,53))&511,0);
  float L=size*(.42+.4*fract(b.x*9.+b.y)),B=size*fat*(.75+.45*b.x);bool pale=b.y<white;if(pale)B*=.6;
  v+=(b.z-.5)*u*u/L*.35;
  // bristles: noise pulled out along the stroke, which also frays its edges and its dry end
  float hair=textureLod(paint,vec2(u*.012,v*.05/fat)/size+b.xw,lod).r-.5;
  float dry=mix(.35,1.1,smoothstep(-L,L,b.w<.5?u:-u));
  float k=smoothstep(B,B-max(B*.18,span*1.8),abs(v)+hair*B*.7)*smoothstep(L,L*.88,abs(u)+max(hair+.2,0.)*L*dry);
  if(pale)k*=smoothstep(-.3,.0,hair+.25-.5*abs(u)/L);
  k*=smoothstep(0.,.25,age)*smoothstep(1.,.75,age)*smoothstep(.4,1.5,B/span)*strength*(1.-.9*max(-hair,0.));
  if(k<.004)continue;
  vec3 tint=pigment(c)+(b.z-.5)*.14+(b.xyw-.5)*.07;
  if(b.w>.9)tint=mix(tint,b.x<.36?vec3(.98,.84,.88):b.x<.7?vec3(.86,.85,.97):vec3(.99,.96,.80),.6);
  col=mix(col,pale?vec4(1.,.995,.97,1.):vec4(tint+hair*.17,0.),k);}
 return col;}
void main(){
 vec2 px=vec2(gl_FragCoord.x,view.y*.5-gl_FragCoord.y)*2.;
 float d=px.y-top-surf(px.x);
 if(d<-2.)discard;
 float D=max(d,0.)+${EYE}.,far=exp(-max(d,0.)/150.);
 span=${NEAR*TILT}.*2./(D*D);
 vec2 p=vec2((px.x-view.x*.5)*${NEAR}./D,-${NEAR*TILT}./D);
 vec4 f=texture(field,p/3300.);lean=vec2(1.,(f.a-.5)*1.2);
 // ripple rings push the picture about, turn the strokes round them, and catch light on the far and near sides
 float lift=0.,glint=0.;
 for(int i=0;i<${RINGS};i++){vec2 e=p-ring[i].xy;float r=length(e)+1.,R=ring[i].z;
  float s=ring[i].w*smoothstep(R,R*.75,r)*(.25+.75*smoothstep(0.,R*.6,r)),w=sin(r*.075-ripple);
  lift+=w*s;glint+=s*smoothstep(.55,1.,w)*(.25+.75*abs(e.y)/r);
  lean+=vec2(e.y,-e.x)*e.y/(r*r)*s*3.;p+=e/r*w*s*10.;}
 lean=normalize(lean);
 vec4 c=coat(vec4(pigment(p),0.),p,0,210.,.38,.85,0.);
 c=coat(c,p,1,120.,.27,.9,0.);
 c=coat(c,p,2,80.,.15,.92,.22);
 vec3 col=c.rgb+lift*.03;
 // ring glints, dots of light, and light on the far water
 float hair=texture(paint,p*vec2(.0002,.002)).r;
 vec4 dots=texture(paint,p.yx/1500.);
 float light=clamp(c.a*.8+glint*.9*smoothstep(.3,.6,hair)+dots.g*(.55+.45*sin(dots.b*40.+wave*2.)),0.,1.);
 col=mix(col,vec3(.93,.97,.95),far*.5);
 // foam along the edge
 float froth=smoothstep(16.+16.*hair,2.,d)+.5*smoothstep(7.,0.,abs(d-30.-26.*(f.b-.5)-10.*hair));
 col=mix(col,vec3(1.,.985,.97),clamp(froth,0.,1.)*.8);
 col=mix(col,vec3(1.,.995,.97),light*.6);
 float A=mix(body,1.,clamp(light*.3+froth*.2,0.,.8))*smoothstep(-2.,2.,d);
 color=vec4(clamp(col,0.,1.)*A,A);
}`;
// Smooth noise that repeats, `cells` across. Baked once into textures instead of worked out per pixel.
const N=512;
function noise(octaves){
 const out=new Float32Array(N*N);
 for(const [cells,amp] of octaves){
  const g=Float32Array.from({length:cells*cells},Math.random),s=cells/N;
  for(let y=0;y<N;y++){const v=y*s,j=v|0,fy=ease(v-j),j1=(j+1)%cells;for(let x=0;x<N;x++){const h=x*s,i=h|0,fx=ease(h-i),i1=(i+1)%cells;
   out[y*N+x]+=amp*lerp(lerp(g[j*cells+i],g[j*cells+i1],fx),lerp(g[j1*cells+i],g[j1*cells+i1],fx),fy)}}}
 let m=0,sd=0;for(const v of out)m+=v/out.length;for(const v of out)sd+=(v-m)**2/out.length;
 sd=Math.sqrt(sd);return out.map(v=>.5+(v-m)/sd*.2)}
function specks(n){const out=new Float32Array(N*N);while(n--){const i=rand(0,N*N)|0,v=rand(.6,1);for(const j of [0,1,N,N+1])out[(i+j)%out.length]=v*rand(.5,1)}return out}
function weave(...parts){const t=new Float32Array(N*N*4);parts.forEach((p,k)=>p.forEach((v,i)=>t[i*4+k]=v));return t}
const BAKED=(()=>{
 const fbm=()=>noise([[3,1],[6,.5],[12,.2],[24,.08]]);
 return{field:weave(fbm(),fbm(),fbm(),fbm()),paint:Uint8Array.from(weave(noise([[128,1],[64,.8]]),specks(260),noise([[8,1]])),v=>clamp(v)*255),
  dice:Uint8Array.from({length:N*N*4},()=>rand(0,256))}})();

// ---- sprites, each painted once
const sheet=document.createElement('canvas'),ink=sheet.getContext('2d');sheet.width=1024;sheet.height=512;
let penX=0,penY=0,rowH=0;
function sprite(w,h,draw){                               // painted at double size, packed in rows on one sheet
 if(penX+w*2>sheet.width){penX=0;penY+=rowH+8;rowH=0}
 ink.save();ink.beginPath();ink.rect(penX,penY,w*2,h*2);ink.clip();ink.translate(penX+w,penY+h);ink.scale(2,2);draw(ink);ink.restore();
 const s={w,h,u:penX,v:penY};penX+=w*2+8;rowH=Math.max(rowH,h*2);return s}
// a dab with a soft, uneven edge: the same wobbly shape a few times over, never quite in the same place
function dab(g,x,y,a,b,col,rough=1.2,rot=0){
 g.save();g.translate(x,y);g.rotate(rot);g.fillStyle=col;g.globalAlpha=.4;
 for(let k=0;k<6;k++){const p=rand(0,9),n=rand(2,5)|0;g.beginPath();
  for(let i=0;i<=60;i++){const t=i/60*TAU,r=1+rough/Math.max(a,b)*(Math.sin(t*n+p)+.6*Math.sin(t*(n+4)-p*2));g.lineTo(Math.cos(t)*a*r,Math.sin(t)*b*r)}g.fill()}
 g.restore()}
function brush(g,x,y,len,wid,col,alpha,rot=0,hair=1){            // one dry stroke: thin hairs that start and stop unevenly
 g.save();g.translate(x,y);g.rotate(rot);g.strokeStyle=col;g.lineCap='round';
 for(let i=0;i<wid*1.6;i++){const v=rand(-.5,.5)*wid,e=len*.5*(1-Math.abs(v/wid)*.7);g.globalAlpha=alpha*rand(.4,1);g.lineWidth=rand(.6,1.6)*hair;
  g.beginPath();g.moveTo(-e*rand(.6,1),v);g.quadraticCurveTo(0,v+rand(-1,1),e*rand(.6,1),v+rand(-1,1));g.stroke()}
 g.restore()}
// The duck comes in parts, so that it can turn round.
const YOLK='#fbdf87';
const body=sprite(150,80,g=>{                            // side on, facing right
 g.translate(0,-20);
 dab(g,-3,24,49,27,YOLK,2);dab(g,-38,15,17,16,YOLK,1.7,.5);dab(g,24,16,24,28,YOLK,1.8);   // body, tail, chest
 g.globalCompositeOperation='source-atop';
 for(let i=0;i<26;i++)brush(g,rand(-45,40),rand(4,46),rand(24,50),7,i%3?'#fde59a':'#f8d97c',.14,rand(-.25,.2));
 brush(g,-4,47,80,12,'#f3cd72',.3)});
const breast=sprite(80,80,g=>{                           // the body from the front
 g.translate(0,-20);
 dab(g,0,22,32,28,YOLK,1.8);
 g.globalCompositeOperation='source-atop';
 for(let i=0;i<16;i++)brush(g,rand(-22,22),rand(6,46),rand(18,34),7,i%3?'#fde59a':'#f8d97c',.14,rand(-.25,.25));
 brush(g,0,47,54,12,'#f3cd72',.3)});
const mirror=sprite(150,64,g=>{                          // its broken reflection
 for(let i=0;i<8;i++){const l=(1-i/10)*88;dab(g,rand(-6,6)+(i%2?5:-4),-25+i*6.4,l*.5*rand(.75,1),rand(2.6,4.4),'#fae08e'+(150-i*16).toString(16),1.6,rand(-.05,.05))}});
const lap=sprite(200,44,g=>{                              // the loose white stroke at its waterline
 const swish=(x,y,len,bow,wid,a)=>{g.strokeStyle='#fffaf0';g.lineCap='round';for(let i=0;i<wid*2;i++){const v=rand(-.5,.5)*wid;g.globalAlpha=a*rand(.5,1);g.lineWidth=rand(1,2.6);
  g.beginPath();g.moveTo(x-len*rand(.44,.52),y+v*.3-bow);g.bezierCurveTo(x-len*.3,y+v+bow,x+len*.2,y+v+bow,x+len*rand(.42,.52),y+v*.3-bow*.8);g.stroke()}};
 swish(-4,-1,136,3.5,6,.85);swish(40,8,100,3,3.5,.6);swish(-52,9,56,2,2.5,.5)});
function flower(tint){return sprite(56,48,g=>{
 g.scale(1,.8);const a0=rand(0,TAU);
 dab(g,2,6,19,17,'#4f9fa61c',1);
 for(let i=0;i<5;i++){g.save();g.rotate(a0+i/5*TAU+rand(-.08,.08));
  for(let k=0;k<3;k++){g.globalAlpha=.55;g.fillStyle=tint;g.beginPath();g.moveTo(0,0);g.bezierCurveTo(6,-9+k,rand(20,22),-10,22+k*.6,-2.5);g.quadraticCurveTo(20,0,22+k*.6,2.5);g.bezierCurveTo(rand(20,22),10,6,9-k,0,0);g.fill()}
  brush(g,10,rand(-2,2),12,5,'#cfe4e0',.35);g.restore()}
 dab(g,0,0,4.6,4.6,'#f5d765',.5);for(let i=0;i<7;i++){g.globalAlpha=.9;g.fillStyle='#e9b84c';g.beginPath();g.arc(rand(-4,4),rand(-4,4),.9,0,TAU);g.fill()}})}
const petal=col=>sprite(24,18,g=>{dab(g,0,0,8,5,col,.8,rand(-.6,.6));brush(g,0,1,9,3,'#ffffff',.5)});
const bubble=sprite(60,60,g=>{
 const f=g.createRadialGradient(0,0,10,0,0,25);f.addColorStop(0,'#ffffff08');f.addColorStop(.75,'#c9f3f030');f.addColorStop(1,'#ffffff90');g.fillStyle=f;g.beginPath();g.arc(0,0,25,0,TAU);g.fill();
 ['#ffc9dc','#fff0b8','#bdeef2','#d5ccff','#ffd3e0','#fff6d0'].forEach((k,i)=>{g.strokeStyle=k;g.lineWidth=rand(1.6,3);g.lineCap='round';g.beginPath();g.arc(0,0,24,i*1.05+.2,i*1.05+1.35);g.stroke()});
 g.strokeStyle='#fff';g.globalAlpha=.9;g.lineWidth=3;g.beginPath();g.arc(0,0,17,3.5,4.4);g.stroke();g.globalAlpha=.6;g.lineWidth=2;g.beginPath();g.arc(0,0,18,.6,1.1);g.stroke()});
const FLOWERS=[flower('#ffffff'),flower('#fffdf6'),flower('#ffffff'),flower('#ffe9ee')],PETALS=[petal('#f8cfd6'),petal('#ffffff'),petal('#fbe3e6')];
const head=sprite(76,76,g=>{
 dab(g,0,0,33,32,'#fde9a4',1.8);
 g.globalCompositeOperation='source-atop';
 const glow=g.createRadialGradient(-6,-13,2,-5,-10,34);glow.addColorStop(0,'#fff6d8');glow.addColorStop(1,'#fff6d800');g.fillStyle=glow;g.beginPath();g.arc(-4,-7,34,0,TAU);g.fill();
 for(let i=0;i<9;i++)brush(g,rand(-17,17),rand(-25,23),rand(18,32),6,i%2?'#fff0bf':'#fbe08f',.14,rand(-.5,.3))});
const eye=sprite(12,16,g=>dab(g,0,0,3.6,5,'#4a3a35',.25,.1));
const beak=sprite(24,16,g=>{dab(g,0,0,9,5.4,'#f6b26b',.7,-.08);brush(g,1,2,11,3,'#ee9f58',.4)});

// ---- floating things. x in pixels, u is how far down the water they sit, 0 to 1
const floats=[];
const add=(kind,img,x,u,s)=>floats.push({kind,img,x:x*W,u,s,rot:rand(-.5,.5),show:0,need:floats.length});
for(let i=0;i<crowd;i++)[[.30,.40],[.62,.70],[.86,.30],[.12,.78]].forEach(([x,u],k)=>{
 add('flower',FLOWERS[(i+k)%4],x+rand(-.08,.08),clamp(u+rand(-.14,.14),.1,.95),rand(.65,1.05));
 add('petal',PETALS[i%3],x+rand(-.16,.16),clamp(u+rand(-.3,.3),.05,.97),rand(.6,1.1));
 if(i<3)add('bubble',bubble,x+.2+rand(-.06,.06),clamp(u+rand(-.2,.2),.1,.95),rand(.16,i?.4:.85))});
// With a duck, the first ring is its own. The rest come and go like drops of rain.
const rings=Array.from({length:RINGS},(_,i)=>({x:0,z:0,r:1,s:0,age:i/RINGS,life:rand(6,9)}));
function moveRings(dt,depth,duck){
 rings.forEach((r,i)=>{
  if(i===0&&duckSize){[r.x,r.z]=pond(duck.x,27*duckSize);r.r=330;r.s=.85;return}
  r.age+=dt/r.life;
  if(r.age>=1||!r.spot){r.age%=1;r.spot=1;const u=rand(.12,.9);[r.x,r.z]=pond(rand(.05,.95)*W,u*depth);r.max=rand(230,420)}
  r.r=30+r.age*r.max;r.s=Math.sin(Math.PI*Math.sqrt(r.age))*.8})}
function moveFloats(dt,depth){
 for(const f of floats){
  f.x+=11*nearness(f.u*depth)*dt;if(f.x>W+40)f.x=-40;
  const want=ease((depth-40-f.need*9)/60);
  f.show+=(want-f.show)*(1-Math.exp(-dt*(want<f.show?6:1.2)))}}
function drawFloats(top,depth){
 for(const f of floats){
  if(f.show<.02)continue;
  const d=f.u*depth,s=f.s*f.show*nearness(d)*(f.kind==='flower'?1.15:1),bob=Math.sin(wave*1.3+f.need)*1.5;
  put(f.img,f.x,top+surf(f.x)+d+bob,{rot:f.kind==='bubble'?0:f.rot*.5+Math.sin(wave*.7+f.need)*.08,sx:s,a:glaze})}}
// The duck swims back and forth, slowing to a stop before each edge, and turns there. t is seconds since it came up,
// when it is in the middle heading right. way is 1 facing right, -1 facing left, in between while it turns.
const ROUND=.97,TURN=.7;                                  // nearer 1 stops harder at the ends. seconds from side-on to face-on
function path(t){
 const wide=(lane[1]-lane[0])*W,reach=Math.max(wide/2-125*duckSize,1),a=t*.04*wide*Math.asin(ROUND)/ROUND/reach;
 const toTurn=Math.cos(a)*reach*ROUND/Math.asin(ROUND)/(.04*wide),c=clamp(toTurn/TURN,-1,1);   // seconds until the next turn, or since the last, near enough close to it
 return{x:lane[0]*W+wide/2+reach*Math.asin(ROUND*Math.sin(a))/Math.asin(ROUND),way:Math.sin((1.5*c-.5*c**3)*Math.PI/2)}}
const EYES=.9,ORBIT=27;
function drawDuck({x,y,rot,sq,way}){
 const s=duckSize,k=Math.abs(way),flip=(way<0?-1:1)*Math.sqrt(k*k+.36*(1-k*k)),turn=1-k*k;
 const part=(img,ox,oy,a=1,wide=1)=>put(img,x,y,{ox:ox/wide,oy:oy-24,rot:rot*way,sx:s*(1+sq)*wide,sy:s*(1-sq),a});
 y-=5*s*turn;                                             // a little hop as it turns
 put(mirror,x,y,{ox:Math.sin(wave*2)*2,oy:42+5*turn,sx:s*flip,sy:s,a:.75});
 if(k<.7)part(breast,0,20);
 part(body,0,20,ease(k/.35),flip);
 // The head is one ball that turns by yaw, seen from a little above. Its shading turns over with it.
 part(head,17*way,-15,1,-1);part(head,17*way,-15,(1+way)/2);
 // Each eye stays EYES to one side of the beak. It gets narrow at the rim, and is out of sight behind it.
 const yaw=Math.acos(way);
 for(const e of [-1,1]){const at=yaw+e*EYES,near=Math.sin(at);if(near>0)part(eye,17*way+ORBIT*Math.cos(at),-15+5*(near-Math.sin(EYES)),1,Math.min(1,1.15*Math.sqrt(near)))}
 part(beak,(17+33)*way,-13+6*Math.sin(yaw));
 put(lap,x,y,{ox:Math.sin(wave*1.4)*4,oy:21+5*turn,sx:s*flip,sy:s,a:.95})}

// ---- drawing
// Everything floating goes in one list, drawn in one call: 12 numbers each.
let list=[];
const put=(s,x,y,{ox=0,oy=0,rot=0,sx=1,sy=sx,a=1})=>list.push(x,y,ox,oy,rot,sx,sy,a,s.u,s.v,s.w,s.h);
let water,sprites,halfTex,halfFbo,wide,tall;
function program(vert,frag){
 const p=gl.createProgram();
 for(const [type,src] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]){
  const s=gl.createShader(type);gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+src);gl.compileShader(s);gl.attachShader(p,s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))}
 gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 const u={};for(let i=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i--;){const n=gl.getActiveUniform(p,i).name.replace('[0]','');u[n]=gl.getUniformLocation(p,n)}
 return{p,u}}
function texture(unit,min,upload){
 const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);upload();
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,min);if(min===gl.LINEAR_MIPMAP_LINEAR)gl.generateMipmap(gl.TEXTURE_2D);return t}
function setupGL(){
 gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,powerPreference:'low-power'});
 if(!gl)return;
 try{
  water=program('void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0,1);}',FRAG);
  // a sprite with no size on the sheet is the half-size water, stretched over the canvas
  sprites=program(`layout(location=0) in vec4 at;layout(location=1) in vec4 how;layout(location=2) in vec4 img;uniform vec2 view;out vec3 uv;
void main(){vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1);
 if(img.z==0.){uv=vec3(k,-1);gl_Position=vec4(k*2.-1.,0,1);return;}
 vec2 p=(at.zw+(k-.5)*img.zw)*how.yz;float c=cos(how.x),s=sin(how.x);p=at.xy+vec2(p.x*c-p.y*s,p.x*s+p.y*c);
 uv=vec3((img.xy+k*img.zw*2.)/vec2(${sheet.width},${sheet.height}),how.w);gl_Position=vec4(p.x/view.x*2.-1.,1.-p.y/view.y*2.,0,1);}`,
  `uniform sampler2D sheet,water;in vec3 uv;out vec4 color;void main(){color=uv.z<0.?texture(water,uv.xy):texture(sheet,uv.xy)*uv.z;}`);
  texture(0,gl.LINEAR_MIPMAP_LINEAR,()=>gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,N,N,0,gl.RGBA,gl.UNSIGNED_BYTE,BAKED.paint));
  // 16-bit floats, since 8 bits would show as steps when stretched this far
  texture(1,gl.LINEAR,()=>gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,N,N,0,gl.RGBA,gl.FLOAT,BAKED.field));
  texture(4,gl.NEAREST,()=>gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,N,N,0,gl.RGBA,gl.UNSIGNED_BYTE,BAKED.dice));
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
  texture(2,gl.LINEAR_MIPMAP_LINEAR,()=>gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,sheet));
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  halfTex=texture(3,gl.LINEAR,()=>{for(const e of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,e,gl.CLAMP_TO_EDGE)});
  halfFbo=gl.createFramebuffer();
  gl.useProgram(water.p);gl.uniform1i(water.u.paint,0);gl.uniform1i(water.u.field,1);gl.uniform1i(water.u.dice,4);
  gl.useProgram(sprites.p);gl.uniform1i(sprites.u.sheet,2);gl.uniform1i(sprites.u.water,3);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  for(let i=0;i<3;i++){gl.vertexAttribPointer(i,4,gl.FLOAT,false,48,i*16);gl.vertexAttribDivisor(i,1)}
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.clearColor(0,0,0,0);
 }catch(e){if(!gl.isContextLost())console.error(e.message);gl=null}}
function sizeWater(){
 wide=Math.ceil(W/2);tall=Math.ceil(H/2);
 gl.activeTexture(gl.TEXTURE3);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,wide,tall,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 gl.bindFramebuffer(gl.FRAMEBUFFER,halfFbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,halfTex,0)}
function clear(){
 if(gl){gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,W,H);gl.disable(gl.SCISSOR_TEST);gl.clear(gl.COLOR_BUFFER_BIT)}
 else plain?.clearRect(0,0,W,H)}
function draw(top){
 if(!gl)return drawPlain(top);
 // the water, skipping everything above the crests
 const crest=clamp(tall-Math.floor((top-20)/2),0,tall);
 gl.bindFramebuffer(gl.FRAMEBUFFER,halfFbo);gl.viewport(0,0,wide,tall);gl.disable(gl.SCISSOR_TEST);gl.disable(gl.BLEND);gl.clear(gl.COLOR_BUFFER_BIT);
 gl.enable(gl.SCISSOR_TEST);gl.scissor(0,0,wide,crest);gl.useProgram(water.p);
 const u=water.u;gl.uniform2f(u.view,W,tall*2);gl.uniform4fv(u.ring,rings.flatMap(r=>[r.x,r.z,r.r,r.s]));
 for(const [k,v] of Object.entries({top,body:opacity,wave,flow,ripple}))gl.uniform1f(u[k],v);
 for(let i=0;i<3;i++)gl.disableVertexAttribArray(i);
 gl.drawArrays(gl.TRIANGLES,0,3);
 // then onto the screen, with the sprites over it
 clear();gl.enable(gl.BLEND);gl.useProgram(sprites.p);gl.uniform2f(sprites.u.view,W,H);
 for(let i=0;i<3;i++)gl.enableVertexAttribArray(i);
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([...Array(12).fill(0),...list]),gl.STREAM_DRAW);
 gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,1+list.length/12)}
function drawPlain(top){                           // no WebGL: a plain pastel wave with the same sprites
 if(!plain){plain=document.body.appendChild(document.createElement('canvas')).getContext('2d');size()}
 clear();
 const g=plain.createLinearGradient(0,top,0,H);g.addColorStop(0,`rgba(205,238,230,${opacity})`);g.addColorStop(.3,`rgba(140,212,214,${opacity})`);g.addColorStop(1,`rgba(110,180,214,${opacity})`);
 plain.beginPath();plain.moveTo(0,H);for(let x=0;x<=W+8;x+=8)plain.lineTo(x,top+surf(x));plain.lineTo(W,H);plain.fillStyle=g;plain.fill();
 for(let i=0;i<list.length;i+=12){const [x,y,ox,oy,rot,sx,sy,a,u,v,w,h]=list.slice(i,i+12);
  plain.save();plain.translate(x,y);plain.rotate(rot);plain.scale(sx,sy);plain.globalAlpha=a;plain.drawImage(sheet,u,v,w*2,h*2,ox-w/2,oy-h/2,w,h);plain.restore()}}
setupGL();size();onresize=size;
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();gl=null;canvas.style.display='none'});
canvas.addEventListener('webglcontextrestored',()=>{setupGL();if(!gl)return;canvas.style.display='';plain?.canvas.remove();plain=null;size()});

// ---- the loop only runs while there is water on screen or on the way
const DRY=.004,wet=()=>!asleep&&(goal>0||level>DRY);
function wake(){if(!timer&&wet()){if(level<=DRY)swim=0;prev=performance.now();timer=setTimeout(frame,0)}}
window.setWater=g=>{goal=g;asleep=false;wake()};
window.sleepWater=()=>{asleep=true};
function frame(){
 const now=performance.now(),dt=(now-prev)/1000;prev=now;
 const T=Date.now()/1000;wave=T%(20*Math.PI);             // every wave speed is a multiple of .1, so none jumps when this wraps
 level+=(goal-level)*(1-Math.pow(.87,dt*60));             // the same easing at any frame rate, soft enough to hide that levels come 10 times a second
 flow+=dt;ripple=(ripple+dt*3.2)%TAU;
 if(level>DRY){
  // Near zero the surface goes 70px below the screen, which hides the crests and the duck.
  const rise=level*H*.92,top=H-rise+70*(1-clamp(rise/90)),depth=Math.max(H-top,1),sdt=Math.min(dt,.1);
  swim+=sdt;
  const {x,way}=path(swim),duck={x,way,y:top+surf(x)+27*duckSize,rot:Math.sin(T*1.9)*.09,sq:Math.sin(T*3.8)*.025};
  moveRings(sdt,depth,duck);moveFloats(sdt,depth);
  list=[];drawFloats(top,depth);if(duckSize)drawDuck(duck);
  draw(top);
 }else clear();
 // Frames fall on a clock every page shares, so the screen is redrawn once for them all. Fast-moving water always gets 30 fps.
 const beat=1000/(Math.abs(goal-level)>DRY?30:fps),wait=beat-Date.now()%beat;
 timer=wet()?setTimeout(frame,wait<beat/4?wait+beat:wait):0}
