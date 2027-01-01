// 无人小岛的夜海：荧光浪花、月光、萤火虫和灯塔。灯塔就是这座岛的锁，登岛成功后才亮（IslandScene.light）。
// 插画本身是普通图片，先显示；这里的动画等页面空闲后再盖上去，没有显卡加速时只留插画和灯。
(() => {
  'use strict';
  const scene = document.querySelector('.isle-scene');
  if (!scene) return;
  const img = scene.querySelector('img');
  const canvas = scene.querySelector('canvas');
  const fallbackLamp = scene.querySelector('.isle-lamp');
  const veil = scene.querySelector('.isle-veil');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = matchMedia('(hover: none), (pointer: coarse)').matches;
  // 两幅画里灯塔灯室、月亮和海平线的位置（占画面的比例），与 scripts/prepare-island-night.py 一致
  const ART = {
    desktop: { tower: [0.1495, 0.2655], moon: [0.63, 0.17], hz: 0.4585, glow: '/assets/hero/island-night-desktop-glow.webp' },
    mobile: { tower: [0.2145, 0.3555], moon: [0.64, 0.15], hz: 0.4845, glow: '/assets/hero/island-night-mobile-glow.webp' },
  };
  const FOCUS = [0.3, 0.4]; // 与 CSS 的 object-position 一致

  let lampGoal = 0, lamp = 0, flicker = 0;
  let gl = null, loc = null, art = ART.desktop, cover = [0, 0, 1, 1], aspect = 16 / 9;
  let scale = 1, raf = 0, last = 0, clock = 0, slow = 0, frames = 0, odd = false;
  const drops = new Float32Array(24).fill(99); // 每个光圈：x、y、年龄
  let dropAt = 0;

  const layout = () => {
    art = img.currentSrc.includes('mobile') ? ART.mobile : ART.desktop;
    aspect = (img.naturalWidth || 16) / (img.naturalHeight || 9);
    const box = scene.clientWidth / scene.clientHeight;
    const w = Math.min(1, box / aspect), h = Math.min(1, aspect / box);
    cover = [(1 - w) * FOCUS[0], (1 - h) * FOCUS[1], w, h];
    fallbackLamp.style.left = `${((art.tower[0] - cover[0]) / w) * 100}%`;
    fallbackLamp.style.top = `${((art.tower[1] - cover[1]) / h) * 100}%`;
  };

  const VERT = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
  const FRAG = `precision highp float;
varying vec2 v;
uniform sampler2D uImg,uGlow;uniform vec4 uCover;uniform vec2 uTower,uMoon;uniform vec3 uDrops[8];
uniform float uT,uLamp,uHz,uAsp;
float hash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*43.17);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
void main(){
  vec2 uv=uCover.xy+v*uCover.zw;
  float depth=clamp((uv.y-uHz)/(1.-uHz),0.,1.);
  float mask=texture2D(uGlow,uv).g*step(uHz,uv.y);
  // 海水：远处细碎，近处大幅涌动
  float amp=mask*(.0006+depth*.0052);
  float k=70./(.35+depth*1.6);
  float n0=noise(vec2(uv.x*uAsp*7.,uv.y*13.)+vec2(uT*.16,-uT*.1));
  vec2 d=vec2(sin(uv.y*k+uT*1.25+n0*6.),cos(uv.x*k*.55-uT*.9+n0*5.)*.55)*amp;
  d+=vec2(sin(uT*.55+uv.y*7.),cos(uT*.55+uv.x*6.)*.8)*.0042*depth*mask;
  vec3 col=texture2D(uImg,uv+d).rgb;
  vec3 g=texture2D(uGlow,uv+d).rgb;
  // 荧光：一道道亮光跟着浪推向岸边，浪尖有细碎闪点
  float n1=noise(vec2(uv.x*uAsp*4.,uv.y*6.)+vec2(-uT*.1,uT*.07));
  float w=.5+.5*sin(uv.y*17.-uv.x*4.+n1*5.5-uT*1.05);
  w*=w*w;
  float sp=noise(uv*vec2(uAsp,1.)*330.+vec2(uT*.7,-uT*.5));
  col*=1.-g.r*.3*(1.-w);
  col+=g.r*(w*.5+smoothstep(.8,.98,sp)*(.25+w*.7))*vec3(.16,.86,.95);
  // 海面月光
  float gl1=smoothstep(.6,.94,noise(vec2(uv.x*uAsp*54.,uv.y*250.)+vec2(uT*.5,-uT*1.1)));
  float px=(uv.x-uMoon.x)*uAsp;
  float path=exp(-pow(px/(.05+depth*.42),2.))*mask*(1.-smoothstep(.3,.95,depth));
  col+=path*gl1*vec3(.66,.82,1.)*.75;
  // 星星轻轻明暗
  float lum=dot(col,vec3(.33));
  float st=smoothstep(.34,.72,lum)*g.b;
  col*=1.+st*(noise(uv*vec2(uAsp,1.)*90.+uT*.45)-.5)*1.1;
  // 手指或鼠标碰过的水面亮起光圈
  for(int i=0;i<8;i++){
    vec3 o=uDrops[i];
    if(o.z<3.){
      vec2 q=(uv-o.xy)*vec2(uAsp,2.1);float r=length(q);
      float ring=exp(-pow((r-o.z*.075)/(.004+o.z*.011),2.))*exp(-o.z*1.5);
      float blob=exp(-r*r/(.0006+o.z*.0016))*exp(-o.z*1.9);
      col+=(ring*.85+blob*(.45+sp*.7))*mask*vec3(.14,.86,.95);
    }
  }
  // 灯塔：两束光水平扫过，正对着你时闪一下
  col*=mix(.74,1.,uLamp);
  vec2 L=(uv-uTower)*vec2(uAsp,1.);
  float r=length(L),ang=uT*.42,c=abs(cos(ang)),f=sin(ang);
  float x=abs(L.x),reach=c*1.75+.001;
  float yo=L.y-x*.07*f;
  float wid=.0035+x*(.05+.03*abs(f));
  float beam=exp(-pow(yo/wid,2.))*smoothstep(1.,.15,x/reach)*.3/(.3+x*.9);
  float flash=pow(abs(f),14.);
  vec3 warm=vec3(1.,.83,.52);
  col+=col*exp(-r*6.5)*uLamp*vec3(.8,.5,.2)*(1.-smoothstep(.3,.75,lum)*.75);
  col+=warm*uLamp*(beam*.62+exp(-r*95.)*1.5+exp(-r*26.)*(.28+flash*.5)+exp(-r*6.)*(.05+flash*.07));
  float under=exp(-pow(L.x/(.03+depth*.3),2.))*mask*(1.-smoothstep(.1,.7,depth));
  col+=warm*uLamp*under*gl1*.55;
  // 草丛里的萤火虫
  for(int i=0;i<11;i++){
    float a=float(i);
    vec2 b=vec2(.03+hash(vec2(a,3.))*.34,.66+hash(vec2(a,7.))*.27);
    b+=vec2(sin(uT*(.21+.05*hash(vec2(a,1.)))+a*2.1)*.022,cos(uT*(.27+.06*hash(vec2(a,2.)))+a*1.3)*.02);
    float q=length((uv-b)*vec2(uAsp,1.));
    float on=smoothstep(-.1,.8,sin(uT*(.6+.4*hash(vec2(a,5.)))+a*3.7));
    col+=vec3(1.,.86,.36)*on*(exp(-q*q*160000.)*.95+exp(-q*120.)*.34);
  }
  col+=(hash(gl_FragCoord.xy+fract(uT)*61.)-.5)/255.;
  gl_FragColor=vec4(col,1.);
}`;

  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const bitmap = async (url) => createImageBitmap(await (await fetch(url)).blob());

  async function build() {
    const ctx = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!ctx) return false;
    const info = ctx.getExtension('WEBGL_debug_renderer_info');
    if (info && /swiftshader|llvmpipe|basic render|software/i.test(ctx.getParameter(info.UNMASKED_RENDERER_WEBGL))) return false;
    const parallel = ctx.getExtension('KHR_parallel_shader_compile');
    const program = ctx.createProgram();
    for (const [type, source] of [[ctx.VERTEX_SHADER, VERT], [ctx.FRAGMENT_SHADER, FRAG]]) {
      const s = ctx.createShader(type);
      ctx.shaderSource(s, source);
      ctx.compileShader(s);
      ctx.attachShader(program, s);
    }
    ctx.linkProgram(program);
    while (parallel && !ctx.isContextLost() && !ctx.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) await wait(30);
    if (!ctx.getProgramParameter(program, ctx.LINK_STATUS)) return false;
    layout();
    const pictures = await Promise.all([bitmap(img.currentSrc), bitmap(art.glow)]);
    ctx.useProgram(program);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, ctx.createBuffer());
    ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), ctx.STATIC_DRAW);
    const a = ctx.getAttribLocation(program, 'a');
    ctx.enableVertexAttribArray(a);
    ctx.vertexAttribPointer(a, 2, ctx.FLOAT, false, 0, 0);
    const u = (n) => ctx.getUniformLocation(program, n);
    pictures.forEach((pic, i) => {
      ctx.activeTexture(ctx.TEXTURE0 + i);
      ctx.bindTexture(ctx.TEXTURE_2D, ctx.createTexture());
      ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGB, ctx.RGB, ctx.UNSIGNED_BYTE, pic);
      for (const [key, value] of [[ctx.TEXTURE_MIN_FILTER, ctx.LINEAR], [ctx.TEXTURE_MAG_FILTER, ctx.LINEAR], [ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE], [ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE]]) ctx.texParameteri(ctx.TEXTURE_2D, key, value);
      pic.close();
    });
    ctx.uniform1i(u('uImg'), 0);
    ctx.uniform1i(u('uGlow'), 1);
    loc = { cover: u('uCover'), tower: u('uTower'), moon: u('uMoon'), drops: u('uDrops[0]'), t: u('uT'), lamp: u('uLamp'), hz: u('uHz'), asp: u('uAsp') };
    gl = ctx;
    return true;
  }

  const resize = () => {
    layout();
    if (!gl) return;
    const dpr = Math.min(devicePixelRatio || 1, coarse ? 1.25 : 1.5) * scale;
    const w = Math.max(2, Math.round(scene.clientWidth * dpr)), h = Math.max(2, Math.round(scene.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
  };

  const draw = () => {
    gl.uniform4fv(loc.cover, cover);
    gl.uniform2fv(loc.tower, art.tower);
    gl.uniform2fv(loc.moon, art.moon);
    gl.uniform3fv(loc.drops, drops);
    gl.uniform1f(loc.t, clock);
    gl.uniform1f(loc.lamp, Math.max(0, lamp));
    gl.uniform1f(loc.hz, art.hz);
    gl.uniform1f(loc.asp, aspect);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const away = () => scrollY > innerHeight * 1.1; // 滑到文章深处时海只剩一点底色
  const frame = (now) => {
    raf = 0;
    if (document.hidden || !gl) return;
    if (away()) {
      if (coarse) return; // 手机上停下来省电，滑回来再继续
      odd = !odd;
      if (odd) { raf = requestAnimationFrame(frame); return; }
    }
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016;
    last = now;
    clock += dt;
    if (flicker > 0) {
      flicker -= dt;
      lamp = flicker > 0 ? (Math.sin(flicker * 47) > 0.1 ? 0.75 : 0.05) : lampGoal;
    } else lamp += (lampGoal - lamp) * Math.min(1, dt * (lampGoal ? 2.1 : 4));
    for (let i = 2; i < 24; i += 3) drops[i] += dt;
    draw();
    // 跟不上就降低清晰度
    if (!away()) {
      slow += dt; frames += 1;
      if (frames >= 45) {
        if (slow / frames > 0.025 && scale > 0.45) { scale *= 0.8; resize(); }
        slow = 0; frames = 0;
      }
    }
    raf = requestAnimationFrame(frame);
  };
  const wake = () => {
    if (!gl || document.hidden) return;
    if (still.matches) { lamp = lampGoal; clock = 0.9; draw(); return; }
    if (!raf) { last = 0; slow = 0; frames = 0; raf = requestAnimationFrame(frame); }
  };

  const touch = (e) => {
    if (!gl || still.matches || e.target.closest('input, button, a, dialog, .isle-panel, .isle-entry, .vb')) return;
    const r = scene.getBoundingClientRect();
    const x = cover[0] + ((e.clientX - r.left) / r.width) * cover[2], y = cover[1] + ((e.clientY - r.top) / r.height) * cover[3];
    if (y < art.hz) return;
    const prev = ((dropAt + 7) % 8) * 3;
    if (e.type === 'pointermove' && (drops[prev + 2] < 0.09 || Math.hypot((drops[prev] - x) * aspect, drops[prev + 1] - y) < 0.03)) return;
    drops.set([x, y, 0], dropAt * 3);
    dropAt = (dropAt + 1) % 8;
  };

  // 往下滑时夜色变深，文字更清楚
  let ticking = false;
  const dim = () => { ticking = false; veil.style.opacity = Math.min(1, scrollY / (innerHeight * 0.75)).toFixed(3); wake(); };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(dim); } }, { passive: true });
  let seen = [innerWidth, innerHeight];
  addEventListener('resize', () => {
    // 手机滑动时地址栏伸缩只改一点高度，不用重画
    if (coarse && innerWidth === seen[0] && Math.abs(innerHeight - seen[1]) < 130) return;
    seen = [innerWidth, innerHeight];
    resize(); wake();
  });
  document.addEventListener('visibilitychange', wake);
  still.addEventListener('change', wake);
  addEventListener('pointerdown', touch, { passive: true });
  if (!coarse) addEventListener('pointermove', touch, { passive: true });
  canvas.addEventListener('webglcontextlost', () => { gl = null; canvas.classList.remove('is-on'); scene.classList.add('is-flat'); });
  img.addEventListener('load', layout);

  window.IslandScene = {
    light(on) { lampGoal = on ? 1 : 0; scene.classList.toggle('is-lit', on); wake(); },
    flicker() { flicker = 0.75; wake(); },
  };

  const start = async () => {
    try { await img.decode(); } catch { /* 图片没加载到时只留底色 */ }
    layout();
    let ok = false;
    try { ok = await build(); } catch { gl = null; }
    if (!ok) { scene.classList.add('is-flat'); return; }
    resize();
    lamp = lampGoal;
    wake();
    requestAnimationFrame(() => canvas.classList.add('is-on'));
  };
  const idle = () => (window.requestIdleCallback ? requestIdleCallback(start, { timeout: 1200 }) : setTimeout(start, 200));
  layout();
  if (document.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true });
})();
