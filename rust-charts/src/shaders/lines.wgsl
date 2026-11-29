// Batched grid / axis-separator line shader.
//
// Every line is expanded on the CPU into a thin axis-aligned quad (6 vertices) inside a single
// pre-allocated vertex buffer, so the whole grid is drawn with one `draw` call.
// Positions are physical screen pixels (origin top-left, +y down).

struct Uniforms {
    screen_size: vec2<f32>,
    _pad: vec2<f32>,
};

@group(0) @binding(0)
var<uniform> u: Uniforms;

struct LineIn {
    @location(0) position: vec2<f32>,
    @location(1) color: vec4<f32>,
};

struct VsOut {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
};

@vertex
fn vs_main(v: LineIn) -> VsOut {
    var out: VsOut;
    out.position = vec4<f32>(
        v.position.x / u.screen_size.x * 2.0 - 1.0,
        1.0 - v.position.y / u.screen_size.y * 2.0,
        0.0,
        1.0,
    );
    out.color = v.color;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    return in.color;
}
