/**
 * PostFX.js (V2)
 * Cấu hình UnrealBloomPass chuẩn V2 chống cháy sáng bết mảng:
 *   - threshold = 0.82 (chỉ mép lưỡi kiếm tốc độ cao & lõi năng lượng phát hào quang)
 *   - strength  = 0.55 (vừa đủ tạo tiên khí, giữ nguyên chi tiết sắc nét)
 *   - radius    = 0.35
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['three'], factory);
    } else if (typeof exports === 'object') {
        let THREE = null;
        try { THREE = require('three'); } catch (e) {}
        module.exports = factory(THREE);
    } else {
        root.PostFXPipeline = factory(root.THREE);
        root.PostProcessingPipeline = root.PostFXPipeline;
    }
}(typeof self !== 'undefined' ? self : this, function (THREE) {

    class PostFXPipeline {
        constructor(renderer, scene, camera, width, height) {
            this.renderer = renderer;
            this.scene = scene;
            this.camera = camera;
            this.composer = null;
            this.bloomPass = null;
            this.enabled = true;

            this.params = {
                exposure: 1.05,
                bloomStrength: 0.55,
                bloomThreshold: 0.82,
                bloomRadius: 0.35
            };

            this.init(width, height);
        }

        init(width, height) {
            if (typeof THREE === 'undefined' || !THREE || !this.renderer) return;

            const EffectComposer = THREE.EffectComposer || (typeof window !== 'undefined' && window.EffectComposer);
            const RenderPass = THREE.RenderPass || (typeof window !== 'undefined' && window.RenderPass);
            const UnrealBloomPass = THREE.UnrealBloomPass || (typeof window !== 'undefined' && window.UnrealBloomPass);
            const ShaderPass = THREE.ShaderPass || (typeof window !== 'undefined' && window.ShaderPass);

            if (EffectComposer && RenderPass && UnrealBloomPass) {
                try {
                    const isWebGL2 = this.renderer.capabilities && this.renderer.capabilities.isWebGL2;
                    const rtParams = {
                        minFilter: THREE.LinearFilter,
                        magFilter: THREE.LinearFilter,
                        format: THREE.RGBAFormat
                    };
                    if (isWebGL2 && THREE.HalfFloatType) {
                        rtParams.type = THREE.HalfFloatType;
                    }

                    const renderTarget = new THREE.WebGLRenderTarget(width, height, rtParams);
                    this.composer = new EffectComposer(this.renderer, renderTarget);

                    const renderPass = new RenderPass(this.scene, this.camera);
                    this.composer.addPass(renderPass);

                    this.bloomPass = new UnrealBloomPass(
                        new THREE.Vector2(width, height),
                        this.params.bloomStrength,
                        this.params.bloomRadius,
                        this.params.bloomThreshold
                    );
                    this.composer.addPass(this.bloomPass);

                    if (ShaderPass) {
                        const OutputShader = {
                            uniforms: {
                                tDiffuse: { value: null },
                                uExposure: { value: this.params.exposure }
                            },
                            vertexShader: `
                                varying vec2 vUv;
                                void main() {
                                    vUv = uv;
                                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                                }
                            `,
                            fragmentShader: `
                                uniform sampler2D tDiffuse;
                                uniform float uExposure;
                                varying vec2 vUv;

                                vec3 acesFilmic(vec3 c) {
                                    c *= uExposure / 0.6;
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

                                vec3 linearToSRGB(vec3 c) {
                                    vec3 lo = c * 12.92;
                                    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
                                    return mix(lo, hi, step(vec3(0.0031308), c));
                                }

                                void main() {
                                    vec4 tex = texture2D(tDiffuse, vUv);
                                    vec3 mapped = acesFilmic(max(tex.rgb, vec3(0.0)));
                                    gl_FragColor = vec4(linearToSRGB(mapped), tex.a);
                                }
                            `
                        };
                        this.outputPass = new ShaderPass(OutputShader);
                        this.composer.addPass(this.outputPass);
                    }

                    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
                    this.renderer.toneMappingExposure = this.params.exposure;

                    console.log("[PostFX V2] UnrealBloomPass + ACES OutputPass (threshold=0.82, strength=0.55, radius=0.35) đã sẵn sàng.");
                    return;
                } catch (e) {
                    console.warn("[PostFX V2] Không thể tạo EffectComposer, chuyển sang render trực tiếp:", e);
                }
            }

            this.composer = null;
        }

        setSize(width, height) {
            if (this.composer) {
                this.composer.setSize(width, height);
            }
            if (this.bloomPass) {
                this.bloomPass.resolution.set(width, height);
            }
        }

        setBloomStrength(val) {
            this.params.bloomStrength = val;
            if (this.bloomPass) {
                this.bloomPass.strength = val;
            }
        }

        setBloomThreshold(val) {
            this.params.bloomThreshold = val;
            if (this.bloomPass) {
                this.bloomPass.threshold = val;
            }
        }

        render() {
            if (this.enabled && this.composer) {
                try {
                    this.composer.render();
                    return;
                } catch (e) {
                    console.warn("[PostFX V2] Lỗi composer.render, fallback trực tiếp:", e);
                    this.composer = null;
                }
            }
            if (this.renderer && this.scene && this.camera) {
                this.renderer.render(this.scene, this.camera);
            }
        }
    }

    return PostFXPipeline;
}));
