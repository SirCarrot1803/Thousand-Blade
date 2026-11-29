/**
 * SwordSwarmGPGPU.js
 * Kiến trúc GPGPU mô phỏng 10.000 kiếm trực tiếp trên GPU Shader (Fragment Shader / Ping-Pong Buffer).
 * Dùng song song hoặc nâng cấp cho SwordSwarmCPU khi thiết bị hỗ trợ WebGL2 Float Textures.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['three'], factory);
    } else if (typeof exports === 'object') {
        let THREE;
        try { THREE = require('three'); } catch (e) { THREE = root ? root.THREE : null; }
        module.exports = factory(THREE);
    } else {
        root.SwordSwarmGPGPU = factory(root.THREE);
    }
}(typeof self !== 'undefined' ? self : this, function (THREE) {

    class SwordSwarmGPGPU {
        constructor(renderer, count = 10000) {
            this.renderer = renderer;
            this.count = count;
            this.textureWidth = Math.ceil(Math.sqrt(count));
            this.textureHeight = this.textureWidth;
            this.isSupported = this.checkSupport();
        }

        checkSupport() {
            if (!this.renderer) return false;
            const gl = this.renderer.getContext();
            return !!(gl && (gl instanceof WebGL2RenderingContext || gl.getExtension('OES_texture_float')));
        }

        /**
         * Shader tính toán vị trí và vận tốc trên GPU
         */
        getSimulationVertexShader() {
            return `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = vec4(position, 1.0);
                }
            `;
        }

        getSimulationFragmentShader() {
            return `
                uniform sampler2D tPosition;
                uniform sampler2D tVelocity;
                uniform vec3 uTarget;
                uniform vec3 uNormal;
                uniform int uMode;
                uniform float uDeltaTime;
                uniform float uTime;

                varying vec2 vUv;

                void main() {
                    vec3 pos = texture2D(tPosition, vUv).xyz;
                    vec3 vel = texture2D(tVelocity, vUv).xyz;

                    vec3 diff = uTarget - pos;
                    float dist = length(diff) + 0.001;
                    vec3 dir = diff / dist;

                    // Curl noise giả lập
                    vec3 curl = vec3(
                        sin(pos.y * 0.08 + uTime),
                        cos(pos.z * 0.08 + uTime),
                        sin(pos.x * 0.08 + uTime)
                    ) * 0.4;

                    vel += dir * 1.5 * uDeltaTime + curl * uDeltaTime;
                    vel *= 0.94;
                    pos += vel;

                    gl_FragColor = vec4(pos, 1.0);
                }
            `;
        }
    }

    return SwordSwarmGPGPU;
}));
