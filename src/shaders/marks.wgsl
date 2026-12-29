// The birds' tracks in the snow (marks.ts), after common.wgsl.

// The start of Look (birds.wgsl): all that is read here.
struct MarksLook {
  sky_top: vec4f,
  sky_horizon: vec4f,
  bird: vec4f,
  sun: vec4f,
  light: vec4f,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(2) var<uniform> look: MarksLook;
@group(0) @binding(3) var<uniform> shown: array<vec4f, 2>; // how plain each place's tracks are
@group(0) @binding(4) var sheet: texture_2d<f32>; // how deep the snow is pressed
@group(0) @binding(5) var sheet_sampler: sampler;

struct MarksOut {
  @builtin(position) pos: vec4f,
  @location(0) at: vec3f,
  @location(1) on: vec2f, // where on the sheet
  @location(2) sun: vec2f, // the way to the sun on it
  @location(3) plain: f32,
}

@vertex
fn vs_marks(@location(0) at: vec3f, @location(1) on: vec4f, @location(2) more: vec2f) -> MarksOut {
  var out: MarksOut;
  out.pos = p.view_proj * vec4f(at, 1.0);
  out.at = at;
  out.on = on.xy;
  let sun = look.sun.xz;
  out.sun = vec2f(sun.x * on.z - sun.y * on.w, sun.x * on.w + sun.y * on.z);
  let k = u32(more.y + 0.5);
  out.plain = more.x * shown[k / 4u][k % 4u];
  return out;
}

@fragment
fn fs_marks(in: MarksOut) -> @location(0) vec4f {
  let texel = 1.0 / 2048.0;
  let wide = max(length(dpdx(in.on)), length(dpdy(in.on)));
  let toward = in.sun * max(1.5 * texel, 0.7 * wide);
  // (Further off, where a print is less than a pixel, its trail still tells.)
  let gain = 1.0 + 1.4 * smoothstep(1.0, 5.0, wide / texel);
  let deep = min(textureSample(sheet, sheet_sampler, in.on).r * gain, 1.0);
  // Its wall on the sun's side lies in shade, the far one catches the light.
  let wall = textureSample(sheet, sheet_sampler, in.on + toward).r - textureSample(sheet, sheet_sampler, in.on - toward).r;
  let lit = wall * look.light.w;
  // Trampled through, it shows the earth and the grass.
  let through = smoothstep(0.75, 1.0, deep);
  let sky = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.6);
  let dark = mix(sky * vec3f(0.42, 0.47, 0.58), (sky * 0.6 + look.light.rgb * 0.5 * look.light.w) * vec3f(0.3, 0.26, 0.17), through);
  let bright = sky * 0.5 + look.light.rgb * 0.8 * look.light.w;
  let shade = clamp(0.85 * deep - 0.6 * lit, 0.0, 0.9);
  let shine = clamp(0.5 * lit - 0.2 * deep, 0.0, 0.5);
  let haze = p.fog * smoothstep(p.fog_start, p.fog_end, distance(in.at, p.eye));
  let much = max(shade, shine) * in.plain * (1.0 - haze);
  return vec4f(select(dark, bright, shine > shade), much);
}
