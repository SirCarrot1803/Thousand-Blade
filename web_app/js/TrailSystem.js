/**
 * TrailSystem.js (V2)
 * Hệ thống Vệt Kiếm Khí tách biệt tại đốc kiếm (True Sword Trails - Section 5.3):
 *   - Không dùng AfterimagePass (tránh làm nhòe thân kiếm)
 *   - Dùng LineSegments độc lập theo dõi M = 600 thanh kiếm chủ lực (bao gồm Chủ Kiếm i=0)
 *   - Mỗi kiếm lưu 6 điểm lịch sử của đốc kiếm (P_pommel), mờ dần alpha 0.45 -> 0.0
 *   - Chỉ hiện rõ vệt khi ||V_i|| > v_thresh hoặc khi đang phóng kiếm / bay lượn nhanh
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['three'], factory);
    } else if (typeof exports === 'object') {
        let THREE = null;
        try { THREE = require('three'); } catch (e) {}
        module.exports = factory(THREE);
    } else {
        root.TrailSystemModule = factory(root.THREE);
    }
}(typeof self !== 'undefined' ? self : this, function (THREE) {

    class TrailSystem {
        constructor(scene, options = {}) {
            this.scene = scene;
            this.maxTracked = options.maxTracked || 1800;
            this.historyLen = options.historyLen || 8; // 8 điểm (~6.8 đơn vị ở v=58 @60fps = 2.5x chiều dài kiếm)
            this.segmentsPerSword = this.historyLen - 1;
            this.vThresh = options.vThresh !== undefined ? options.vThresh : 12.0;
            this.enabled = true;

            // Lưu trữ lịch sử [maxTracked * historyLen * 3]
            this.history = new Float32Array(this.maxTracked * this.historyLen * 3);
            this.initialized = new Uint8Array(this.maxTracked);

            // Buffer vẽ LineSegments: mỗi đoạn có 2 đỉnh * 3 float
            const totalVertices = this.maxTracked * this.segmentsPerSword * 2;
            this.posArray = new Float32Array(totalVertices * 3);
            this.colArray = new Float32Array(totalVertices * 3);

            this.trailColor = [0.0, 0.97, 1.0];
            this.lineSegments = null;
            this.geometry = null;
            this.material = null;
            this._lastN = -1;

            if (THREE && scene) {
                this._initMesh(totalVertices);
            }
        }

        _initMesh(totalVertices) {
            this.geometry = new THREE.BufferGeometry();
            const posAttr = new THREE.BufferAttribute(this.posArray, 3);
            posAttr.setUsage(THREE.DynamicDrawUsage);
            const colAttr = new THREE.BufferAttribute(this.colArray, 3);
            colAttr.setUsage(THREE.DynamicDrawUsage);

            this.geometry.setAttribute('position', posAttr);
            this.geometry.setAttribute('color', colAttr);

            this.material = new THREE.LineBasicMaterial({
                vertexColors: true,
                transparent: true,
                opacity: 0.45,
                blending: THREE.AdditiveBlending,
                depthWrite: false
            });

            this.lineSegments = new THREE.LineSegments(this.geometry, this.material);
            this.lineSegments.frustumCulled = false;
            this.scene.add(this.lineSegments);
        }

        setColor(hexColor) {
            const r = ((hexColor >> 16) & 255) / 255.0;
            const g = ((hexColor >> 8) & 255) / 255.0;
            const b = (hexColor & 255) / 255.0;
            this.trailColor[0] = r;
            this.trailColor[1] = g;
            this.trailColor[2] = b;
        }

        reset() {
            this.initialized.fill(0);
            this.colArray.fill(0);
        }

        update(swarmEngine, swordRenderer = null) {
            if (!this.enabled || !swarmEngine) return;

            const N = swarmEngine.count;
            if (this._lastN !== -1 && this._lastN !== N) {
                // Tránh vệt nối ngang màn hình khi chỉ số bước nhảy step = N / trackedCount thay đổi
                this.reset();
            }
            this._lastN = N;
            const trackedCount = Math.min(this.maxTracked, N);
            const step = N / trackedCount;

            const pos = swarmEngine.pos;
            const fwd = swarmEngine.fwd;
            const scale = swarmEngine.scale;
            const speed = swarmEngine.speed;
            const isPush = swarmEngine.pushActive;

            const defaultCr = this.trailColor[0];
            const defaultCg = this.trailColor[1];
            const defaultCb = this.trailColor[2];
            const hasPerSwordCol = Boolean(swordRenderer && typeof swordRenderer.getSwordTrailColor === 'function');

            const H = this.historyLen;
            const segs = this.segmentsPerSword;
            const vThresh = isPush ? 6.0 : this.vThresh;

            for (let tIdx = 0; tIdx < trackedCount; tIdx++) {
                // Luôn theo dõi Chủ Kiếm (tIdx = 0 -> swordIdx = 0) và rải đều các kiếm còn lại
                const sIdx = (tIdx === 0) ? 0 : Math.min(N - 1, Math.floor(tIdx * step));
                const s3 = sIdx * 3;
                const sc = scale[sIdx] * 0.72 * 0.85; // Vị trí đốc kiếm (-0.72 * scale)

                const pomX = pos[s3]     - fwd[s3]     * sc;
                const pomY = pos[s3 + 1] - fwd[s3 + 1] * sc;
                const pomZ = pos[s3 + 2] - fwd[s3 + 2] * sc;

                const hBase = tIdx * H * 3;
                if (this.initialized[tIdx] === 0) {
                    for (let k = 0; k < H; k++) {
                        const k3 = hBase + k * 3;
                        this.history[k3]     = pomX;
                        this.history[k3 + 1] = pomY;
                        this.history[k3 + 2] = pomZ;
                    }
                    this.initialized[tIdx] = 1;
                } else {
                    // Dịch lịch sử lùi 1 bước (từ cuối về đầu)
                    for (let k = H - 1; k > 0; k--) {
                        const dst = hBase + k * 3;
                        const src = hBase + (k - 1) * 3;
                        this.history[dst]     = this.history[src];
                        this.history[dst + 1] = this.history[src + 1];
                        this.history[dst + 2] = this.history[src + 2];
                    }
                    this.history[hBase]     = pomX;
                    this.history[hBase + 1] = pomY;
                    this.history[hBase + 2] = pomZ;
                }

                // Intensity dựa theo vận tốc (0 khi đứng yên, 1 khi bay nhanh)
                const spd = speed[sIdx];
                let intensity = 0.0;
                if (spd > vThresh) {
                    intensity = Math.min(1.0, (spd - vThresh) / 38.0);
                }

                let cr = defaultCr, cg = defaultCg, cb = defaultCb;
                if (hasPerSwordCol) {
                    const rgb = swordRenderer.getSwordTrailColor(sIdx);
                    cr = rgb[0]; cg = rgb[1]; cb = rgb[2];
                }

                // Ghi các đoạn LineSegments cho thanh kiếm này
                const outBase = tIdx * segs * 6; // segs * 2 vertices * 3 floats
                for (let seg = 0; seg < segs; seg++) {
                    const pA = hBase + seg * 3;
                    const pB = hBase + (seg + 1) * 3;
                    const vOut = outBase + seg * 6;

                    this.posArray[vOut]     = this.history[pA];
                    this.posArray[vOut + 1] = this.history[pA + 1];
                    this.posArray[vOut + 2] = this.history[pA + 2];

                    this.posArray[vOut + 3] = this.history[pB];
                    this.posArray[vOut + 4] = this.history[pB + 1];
                    this.posArray[vOut + 5] = this.history[pB + 2];

                    // Làm mờ nhanh theo hàm mũ từ 1.0 -> 0.0 dọc theo đuôi kiếm
                    const tA = seg / segs;
                    const tB = (seg + 1) / segs;
                    const fadeA = Math.exp(-seg * 0.48) * (1.0 - tA) * intensity;
                    const fadeB = Math.exp(-(seg + 1) * 0.48) * (1.0 - tB) * intensity;

                    this.colArray[vOut]     = cr * fadeA;
                    this.colArray[vOut + 1] = cg * fadeA;
                    this.colArray[vOut + 2] = cb * fadeA;

                    this.colArray[vOut + 3] = cr * fadeB;
                    this.colArray[vOut + 4] = cg * fadeB;
                    this.colArray[vOut + 5] = cb * fadeB;
                }
            }

            if (this.geometry) {
                this.geometry.setDrawRange(0, trackedCount * segs * 2);
                this.geometry.attributes.position.needsUpdate = true;
                this.geometry.attributes.color.needsUpdate = true;
            }
        }
    }

    return { TrailSystem };
}));
