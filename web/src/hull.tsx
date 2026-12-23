/**
 * The picture of the product: a ship's side. The orange line is the public ceiling. The water is what the desk has used
 * in this window. Sealed, fog hides the water, and all anyone knows is that it is below the line.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { BLACKHOLE } from './blackhole.ts';
import { fmt, type Loan, type Opened } from './plimsoll.ts';

export type HullLoan = Pick<Loan, 'ceiling' | 'symbol' | 'windowSec' | 'supply' | 'slot' | 'lastSlot'>;
/** The contract forgets old slots when it is next called. After seven slots nothing can still count. */
export const usedNow = (l: HullLoan, o: Opened) => (l.slot - l.lastSlot > 6n ? 0n : o.usedInWindow);

const FLOOR = 26;

const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uDpr, uT, uLine, uFloor, uLevel, uFog;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.03+17.; a*=.5; } return s; }
float seams(vec2 p){
  float row=floor((p.y+60.)/236.); float x=mod(p.x+mod(row,2.)*410.,820.); float y=mod(p.y+60.,236.);
  float dx=min(x,820.-x), dy=min(y,236.-y);
  return exp(-dx*dx/3.)+exp(-dy*dy/3.);
}
float height(vec2 p){
  float weld=seams(p)*(1.1+.5*sin((p.x+p.y)*1.1));
  return fbm(p*vec2(.0021,.0032))*46.+noise(p*vec2(.012,.16))*.35+weld;
}
vec3 hull(vec2 p){
  float h=height(p);
  vec3 n=normalize(vec3(h-height(p+vec2(2.,0.)),h-height(p+vec2(0.,2.)),3.2));
  vec2 c=vec2(uRes.x*.74,uLine-uRes.y*.28);
  vec3 L=normalize(vec3((c-p)*vec2(.9,1.3),uRes.y*.55));
  float fall=exp(-dot((p-c)*vec2(.75,1.25),(p-c)*vec2(.75,1.25))/(uRes.x*uRes.x*.12+90000.));
  float d=max(dot(n,L),0.);
  float s=pow(max(dot(n,normalize(L+vec3(0,0,1))),0.),46.);
  float streak=smoothstep(.62,.98,noise(vec2(p.x*.06,p.y*.0016)))*.4;
  float wear=fbm(p*.02+40.);
  vec3 paint=mix(vec3(.056,.062,.067),vec3(.078,.087,.094),wear);
  paint*=1.-streak*.45;
  vec3 col=paint*(.34+2.5*d*fall)+vec3(.62,.72,.78)*s*fall*.16;
  return col-seams(p)*.006;
}
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y*uDpr-gl_FragCoord.y)/uDpr;
  float amp=mix(1.6,4.2,smoothstep(500.,1300.,uRes.x));
  float wave=(sin(p.x*.011+uT*.7)+.6*sin(p.x*.023-uT*1.05)+.35*sin(p.x*.047+uT*1.7))*amp*.62;
  float w=mix(uFloor,uLine,uLevel)+wave;
  vec3 col=hull(p);
  col*=1.-.42*smoothstep(uLine,uLine+3.,p.y);
  float dep=p.y-w;
  if(dep>0.){
    float r=noise(vec2(p.x*.018+uT*.25,dep*.075-uT*.35))-.5;
    vec3 under=hull(p+vec2(r*16.,r*7.))*vec3(.5,.95,1.02);
    float ca=pow(1.-abs(2.*noise(vec2(p.x*.021+uT*.18,dep*.035+uT*.22))-1.),7.);
    float gl=pow(1.-abs(2.*noise(vec2(p.x*.006-uT*.12,dep*.16+uT*.5))-1.),5.);
    float fade=exp(-dep*.011);
    col=mix(vec3(.018,.05,.058),under+vec3(.03,.082,.09),fade*.8+.1);
    col+=vec3(.2,.38,.4)*(ca*.05+gl*.34)*fade;
    col+=vec3(.75,.88,.9)*exp(-dep*dep*.09)*(.45+.4*noise(vec2(p.x*.05,uT*.8)));
  } else {
    col*=1.-.35*exp(dep*.05);
    col+=vec3(.12,.2,.21)*exp(dep*.03)*pow(noise(vec2(p.x*.02+uT*.3,p.y*.05-uT*.6)),3.);
  }
  float below=smoothstep(uLine+4.,uLine+64.,p.y);
  float f=fbm(vec2(p.x*.0042-uT*.035,p.y*.0085+uT*.02)+fbm(p*.006+uT*.03)*1.1);
  float fog=below*uFog*clamp(.62+f*.9,0.,1.);
  col=mix(col,mix(vec3(.105,.122,.13),vec3(.4,.45,.465),f*f*1.9),fog);
  col+=(hash(p+fract(uT))-.5)*.012;
  col*=mix(1.,.55,smoothstep(uRes.y-150.,uRes.y,p.y)*.6);
  col=pow(max(col,0.),vec3(.88));
  col=mix(col,vec3(1.,.31,.141),1.-smoothstep(1.,2.2,abs(p.y-uLine)));
  gl_FragColor=vec4(col,1.);
}`;

interface Goal {
  level: number;
  fog: number;
  below: number;
}

function start(canvas: HTMLCanvasElement, box: HTMLElement, hole: HTMLElement, goal: Goal) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return;
  // Without a real graphics chip every frame would come out of the page's own time. Those machines keep the picture.
  const chip = gl.getExtension('WEBGL_debug_renderer_info');
  const name = chip ? String(gl.getParameter(chip.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return;
  }
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const program = (frag: string) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return undefined;
    const at = new Map<string, WebGLUniformLocation | null>();
    return {
      use: () => gl.useProgram(p),
      set(name: string, ...v: [number] | [number, number]) {
        if (!at.has(name)) at.set(name, gl.getUniformLocation(p, name));
        if (v.length === 1) gl.uniform1f(at.get(name)!, v[0]);
        else gl.uniform2f(at.get(name)!, v[0], v[1]);
      },
    };
  };
  const side = program(FRAG);
  const bh = program(BLACKHOLE);
  if (!side || !bh) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let level = goal.level;
  let fog = goal.fog;
  let seen = true;
  let raf = 0;
  let last = 0;
  let clock = 7;
  // Start sharp, and give up pixels before giving up smoothness.
  let sharp = Math.min(devicePixelRatio || 1, 2);
  let slow = 0;
  let frames = 0;
  const draw = (now: number) => {
    raf = 0;
    const gap = now - last;
    const dt = Math.min(gap / 1000, 0.05);
    last = now;
    if (!still && gap < 400 && ++frames > 8) {
      slow = slow * 0.92 + gap * 0.08;
      if (slow > 26 && sharp > 0.75) {
        sharp = Math.max(sharp * 0.8, 0.75);
        slow = 0;
        frames = 0;
      } else if (slow > 50 && frames > 40) still = true;
    }
    const k = still ? 1 : 1 - Math.exp(-dt * 2.6);
    level += (goal.level - level) * k;
    fog += (goal.fog - fog) * k;
    if (!still) clock += dt;
    const { clientWidth: w, clientHeight: h } = box;
    const dpr = Math.min(sharp, Math.sqrt(4.2e6 / (w * h)));
    const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      gl.viewport(0, 0, pw, ph);
    }
    side.use();
    side.set('uRes', w, h);
    side.set('uDpr', dpr);
    side.set('uT', clock);
    side.set('uLine', h - goal.below);
    side.set('uFloor', h - FLOOR);
    side.set('uLevel', level);
    side.set('uFog', fog);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const a = box.getBoundingClientRect();
    const b = hole.getBoundingClientRect();
    const r = b.width / 2;
    const [cx, cy] = [b.left - a.left + r, b.top - a.top + r];
    // Only the pixels around the hole pay for the light paths.
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(
      Math.floor((cx - r) * dpr),
      Math.floor((h - cy - r) * dpr),
      Math.ceil(2 * r * dpr),
      Math.ceil(2 * r * dpr),
    );
    gl.enable(gl.BLEND);
    bh.use();
    bh.set('uC', cx, cy);
    bh.set('uH', h);
    bh.set('uR', r);
    bh.set('uDpr', dpr);
    bh.set('uT', clock);
    // It turns a little as the page scrolls past.
    bh.set('uRoll', ((-16 + 26 * Math.min(Math.max(-a.top / h, 0), 1)) * Math.PI) / 180);
    bh.set('uSteps', r < 90 ? 90 : 120);
    bh.set('uGlow', 1);
    bh.set('uFine', Math.min((r * dpr) / 330, 1));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    canvas.style.opacity = '1';
    if (!still) ask();
  };
  const ask = () => {
    if (!raf && seen && !document.hidden) raf = requestAnimationFrame(draw);
  };
  const io = new IntersectionObserver(([e]) => {
    seen = !!e?.isIntersecting;
    ask();
  });
  io.observe(box);
  const ro = new ResizeObserver(ask);
  ro.observe(box);
  document.addEventListener('visibilitychange', ask);
  return {
    ask,
    stop() {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', ask);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

export function Hull({
  l,
  o,
  below = 250,
  className = '',
  mark = 'lg',
  children,
  under,
}: {
  l: HullLoan;
  o?: Opened;
  /** Pixels between the line and the bottom edge. */
  below?: number;
  className?: string;
  mark?: 'lg' | 'sm';
  /** Above the line. */
  children?: ReactNode;
  /** Below the line. */
  under?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hole = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<boolean>();
  const at = (v: bigint) => Math.min(Number(v) / Number(l.ceiling || 1n), 1);
  // Sealed, the water drops out of the picture. Any other level would hint at a number nobody has.
  const level = o ? at(usedNow(l, o)) : -0.2;
  const goal = useRef({ level, fog: o ? 0 : 1, below });
  goal.current.level = level;
  goal.current.fog = o ? 0 : 1;
  goal.current.below = below;
  const run = useRef<ReturnType<typeof start>>(undefined);
  useEffect(() => {
    // React runs effects twice in development, and a canvas whose context was lost cannot be used again.
    const c = canvas.current!.cloneNode() as HTMLCanvasElement;
    canvas.current!.replaceWith(c);
    canvas.current = c;
    // The words come first. The picture starts when the browser has a moment.
    const go = () => {
      run.current = start(c, box.current!, hole.current!, goal.current);
      setLive(!!run.current);
    };
    const idle = 'requestIdleCallback' in window;
    const id = idle ? requestIdleCallback(go, { timeout: 600 }) : window.setTimeout(go, 60);
    return () => {
      if (idle) cancelIdleCallback(id);
      else clearTimeout(id);
      run.current?.stop();
      run.current = undefined;
    };
  }, []);
  useEffect(() => run.current?.ask(), [level, o, below]);

  const span = below - FLOOR;
  const y = (part: number) => FLOOR + span * part;
  const big = mark === 'lg';
  return (
    <div ref={box} className={`hull relative isolate flex flex-col overflow-hidden ${className}`}>
      <canvas ref={canvas} aria-hidden className="absolute inset-0 -z-20 h-full w-full opacity-0" />
      {live === false && (
        <div className="hull-still absolute inset-0 -z-20" aria-hidden>
          <div className="hull-dark" style={{ height: below }} />
          <div
            className="hull-water"
            style={{ height: below, transform: `scaleY(${o ? FLOOR / below + level * (1 - FLOOR / below) : 0})` }}
          />
          <div className="hull-fog" style={{ height: below, opacity: o ? 0 : 1 }} />
        </div>
      )}
      <div className="hull-shade absolute inset-0 -z-10" aria-hidden />

      {/* The load line, painted on the plates. */}
      <div className="pointer-events-none absolute inset-x-0" style={{ bottom: below }} aria-hidden>
        {!live && <div className="absolute inset-x-0 -top-px h-[3px] bg-limit" />}
        <div
          ref={hole}
          data-hole
          className={`absolute -translate-y-1/2 ${big ? '-right-4 w-[148px] md:right-[8%] md:w-[clamp(320px,44vw,700px)] xl:right-[11%]' : '-right-4 w-[148px] sm:-right-2 sm:w-[172px]'}`}
          style={{ aspectRatio: 1 }}
        >
          {/* Shown until the live one runs, and instead of it where WebGL is off. */}
          {!live && <img src="/hole-720.webp" alt="" width={720} height={720} className="block w-full" />}
        </div>
      </div>
      <ol className="draught pointer-events-none absolute right-5 w-14 sm:right-8" style={{ bottom: 0 }} aria-hidden>
        {[100, 75, 50, 25, 0].map((v) => (
          <li
            key={v}
            className={`absolute right-0 items-center gap-2 ${v < 100 ? 'flex' : big ? 'hidden md:flex' : 'hidden'}`}
            style={{ bottom: y(v / 100) }}
          >
            <span className={v === 100 ? '-translate-y-3' : ''}>{v}%</span>
            <i className={v === 100 ? 'w-0' : v % 50 ? 'w-2' : 'w-4'} />
          </li>
        ))}
      </ol>
      {o && (
        <div
          className="appear pointer-events-none absolute right-24 flex items-center gap-2 text-[0.92rem] sm:right-28"
          style={{ bottom: y(at(o.quota)), transform: 'translateY(50%)' }}
          aria-hidden
        >
          <span className="hidden rounded-[3px] bg-ground/70 px-1.5 xl:inline">
            Private quota <span className="num">{fmt(o.quota)}</span>
          </span>
          <i className="h-[2px] w-10 bg-ink" />
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      <div className="shrink-0" style={{ height: below }}>
        {under}
      </div>
    </div>
  );
}
