// Single-draw-call instanced volume histogram shader.
// Each instance expands to one pixel-snapped quad (6 vertices) in physical screen pixels
// (origin top-left, +y down).

struct VolumeUniforms {
    screen_size: vec2<f32>,
    _pad: vec2<f32>,
    up_color: vec4<f32>,
    down_color: vec4<f32>,
};

@group(0) @binding(0)
var<uniform> u: VolumeUniforms;

struct VolumeIn {
    @location(0) left: f32,
    @location(1) right: f32,
    @location(2) top: f32,
    @location(3) bottom: f32,
    @location(4) is_up: u32,
};

struct VsOut {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32, v: VolumeIn) -> VsOut {
    // Two triangles: (0,0) (1,0) (0,1) | (0,1) (1,0) (1,1)
    let cx = select(0.0, 1.0, vertex_index == 1u || vertex_index == 4u || vertex_index == 5u);
    let cy = select(0.0, 1.0, vertex_index == 2u || vertex_index == 3u || vertex_index == 5u);

    let px = v.left + cx * (v.right - v.left);
    let py = v.top + cy * (v.bottom - v.top);

    var out: VsOut;
    out.position = vec4<f32>(
        px / u.screen_size.x * 2.0 - 1.0,
        1.0 - py / u.screen_size.y * 2.0,
        0.0,
        1.0,
    );
    out.color = select(u.down_color, u.up_color, (v.is_up & 1u) != 0u);
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    return in.color;
}
