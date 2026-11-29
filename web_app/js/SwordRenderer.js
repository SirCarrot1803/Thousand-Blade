/**
 * SwordRenderer.js (V2)
 * Render N thanh kiếm 3D (500 - 10.000) bằng Dual InstancedMesh dùng chung bộ ma trận:
 *   1. Blade InstancedMesh: Lưỡi kiếm kim khí tối màu + Custom Fresnel / Rim Glow theo vận tốc
 *   2. Guard/Hilt/Pommel InstancedMesh: Vàng đồng cổ / Đồng đen (emissive = 0) giữ sắc nét Silhouette
 *   3. Tự động suy giảm độ phát sáng theo mật độ k_glow = sqrt(1000 / N) chống cháy sáng bết mảng
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['three', './SwordGeometry'], factory);
    } else if (typeof exports === 'object') {
        let THREE = null;
        try { THREE = require('three'); } catch (e) {}
        module.exports = factory(THREE, require('./SwordGeometry.js'));
    } else {
        root.SwordRendererModule = factory(root.THREE, root.SwordGeometryBuilder);
    }
}(typeof self !== 'undefined' ? self : this, function (THREE, SwordGeometryBuilder) {

    const PALETTE_SWATCHES = {
        LIGHT_GREEN: { base: [0.06, 0.27, 0.16], rim: [0.525, 0.937, 0.675], hex: 0x86efac },
        ORANGE:      { base: [0.30, 0.13, 0.03], rim: [1.000, 0.549, 0.141], hex: 0xff8c24 },
        YELLOW:      { base: [0.29, 0.22, 0.03], rim: [0.992, 0.878, 0.278], hex: 0xfde047 }
    };

    const SWORD_THEMES = {
        TAM_SAC: {
            id: "TAM_SAC",
            name: "Tam Sắc (Xanh Lá Nhạt · Cam · Vàng)",
            bladeBase: 0x0f4529,
            rimColor: 0x86efac,
            trailColor: 0x86efac,
            multiColor: true
        },
        XANH_LA_NHAT: {
            id: "XANH_LA_NHAT",
            name: "Xanh Lá Nhạt",
            bladeBase: 0x0f4529,
            rimColor: 0x86efac,
            trailColor: 0x86efac,
            swatch: PALETTE_SWATCHES.LIGHT_GREEN
        },
        MAU_CAM: {
            id: "MAU_CAM",
            name: "Cam Viêm",
            bladeBase: 0x4d2207,
            rimColor: 0xff8c24,
            trailColor: 0xff8c24,
            swatch: PALETTE_SWATCHES.ORANGE
        },
        MAU_VANG: {
            id: "MAU_VANG",
            name: "Vàng Kim",
            bladeBase: 0x4a3806,
            rimColor: 0xfde047,
            trailColor: 0xfde047,
            swatch: PALETTE_SWATCHES.YELLOW
        }
    };
    // Aliases tương thích ngược
    SWORD_THEMES.THANH_VAN = SWORD_THEMES.TAM_SAC;
    SWORD_THEMES.HIEN_VIEN = SWORD_THEMES.MAU_VANG;
    SWORD_THEMES.HUYET_SAT = SWORD_THEMES.MAU_CAM;

    function pickTriColorSwatch(i) {
        if (i === 0) return PALETTE_SWATCHES.LIGHT_GREEN;
        // Phân bổ: ~52% Xanh lá nhạt (chủ đạo), ~26% Cam, ~22% Vàng
        const slot = (i * 37 + 11) % 100;
        if (slot < 52) return PALETTE_SWATCHES.LIGHT_GREEN;
        if (slot < 78) return PALETTE_SWATCHES.ORANGE;
        return PALETTE_SWATCHES.YELLOW;
    }

    class SwordRenderer {
        constructor(scene, options = {}) {
            this.scene = scene;
            this.maxCapacity = options.maxCapacity || 10000;
            this.count = Math.min(options.count || 900, this.maxCapacity);
            this.currentTheme = SWORD_THEMES[options.theme || "TAM_SAC"] || SWORD_THEMES.TAM_SAC;

            this.bladeMesh = null;
            this.hiltMesh = null;
            this.speedAttribute = null;
            this.instBaseAttr = null;
            this.instRimAttr = null;
            this.rimUniforms = null;

            if (THREE && scene && SwordGeometryBuilder) {
                this._initMeshes();
            }
        }

        _fillThemeAttributes() {
            if (!this.instBaseAttr || !this.instRimAttr) return;
            const baseArr = this.instBaseAttr.array;
            const rimArr = this.instRimAttr.array;
            const theme = this.currentTheme;
            for (let i = 0; i < this.maxCapacity; i++) {
                const sw = theme.multiColor ? pickTriColorSwatch(i) : (theme.swatch || PALETTE_SWATCHES.LIGHT_GREEN);
                const i3 = i * 3;
                baseArr[i3]     = sw.base[0];
                baseArr[i3 + 1] = sw.base[1];
                baseArr[i3 + 2] = sw.base[2];
                rimArr[i3]     = sw.rim[0];
                rimArr[i3 + 1] = sw.rim[1];
                rimArr[i3 + 2] = sw.rim[2];
            }
            this.instBaseAttr.needsUpdate = true;
            this.instRimAttr.needsUpdate = true;
        }

        getSwordTrailColor(i) {
            const sw = this.currentTheme.multiColor ? pickTriColorSwatch(i) : (this.currentTheme.swatch || PALETTE_SWATCHES.LIGHT_GREEN);
            return sw.rim;
        }

        _initMeshes() {
            const parts = SwordGeometryBuilder.createSwordPartsGeometry(0.85);
            const bladeGeom = parts.bladeGeometry;
            const hiltGeom = parts.hiltGeometry;

            // Per-instance speed & tri-color attributes
            const speedArray = new Float32Array(this.maxCapacity);
            this.speedAttribute = new THREE.InstancedBufferAttribute(speedArray, 1);
            this.speedAttribute.setUsage(THREE.DynamicDrawUsage);
            bladeGeom.setAttribute('aSpeed', this.speedAttribute);

            this.instBaseAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxCapacity * 3), 3);
            this.instRimAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxCapacity * 3), 3);
            bladeGeom.setAttribute('aInstBase', this.instBaseAttr);
            bladeGeom.setAttribute('aInstRim', this.instRimAttr);
            this._fillThemeAttributes();

            const rimUniforms = {
                uRimColor: { value: new THREE.Color(this.currentTheme.rimColor) },
                uGlowScale: { value: this._computeGlowScale(this.count) },
                uRimBoost: { value: 1.0 }
            };
            this.rimUniforms = rimUniforms;

            // Vật liệu Lưỡi kiếm (Metallic + Custom Tri-Color Fresnel/Tip Rim Glow)
            const bladeMaterial = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                metalness: 0.85,
                roughness: 0.25,
                vertexColors: true,
                emissive: 0x000000,
                emissiveIntensity: 1.0
            });

            bladeMaterial.onBeforeCompile = (shader) => {
                shader.uniforms.uRimColor = rimUniforms.uRimColor;
                shader.uniforms.uGlowScale = rimUniforms.uGlowScale;
                shader.uniforms.uRimBoost = rimUniforms.uRimBoost;

                shader.vertexShader = shader.vertexShader
                    .replace(
                        '#include <common>',
                        '#include <common>\nattribute float aSpeed;\nattribute float aRimWeight;\nattribute vec3 aInstBase;\nattribute vec3 aInstRim;\nvarying float vSpeed;\nvarying float vRimWeight;\nvarying float vBladeNormZ;\nvarying vec3 vInstBase;\nvarying vec3 vInstRim;'
                    )
                    .replace(
                        '#include <begin_vertex>',
                        '#include <begin_vertex>\nvSpeed = aSpeed;\nvRimWeight = aRimWeight;\nvBladeNormZ = clamp(position.z / 2.04, 0.0, 1.0);\nvInstBase = aInstBase;\nvInstRim = aInstRim;'
                    );

                shader.fragmentShader = shader.fragmentShader
                    .replace(
                        '#include <common>',
                        '#include <common>\nuniform vec3 uRimColor;\nuniform float uGlowScale;\nuniform float uRimBoost;\nvarying float vSpeed;\nvarying float vRimWeight;\nvarying float vBladeNormZ;\nvarying vec3 vInstBase;\nvarying vec3 vInstRim;'
                    )
                    .replace(
                        '#include <color_fragment>',
                        '#include <color_fragment>\ndiffuseColor.rgb *= vInstBase;'
                    )
                    .replace(
                        '#include <emissivemap_fragment>',
                        `#include <emissivemap_fragment>
                        vec3 rimViewDir = normalize(vViewPosition);
                        vec3 rimNorm = normalize(vNormal);
                        float fresnelRim = pow(1.0 - clamp(abs(dot(rimNorm, rimViewDir)), 0.0, 1.0), 2.0);
                        float tipGrad = 0.72 + 1.55 * smoothstep(0.58, 0.98, vBladeNormZ);
                        float speedGlow = clamp(0.22 + vSpeed * 0.015, 0.22, 1.65);
                        totalEmissiveRadiance += vInstRim * (fresnelRim * 1.48 + vRimWeight * 0.45) * tipGrad * speedGlow * uGlowScale * uRimBoost;`
                    );
            };

            // Vật liệu Hộ thủ & Chuôi (Vàng đồng cổ / Đồng đen, KHÔNG phát sáng emissive = 0)
            const hiltMaterial = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                vertexColors: true,
                metalness: 0.78,
                roughness: 0.35,
                emissive: 0x000000,
                emissiveIntensity: 0.0
            });

            this.bladeMesh = new THREE.InstancedMesh(bladeGeom, bladeMaterial, this.maxCapacity);
            this.bladeMesh.count = this.count;
            this.bladeMesh.frustumCulled = false;
            this.bladeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

            this.hiltMesh = new THREE.InstancedMesh(hiltGeom, hiltMaterial, this.maxCapacity);
            this.hiltMesh.count = this.count;
            this.hiltMesh.frustumCulled = false;
            // Dùng chung chính xác 1 bộ ma trận biến đổi (Zero copy overhead)
            this.hiltMesh.instanceMatrix = this.bladeMesh.instanceMatrix;

            this.scene.add(this.bladeMesh);
            this.scene.add(this.hiltMesh);
        }

        _computeGlowScale(n) {
            return Math.min(1.05, Math.sqrt(1000.0 / Math.max(250, n)));
        }

        setCount(newCount) {
            this.count = Math.min(Math.max(Math.round(newCount), 100), this.maxCapacity);
            if (this.bladeMesh) this.bladeMesh.count = this.count;
            if (this.hiltMesh) this.hiltMesh.count = this.count;
            if (this.rimUniforms) {
                this.rimUniforms.uGlowScale.value = this._computeGlowScale(this.count);
            }
        }

        setTheme(themeId) {
            const theme = SWORD_THEMES[themeId];
            if (!theme) return;
            this.currentTheme = theme;
            if (this.rimUniforms) {
                this.rimUniforms.uRimColor.value.setHex(theme.rimColor);
            }
            this._fillThemeAttributes();
        }

        setRimBoost(boost) {
            if (this.rimUniforms) {
                this.rimUniforms.uRimBoost.value = boost;
            }
        }
    }

    return {
        PALETTE_SWATCHES,
        SWORD_THEMES,
        SwordRenderer
    };
}));
