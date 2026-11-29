/**
 * HandTracker.js (V2)
 * Quản lý MediaPipe Hands, tiền xử lý hệ tọa độ cục bộ bàn tay 3D,
 * bộ lọc One-Euro Filter (f_c_min = 1.2 Hz, beta = 0.04) cho P_hand và n_palm,
 * và tính toán tốc độ tăng kích thước bàn tay dS_hand/dt cho Vạn Kiếm Tề Phát.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof exports === 'object') {
        module.exports = factory();
    } else {
        root.HandTrackerModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    class OneEuroFilter {
        constructor(minCutoff = 1.2, beta = 0.04, dCutoff = 1.0) {
            this.minCutoff = minCutoff;
            this.beta = beta;
            this.dCutoff = dCutoff;
            this.xPrev = null;
            this.dxPrev = 0.0;
            this.tPrev = null;
        }

        alpha(cutoff, dt) {
            const tau = 1.0 / (2.0 * Math.PI * cutoff);
            return 1.0 / (1.0 + tau / dt);
        }

        filter(x, t) {
            if (this.tPrev === null) {
                this.xPrev = x;
                this.dxPrev = 0.0;
                this.tPrev = t;
                return x;
            }

            const dt = Math.max((t - this.tPrev) / 1000.0, 1e-4);
            this.tPrev = t;

            const dx = (x - this.xPrev) / dt;
            const aD = this.alpha(this.dCutoff, dt);
            const edx = aD * dx + (1.0 - aD) * this.dxPrev;
            this.dxPrev = edx;

            const cutoff = this.minCutoff + this.beta * Math.abs(edx);
            const a = this.alpha(cutoff, dt);
            const xFiltered = a * x + (1.0 - a) * this.xPrev;
            this.xPrev = xFiltered;

            return xFiltered;
        }

        reset() {
            this.xPrev = null;
            this.dxPrev = 0.0;
            this.tPrev = null;
        }
    }

    class Vector3Filter {
        constructor(minCutoff = 1.2, beta = 0.04) {
            this.fx = new OneEuroFilter(minCutoff, beta);
            this.fy = new OneEuroFilter(minCutoff, beta);
            this.fz = new OneEuroFilter(minCutoff, beta);
        }

        filter(x, y, z, t) {
            return [
                this.fx.filter(x, t),
                this.fy.filter(y, t),
                this.fz.filter(z, t)
            ];
        }

        reset() {
            this.fx.reset();
            this.fy.reset();
            this.fz.reset();
        }
    }

    function normalizeLandmarks(landmarks) {
        if (!landmarks || landmarks.length < 21) {
            return new Float32Array(60);
        }
        const w = landmarks[0];
        const m = landmarks[9];
        const dx = m.x - w.x;
        const dy = m.y - w.y;
        const dz = (m.z || 0.0) - (w.z || 0.0);
        const scale = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-5;

        const feat = new Float32Array(60);
        let ptr = 0;
        for (let i = 1; i < 21; i++) {
            const p = landmarks[i];
            feat[ptr++] = (p.x - w.x) / scale;
            feat[ptr++] = (p.y - w.y) / scale;
            feat[ptr++] = ((p.z || 0.0) - (w.z || 0.0)) / scale;
        }
        return feat;
    }

    /**
     * Tính Kích thước chuẩn bàn tay S_hand = ||L9 - L0||_2 + 1e-5
     */
    function calculateHandScale(landmarks, aspectRatio = 1.0) {
        if (!landmarks || landmarks.length < 10) return 1e-5;
        const dx = (landmarks[9].x - landmarks[0].x) * aspectRatio;
        const dy = landmarks[9].y - landmarks[0].y;
        const dz = ((landmarks[9].z || 0.0) - (landmarks[0].z || 0.0)) * aspectRatio;
        return Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-5;
    }

    /**
     * Tính Vector Pháp tuyến lòng bàn tay theo công thức V2:
     * v1 = L5 - L0, v2 = L17 - L0
     * n_palm = (v1 x v2) / (||v1 x v2||_2 + 1e-5)
     */
    function calculatePalmNormal(landmarks, aspectRatio = 1.0, mirrorForWorld = false, handedness = null) {
        if (!landmarks || landmarks.length < 18) {
            return [0, 0, 1];
        }

        const sx = mirrorForWorld ? -aspectRatio : aspectRatio;
        const sy = mirrorForWorld ? -1.0 : 1.0;
        const sz = mirrorForWorld ? -aspectRatio : aspectRatio;

        const v1x = (landmarks[5].x - landmarks[0].x) * sx;
        const v1y = (landmarks[5].y - landmarks[0].y) * sy;
        const v1z = ((landmarks[5].z || 0.0) - (landmarks[0].z || 0.0)) * sz;

        const v2x = (landmarks[17].x - landmarks[0].x) * sx;
        const v2y = (landmarks[17].y - landmarks[0].y) * sy;
        const v2z = ((landmarks[17].z || 0.0) - (landmarks[0].z || 0.0)) * sz;

        let nx = v1y * v2z - v1z * v2y;
        let ny = v1z * v2x - v1x * v2z;
        let nz = v1x * v2y - v1y * v2x;

        if (mirrorForWorld && handedness === "Right") {
            nx = -nx;
            ny = -ny;
            nz = -nz;
        }

        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (len < 1e-8) return [0, 0, 1];
        return [nx / len, ny / len, nz / len];
    }

    /**
     * Tính Hướng chỉ bàn tay d_hand = (L9 - L0) / ||L9 - L0||_2
     */
    function calculateHandDirection(landmarks, aspectRatio = 1.0, mirrorForWorld = false) {
        if (!landmarks || landmarks.length < 10) {
            return [0, 1, 0];
        }
        const sx = mirrorForWorld ? -aspectRatio : aspectRatio;
        const sy = mirrorForWorld ? -1.0 : 1.0;
        const sz = mirrorForWorld ? -aspectRatio : aspectRatio;

        const dx = (landmarks[9].x - landmarks[0].x) * sx;
        const dy = (landmarks[9].y - landmarks[0].y) * sy;
        const dz = ((landmarks[9].z || 0.0) - (landmarks[0].z || 0.0)) * sz;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 1e-8) return [0, 1, 0];
        return [dx / len, dy / len, dz / len];
    }

    /**
     * Tính Vector Hướng Chỉ Ngón Trỏ Phản Hồi Nhanh (Du Long Kiếm Trận V2):
     *   d_raw = Normalize(0.65 * (L8 - L6) + 0.35 * (L8 - L5))
     *   d_mapped = Normalize(mirrorX * d_raw.x, -d_raw.y, kappaZ * (-d_raw.z))
     */
    function calculateFingerDirection(landmarks, aspectRatio = 1.0, mirrorForWorld = true, kappaZ = 0.33) {
        if (!landmarks || landmarks.length < 9) {
            return [1, 0, 0];
        }
        const l5 = landmarks[5];
        const l6 = landmarks[6];
        const l8 = landmarks[8];

        const rx = (0.65 * (l8.x - l6.x) + 0.35 * (l8.x - l5.x)) * aspectRatio;
        const ry =  0.65 * (l8.y - l6.y) + 0.35 * (l8.y - l5.y);
        const rz = (0.65 * ((l8.z || 0.0) - (l6.z || 0.0)) + 0.35 * ((l8.z || 0.0) - (l5.z || 0.0))) * aspectRatio;
        const rLen = Math.sqrt(rx * rx + ry * ry + rz * rz);
        if (rLen < 1e-8) return [1, 0, 0];

        const dx = rx / rLen;
        const dy = ry / rLen;
        const dz = rz / rLen;

        const mx = (mirrorForWorld ? -1.0 : 1.0) * dx;
        const my = -dy;
        const mz = kappaZ * (-dz);
        const mLen = Math.sqrt(mx * mx + my * my + mz * mz);
        if (mLen < 1e-8) return [1, 0, 0];
        return [mx / mLen, my / mLen, mz / mLen];
    }

    class HandTracker {
        constructor(options = {}) {
            this.videoElement = options.videoElement || null;
            this.onResultsCallback = options.onResults || null;
            this.hands = null;
            this.camera = null;
            this.isTracking = false;
            this.aspectRatio = options.aspectRatio || (640 / 480);

            // One-Euro Filter V2: f_c_min = 1.2 Hz, beta = 0.04 cho P_hand và n_palm
            this.filterPalmL = new Vector3Filter(1.2, 0.04);
            this.filterPalmR = new Vector3Filter(1.2, 0.04);
            this.filterTipL = new Vector3Filter(1.2, 0.04);
            this.filterTipR = new Vector3Filter(1.2, 0.04);
            this.filterNormalL = new Vector3Filter(1.2, 0.04);
            this.filterNormalR = new Vector3Filter(1.2, 0.04);
            // One-Euro Filter phản hồi nhanh cho hướng chỉ ngón trỏ (f_c_min = 2.2 Hz, beta = 0.08, deadzone 2.5 deg)
            this.filterFingerDirL = new Vector3Filter(2.2, 0.08);
            this.filterFingerDirR = new Vector3Filter(2.2, 0.08);
            this.fingerDeadzoneCos = Math.cos(2.5 * Math.PI / 180.0);

            this.handHistories = [
                { lastScale: null, lastTime: 0, dSdt: 0.0, scaleFilter: new OneEuroFilter(2.5, 0.05), prevFingerDir: null },
                { lastScale: null, lastTime: 0, dSdt: 0.0, scaleFilter: new OneEuroFilter(2.5, 0.05), prevFingerDir: null }
            ];

            this.lastData = {
                numHands: 0,
                hands: [],
                isPalmPush: false,
                fps: 0,
                timestamp: 0
            };

            this.frameCount = 0;
            this.lastFpsUpdate = typeof performance !== 'undefined' ? performance.now() : Date.now();
        }

        async init() {
            if (typeof window === 'undefined') return;

            if (window.Hands) {
                this.hands = new window.Hands({
                    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
                });

                this.hands.setOptions({
                    maxNumHands: 2,
                    modelComplexity: 1,
                    minDetectionConfidence: 0.65,
                    minTrackingConfidence: 0.6
                });

                this.hands.onResults((results) => this.handleResults(results));
                console.log("[HandTracker V2] MediaPipe Hands đã khởi tạo.");
            } else {
                console.warn("[HandTracker V2] MediaPipe Hands chưa tải được từ CDN. Dùng Mouse/Keyboard Fallback.");
            }
        }

        async startCamera() {
            if (!this.videoElement) return false;
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        width: { ideal: 640 },
                        height: { ideal: 480 },
                        facingMode: "user"
                    },
                    audio: false
                });
                this.videoElement.srcObject = stream;
                await this.videoElement.play();

                if (this.videoElement.videoWidth && this.videoElement.videoHeight) {
                    this.aspectRatio = this.videoElement.videoWidth / this.videoElement.videoHeight;
                }

                this.isTracking = true;

                if (window.Camera && this.hands) {
                    this.camera = new window.Camera(this.videoElement, {
                        onFrame: async () => {
                            if (this.hands && this.isTracking) {
                                try {
                                    await this.hands.send({ image: this.videoElement });
                                } catch (e) {
                                    console.warn("[HandTracker V2] Lỗi xử lý frame CV:", e);
                                }
                            }
                        },
                        width: 640,
                        height: 480
                    });
                    this.camera.start();
                } else {
                    this.startNativeFrameLoop();
                }

                return true;
            } catch (err) {
                console.warn("[HandTracker V2] Không thể truy cập Camera:", err.message);
                this.isTracking = false;
                return false;
            }
        }

        startNativeFrameLoop() {
            const processFrame = async () => {
                if (!this.isTracking) return;
                if (this.hands && this.videoElement && this.videoElement.readyState >= 2) {
                    try {
                        await this.hands.send({ image: this.videoElement });
                    } catch (e) {
                        // ignore dropped frames
                    }
                }
                requestAnimationFrame(processFrame);
            };
            requestAnimationFrame(processFrame);
        }

        stopCamera() {
            this.isTracking = false;
            if (this.camera) {
                this.camera.stop();
                this.camera = null;
            }
            if (this.videoElement && this.videoElement.srcObject) {
                const tracks = this.videoElement.srcObject.getTracks();
                tracks.forEach(track => track.stop());
                this.videoElement.srcObject = null;
            }
        }

        handleResults(results) {
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            this.frameCount++;
            if (now - this.lastFpsUpdate >= 1000) {
                this.lastData.fps = Math.round((this.frameCount * 1000) / (now - this.lastFpsUpdate));
                this.frameCount = 0;
                this.lastFpsUpdate = now;
            }

            if (this.videoElement && this.videoElement.videoWidth && this.videoElement.videoHeight) {
                this.aspectRatio = this.videoElement.videoWidth / this.videoElement.videoHeight;
            }

            const multiLandmarks = results.multiHandLandmarks || [];
            const multiWorldLandmarks = results.multiHandWorldLandmarks || [];
            const multiHandedness = results.multiHandedness || [];
            const handsData = [];

            let isPalmPushTriggered = false;

            for (let i = 0; i < multiLandmarks.length; i++) {
                const lm = multiLandmarks[i];
                const rawWorldLm = multiWorldLandmarks[i];
                const worldLm = (rawWorldLm && rawWorldLm.length >= 21) ? rawWorldLm : null;
                const handedness = multiHandedness[i] ? multiHandedness[i].label : (i === 0 ? "Right" : "Left");
                const hState = this.handHistories[i] || {
                    lastScale: null, lastTime: 0, dSdt: 0.0, scaleFilter: new OneEuroFilter(2.5, 0.05), prevFingerDir: null
                };

                // Tọa độ trong không gian Three.js (Camera tại [0, 0, +85] nhìn về [0, 0, 0]):
                // +X phải, +Y trên, +Z hướng về phía người xem (camera)
                const indexTip = lm[8];
                const rawTipX = (1.0 - indexTip.x - 0.5) * 96.0;
                const rawTipY = -(indexTip.y - 0.5) * 60.0;
                const rawTipZ = -(indexTip.z || 0.0) * 60.0;

                const palmCenter = lm[9];
                const rawPalmX = (1.0 - palmCenter.x - 0.5) * 96.0;
                const rawPalmY = -(palmCenter.y - 0.5) * 60.0;
                const rawPalmZ = -(palmCenter.z || 0.0) * 60.0;

                const fPalm = (i === 0) ? this.filterPalmR : this.filterPalmL;
                const fTip = (i === 0) ? this.filterTipR : this.filterTipL;
                const fNormal = (i === 0) ? this.filterNormalR : this.filterNormalL;

                const smoothPalm = fPalm.filter(rawPalmX, rawPalmY, rawPalmZ, now);
                const smoothTip = fTip.filter(rawTipX, rawTipY, rawTipZ, now);

                // Pháp tuyến lòng bàn tay dùng worldLandmarks nếu có (chuẩn mét 3D) hoặc image landmarks hiệu chỉnh aspectRatio
                const rawNormal = worldLm
                    ? calculatePalmNormal(worldLm, 1.0, true, handedness)
                    : calculatePalmNormal(lm, this.aspectRatio, true, handedness);
                const [sNx, sNy, sNz] = fNormal.filter(rawNormal[0], rawNormal[1], rawNormal[2], now);
                const nLen = Math.sqrt(sNx * sNx + sNy * sNy + sNz * sNz) || 1.0;
                const smoothNormal = [sNx / nLen, sNy / nLen, sNz / nLen];

                const handDir = worldLm
                    ? calculateHandDirection(worldLm, 1.0, true)
                    : calculateHandDirection(lm, this.aspectRatio, true);

                // Vector hướng chỉ ngón trỏ cho Du Long Kiếm Trận V2 (kappaZ = 0.33 + 2.5 deg deadzone)
                const rawFingerDir = worldLm
                    ? calculateFingerDirection(worldLm, 1.0, true, 0.33)
                    : calculateFingerDirection(lm, this.aspectRatio, true, 0.33);
                const fFingerDir = (i === 0) ? this.filterFingerDirR : this.filterFingerDirL;
                const [sFx, sFy, sFz] = fFingerDir.filter(rawFingerDir[0], rawFingerDir[1], rawFingerDir[2], now);
                const fdLen = Math.sqrt(sFx * sFx + sFy * sFy + sFz * sFz) || 1.0;
                let smoothFingerDir = [sFx / fdLen, sFy / fdLen, sFz / fdLen];
                if (hState.prevFingerDir) {
                    const dotPrev = smoothFingerDir[0] * hState.prevFingerDir[0]
                        + smoothFingerDir[1] * hState.prevFingerDir[1]
                        + smoothFingerDir[2] * hState.prevFingerDir[2];
                    if (dotPrev > this.fingerDeadzoneCos) {
                        smoothFingerDir = hState.prevFingerDir;
                    } else {
                        hState.prevFingerDir = smoothFingerDir;
                    }
                } else {
                    hState.prevFingerDir = smoothFingerDir;
                }

                // Kích thước chuẩn bàn tay trên ảnh để đo dS_hand/dt khi đẩy chưởng về camera
                const rawImageScale = calculateHandScale(lm, this.aspectRatio);
                const smoothImageScale = hState.scaleFilter.filter(rawImageScale, now);

                let dSdt = 0.0;
                let relDSdt = 0.0;
                if (hState.lastScale !== null && hState.lastTime > 0) {
                    const dt = Math.max((now - hState.lastTime) / 1000.0, 0.008);
                    dSdt = (smoothImageScale - hState.lastScale) / dt;
                    relDSdt = dSdt / Math.max(hState.lastScale, 0.05);
                }

                // Ngưỡng đẩy tay về phía camera (dS_hand/dt > theta_push)
                if (dSdt > 0.36 || relDSdt > 1.8) {
                    isPalmPushTriggered = true;
                }

                hState.lastScale = smoothImageScale;
                hState.lastTime = now;
                hState.dSdt = dSdt;

                handsData.push({
                    rawLandmarks: lm,
                    worldLandmarks: worldLm,
                    aspectRatio: this.aspectRatio,
                    features: normalizeLandmarks(lm),
                    handedness: handedness,
                    target: smoothTip,
                    palmTarget: smoothPalm,
                    normal: smoothNormal,
                    handDir: handDir,
                    fingerDir: smoothFingerDir,
                    handScale: smoothImageScale,
                    dSdt: dSdt,
                    relDSdt: relDSdt
                });
            }

            if (multiLandmarks.length === 0) {
                this.filterPalmL.reset();
                this.filterPalmR.reset();
                this.filterTipL.reset();
                this.filterTipR.reset();
                this.filterNormalL.reset();
                this.filterNormalR.reset();
                this.filterFingerDirL.reset();
                this.filterFingerDirR.reset();
                for (const h of this.handHistories) {
                    h.lastScale = null;
                    h.lastTime = 0;
                    h.dSdt = 0.0;
                    h.prevFingerDir = null;
                    h.scaleFilter.reset();
                }
            }

            this.lastData = {
                numHands: handsData.length,
                hands: handsData,
                isPalmPush: isPalmPushTriggered,
                fps: this.lastData.fps,
                timestamp: now
            };

            if (this.onResultsCallback) {
                try {
                    this.onResultsCallback(this.lastData);
                } catch (err) {
                    console.error("[HandTracker V2] Lỗi trong onResultsCallback:", err);
                }
            }
        }
    }

    return {
        OneEuroFilter,
        Vector3Filter,
        normalizeLandmarks,
        calculateHandScale,
        calculatePalmNormal,
        calculateHandDirection,
        calculateFingerDirection,
        HandTracker
    };
}));
