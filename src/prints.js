// Five canopy prints, drawn in the fragment shader so they stay sharp at any distance.
// t = -1 (left tip) .. 1 (right tip), q = 0 (nose) .. 1 (trailing edge). Colours are linear RGB.
export const PRINTS = [
  { name: 'Klassik', css: 'linear-gradient(100deg,#1e5b7a 18%,#f9b233 18% 36%,#fbf3e4 36% 56%,#f26a2a 56% 82%,#1e5b7a 82%)' },
  { name: 'Welle', css: 'linear-gradient(160deg,#fb5f12 42%,#f0efe6 42% 58%,#fb5f12 58% 64%,#0f3a6b 64%)' },
  { name: 'Alpenglühen', css: 'linear-gradient(#5b2a86 0 12%,#d6336c 40%,#ff9a3c 62%,#1d2440 62%)' },
  { name: 'Pfeil', css: 'linear-gradient(135deg,#0fa3a3 30%,#f4f7f2 30% 44%,#0fa3a3 44% 56%,#ffd23f 56% 70%,#12313f 70%)' },
  { name: 'Mosaik', css: 'conic-gradient(#8fd14f 0 17%,#1f9d6b 0 34%,#e8f5b0 0 50%,#137a8b 0 67%,#4cc38a 0 84%,#0c4a5e 0)' },
];

export const PRINT_GLSL = `
float edge(float a,float x){float w=max(fwidth(x),1e-4);return smoothstep(a-w,a+w,x);}
float cellHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float peaks(float x){
  float a=abs(fract(x*1.7+.13)-.5)*2.,b=abs(fract(x*3.9+.41)-.5)*2.,c=abs(fract(x*9.7)-.5)*2.;
  return .55*a+.3*b+.09*c;
}
vec3 canopyPrint(int id,float t,float q,float layer){
  float a=abs(t);vec3 c;
  if(id==0){
    // Cream centre, orange body, golden band, blue tips.
    vec3 orange=vec3(.88,.143,.023),gold=vec3(.947,.445,.033),cream=vec3(.965,.896,.775),blue=vec3(.013,.105,.195);
    c=mix(cream,orange,edge(.16,q));
    c=mix(c,gold,edge(.62,q-.16*a));
    c=mix(c,cream,1.-edge(.11,a));
    c=mix(c,gold,edge(.7,a));c=mix(c,blue,edge(.79,a));
  }else if(id==1){
    // The sweeping wave of the Würzburg glider.
    vec3 ember=vec3(.95,.115,.006),snow=vec3(.86,.858,.803),navy=vec3(.008,.045,.147);
    float s=q+.52*t*t-.15*sin(t*4.8);
    c=mix(ember,snow,edge(.443,s));
    c=mix(c,ember,edge(.56,s)*(1.-edge(.6,s)));
    c=mix(c,navy,edge(.66,s));
    c=mix(c,ember,edge(1.16,s)*edge(.68,a));
    c=mix(c,navy,edge(.92,a));
  }else if(id==2){
    // Evening sky with a sun behind two mountain ranges.
    c=mix(vec3(.10,.022,.24),vec3(.66,.035,.15),smoothstep(0.,.34,q));
    c=mix(c,vec3(1.,.32,.045),smoothstep(.28,.66,q));
    vec2 sun=vec2((t-.24)*2.1,q-.43);
    c=mix(c,vec3(1.,.8,.36),1.-edge(.15,length(sun)));
    c=mix(c,vec3(.19,.028,.13),edge(.0,q-.86+.30*peaks(t+.3)));
    c=mix(c,vec3(.010,.016,.052),edge(.0,q-1.02+.32*peaks(t*1.23+.71)));
  }else if(id==3){
    // Chevrons pointing forward.
    vec3 teal=vec3(.004,.36,.36),white=vec3(.90,.93,.88),yellow=vec3(1.,.64,.05),ink=vec3(.006,.031,.05);
    float s=q-.95*a;
    c=mix(ink,teal,edge(-.62,s));
    c=mix(c,yellow,edge(-.40,s)*(1.-edge(-.25,s)));
    c=mix(c,white,edge(-.02,s)*(1.-edge(.13,s)));
    c=mix(c,yellow,edge(.40,s)*(1.-edge(.47,s)));
    c=mix(c,ink,edge(.60,s));
  }else{
    // Triangles in greens and blues, lighter towards the centre.
    vec2 p=vec2(t*7.5+(q*3.)*.5,q*3.);vec2 i=floor(p),f=fract(p);
    float up=step(1.,f.x+f.y),h=cellHash(i*2.+up);
    h=clamp(h*.8+.36*(a-.35)+.1,0.,1.);
    c=h<.18?vec3(.80,.91,.43):h<.38?vec3(.27,.63,.08):h<.58?vec3(.074,.54,.25):h<.78?vec3(.013,.33,.15):h<.92?vec3(.007,.19,.25):vec3(.004,.068,.11);
    float line=min(min(min(f.x,1.-f.x)*1.,min(f.y,1.-f.y)),abs(f.x+f.y-1.)*.7);
    c*=.78+.22*smoothstep(.0,.03+fwidth(p.x),line);
  }
  return c;
}`;
