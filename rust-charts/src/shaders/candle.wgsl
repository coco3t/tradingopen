// Instanced candlestick shader: upper wick, lower wick and body quads.
// All coordinates are physical screen pixels (origin top-left).
//
// `CandleIn.is_up` bitflags:
// - bit 0 (1u): bull/up color (`1u` = up, `0u` = down)
// - bit 1 (2u): hollow body (`1u` = hollow border-only body for HollowCandles when close > open)
//
// `Uniforms.options`:
// - x: draw_body (> 0.5 enabled)
// - y: draw_border (> 0.5 enabled)
// - z: draw_wick (> 0.5 enabled)
// - w: border_width in physical pixels (`base_stroke_px(pr)`)

struct Uniforms {
    screen_size: vec2<f32>,
    _pad: vec2<f32>,
    up_body: vec4<f32>,
    down_body: vec4<f32>,
    up_wick: vec4<f32>,
    down_wick: vec4<f32>,
    up_border: vec4<f32>,
    down_border: vec4<f32>,
    options: vec4<f32>,
};

@group(0) @binding(0)
var<uniform> u: Uniforms;

struct CandleIn {
    @location(0) x_center: f32,
    @location(1) body_top: f32,
    @location(2) body_bottom: f32,
    @location(3) high_y: f32,
    @location(4) low_y: f32,
    @location(5) body_width: f32,
    @location(6) wick_width: f32,
    @location(7) is_up: u32,
};

struct VsOut {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
    @location(1) border: vec4<f32>,
    @location(2) coords: vec2<f32>,
    @location(3) size: vec2<f32>,
    @location(4) @interpolate(flat) body: u32,
};

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32, c: CandleIn) -> VsOut {
    let is_body = vertex_index >= 12u;
    let corner = vertex_index % 6u;

    // Two triangles: (0,0) (1,0) (0,1) | (0,1) (1,0) (1,1)
    let cx = select(0.0, 1.0, corner == 1u || corner == 4u || corner == 5u);
    let cy = select(0.0, 1.0, corner == 2u || corner == 3u || corner == 5u);

    // Wick extents.
    let wick_top = min(c.high_y, c.low_y);
    let wick_bottom = max(c.high_y, c.low_y);
    let wick_half = max(c.wick_width, 1.0) * 0.5;

    // Body extents (doji guaranteed at least 1px tall; CPU enforces base_stroke_px).
    let body_top = min(c.body_top, c.body_bottom);
    let body_bottom = max(max(c.body_top, c.body_bottom), body_top + 1.0);
    let body_half = max(c.body_width, 1.0) * 0.5;

    let upper_wick = vertex_index < 6u;
    let top = select(select(min(wick_bottom, max(body_bottom, wick_top)), wick_top, upper_wick), body_top, is_body);
    let bottom = select(select(wick_bottom, max(wick_top, min(body_top, wick_bottom)), upper_wick), body_bottom, is_body);
    let half_w = select(wick_half, body_half, is_body);

    let px = c.x_center - half_w + cx * (2.0 * half_w);
    let py = top + cy * (bottom - top);

    let ndc = vec2<f32>(
        px / u.screen_size.x * 2.0 - 1.0,
        1.0 - py / u.screen_size.y * 2.0,
    );

    let up = (c.is_up & 1u) != 0u;
    let hollow = (c.is_up & 2u) != 0u;
    let body_color = select(u.down_body, u.up_body, up);
    let wick_color = select(u.down_wick, u.up_wick, up);

    var out: VsOut;
    out.position = vec4<f32>(ndc, 0.0, 1.0);
    out.color = select(wick_color, body_color, is_body);
    out.border = select(u.down_border, u.up_border, up);
    out.coords = vec2<f32>(cx * 2.0 * half_w, cy * (bottom - top));
    out.size = vec2<f32>(2.0 * half_w, bottom - top);
    out.body = select(0u, select(1u, 2u, hollow), is_body);
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    if in.body == 0u {
        if u.options.z < 0.5 { discard; }
        return in.color;
    }
    let edge = min(min(in.coords.x, in.size.x - in.coords.x), min(in.coords.y, in.size.y - in.coords.y));
    if in.body == 2u {
        // Hollow candle: interior is always transparent; border ring has thickness `u.options.w`.
        if edge >= u.options.w { discard; }
        if u.options.y > 0.5 { return in.border; }
        if u.options.x > 0.5 { return in.color; }
        discard;
    }
    if u.options.y > 0.5 && edge < u.options.w { return in.border; }
    if u.options.x < 0.5 { discard; }
    return in.color;
}
