// The rocks in the open sea (skerry.ts), after common.wgsl.

// The start of Look (birds.wgsl): all that is read here.
struct SkerryLook {
  sky_top: vec4f,
  sky_horizon: vec4f,
  bird: vec4f,
  sun: vec4f,
  light: vec4f,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(2) var<uniform> look: SkerryLook;

const SKERRY_SEA = -1.5;

struct SkerryOut {
  @builtin(position) pos: vec4f,
  @location(0) at: vec3f,
  @location(1) normal: vec3f,
  @location(2) nest: f32, // 1 on a bird's nest
}

const NEST_BIRD = 0.057; // as NEST.bird in colony.ts

@vertex
fn vs_skerry(@location(0) at: vec3f, @location(1) normal: vec3f, @location(2) nest: vec4f) -> SkerryOut {
  var out: SkerryOut;
  // A nest is as big as suits the birds here (NEST in colony.ts).
  let suits = clamp(p.size * p.grounded / NEST_BIRD, 0.4, 1.2);
  let drawn = at - nest.xyz * (1.0 - suits);
  out.pos = p.view_proj * vec4f(drawn, 1.0);
  out.at = drawn;
  out.normal = normal;
  out.nest = nest.w;
  return out;
}

fn sk_hash(c: vec2f) -> f32 {
  let q = vec2u(vec2i(floor(c)) + 40000);
  var h = (q.x * 1597334677u) ^ (q.y * 3812015801u);
  h = (h ^ (h >> 16u)) * 2246822519u;
  return f32((h ^ (h >> 13u)) & 0xffffu) / 65535.0;
}
fn sk_noise(at: vec2f) -> f32 {
  let i = floor(at);
  let f = fract(at);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(sk_hash(i), sk_hash(i + vec2f(1.0, 0.0)), s.x), mix(sk_hash(i + vec2f(0.0, 1.0)), sk_hash(i + vec2f(1.0, 1.0)), s.x), s.y);
}
// How near `at` is to a joint: those of a set run one way, about `apart` from one another but nowhere evenly, wander
// a little, and each opens and closes again on its way, so that few meet and none closes a ring. x, 1 in the
// joint's middle; y, how worn its edges are; z, the number of the slab beside it, 0 to 1.
fn sk_joints(at: vec2f, way: vec2f, apart: f32, wide: f32, salt: f32) -> vec3f {
  let along = dot(at, way);
  let across = (dot(at, vec2f(-way.y, way.x)) + 0.22 * apart * (sk_noise(vec2f(along * 1.3 / apart, salt)) - 0.5)
    + 0.05 * apart * (sk_noise(vec2f(along * 7.0 / apart, salt + 9.0)) - 0.5)) / apart;
  let n = floor(across);
  var best = vec3f(0.0);
  for (var k = -1.0; k <= 1.0; k += 1.0) {
    let own = vec2f(n + k, salt);
    let off = abs(across - (n + k + 0.5 + 0.75 * (sk_hash(own) - 0.5))) * apart;
    let open = smoothstep(0.42, 0.75, sk_noise(vec2f(along * 0.55 / apart + 31.0 * sk_hash(own + 5.0), n + k + salt)));
    let w = wide * open * (0.6 + 0.8 * sk_noise(vec2f(along * 5.0 / apart, n + k + salt + 20.0)));
    best = max(best, vec3f((1.0 - smoothstep(0.25 * w, w + 1e-5, off)) * step(1e-4, w), open * exp(-off / (9.0 * wide)), 0.0));
  }
  best.z = sk_hash(vec2f(floor(across + 0.5), salt + 40.0));
  return best;
}
struct Relief {
  high: f32,
  joint: f32, // 1 in the joints
  block: f32,
}
// The rock's relief: a back rubbed smooth by the ice, a few long joints worn round at their edges,
// shorter and finer ones aslant to them, and grain.
fn sk_relief(at: vec2f) -> Relief {
  let long = sk_joints(at, vec2f(0.93, 0.37), 0.26, 0.0038, 3.0);
  let cross = sk_joints(at, vec2f(-0.53, 0.85), 0.34, 0.0028, 71.0);
  let fine = sk_joints(at, vec2f(0.86, 0.51), 0.075, 0.0011, 133.0);
  let joint = max(max(long.x, 0.8 * cross.x), 0.5 * fine.x);
  let worn = 0.006 * long.y + 0.004 * cross.y;
  let grain = 0.012 * sk_noise(at * 7.0) + 0.006 * sk_noise(at * 24.0) + 0.003 * sk_noise(at * 70.0) + 0.0015 * sk_noise(at * 190.0);
  return Relief(grain - worn - 0.0012 * joint, joint, 0.5 * long.z + 0.5 * sk_noise(at * 2.3 + 50.0));
}

