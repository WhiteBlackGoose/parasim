import * as T from 'three'
import { random, sin, cos, abs, hypot, PI, smooth, fbm, clamp } from './util.js'
import {
  NX, NZ, X0, Z0, CELL, field, height, slope, isForest, roadZ, riverZ,
  target, wind, thermals, drift, CLOUD_BASE,
} from './world.js'

export const sun = new T.Vector3(.55, .62, .42).normalize()
const sunlight = `vec3(${sun.x}, ${sun.y}, ${sun.z})`
const haze = 0xbfd6e4
const warm = `
vec3 airTint(vec3 ray) {
  return vec3(.106,.066,.025) * pow(max(dot(ray,${sunlight}),0.), 5.);
}`

// Keep three's fog uniforms, exp2 path and output-space blending. Carry the
// view ray too, so haze doesn't change at the edges of a wide-angle camera.
function installFog() {
  const c = T.ShaderChunk
  if (c.fog_pars_vertex.includes('vAlpineRay')) return
  const ray = '\n#ifdef USE_FOG\nvarying highp vec3 vAlpineRay;\n#endif\n'
  c.fog_pars_vertex += ray
  c.fog_pars_fragment += ray + warm
  c.fog_vertex += `
    #ifdef USE_FOG
      vAlpineRay = mvPosition.xyz * mat3(viewMatrix);
      vFogDepth = length(mvPosition.xyz);
    #endif
  `
  c.fog_fragment = c.fog_fragment.replace('fogColor,',
    'fogColor + airTint(normalize(vAlpineRay)),')
}

// Independent channels of filtered value noise. Mips suppress shimmer at
// grazing angles. Coordinates below are in metres, not terrain grid cells.
function grainTexture(rng) {
  const bytes = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < bytes.length; i++) bytes[i] = rng() * 256
  const map = new T.DataTexture(bytes, 256, 256)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}

const noiseGLSL = `
uniform highp sampler2D grain;
vec4 sampleGrain(vec2 p) { return texture2D(grain, p / 256.); }
const mat2 turn = mat2(.8,.6,-.6,.8);
`

