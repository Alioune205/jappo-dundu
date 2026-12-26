/**
 * Dessin de la barre de Jappo IA : une brume bordeaux au bas de l'écran, un
 * halo autour de la barre et, dedans, la vague de la voix (rouge du logo,
 * crête rose clair).
 *
 * uR taille du dessin en pixels · uD pixels par point · uP la barre (x, y
 * depuis le bas, largeur, hauteur) en points · uT temps · uN force de la voix
 * (0 à 1) · uL allumage (0 repos, 1 en conversation).
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'

export const FRAGMENT = `precision highp float;
uniform vec2 uR;uniform vec4 uP;uniform float uT,uN,uL,uD;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
// Une bosse penchée : une pente douce, l'autre plus raide.
float bump(float x,float c,float l,float k){float d=x-c;float w=l*(1.+k*(smoothstep(-l,l,d)*2.-1.));d/=w;return exp(-d*d);}
void main(){
  vec2 p=gl_FragCoord.xy/uD;float H=uR.y/uD,L=uL,n=uN,t=uT;
  vec2 m=uP.zw*.5;float r=min(m.y,38.);
  vec2 q=abs(p-uP.xy-m)-(m-r);float sd=length(max(q,0.))+min(max(q.x,q.y),0.)-r;
  // Dehors : presque noir, la brume, le halo.
  vec3 c=vec3(.047,.016,.024);float by=p.y/H;
  float voile=1.-smoothstep(.80,1.,by);
  c+=vec3(.235,.0,.030)*exp(-by*by*5.6)*(.50+.50*L+.18*n)*(1.-.25*pow(abs(p.x*uD/uR.x-.5)*2.,2.))*voile;
  float o=max(sd,0.);
  c+=vec3(1.,.47,.43)*(exp(-o/7.)*.115+exp(-o/20.)*.165)*L*(.70+.50*n);
  c+=vec3(.75,.05,.09)*exp(-o/38.)*.15*L*(.8+.5*n);
  // Dedans.
  float u=(p.x-uP.x)/uP.z,v=(p.y-uP.y)/uP.w;
  // La lumière part du bouton, à droite, et gagne toute la barre.
  float al=smoothstep(0.,1.,clamp(L*1.75-(1.-u)*.75,0.,1.));
  float c1=.50+.27*sin(t*.62),c2=.46+.34*sin(t*.47+2.3),c3=.52+.38*sin(t*.36+4.3);
  float b1=bump(u,c1,.150,.42*cos(t*.62)),b2=bump(u,c2,.105,.35*cos(t*.47+2.3)),b3=bump(u,c3,.200,.2);
  float s=n*(.46*b1+.36*b2+.24*b3);s=.56*(1.-exp(-s/.56));
  float y=(.085+.020*sin(u*5.3-t*.7)+.012*sin(u*9.1+t*.9)+s+.05*n)*mix(.42,1.,al);
  float d=v-y,a=max(d,0.);
  vec3 k=mix(vec3(.098,.038,.050),vec3(.135,.068,.080),v*(.55+.45*L));
  float side=smoothstep(.30,.50,abs(u-.5));
  vec3 red=vec3(.92,.045,.085),rose=vec3(1.,.61,.57),ivory=vec3(1.,.965,.930);
  k=mix(k,vec3(.40,.0,.045),al*(.90)*exp(-a*(2.7-.7*n-1.1*side)));
  k=mix(k,red,al*exp(-pow(a/(.20+.10*n+.16*side),1.35)));
  k+=vec3(.95,.30,.27)*al*n*(b1*.30+b2*.24)*exp(-a*3.4)*smoothstep(.0,.10,a);
  float f=mix(.050,.105,.5+.5*sin(u*6.1-t*.5+1.))*(1.+.4*n);
  float body=1.-smoothstep(-f*.75,f,d);
  vec3 pale=mix(rose,ivory,smoothstep(.02,.46,-d+.12*(1.-v))*.86);
  pale=mix(pale,vec3(1.,.80,.77),.35*smoothstep(.45,1.,.5+.5*sin(u*4.3+t*.41)));
  pale=mix(pale,vec3(1.,.985,.965),(1.-smoothstep(.0,.13,v))*.85);
  k=mix(k,pale,body*al);
  // Au repos : un simple filet de lumière passe au bas de la barre.
  float g=(u-.5-.34*sin(t*.45));
  float line=exp(-v*9.)*(.45+.55*exp(-g*g/.0676));k=mix(k,vec3(.88,.10,.13),line*.62*(1.-al));
  k+=vec3(1.,.55,.52)*exp(-v*26.)*exp(-g*g/.04)*.55*(1.-al);
  k+=vec3(1.,.85,.83)*(1.-smoothstep(.0,1.3,abs(sd+.6)))*.10*(1.-.6*L);
  c=mix(c,k,1.-smoothstep(-.6,.6,sd));
  // Un grain imperceptible évite les bandes dans les dégradés.
  c+=(hash(gl_FragCoord.xy+fract(t)*7.)+hash(gl_FragCoord.yx+fract(t)*3.)-1.)*.0058;
  gl_FragColor=vec4(c,1.);
}`