@fragment
fn fs_skerry(in: SkerryOut) -> @location(0) vec4f {
  let far = distance(in.at, p.eye);
  let high = in.at.y - SKERRY_SEA;
  // The swell washes up and down its foot, not everywhere at once.
  let wash = 0.012 + 0.012 * sin(p.time * 0.9 + 3.0 * sk_noise(in.at.xz * 2.0) + in.at.x * 1.5) + 0.02 * (sk_noise(in.at.xz * 14.0 + p.time * 0.15) - 0.5);
  if (high < wash - 0.012) {
    discard;
  }
  let e = max(0.004, far * 0.0016);
  let here = sk_relief(in.at.xz);
  let slope = clamp(vec2f(sk_relief(in.at.xz + vec2f(e, 0.0)).high, sk_relief(in.at.xz + vec2f(0.0, e)).high) - here.high, vec2f(-e), vec2f(e)) / e;
  let near = 1.0 - smoothstep(2.0, 9.0, far);
  let n = normalize(in.normal - vec3f(slope.x, 0.0, slope.y) * mix(0.35, 1.0, near));

  let patchy = sk_noise(in.at.xz * 4.0 + 9.0) * 0.5 + sk_noise(in.at.xz * 19.0) * 0.25 + 0.25 * here.block;
  var rock = mix(vec3f(0.27, 0.24, 0.22), vec3f(0.47, 0.41, 0.35), patchy); // gneiss, grey to warm
  rock *= 0.88 + 0.24 * sk_noise(in.at.xz * 120.0) * near;
  let lichen = sk_noise(in.at.xz * 7.0 + 31.0) * 0.6 + sk_noise(in.at.xz * 33.0) * 0.4;
  rock = mix(rock, vec3f(0.44, 0.35, 0.16), 0.4 * smoothstep(0.55, 0.75, lichen) * smoothstep(0.1, 0.18, high)); // yellow lichen, above the spray
  let splash = sk_noise(in.at.xz * 45.0 + 5.0) * 0.6 + sk_noise(in.at.xz * 5.0 + 70.0) * 0.4;
  rock = mix(rock, vec3f(0.66, 0.65, 0.61), 0.55 * smoothstep(0.66, 0.78, splash) * smoothstep(0.12, 0.2, high)); // the birds' droppings
  rock *= 1.0 - 0.6 * here.joint;
  // Brown wrack hangs where the tide reaches, its upper edge uneven; a dark stain above it.
  let tide = 0.05 + 0.035 * (sk_noise(in.at.xz * 5.0) - 0.5) + 0.02 * (sk_noise(in.at.xz * 40.0) - 0.5);
  let wet = 1.0 - smoothstep(tide - 0.006, tide + 0.006, high);
  rock *= 1.0 - 0.45 * (1.0 - smoothstep(tide, tide + 0.035, high));
  let fronds = sk_noise(vec2f(in.at.x * 70.0 + in.at.z * 50.0, high * 60.0));
  rock = mix(rock, mix(vec3f(0.1, 0.06, 0.02), vec3f(0.34, 0.2, 0.06), fronds), wet);

  // A nest: dry grass and weed, strand by strand, lighter and darker.
  let straw = sk_noise(in.at.xz * vec2f(900.0, 260.0)) * 0.5 + sk_noise(in.at.xz * vec2f(280.0, 1000.0) + 3.0) * 0.5;
  rock = mix(rock, mix(vec3f(0.34, 0.25, 0.11), vec3f(0.95, 0.8, 0.46), straw), step(0.5, in.nest));

  let sky = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.5 + 0.5 * n.y);
  let lit = max(dot(n, look.sun.xyz), 0.0) * look.light.w;
  var colour = rock * (sky * (0.65 + 0.35 * n.y) + look.light.rgb * 1.5 * lit);
  // Wet rock shines.
  let eye = normalize(p.eye - in.at);
  let shine = pow(max(dot(reflect(-look.sun.xyz, n), eye), 0.0), 24.0) * look.light.w * wet;
  colour += look.light.rgb * 0.25 * shine;
  let foam = 1.0 - smoothstep(wash, wash + 0.014, high);
  colour = mix(colour, (sky * 0.8 + look.light.rgb * 0.5 * look.light.w) * 0.85, foam * (0.45 + 0.4 * sk_noise(in.at.xz * 60.0 + p.time * 0.4)));
  let haze = 1.0 - exp(-max(far - 1.0, 0.0) * 0.035);
  return vec4f(mix(colour, look.sky_horizon.rgb, haze), 1.0);
}