function makeSky(scene, grain) {
  const sky = new T.Mesh(new T.SphereGeometry(12000, 32, 20), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, precision: 'highp',
    uniforms: { grain, horizon: { value: new T.Color(haze).convertLinearToSRGB() } },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform vec3 horizon;
      ${warm}
      ${noiseGLSL}
      void main() {
        vec3 d = normalize(ray);
        float h = max(0.,d.y);
        vec3 c = mix(horizon + airTint(d),vec3(.135,.335,.605),pow(h,.59));
        vec2 p = d.xz / (h+.045) * vec2(3.,16.);
        float veil = sampleGrain(p).r*.58 + sampleGrain(p*3.1).g*.29
                   + sampleGrain(p*9.).b*.13;
        c += .076*smoothstep(.48,.84,veil)*smoothstep(.05,.4,h);
        float a = length(d - ${sunlight});
        float glow = .18*exp(-3.3*a) + .58*exp(-22.*a);
        c += vec3(1.,.89,.68)*glow*smoothstep(0.,.24,h);
        c = mix(vec3(1.,1.,.96),c,smoothstep(.008,.011,a));
        gl_FragColor = sRGBTransferEOTF(vec4(c,1.));
        #include <colorspace_fragment>
      }`,
  }))
  sky.renderOrder = 10
  scene.add(sky)
  return sky
}

function groundMesh() {
  const g = new T.BufferGeometry()
  const p = new Float32Array(field.length * 3)
  const woods = new Float32Array(field.length)
  const indices = new Uint16Array(NX * NZ * 6)
  let n = 0
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
    const k = j * (NX + 1) + i, x = X0 + i * CELL, z = Z0 + j * CELL
    p[3*k] = x
    p[3*k+1] = field[k]
    p[3*k+2] = z
    woods[k] = +isForest(x, z, field[k], hypot(...slope(x, z)))
    if (i < NX && j < NZ) {
      const row = k + NX + 1
      indices[n++] = k
      indices[n++] = row
      indices[n++] = k+1
      indices[n++] = k+1
      indices[n++] = row
      indices[n++] = row+1
    }
  }
  g.setIndex(new T.BufferAttribute(indices, 1))
  g.setAttribute('position', new T.BufferAttribute(p, 3))
  g.setAttribute('woods', new T.BufferAttribute(woods, 1))
  g.computeVertexNormals()
  return g
}

// Bake contact and cast shadows into a single-channel map. A tree stamp
// stretches away from the sun, with a softer penumbra towards its tip.
function shadowMap() {
  const size = 2048
  const data = new Uint8Array(size * size)
  const map = new T.DataTexture(data, size, size, T.RedFormat)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  function stamp(x, z, radius, h, building = false) {
    const u = (x + 4096)/4, v = (z + 2048)/4
    for (let i = 0; i <= 4; i++) {
      const a = u - i*h*sun.x/(16*sun.y), b = v - i*h*sun.z/(16*sun.y)
      const r = 1 + radius/4 * (building ? 1 : 1-i*.1)
      for (let y = Math.floor(b-r); y <= b+r; y++) {
        for (let j = Math.floor(a-r); j <= a+r; j++) {
          const k = y*size+j
          const dx = abs(j+.5-a), dz = abs(y+.5-b)
          const f = building ? clamp(r-Math.max(dx,dz),0,1) : 1-(dx*dx+dz*dz)/(r*r)
          data[k] = Math.max(data[k], f*(245-20*i))
        }
      }
    }
  }
  return { stamp, map }
}

const fieldWidth = 154
const shear = .183
const groundFragment = `
#include <fog_pars_fragment>
${noiseGLSL}
uniform float seconds;
uniform vec2 goal;
uniform highp sampler2D shadows;
varying vec3 worldPos, groundNormal;
varying float forest;
const vec3 lightDir = ${sunlight};

// Filter a painted line across its screen footprint, preserving coverage.
float lineMask(float dist, float radius, float width) {
  return clamp((radius + .5*width - dist)/width, 0., min(1.,2.*radius/width));
}

vec3 farmland(vec2 p, float pixel, float grainy) {
  float along = p.x + ${shear}*p.y;
  float col = floor(along/${fieldWidth}.);
  float span = 85. + textureLod(grain,vec2(col+.5,1.5)/256.,0.).g*99.;
  vec2 size = vec2(${fieldWidth}.,span);
  vec2 grid = vec2(along,p.y-.137*p.x+col*37.)/size;
  vec2 edge = (.5-abs(fract(grid)-.5))*size;
  vec3 seed = textureLod(grain,(floor(grid)+.5)/256.,0.).rgb;
  vec3 c = mix(vec3(.33,.51,.22),vec3(.64,.69,.34),seed.r);
  c = mix(c,vec3(.79,.666,.39),smoothstep(.62,.95,seed.g));
  float row = seed.b < .47 ? along : p.y-.137*p.x;
  c *= 1. + .046*sin(row*.78)*(1.-smoothstep(1.,5.,pixel));
  float hedge = lineMask(min(edge.x,edge.y),1.2+grainy,pixel);
  return mix(c,vec3(.235,.344,.147),hedge*.83);
}

vec3 valley(vec3 c, vec2 p, float pixel, float detail, vec3 eye, float d, float ringPixel) {
  // GPU counterparts of world.js centre lines. Evaluate per fragment so
  // the curves stay smooth even between widely spaced height samples.
  float road = abs(p.y-(1690.+sin(p.x/800.+2.)*90.));
  float bank = abs(p.y-(2330.+sin(p.x/600.)*130.+sin(p.x/230.)*35.));
  if (road < 12.+pixel) {
    c = mix(c,vec3(.66,.615,.49)+detail*.4,lineMask(road,7.8,pixel));
    vec3 asphalt = vec3(.433,.442,.453)+.48*detail;
    float dash = lineMask(abs(mod(p.x,12.)-6.),2.,pixel);
    float paint = dash*lineMask(road,.115,pixel)+lineMask(abs(road-5.45),.09,pixel);
    c = mix(c,asphalt+paint*.47,lineMask(road,6.,pixel));
  }
  if (bank < 41.+pixel) {
    float shore = bank + detail*9.;
    c = mix(c,vec3(.72,.679,.554)+detail,lineMask(shore,31.,pixel+6.));
    float t = seconds;
    float lod = log2(pixel*2.);
    vec2 wave = textureLod(grain,(p*vec2(.59,2.)-vec2(.72,.16)*t)/256.,lod).rg
              + textureLod(grain,(turn*p*vec2(2.,6.)-vec2(1.,.8)*t)/256.,lod+1.58).ba-1.;
    vec3 n = normalize(vec3(wave.x*.21,1.,wave.y*.28));
    float fresnel = pow(1.-clamp(dot(n,eye),0.,1.),3.);
    vec3 water = mix(vec3(.14,.425,.447),vec3(.45,.715,.65),smoothstep(17.,27.,shore));
    water = mix(water,vec3(.75,.845,.92),.09+.78*fresnel);
    float spec = max(dot(reflect(-lightDir,n),eye),0.);
    water += .048*wave.x + pow(spec,180.)*.77;
    c = mix(c,water,lineMask(shore,26.,pixel+1.));
  }
  if (d < 32.+pixel) {
    float ring = min(abs(d-26.),min(abs(d-13.),abs(d-3.4)));
    c += .075*(lineMask(d,26.,pixel)+lineMask(d,13.,pixel));
    c = mix(c,vec3(.96,.215,.085),lineMask(d,3.4,pixel));
    c = mix(c,vec3(1.),lineMask(ring,.32,ringPixel*.83));
  }
  return c;
}

void main() {
  vec2 p = worldPos.xz;
  float h = worldPos.y;
  vec3 n = normalize(groundNormal);
  vec3 eye = normalize(cameraPosition-worldPos);
  float pixel = max(.01,max(length(dFdx(p)),length(dFdy(p))));
  vec4 broad = sampleGrain(p/118.);
  vec4 patchy = sampleGrain(turn*p/27.);
  float mottling = broad.r*.50 + patchy.g*.32 + sampleGrain(p/7.).b*.18 - .5;
  float grit = sampleGrain(turn*p/1.53).r-.5;
  float flecks = sampleGrain(p*vec2(17.,6.)).g-.5;
  float detail = grit*.11 + (sampleGrain(p.yx*3.8).b-.5)*.148 + flecks*.24;
  float rugged = 1.-n.y + mottling*.27 + .05*grit;
  vec3 c = mix(vec3(.321,.503,.21),vec3(.723,.724,.405),.49+mottling*1.65);
  if (h < 28.) {
    vec3 crops = farmland(p,pixel,grit);
    float pasture = smoothstep(60.,116.,distance(p,goal));
    c = mix(c,crops,pasture*(1.-smoothstep(7.,27.,h)));
  }
  float trees = smoothstep(.16,.76,forest+mottling*.65+grit*.15);
  c = mix(c,vec3(.148,.267,.158)+patchy.b*.068,trees);
  c += detail + .075*mottling;
  c += trees*(.17*grit + .065*(patchy.a-.5));
  // Short, fine blades and seed heads thin out automatically in the mips.
  if (pixel < .35) {
    vec2 blades = vec2(p.x*39.+p.y*7.,p.y*10.) + grit*2.;
    float tips = textureLod(grain,blades/256.,max(0.,log2(pixel*23.))).a;
    c += vec3(.24,.215,.122)*(smoothstep(.54,.89,tips)-.15)*(1.-smoothstep(.05,.35,pixel));
  }
  if (h > 900. || rugged > .16) {
    float level = h + mottling*330. + grit*36.;
    float stone = max(smoothstep(.16,.34,rugged),smoothstep(1120.,1490.,level));
    // Fold and fracture the beds at two scales. Project some height
    // into the texture to keep the stone grain on near-vertical faces.
    vec2 face = p + vec2(.37,-.64)*h;
    vec3 chips = textureLod(grain,face/(5.4*256.),max(0.,log2(pixel/5.4))).rgb-.5;
    float seam = h*.16 + p.x*.047 - p.y*.026 + patchy.r*3.4
               + broad.g*8. + chips.r*1.35 + grit*.53;
    float beds = sin(seam)*.026 + sin(seam*3.1)*.016;
    vec3 rock = mix(vec3(.65,.622,.565),vec3(.42,.428,.442),smoothstep(.19,.42,rugged));
    rock += beds*(1.-smoothstep(2.,12.,pixel)) + detail*1.25 + .22*mottling;
    rock += .108*chips.g + .13*(patchy.a-.5) + .11*(broad.b-.5);
    rock -= .065*smoothstep(.22,.44,abs(chips.b))*(1.-smoothstep(.2,.41,rugged));
    c = mix(c,rock,stone);
    float snow = smoothstep(1460.,1580.,level-410.*(1.-n.y));
    c = mix(c,vec3(.945,.965,.984)+detail*.26,snow);
  }
  float d = distance(p,goal);
  float ringPixel = max(.01,length(vec2(dFdx(d),dFdy(d))));
  if (abs(p.y-2050.) < 590.) c = valley(c,p,pixel,detail,eye,d,ringPixel);
  float shade = texture2D(shadows,(p+vec2(4096.,2048.))/8192.).r;
  vec2 driftUV = (p - vec2(${wind.x},${wind.z})*seconds*.56)/465.;
  float cloud = smoothstep(.51,.81,sampleGrain(driftUV).g*.75+sampleGrain(driftUV*2.6).r*.25);
  float direct = max(0.,dot(n,lightDir));
  vec3 irradiance = vec3(.581,.627,.70)+direct*vec3(.615,.542,.43);
  c *= irradiance*(1.-.39*shade)*(1.-.19*cloud);
  gl_FragColor = sRGBTransferEOTF(vec4(clamp(c,0.,1.),1.));
  #include <colorspace_fragment>
  #include <fog_fragment>
}`

function makeGround(scene, grain, seconds, shadows) {
  const material = new T.ShaderMaterial({
    precision: 'highp', fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog), grain, seconds,
      goal: { value: new T.Vector2(target.x, target.z) }, shadows: { value: shadows },
    },
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float woods;
      varying vec3 worldPos, groundNormal;
      varying float forest;
      void main() {
        worldPos = position;
        groundNormal = normal;
        forest = woods;
        vec4 mvPosition = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: groundFragment,
  })
  scene.add(new T.Mesh(groundMesh(), material))
}

// Allow for the entire crown or building, including overhangs.
function clearSite(x, z, r) {
  return hypot(x-target.x, z-target.z) > 170+r &&
    !(abs(x) < 170+r && z > -420-r && z < 200+r) &&
    abs(z-roadZ(x)) > 6+1.02*r && abs(z-riverZ(x)) > 26+1.1*r
}

// Small static meshes share a flat-shaded triangle buffer. Face colours
// are linear, so three can light them along with the pilot.
function batch() {
  const pos = [], colors = [], color = new T.Color()
  function tri(a,b,c,paint) {
    pos.push(...a,...b,...c)
    color.set(paint)
    for (let i=0; i<3; i++) colors.push(color.r,color.g,color.b)
  }
  function quad(a,b,c,d,paint) {
    tri(a,b,c,paint)
    tri(a,c,d,paint)
  }
  function geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos,3))
    g.setAttribute('color', new T.Float32BufferAttribute(colors,3))
    g.computeVertexNormals()
    return g
  }
  return { tri, quad, geometry }
}

function village(scene, rng, stamp) {
  const sites = [], group = batch()
  const roofs = [0x964934,0x714338,0xb65a39,0x59565a,0x804632]
  const walls = [0xf0dfbb,0xffecd4,0xe6c99c,0xdac7ac,0xe7dcd1]
  function build(x,z,church) {
    const r = church ? 16 : 10
    if (!clearSite(x,z,r) || height(x,z) > 7 ||
        sites.some(s => hypot(x-s.x,z-s.z) < r+s.r)) return
    sites.push({ x,z,r })
    const angle = Math.atan2(roadZ(x+2)-roadZ(x-2),4) + (rng()-.5)*.24
    const u = cos(angle), v = sin(angle), y = height(x,z)
    const point = (a,b,c) => [x+a*u-c*v,y+b,z+c*u+a*v]
    const wall = church ? 0xfff4da : walls[Math.floor(rng()*walls.length)]
    const roof = church ? 0x51555b : roofs[Math.floor(rng()*roofs.length)]
    const w = church ? 9 : 4+rng()*2.2, d = church ? 5 : 3.4+rng()*1.5
    const h = church ? 8 : rng() < .32 ? 3.7 : 6.4
    const pitch = church ? 4.7 : d*(.5+rng()*.27)
    stamp(x,z,w,h+pitch,true)
    function box(a,b,c,rx,ry,rz,paint) {
      const corners = dy => [point(a-rx,dy,c-rz), point(a+rx,dy,c-rz),
        point(a+rx,dy,c+rz),point(a-rx,dy,c+rz)]
      const lo = corners(b), hi = corners(b+ry)
      for (let j = 0; j < 4; j++) {
        const k = (j+1)%4
        group.quad(lo[j],hi[j],hi[k],lo[k],paint)
      }
      group.quad(hi[3],hi[2],hi[1],hi[0],paint)
    }
    box(0,-1.4,0,w,h+1.4,d,wall)
    for (const side of [-1,1]) {
      const end = w*side, front = d*side
      group.tri(point(end,h,-d),point(end,h,d),point(end,h+pitch,0),wall)
      const eave = front+side*.65
      group.quad(point(-w-.75,h-.38,eave),point(w+.75,h-.38,eave),
        point(w+.75,h+pitch,0),point(-w-.75,h+pitch,0),roof)
      box(0,h-.6,eave,w+.75,.24,.085,0x553826)
      box(0,-.35,front,.81,2.85,.13,0x633f2c)
      for (let row = 0; row < (h > 5 ? 2 : 1); row++) {
        const sill = 1.05+row*2.88
        for (const col of [-1,0,1]) {
          if (!row && !col) continue
          const a = col*w*.63
          box(a,sill,front,.86,1.52,.092,0x694636)
          box(a,sill+.13,front,.57,1.24,.15,0x304353)
          box(a,sill+.13,front,.045,1.24,.17,0xf6e6c6)
        }
        for (const col of [-1,1]) box(end,sill,col*d*.48,.12,1.4,.65,0x344454)
      }
    }
    if (church) {
      box(-w,-.6,0,2.7,16,2.7,wall)
      for (let k = 0; k < 4; k++) {
        const a = PI*(k+.5)/2
        group.tri(point(-w+4.4*cos(a),15.4,4.4*sin(a)),
          point(-w-4.4*sin(a),15.4,4.4*cos(a)),point(-w,25,0),0x445360)
      }
      for (const s of [-1,1]) {
        box(-w,11,s*2.7,.64,2.65,.09,0x302a29)
        box(-w+s*2.7,11,0,.09,2.65,.64,0x302a29)
      }
      box(-w,24.5,0,.10,2.7,.10,0x40362e)
      box(-w,26.2,0,.85,.15,.10,0x40362e)
    } else {
      box(w*.55,h,.94,.46,pitch+1.03,.47,0x9b816d)
      box(w*.55,h+pitch+1,.94,.57,.23,.58,0x52463f)
    }
  }
  build(-733,roadZ(-733)+41,true)
  for (let i = 0; i < 360 && sites.length < 82; i++) {
    const x = -750+(rng()+rng()-1)*475
    build(x,roadZ(x)+(rng()<.5 ? -1 : 1)*(20+rng()**2*143),false)
  }
  scene.add(new T.Mesh(group.geometry(),new T.MeshLambertMaterial({
    vertexColors: true, side: T.DoubleSide,
  })))
  return sites
}

// Share vertices around each crown. The resulting smooth normals soften
// the silhouette shading, and the vertex shader runs once per ring vertex.
function treeShape(pine) {
  const pos = [], colors = [], indices = []
  function vertex(x,y,z,shade) {
    pos.push(x,y,z)
    colors.push(shade,shade,shade)
    return pos.length/3-1
  }
  function ring(count,r,y,shade,offset=0) {
    const ids = []
    for (let i=0; i<count; i++) {
      const a = (i+offset)*2*PI/count
      ids.push(vertex(cos(a)*r,y(i),sin(a)*r,shade))
    }
    ids.push(ids[0])
    return ids
  }
  function join(lo,hi) {
    for (let i=0; i<lo.length-1; i++) {
      indices.push(lo[i],hi[i],hi[i+1], lo[i],hi[i+1],lo[i+1])
    }
  }
  function cap(edge,tip) {
    for (let i=0; i<edge.length-1; i++) indices.push(edge[i+1],edge[i],tip)
  }
  join(ring(3,.44,()=>-1.6,.19),ring(3,.31,()=>5,.29))
  for (let i=0; i<6; i++) {
    colors[3*i] *= 2.6
    colors[3*i+1] *= .64
    colors[3*i+2] *= .47
  }
  if (pine) {
    // Three staggered skirts, with dark lower branches.
    for (let j=0; j<3; j++) {
      const edge = ring(6,4.3-j*.9,i=>2+j*4+(i%2)*.7,.38+j*.09,j*.42)
      cap(edge,vertex(0,11+j*3.4,0,1.35))
    }
  } else {
    const edge = ring(7,5.1,i=>7+sin(i*2.7),.68)
    const upper = ring(7,3.55,i=>11.4+.55*cos(i*2.7),1,.38)
    join(edge,upper)
    cap(upper,vertex(0,13.4,0,1.32))
    cap(edge.reverse(),vertex(0,2,0,.23))
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

function vegetation(scene, rng, stamp, sites) {
  const material = new T.MeshLambertMaterial({ vertexColors:true, side:T.DoubleSide })
  const pines = new T.InstancedMesh(treeShape(true),material,7900)
  const leafy = new T.InstancedMesh(treeShape(false),material,1750)
  pines.count = leafy.count = 0
  const transform = new T.Object3D(), color = new T.Color()
  function plant(x,z,pine,scale) {
    const mesh = pine ? pines : leafy
    if (mesh.count === mesh.instanceMatrix.count || !clearSite(x,z,6*scale)) return
    if (abs(x+750)<520 && abs(z-1750)<260 &&
        sites.some(s => hypot(x-s.x,z-s.z)<s.r+5*scale)) return
    const rise = scale*(.89+.31*rng())
    transform.position.set(x,height(x,z),z)
    transform.rotation.y = rng()*PI*2
    transform.scale.set(scale,rise,scale)
    transform.updateMatrix()
    if (pine) color.setHSL(.286+rng()*.067,.32+rng()*.18,.074+rng()*.086)
    else color.setHSL(.193+rng()*.086,.43+rng()*.2,.136+rng()*.135)
    mesh.setMatrixAt(mesh.count,transform.matrix)
    mesh.setColorAt(mesh.count++,color)
    stamp(x,z,scale*4,rise*(pine?15:11))
  }
  // Field boundaries share their coordinates with farmland() above.
  for (let i = 0; i < 107; i++) {
    const col = Math.round(rng()*43-19), start = 1320+rng()*1440
    for (let j = 0; j < 5+rng()*10; j++) {
      const z = start+j*8, x = col*fieldWidth-shear*z+rng()*4-2
      if (height(x,z)<13) plant(x,z,false,.38+rng()*.49)
    }
  }
  for (let i = 0; i < 570; i++) {
    const x = rng()*6300-3150, z = 1350+rng()*1520
    if (height(x,z)<25) plant(x,z,rng()<.21,.57+rng()*.62)
  }
  for (let i = 0; i < 60000 && pines.count < 7900; i++) {
    const x = rng()*7450-3725, z = -1120+rng()*5260
    if (!isForest(x,z,height(x,z),hypot(...slope(x,z)))) continue
    for (let j = 0; j < 14; j++) {
      const a = x+(rng()+rng()-1)*85, b = z+(rng()+rng()-1)*85
      const h = height(a,b)
      if (isForest(a,b,h,hypot(...slope(a,b)))) {
        plant(a,b,h>730 || rng()>.115,.74+rng()*.66)
      }
    }
  }
  // Cull whole stands behind the camera. Each tile reuses its species'
  // geometry and material and keeps a fixed instance buffer during flight.
  for (const source of [pines,leafy]) {
    const tiles = Array.from({length:8},()=>[])
    for (let i=0; i<source.count; i++) {
      const x = source.instanceMatrix.array[i*16+12]
      const z = source.instanceMatrix.array[i*16+14]
      tiles[Math.floor((x+4000)/2000)+(z>1500 ? 4 : 0)].push(i)
    }
    for (const tile of tiles) {
      if (!tile.length) continue
      const mesh = new T.InstancedMesh(source.geometry,material,tile.length)
      for (let i=0; i<tile.length; i++) {
        source.getMatrixAt(tile[i],transform.matrix)
        source.getColorAt(tile[i],color)
        mesh.setMatrixAt(i,transform.matrix)
        mesh.setColorAt(i,color)
      }
      mesh.computeBoundingSphere()
      scene.add(mesh)
    }
  }
}

// Bake a few soft billboards once. Each lobe contributes optical depth and
// a sunlit rim. Turbulence breaks up both the outline and internal shading.
function cumulus(rng) {
  const w = 256, h = 128
  const pixels = new Uint8Array(w*h*4)
  const lobes = []
  for (let i = 0; i < 24; i++) {
    const x = 32+rng()*192, bulge = 1-((x-128)/100)**2
    const radius = 10+rng()*13+bulge*10
    const y = 17+rng()*bulge*53
    lobes.push({ x,y,radius })
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j*w+i)*4
    const billow = fbm(i/18,j/15,4)-.45
    const fine = fbm(i/5,j/5,3)-.44
    const warp = billow*16+fine*6
    let depth = 0, rim = 0
    for (const l of lobes) {
      const dx = (i-l.x)/l.radius, dy = (j-l.y+warp)/l.radius
      const mass = 1-dx*dx-dy*dy
      if (mass > depth) {
        depth = mass
        rim = dy*.17+dx*.055
      }
    }
    const base = smooth(6,19,j+warp*.45)
    const alpha = smooth(0,.55,depth)*base*smooth(0,12,Math.min(i,w-1-i,h-1-j))
    const light = clamp(.57+.43*smooth(8,66,j)+rim+.15*billow+.09*fine,.55,1)
    pixels[k] = 255*light
    pixels[k+1] = 255*(.89*light+.11)
    pixels[k+2] = 255*(.72*light+.28)
    pixels[k+3] = 255*alpha
  }
  const map = new T.DataTexture(pixels,w,h)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}

function clouds(scene,rng) {
  const maps = Array.from({length:5},()=>cumulus(rng))
  const geometry = new T.PlaneGeometry(1,1)
  const list = []
  function add(x,z,size) {
    const mesh = new T.Mesh(geometry,new T.MeshBasicMaterial({
      map:maps[list.length%maps.length], transparent:true, depthWrite:false,
    }))
    mesh.position.set(x,CLOUD_BASE+size*.205,z)
    mesh.scale.set(size,size*.5,1)
    list.push(mesh)
    scene.add(mesh)
  }
  for (const t of thermals) {
    const [dx,dz] = drift(t,CLOUD_BASE)
    add(t.x+dx,t.z+dz,525+rng()*242)
  }
  for (let i=0; i<10; i++) {
    const a = i*PI/5+rng()*.33
    add(5100*cos(a),1100+4730*sin(a),650+rng()*485)
  }
  const back = new T.Vector3(), origin = new T.Vector3(), up = new T.Vector3(0,1,0)
  const turn = new T.Matrix4(), facing = new T.Quaternion()
  return camera => {
    // Parallel to the image plane but level with the horizon, so that clouds
    // near the edge of a wide view keep their flat base.
    camera.getWorldDirection(back).negate()
    facing.setFromRotationMatrix(turn.lookAt(back,origin,up))
    for (let i=0; i<list.length; i++) {
      const mesh = list[i]
      mesh.quaternion.copy(facing)
      mesh.material.opacity = .985*smooth(55,320,mesh.position.distanceTo(camera.position))
    }
  }
}

function soaringBirds(scene,rng) {
  const wings = new T.BufferGeometry()
  wings.setAttribute('position',new T.Float32BufferAttribute([
    0,0,-.46, -.81,.19,-.22, -1.65,.15,.23, -.75,.19,.28,
    0,0,.24, .81,.19,-.22, 1.65,.15,.23, .75,.19,.28,
    -.24,0,.67, .24,0,.67,
  ],3))
  wings.setIndex([0,1,3,1,2,3,0,3,4,0,5,7,5,6,7,0,7,4,0,8,9])
  const mesh = new T.InstancedMesh(wings,new T.MeshBasicMaterial({
    color:0x201e21,side:T.DoubleSide,
  }),thermals.length*3)
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const birds = [], pose = new T.Object3D()
  for (const t of thermals) {
    // Drift is linear above the source. Cache both ends to avoid allocating
    // drift() result arrays in the animation loop.
    const [dx,dz] = drift(t,CLOUD_BASE)
    for (let i=0; i<3; i++) birds.push({
      t,dx,dz,phase:rng()*PI*2,r:26+13*i,offset:28*i-20,
    })
  }
  return (time,altitude) => {
    for (let i=0; i<birds.length; i++) {
      const {t,dx,dz,phase,r,offset} = birds[i]
      const a = time*11/r+phase
      const y = clamp(altitude,t.h+165,CLOUD_BASE-100)+offset+11*sin(time*.27+phase)
      const lean = (y-t.h)/(CLOUD_BASE-t.h)
      pose.position.set(t.x+dx*lean+r*cos(a),y,t.z+dz*lean+r*sin(a))
      pose.rotation.set(0,PI-a,-.31+.08*sin(a),'YXZ')
      pose.updateMatrix()
      mesh.setMatrixAt(i,pose.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
  }
}

function windsock(scene) {
  const pole = new T.Group(), cloth = new T.Group()
  const white = new T.MeshLambertMaterial({color:0xf9f8ef,side:T.DoubleSide})
  const red = new T.MeshLambertMaterial({color:0xf03717,side:T.DoubleSide})
  const mast = new T.Mesh(new T.CylinderGeometry(.085,.15,10.5,8),white)
  mast.position.y = 5.25
  cloth.position.y = 10
  for (let i=0; i<5; i++) {
    const radius = .92-.11*i
    const band = new T.Mesh(new T.CylinderGeometry(radius-.11,radius,1.32,16,1,true),
      i%2 ? white : red)
    band.rotation.x = -PI/2
    band.position.z = -.66-1.32*i
    cloth.add(band)
  }
  pole.add(mast,cloth)
  pole.position.set(target.x+38,height(target.x+38,target.z),target.z)
  scene.add(pole)
  return time => {
    cloth.rotation.set(-.17+.053*sin(time*3.1),
      Math.atan2(-wind.x,-wind.z)+.095*sin(time*1.6)+.045*sin(time*3.9),0,'YXZ')
  }
}

export function createScenery({ scene, renderer }) {
  installFog()
  scene.fog = new T.Fog(haze,650,8100)
  const key = new T.DirectionalLight(0xfff1d8,2.5)
  key.position.copy(sun)
  scene.add(key,new T.HemisphereLight(0xd3e7ff,0x948463,1.55))
  const grain = { value:grainTexture(random(375)) }, seconds = { value:0 }
  const sky = makeSky(scene,grain)
  const { stamp,map } = shadowMap()
  const sites = village(scene,random(771),stamp)
  vegetation(scene,random(6553),stamp,sites)
  makeGround(scene,grain,seconds,map)
  const updateClouds = clouds(scene,random(282))
  const updateBirds = soaringBirds(scene,random(908))
  const updateSock = windsock(scene)
  updateBirds(0,height(0,-60))
  updateSock(0)
  return {
    update(dt,time,camera,windTime=time) {
      seconds.value = time
      sky.position.copy(camera.position)
      updateClouds(camera)
      updateBirds(time,camera.position.y)
      updateSock(windTime)
    },
  }
}
