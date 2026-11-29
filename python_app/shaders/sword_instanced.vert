#version 430 core

layout (location = 0) in vec3 in_position;
layout (location = 1) in vec3 in_normal;
layout (location = 2) in vec3 in_color;
layout (location = 3) in float in_mat_id;
layout (location = 4) in float in_rim_weight;

// Per-instance 4x4 Column-Major Matrix (4 cột vec4) & Speed
layout (location = 5) in vec4 i_col0;
layout (location = 6) in vec4 i_col1;
layout (location = 7) in vec4 i_col2;
layout (location = 8) in vec4 i_col3;
layout (location = 9) in float instance_speed;

uniform mat4 u_view_projection;
uniform float u_multi_color;
uniform vec3 u_blade_base;
uniform vec3 u_rim_color;

out vec3 v_world_pos;
out vec3 v_normal;
out vec3 v_color;
out float v_mat_id;
out float v_rim_weight;
out float v_speed;
out float v_blade_norm_z;
out vec3 v_inst_base;
out vec3 v_inst_rim;

void main() {
    mat4 instance_matrix = mat4(i_col0, i_col1, i_col2, i_col3);
    vec4 world_pos = instance_matrix * vec4(in_position, 1.0);
    mat3 normal_mat = mat3(instance_matrix);

    v_world_pos = world_pos.xyz;
    v_normal = normalize(normal_mat * in_normal);
    v_color = in_color;
    v_mat_id = in_mat_id;
    v_rim_weight = in_rim_weight;
    v_speed = instance_speed;
    v_blade_norm_z = clamp(in_position.z / 2.04, 0.0, 1.0);

    if (u_multi_color > 0.5) {
        int slot = (gl_InstanceID == 0) ? 0 : ((gl_InstanceID * 37 + 11) % 100);
        if (slot < 52) {
            v_inst_base = vec3(0.06, 0.27, 0.16);
            v_inst_rim  = vec3(0.525, 0.937, 0.675);
        } else if (slot < 78) {
            v_inst_base = vec3(0.30, 0.13, 0.03);
            v_inst_rim  = vec3(1.000, 0.549, 0.141);
        } else {
            v_inst_base = vec3(0.29, 0.22, 0.03);
            v_inst_rim  = vec3(0.992, 0.878, 0.278);
        }
    } else {
        v_inst_base = u_blade_base;
        v_inst_rim  = u_rim_color;
    }

    gl_Position = u_view_projection * world_pos;
}
