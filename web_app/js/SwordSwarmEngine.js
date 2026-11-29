/**
 * SwordSwarmEngine.js (V2)
 * Động cơ mô phỏng 500 - 10.000 thanh kiếm 3D (Zero-GC TypedArray Loop):
 *   - Arrival Steering (Hội tụ mượt không vọt lố)
 *   - Dual-State Orientation (Khi bay hướng theo vận tốc + Roll Banking; khi vào trận chĩa theo F_formation_i)
 *   - Hỗ trợ Chủ Kiếm 5x (i=0), 6 Trận Pháp, và Vạn Kiếm Tề Phát (Phóng loạt theo pha + Tự triệu hồi sau 1.2s)
 *   - Ghi trực tiếp Ma trận 4x4 Column-Major và thuộc tính tốc độ aSpeed cho GPU Instancing
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['./Formations', './DuLongFlock'], factory);
    } else if (typeof exports === 'object') {
        module.exports = factory(require('./Formations.js'), require('./DuLongFlock.js'));
    } else {
        root.SwordSwarmEngineModule = factory(root.FormationsModule, root.DuLongFlockModule);
    }
}(typeof self !== 'undefined' ? self : this, function (FormationsModule, DuLongFlockModule) {

    const {
        FORMATION_PROFILES,
        DragonSplineBuffer,
        buildPalmBasis,
        computeSwordFormationTarget
    } = FormationsModule;

    const DuLongFlock = DuLongFlockModule ? DuLongFlockModule.DuLongFlock : null;

    function smoothstep(edge0, edge1, x) {
        const t = Math.max(0.0, Math.min(1.0, (x - edge0) / (edge1 - edge0)));
        return t * t * (3.0 - 2.0 * t);
    }

    class SwordSwarmEngine {
        constructor(count = 3000, options = {}) {
            this.maxSwords = Math.max(count, options.maxSwords || 10000);
            this.count = Math.min(Math.max(count, 100), this.maxSwords);

            // Trạng thái vật lý từng thanh kiếm (TypedArrays liên tục, Zero-GC)
            this.pos = new Float32Array(this.maxSwords * 3);
            this.vel = new Float32Array(this.maxSwords * 3);
            this.fwd = new Float32Array(this.maxSwords * 3);
            this.bank = new Float32Array(this.maxSwords);
            this.scale = new Float32Array(this.maxSwords);
            this.speed = new Float32Array(this.maxSwords);

            // Mục tiêu tay (Mặc định chính giữa màn hình, pháp tuyến hướng về camera +Z)
            this.target1 = new Float32Array([0.0, 0.0, 0.0]);
            this.palmNormal1 = new Float32Array([0.0, 0.0, 1.0]);
            this.basis1 = new Float32Array(9);
            buildPalmBasis(0.0, 0.0, 1.0, this.basis1);

            this.currentMode = "IDLE";
            this.time = 0.0;
            this.meanVelocity = 0.0;
            this.speedFactor = 1.0;

            // Trạng thái Vạn Kiếm Tề Phát (Palm Push & Auto-Recall 1.2s)
            this.pushActive = false;
            this.pushElapsed = 0.0;
            this.pushDuration = 1.2;      // 1.2s phóng đi -> tự động triệu hồi
            this.recallDuration = 0.95;   // 0.95s bay vòng cung về trận pháp
            this.pushAxis = new Float32Array([0.0, 0.0, 1.0]);
            this.pushOrigin = new Float32Array([0.0, 0.0, 0.0]);
            this.onPushRecallCallback = options.onPushRecall || null;

            // Spline 64 điểm dự phòng & Bộ mô phỏng Du Long Directional Ribbon-Flock Steering
            this.splineBuffer = new DragonSplineBuffer(64);
            this.duLongFlock = DuLongFlock ? new DuLongFlock(this.maxSwords, this.count) : null;

            // Scratch buffers (Zero-GC)
            this._targetOut = new Float32Array(7);

            this.initParticles();
        }

        initParticles() {
            for (let i = 0; i < this.maxSwords; i++) {
                const i3 = i * 3;
                const ang = (i / this.maxSwords) * Math.PI * 2.0 * 13.0;
                const rad = 8.0 + Math.random() * 34.0;
                this.pos[i3]     = Math.cos(ang) * rad;
                this.pos[i3 + 1] = (Math.random() - 0.5) * 32.0;
                this.pos[i3 + 2] = (Math.random() - 0.5) * 28.0;

                this.vel[i3]     = (Math.random() - 0.5) * 2.0;
                this.vel[i3 + 1] = (Math.random() - 0.5) * 2.0;
                this.vel[i3 + 2] = (Math.random() - 0.5) * 2.0;

                this.fwd[i3]     = 0.0;
                this.fwd[i3 + 1] = 0.0;
                this.fwd[i3 + 2] = 1.0;

                this.bank[i] = 0.0;
                this.scale[i] = (i === 0) ? 3.8 : 1.0;
                this.speed[i] = 0.0;
            }
        }

        setSwordsCount(newCount) {
            this.count = Math.min(Math.max(Math.round(newCount), 100), this.maxSwords);
        }

        setTarget(x, y, z, nx = 0.0, ny = 0.0, nz = 1.0) {
            this.target1[0] = x;
            this.target1[1] = y;
            this.target1[2] = z;

            const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
            this.palmNormal1[0] = nx / nLen;
            this.palmNormal1[1] = ny / nLen;
            this.palmNormal1[2] = nz / nLen;

            buildPalmBasis(this.palmNormal1[0], this.palmNormal1[1], this.palmNormal1[2], this.basis1);
        }

        setFingerDirection(dx, dy, dz) {
            if (this.duLongFlock && typeof this.duLongFlock.setTargetDirection === 'function') {
                this.duLongFlock.setTargetDirection(dx, dy, dz);
            }
        }

        triggerPalmPush() {
            this.currentMode = "VAN_KIEM_TE_PHAT";
            this.pushActive = true;
            this.pushElapsed = 0.0;
            this.pushAxis[0] = this.palmNormal1[0];
            this.pushAxis[1] = this.palmNormal1[1];
            this.pushAxis[2] = this.palmNormal1[2];
            this.pushOrigin[0] = this.target1[0];
            this.pushOrigin[1] = this.target1[1];
            this.pushOrigin[2] = this.target1[2];
        }

        setMode(mode) {
            if (mode === "VAN_KIEM_TE_PHAT") {
                if (!this.pushActive) {
                    this.triggerPalmPush();
                    return true;
                }
                return false;
            }

            if (this.pushActive && this.pushElapsed < this.pushDuration + 0.4) {
                // Đang trong chu kỳ phóng kiếm tự động -> không ngắt giữa chừng nếu chưa qua 1.2s
                return false;
            }

            if (this.currentMode === mode) return false;
            this.currentMode = mode;
            this.pushActive = false;

            if (mode === "DU_LONG") {
                this.splineBuffer.reset(this.target1[0], this.target1[1], this.target1[2]);
                if (this.duLongFlock) {
                    this.duLongFlock.configureSlots(this.count);
                    this.duLongFlock.resetSpine(
                        this.target1[0], this.target1[1], this.target1[2],
                        this.duLongFlock.leaderDir[0], this.duLongFlock.leaderDir[1], this.duLongFlock.leaderDir[2]
                    );
                    this.duLongFlock.seedFromExistingState(this.pos, this.vel, this.fwd, this.count);
                }
            }
            return true;
        }

        /**
         * Bước cập nhật vật lý chính (60 - 144 FPS)
         * @param {number} dt - Delta time (giây)
         * @param {Object|null} swordRendererOrMesh - Có thể là SwordRenderer hoặc Three.js InstancedMesh hoặc mock
         */
        update(dt = 0.016, swordRendererOrMesh = null) {
            const clampedDt = Math.min(Math.max(dt, 0.001), 0.05) * this.speedFactor;
            this.time += clampedDt;
            const t = this.time;
            const N = this.count;

            let mode = this.currentMode;

            // Xử lý chu trình Vạn Kiếm Tề Phát (0..1.2s phóng -> 1.2s..2.15s triệu hồi -> VAN_KIEM_QUY_TONG)
            let isLaunching = false;
            let isRecalling = false;
            if (this.pushActive) {
                this.pushElapsed += clampedDt;
                if (this.pushElapsed < this.pushDuration) {
                    isLaunching = true;
                    mode = "VAN_KIEM_TE_PHAT";
                } else if (this.pushElapsed < this.pushDuration + this.recallDuration) {
                    isRecalling = true;
                    mode = "VAN_KIEM_QUY_TONG";
                } else {
                    this.pushActive = false;
                    this.currentMode = "VAN_KIEM_QUY_TONG";
                    mode = "VAN_KIEM_QUY_TONG";
                    if (this.onPushRecallCallback) {
                        this.onPushRecallCallback();
                    }
                }
            }

            // Trích xuất buffer đầu ra của InstancedMesh / SwordRenderer
            let matrixArray = null;
            let speedAttrArray = null;
            let bladeMesh = null;
            let hiltMesh = null;

            if (swordRendererOrMesh) {
                if (swordRendererOrMesh.bladeMesh) {
                    bladeMesh = swordRendererOrMesh.bladeMesh;
                    hiltMesh = swordRendererOrMesh.hiltMesh || null;
                    matrixArray = bladeMesh.instanceMatrix.array;
                    speedAttrArray = swordRendererOrMesh.speedAttribute ? swordRendererOrMesh.speedAttribute.array : null;
                } else if (swordRendererOrMesh.instanceMatrix) {
                    bladeMesh = swordRendererOrMesh;
                    matrixArray = bladeMesh.instanceMatrix.array;
                }
            }

            // Du Long Kiếm Trận: Dải sóng hẹp tốc độ cao bám trực tiếp vị trí đầu ngón trỏ / chuột + biên đàn hồi mềm
            if (mode === "DU_LONG" && this.duLongFlock && !isLaunching && !isRecalling) {
                this.meanVelocity = this.duLongFlock.update(
                    clampedDt, t, N,
                    this.pos, this.vel, this.fwd, this.scale, this.speed, matrixArray,
                    this.target1[0], this.target1[1], this.target1[2]
                );
                if (speedAttrArray) {
                    speedAttrArray.set(this.speed.subarray(0, N));
                    swordRendererOrMesh.speedAttribute.needsUpdate = true;
                }
                if (bladeMesh) {
                    bladeMesh.instanceMatrix.needsUpdate = true;
                }
                if (hiltMesh && hiltMesh.instanceMatrix !== (bladeMesh ? bladeMesh.instanceMatrix : null)) {
                    hiltMesh.instanceMatrix.array.set(bladeMesh.instanceMatrix.array.subarray(0, N * 16));
                    hiltMesh.instanceMatrix.needsUpdate = true;
                }
                return;
            }

            const cx = this.target1[0];
            const cy = this.target1[1];
            const cz = this.target1[2];

            if (mode === "DU_LONG") {
                this.splineBuffer.pushHead(cx, cy, cz, t);
            }

            const profile = FORMATION_PROFILES[mode] || FORMATION_PROFILES.IDLE;
            const vMax = isRecalling ? 120.0 : profile.vMax;
            const FMax = isRecalling ? 580.0 : profile.FMax;
            const rSlow = profile.rSlow;
            const kSteer = isRecalling ? 10.0 : (profile.kSteer || 9.0);
            const dampFactor = Math.exp(-profile.dampRate * clampedDt);
            const orientAlpha = 1.0 - Math.exp(-12.0 * clampedDt);
            const bankAlpha = 1.0 - Math.exp(-10.0 * clampedDt);
            const scaleAlpha = 1.0 - Math.exp(-8.0 * clampedDt);

            const out = this._targetOut;
            let totalSpeed = 0.0;

            const pax = this.pushAxis[0];
            const pay = this.pushAxis[1];
            const paz = this.pushAxis[2];

            for (let i = 0; i < N; i++) {
                const i3 = i * 3;
                let px = this.pos[i3];
                let py = this.pos[i3 + 1];
                let pz = this.pos[i3 + 2];

                let vx = this.vel[i3];
                let vy = this.vel[i3 + 1];
                let vz = this.vel[i3 + 2];

                // 1. Tính tọa độ mục tiêu T_i(t) & hướng chiến thuật F_formation_i
                computeSwordFormationTarget(mode, i, N, t, cx, cy, cz, this.basis1, this.splineBuffer, out);
                let tx = out[0], ty = out[1], tz = out[2];
                const fFormX = out[3], fFormY = out[4], fFormZ = out[5];
                const targetScale = out[6];

                // 2. Arrival Steering hoặc Phóng loạt theo pha
                let ax = 0.0, ay = 0.0, az = 0.0;
                let dist = 0.0;

                if (isLaunching) {
                    // Độ trễ pha từ vòng trong ra vòng ngoài: Delta t_i proportional to r_i
                    const radialNorm = Math.sqrt(i / Math.max(1, N - 1));
                    const phaseDelay = radialNorm * 0.35;

                    if (this.pushElapsed < phaseDelay) {
                        // Đang tích tụ ngay trước lúc phóng
                        const dx = tx - px, dy = ty - py, dz = tz - pz;
                        dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                        const invD = 1.0 / (dist + 1e-5);
                        const vDes = vMax * Math.min(1.0, dist / rSlow);
                        ax = (dx * invD * vDes - vx) * kSteer;
                        ay = (dy * invD * vDes - vy) * kSteer;
                        az = (dz * invD * vDes - vz) * kSteer;
                    } else {
                        // Phóng bứt phá dọc trục n_palm + bung nhẹ hình nón
                        const spreadX = (tx - this.pushOrigin[0]) * 0.65;
                        const spreadY = (ty - this.pushOrigin[1]) * 0.65;
                        const spreadZ = (tz - this.pushOrigin[2]) * 0.65;
                        const thrust = 155.0 + (i === 0 ? 30.0 : (i % 7) * 5.0);
                        const desVx = pax * thrust + spreadX;
                        const desVy = pay * thrust + spreadY;
                        const desVz = paz * thrust + spreadZ;
                        ax = (desVx - vx) * 14.0;
                        ay = (desVy - vy) * 14.0;
                        az = (desVz - vz) * 14.0;
                        dist = 25.0; // Ép lambda = 1 để hướng 100% theo hướng phóng
                    }
                } else {
                    // Arrival Steering chuẩn (Section 5.2.1)
                    let dx = tx - px;
                    let dy = ty - py;
                    let dz = tz - pz;

                    // Khi đang triệu hồi bay vòng cung quay lại trận pháp (Recall Arc)
                    if (isRecalling) {
                        const recallProgress = (this.pushElapsed - this.pushDuration) / this.recallDuration;
                        const arcStrength = Math.sin(recallProgress * Math.PI) * 18.0;
                        const sideAngle = i * 2.39996;
                        dx += Math.cos(sideAngle) * arcStrength;
                        dy += Math.sin(sideAngle) * arcStrength;
                    }

                    dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                    const invD = 1.0 / (dist + 1e-5);
                    const vDesired = vMax * Math.min(1.0, dist / rSlow);

                    ax = ((dx * invD) * vDesired - vx) * kSteer;
                    ay = ((dy * invD) * vDesired - vy) * kSteer;
                    az = ((dz * invD) * vDesired - vz) * kSteer;
                }

                // Giới hạn lực lái F_max
                const fMag = Math.sqrt(ax * ax + ay * ay + az * az);
                if (fMag > FMax) {
                    const invF = FMax / fMag;
                    ax *= invF;
                    ay *= invF;
                    az *= invF;
                }

                // Tích phân vận tốc & vị trí
                vx = (vx + ax * clampedDt) * dampFactor;
                vy = (vy + ay * clampedDt) * dampFactor;
                vz = (vz + az * clampedDt) * dampFactor;

                px += vx * clampedDt;
                py += vy * clampedDt;
                pz += vz * clampedDt;

                this.pos[i3]     = px;
                this.pos[i3 + 1] = py;
                this.pos[i3 + 2] = pz;

                this.vel[i3]     = vx;
                this.vel[i3 + 1] = vy;
                this.vel[i3 + 2] = vz;

                const curSpeed = Math.sqrt(vx * vx + vy * vy + vz * vz);
                this.speed[i] = curSpeed;
                totalSpeed += curSpeed;

                // 3. Định hướng Kép (Dual-State Orientation - Section 5.2.3)
                const lambda = (mode === "DU_LONG")
                    ? smoothstep(0.15, 2.5, curSpeed)
                    : smoothstep(0.5, 6.0, dist);

                let fVelX = fFormX, fVelY = fFormY, fVelZ = fFormZ;
                if (curSpeed > 0.15) {
                    const invS = 1.0 / curSpeed;
                    fVelX = vx * invS;
                    fVelY = vy * invS;
                    fVelZ = vz * invS;
                }

                // Pha trộn vector mục tiêu: lambda * F_vel + (1 - lambda) * F_formation
                let desFx = lambda * fVelX + (1.0 - lambda) * fFormX;
                let desFy = lambda * fVelY + (1.0 - lambda) * fFormY;
                let desFz = lambda * fVelZ + (1.0 - lambda) * fFormZ;
                const desFLen = Math.sqrt(desFx * desFx + desFy * desFy + desFz * desFz) || 1.0;
                desFx /= desFLen; desFy /= desFLen; desFz /= desFLen;

                // Nội suy mượt hướng mũi kiếm hiện tại
                let fx = this.fwd[i3]     + (desFx - this.fwd[i3])     * orientAlpha;
                let fy = this.fwd[i3 + 1] + (desFy - this.fwd[i3 + 1]) * orientAlpha;
                let fz = this.fwd[i3 + 2] + (desFz - this.fwd[i3 + 2]) * orientAlpha;
                const fLen = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1.0;
                fx /= fLen; fy /= fLen; fz /= fLen;

                this.fwd[i3]     = fx;
                this.fwd[i3 + 1] = fy;
                this.fwd[i3 + 2] = fz;

                // 4. Dựng hệ trục trực chuẩn + Roll Banking theo gia tốc ngang
                let upX = 0.0, upY = 1.0, upZ = 0.0;
                if (Math.abs(fy) > 0.94) {
                    upX = 1.0; upY = 0.0; upZ = 0.0;
                }

                // Right0 = normalize(worldUp x Forward)
                let rx0 = upY * fz - upZ * fy;
                let ry0 = upZ * fx - upX * fz;
                let rz0 = upX * fy - upY * fx;
                const r0Len = Math.sqrt(rx0 * rx0 + ry0 * ry0 + rz0 * rz0) || 1.0;
                rx0 /= r0Len; ry0 /= r0Len; rz0 /= r0Len;

                // Up0 = Forward x Right0
                const ux0 = fy * rz0 - fz * ry0;
                const uy0 = fz * rx0 - fx * rz0;
                const uz0 = fx * ry0 - fy * rx0;

                // Gia tốc ngang chiếu lên Right0 -> góc nghiêng cánh Roll Banking
                const aLat = ax * rx0 + ay * ry0 + az * rz0;
                const rawBank = Math.max(-0.85, Math.min(0.85, -aLat * 0.008)) * lambda;
                const curBank = this.bank[i] + (rawBank - this.bank[i]) * bankAlpha;
                this.bank[i] = curBank;

                const cosB = Math.cos(curBank);
                const sinB = Math.sin(curBank);
                const rx = rx0 * cosB + ux0 * sinB;
                const ry = ry0 * cosB + uy0 * sinB;
                const rz = rz0 * cosB + uz0 * sinB;

                const ux = -rx0 * sinB + ux0 * cosB;
                const uy = -ry0 * sinB + uy0 * cosB;
                const uz = -rz0 * sinB + uz0 * cosB;

                // 5. Tỷ lệ kích thước (Hero Sword 5x ở tâm, chiều sâu tự nhiên)
                const curScale = this.scale[i] + (targetScale - this.scale[i]) * scaleAlpha;
                this.scale[i] = curScale;

                if (matrixArray) {
                    const offset = i * 16;
                    const sXY = curScale;
                    const sZ = curScale;

                    matrixArray[offset]      = rx * sXY;
                    matrixArray[offset + 1]  = ry * sXY;
                    matrixArray[offset + 2]  = rz * sXY;
                    matrixArray[offset + 3]  = 0.0;

                    matrixArray[offset + 4]  = ux * sXY;
                    matrixArray[offset + 5]  = uy * sXY;
                    matrixArray[offset + 6]  = uz * sXY;
                    matrixArray[offset + 7]  = 0.0;

                    matrixArray[offset + 8]  = fx * sZ;
                    matrixArray[offset + 9]  = fy * sZ;
                    matrixArray[offset + 10] = fz * sZ;
                    matrixArray[offset + 11] = 0.0;

                    matrixArray[offset + 12] = px;
                    matrixArray[offset + 13] = py;
                    matrixArray[offset + 14] = pz;
                    matrixArray[offset + 15] = 1.0;
                }

                if (speedAttrArray) {
                    speedAttrArray[i] = curSpeed;
                }
            }

            this.meanVelocity = totalSpeed / Math.max(1, N);

            if (bladeMesh) {
                bladeMesh.instanceMatrix.needsUpdate = true;
            }
            if (hiltMesh && hiltMesh.instanceMatrix !== (bladeMesh ? bladeMesh.instanceMatrix : null)) {
                hiltMesh.instanceMatrix.array.set(bladeMesh.instanceMatrix.array.subarray(0, N * 16));
                hiltMesh.instanceMatrix.needsUpdate = true;
            }
            if (swordRendererOrMesh && swordRendererOrMesh.speedAttribute) {
                swordRendererOrMesh.speedAttribute.needsUpdate = true;
            }
        }

        /**
         * Helper viết ma trận 4x4 trực giao tại vị trí index (phục vụ kiểm thử đơn vị)
         */
        writeInstanceMatrix(array, index, px, py, pz, vx, vy, vz, speed, mode, nx, ny, nz) {
            const offset = index * 16;
            let fx = 0, fy = 0, fz = 1;
            if (mode === "VAN_KIEM_QUY_TONG") {
                const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
                fx = nx / nLen; fy = ny / nLen; fz = nz / nLen;
            } else if (speed > 0.05) {
                const invS = 1.0 / speed;
                fx = vx * invS; fy = vy * invS; fz = vz * invS;
            }

            let upX = 0, upY = 1, upZ = 0;
            if (Math.abs(fy) > 0.94) { upX = 1; upY = 0; upZ = 0; }

            let rx = upY * fz - upZ * fy;
            let ry = upZ * fx - upX * fz;
            let rz = upX * fy - upY * fx;
            const rLen = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1.0;
            rx /= rLen; ry /= rLen; rz /= rLen;

            const ux = fy * rz - fz * ry;
            const uy = fz * rx - fx * rz;
            const uz = fx * ry - fy * rx;

            array[offset]      = rx; array[offset + 1]  = ry; array[offset + 2]  = rz; array[offset + 3]  = 0.0;
            array[offset + 4]  = ux; array[offset + 5]  = uy; array[offset + 6]  = uz; array[offset + 7]  = 0.0;
            array[offset + 8]  = fx; array[offset + 9]  = fy; array[offset + 10] = fz; array[offset + 11] = 0.0;
            array[offset + 12] = px; array[offset + 13] = py; array[offset + 14] = pz; array[offset + 15] = 1.0;
        }
    }

    return {
        smoothstep,
        SwordSwarmEngine
    };
}));
