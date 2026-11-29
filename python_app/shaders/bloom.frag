#version 430 core

in vec2 v_uv;

uniform sampler2D u_scene_tex;
uniform sampler2D u_bloom_tex;
uniform int u_pass;          // 0 = Bright Threshold, 1 = Separable Gaussian Blur, 2 = ACES Composite
uniform vec2 u_texel_size;
uniform vec2 u_direction;
uniform float u_threshold;
uniform float u_bloom_strength;
uniform float u_exposure;

out vec4 frag_color;

vec3 aces_filmic(vec3 c) {
    c *= u_exposure / 0.6;
    mat3 m1 = mat3(
        0.59719, 0.07600, 0.02840,
        0.35458, 0.90834, 0.13383,
        0.04823, 0.01566, 0.83777
    );
    mat3 m2 = mat3(
         1.60475, -0.10208, -0.00327,
        -0.53108,  1.10813, -0.07276,
        -0.07367, -0.00605,  1.07602
    );
    c = m1 * c;
    vec3 a = c * (c + 0.0245786) - 0.000090537;
    vec3 b = c * (0.983729 * c + 0.4329510) + 0.238081;
    return clamp(m2 * (a / b), 0.0, 1.0);
}

void main() {
    if (u_pass == 0) {
        // Bright-pass extraction (threshold >= 0.82 chống cháy sáng bết mảng)
        vec3 col = texture(u_scene_tex, v_uv).rgb;
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float soft = smoothstep(u_threshold - 0.08, u_threshold + 0.12, lum);
        frag_color = vec4(col * soft, 1.0);
        return;
    }

    if (u_pass == 1) {
        // 9-tap Separable Gaussian Blur
        float weights[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
        vec3 acc = texture(u_bloom_tex, v_uv).rgb * weights[0];
        vec2 step_uv = u_direction * u_texel_size * 1.4;
        for (int i = 1; i < 5; i++) {
            vec2 off = step_uv * float(i);
            acc += texture(u_bloom_tex, v_uv + off).rgb * weights[i];
            acc += texture(u_bloom_tex, v_uv - off).rgb * weights[i];
        }
        frag_color = vec4(acc, 1.0);
        return;
    }

    // Pass 2: HDR Scene + Bloom Composite + ACES Filmic Tone Mapping + sRGB Gamma
    vec3 scene_col = texture(u_scene_tex, v_uv).rgb;
    vec3 bloom_col = texture(u_bloom_tex, v_uv).rgb;
    vec3 hdr = scene_col + bloom_col * u_bloom_strength;
    vec3 mapped = aces_filmic(max(hdr, vec3(0.0)));
    vec3 srgb = pow(mapped, vec3(1.0 / 2.2));
    frag_color = vec4(srgb, 1.0);
}
