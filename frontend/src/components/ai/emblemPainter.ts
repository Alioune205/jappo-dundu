/**
 * Peintre de l'emblème de Jappo IA : une goutte où ondulent le bleu nuit et le
 * rouge du logo. Un seul contexte WebGL, partagé et caché, dessine pour tous
 * les emblèmes de la page, qui en reçoivent une copie.
 *
 * Sans carte graphique, `emblemPainter` rend `null` : l'image fixe
 * `/images/jappo-ia.webp` (la même goutte, à un instant choisi) reste affichée.
 */

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'

const FRAGMENT = `precision highp float;
uniform float size;
uniform float t;

// Demi-largeur de la goutte à la hauteur y (-1 en bas) ; la pointe est arrondie.
float width(float y){
  if(y>.86){float o=y-0.75897;return sqrt(max(0.,0.024179-o*o));}
  y=max(y,-1.);
  return sqrt(max(0.,1.-y*y))*pow(max(0.,(1.-y)*.5),.55);
}

// Une vague de soie : claire sur sa crête, plus sombre en profondeur, avec son
// ombre portée sur ce qu'elle recouvre.
vec3 wave(vec3 under,vec2 p,float level,float amp,float freq,float phase,vec3 crest,vec3 deep,float soft){
  float s=p.y-level-amp*sin(p.x*freq+phase)-amp*.35*sin(p.x*freq*1.9-phase*.7+1.);
  under=mix(under,under*under*vec3(.75,.62,.95),.55*exp(-max(s,0.)*5.));
  return mix(under,mix(crest,deep,smoothstep(0.,.62,-s)),smoothstep(soft,-soft,s));
}

void main(){
  float px=2./size;
  vec2 p=(gl_FragCoord.xy*2.-size)/size/1.02+vec2(0.,-0.0428);

  // Volume : la goutte est un solide de révolution, sa normale est exacte.
  float w=width(p.y);
  float slope=(width(p.y+.01)-width(p.y-.01))/.02;
  vec3 n=normalize(vec3(p.x,-w*slope,sqrt(max(0.,w*w-p.x*p.x))+1e-3));
  float edge=(abs(p.x)-w)/sqrt(1.+slope*slope);
  if(p.y>0.9145-.004)edge=max(edge,p.y-0.9145);
  if(p.y<-.995)edge=max(edge,-.995-p.y);

  vec2 q=p*(1.12-.18*n.z)+vec2(0.,.06);
  q=mat2(.913,.408,-.408,.913)*q;
  float soft=.010+px*.8;
  vec3 col=mix(vec3(.10,.27,.60),vec3(.02,.10,.27),smoothstep(-.2,.85,q.y));
  col=wave(col,q,.16,.13,2.1,t*.55,vec3(.93,.08,.20),vec3(.70,.0,.17),soft);
  col=wave(col,q,-.26,.15,2.3,-t*.47+2.,vec3(1.,.38,.36),vec3(.95,.10,.16),soft);

  vec3 light=normalize(vec3(-.4,.75,.55));
  col*=mix(.7,1.08,smoothstep(-.75,.8,dot(n,light)));
  float rim=pow(1.-n.z,2.2);
  col=mix(col,vec3(1.,.70,.67),rim*.34*smoothstep(-.9,.7,dot(n.xy,light.xy)+.35));
  col+=vec3(1.,.36,.32)*pow(max(0.,dot(n,normalize(vec3(.45,-.72,.36)))),4.)*.42;
  col=mix(col,vec3(1.),pow(max(0.,dot(n,normalize(vec3(-.42,.66,.62)))),7.)*.55);

  float alpha=1.-smoothstep(-px,px*.8,edge);
  gl_FragColor=vec4(clamp(col,0.,1.)*alpha,alpha);
}`

export type EmblemPainter = (target: HTMLCanvasElement, time: number) => boolean

let shared: EmblemPainter | null | undefined

function build(): EmblemPainter | null {
  const surface = document.createElement('canvas')
  const gl = surface.getContext('webgl', { alpha: true, premultipliedAlpha: true, failIfMajorPerformanceCaveat: true })
  if (!gl) return null

  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.bindAttribLocation(program, 0, 'a')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)

  // Un seul grand triangle recouvre toute la surface.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const size = gl.getUniformLocation(program, 'size')
  const t = gl.getUniformLocation(program, 't')

  return (target, time) => {
    const context = target.getContext('2d')
    if (!context || gl.isContextLost()) return false
    const side = target.width
    if (surface.width !== side) surface.width = surface.height = side
    gl.viewport(0, 0, side, side)
    gl.uniform1f(size, side)
    gl.uniform1f(t, time)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    context.clearRect(0, 0, side, side)
    context.drawImage(surface, 0, 0)
    return true
  }
}

/** Le peintre partagé, ou `null` si l'appareil ne sait pas dessiner l'emblème animé. */
export function emblemPainter(): EmblemPainter | null {
  if (shared === undefined) {
    try {
      shared = build()
    } catch {
      shared = null
    }
  }
  return shared
}
