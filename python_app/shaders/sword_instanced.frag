#version 430 core

in vec3 v_world_pos;
in vec3 v_normal;
in vec3 v_color;
in float v_mat_id;
in float v_rim_weight;
in float v_speed;
in float v_blade_norm_z;
in vec3 v_inst_base;
in vec3 v_inst_rim;

uniform vec3 u_camera_pos;
uniform float u_glow_scale;
uniform float u_rim_boost;
uniform vec3 u_fog_color;
uniform float u_fog_density;

out vec4 frag_color;

void main() {
    vec3 N = normalize(v_normal);
    vec3 V = normalize(u_camera_pos - v_world_pos);
    vec3 L1 = normalize(vec3(0.45, 0.65, 0.85));
    vec3 L2 = normalize(vec3(-0.5, -0.35, -0.4));

    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0) * 0.35;

    vec3 H = normalize(L1 + V);
    float spec = pow(max(dot(N, H), 0.0), 36.0);

    vec3 rgb;
    if (v_mat_id > 0.5) {
        // Lưỡi kiếm (Blade): Metallic tối màu + Fresnel Rim Glow theo vận tốc
        vec3 base = v_inst_base * v_color;
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.0);
        float tip_grad = 0.72 + 1.55 * smoothstep(0.58, 0.98, v_blade_norm_z);
        float speed_glow = clamp(0.22 + v_speed * 0.015, 0.22, 1.65);
        vec3 rim = v_inst_rim * (fresnel * 1.48 + v_rim_weight * 0.45) * tip_grad * speed_glow * u_glow_scale * max(u_rim_boost, 1.0);
        rgb = base * (0.28 + diff1 * 0.95 + diff2) + vec3(0.75) * spec * 0.55 + rim;
    } else {
        // Hộ thủ & Chuôi (Guard/Hilt): Vàng đồng cổ / Đồng đen, emissive = 0
        rgb = v_color * (0.24 + diff1 * 0.9 + diff2) + vec3(0.95, 0.82, 0.45) * spec * 0.4;
    }

    // Exponential Depth Fog
    float dist = length(u_camera_pos - v_world_pos);
    float fog_factor = exp(-pow(dist * u_fog_density, 2.0));
    rgb = mix(u_fog_color, rgb, clamp(fog_factor, 0.0, 1.0));

    frag_color = vec4(rgb, 1.0);
}
