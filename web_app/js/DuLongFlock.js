/**
 * DuLongFlock.js
 * Kiến trúc Lai giữa Logic Chuyển động Bám Vị trí + Biên Đàn Hồi Mềm (Previous)
 * và Ngoại hình Dải Sóng Hẹp Tốc độ cao + Màu Tam Sắc (Hiện tại):
 *   1. Đầu rồng bám trực tiếp vị trí đầu ngón trỏ / con trỏ chuột (có biên đàn hồi mềm tanh 20%)
 *   2. Multi-Step Arc-Length Spine (M = 200, L_flock = 90) + Bishop Frame (Parallel Transport)
 *   3. Surging Wave Profile (N_cycles = 3.0, A_max = 3.6, omega_wave = 11.2) + Wave-Slope Tangent
 *   4. Slim Elliptical Ribbon (R_max = 1.4, dẹt 0.60:1.0) + Anisotropic Spatial Separation O(N)
 *   5. Dual-State Wave Orientation + Banking Roll + Quaternion SLERP
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof exports === 'object') {
        module.exports = factory();
    } else {
        root.DuLongFlockModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    const GOLDEN_ANGLE = 2.399963229728653;
    const HASH_SIZE = 16384;
    const HASH_MASK = HASH_SIZE - 1;

    const DU_LONG_PRESETS = {
        DU_LONG_PHA_LANG: {
            id: "DU_LONG_PHA_LANG",
            name: "Du Long Phá Lãng",
            count: 900,
            LFlock: 90.0,
            RMax: 1.4,
            vCruise: 65.0,
            AMax: 3.6,
            NCycles: 3.0,
            omegaWave: 11.2
        },
        KIEM_TIEN_XUYEN_VAN: {
            id: "KIEM_TIEN_XUYEN_VAN",
            name: "Kiếm Tiễn Xuyên Vân",
            count: 700,
            LFlock: 105.0,
            RMax: 0.95,
            vCruise: 80.0,
            AMax: 2.6,
            NCycles: 3.5,
            omegaWave: 12.6
        },
        HAI_TRIEU_KIEM_VU: {
            id: "HAI_TRIEU_KIEM_VU",
            name: "Hải Triều Kiếm Vũ",
            count: 1800,
            LFlock: 95.0,
            RMax: 1.9,
            vCruise: 56.0,
            AMax: 4.5,
            NCycles: 2.5,
            omegaWave: 10.0
        }
    };

    function clamp(x, lo, hi) {
        return x < lo ? lo : (x > hi ? hi : x);
    }

    function smoothstep(edge0, edge1, x) {
        const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
        return t * t * (3.0 - 2.0 * t);
    }

    function softBoundAxis(val, halfExtent, softRatio = 0.80) {
        const inner = halfExtent * softRatio;
        const margin = Math.max(1e-4, halfExtent - inner);
        if (Math.abs(val) <= inner) return val;
        const sign = val >= 0.0 ? 1.0 : -1.0;
        const excess = Math.abs(val) - inner;
        return sign * (inner + margin * Math.tanh(excess / margin));
    }

    function deterministicHash(i) {
        let x = ((i + 1) * 0x45d9f3b) >>> 0;
        x = ((x ^ (x >>> 16)) * 0x45d9f3b) >>> 0;
        x = (x ^ (x >>> 16)) >>> 0;
        return (x & 0x00ffffff) / 16777216.0;
    }

    function rotateAroundAxis(vx, vy, vz, ax, ay, az, theta, out, offset) {
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        const oneMinusC = 1.0 - c;
        const dot = ax * vx + ay * vy + az * vz;
        const cx = ay * vz - az * vy;
        const cy = az * vx - ax * vz;
        const cz = ax * vy - ay * vx;

        out[offset]     = vx * c + cx * s + ax * dot * oneMinusC;
        out[offset + 1] = vy * c + cy * s + ay * dot * oneMinusC;
        out[offset + 2] = vz * c + cz * s + az * dot * oneMinusC;
    }

    function parallelTransport(tpx, tpy, tpz, tcx, tcy, tcz, nx, ny, nz, out, offset) {
        let rx = tpy * tcz - tpz * tcy;
        let ry = tpz * tcx - tpx * tcz;
        let rz = tpx * tcy - tpy * tcx;
        const rLen = Math.sqrt(rx * rx + ry * ry + rz * rz);

        let tx = nx, ty = ny, tz = nz;
        if (rLen > 1e-5) {
            rx /= rLen; ry /= rLen; rz /= rLen;
            const dotT = clamp(tpx * tcx + tpy * tcy + tpz * tcz, -1.0, 1.0);
            const phi = Math.acos(dotT);
            rotateAroundAxis(nx, ny, nz, rx, ry, rz, phi, out, offset);
            tx = out[offset];
            ty = out[offset + 1];
            tz = out[offset + 2];
        }

        const d = tx * tcx + ty * tcy + tz * tcz;
        tx -= d * tcx;
        ty -= d * tcy;
        tz -= d * tcz;
        const nLen = Math.sqrt(tx * tx + ty * ty + tz * tz);
        if (nLen > 1e-6) {
            out[offset]     = tx / nLen;
            out[offset + 1] = ty / nLen;
            out[offset + 2] = tz / nLen;
        } else {
            let ux = 0.0, uy = 1.0, uz = 0.0;
            if (Math.abs(tcy) > 0.92) { ux = 1.0; uy = 0.0; uz = 0.0; }
            let fx = uy * tcz - uz * tcy;
            let fy = uz * tcx - ux * tcz;
            let fz = ux * tcy - uy * tcx;
            const fLen = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1.0;
            out[offset]     = fx / fLen;
            out[offset + 1] = fy / fLen;
            out[offset + 2] = fz / fLen;
        }
    }

    function quaternionFromForwardUp(fx, fy, fz, ux, uy, uz, out) {
        let rx = uy * fz - uz * fy;
        let ry = uz * fx - ux * fz;
        let rz = ux * fy - uy * fx;
        let rLen = Math.sqrt(rx * rx + ry * ry + rz * rz);
        if (rLen < 1e-5) {
            const ax = Math.abs(fy) > 0.92 ? 1.0 : 0.0;
            const ay = Math.abs(fy) > 0.92 ? 0.0 : 1.0;
            rx = ay * fz;
            ry = -ax * fz;
            rz = ax * fy - ay * fx;
            rLen = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1.0;
        }
        rx /= rLen; ry /= rLen; rz /= rLen;

        const m00 = rx, m10 = ry, m20 = rz;
        const m01 = fy * rz - fz * ry;
        const m11 = fz * rx - fx * rz;
        const m21 = fx * ry - fy * rx;
        const m02 = fx, m12 = fy, m22 = fz;

        const trace = m00 + m11 + m22;
        let qx, qy, qz, qw;
        if (trace > 0.0) {
            const s = Math.sqrt(trace + 1.0) * 2.0;
            qw = 0.25 * s;
            qx = (m21 - m12) / s;
            qy = (m02 - m20) / s;
            qz = (m10 - m01) / s;
        } else if (m00 > m11 && m00 > m22) {
            const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2.0;
            qw = (m21 - m12) / s;
            qx = 0.25 * s;
            qy = (m01 + m10) / s;
            qz = (m02 + m20) / s;
        } else if (m11 > m22) {
            const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2.0;
            qw = (m02 - m20) / s;
            qx = (m01 + m10) / s;
            qy = 0.25 * s;
            qz = (m12 + m21) / s;
        } else {
            const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2.0;
            qw = (m10 - m01) / s;
            qx = (m02 + m20) / s;
            qy = (m12 + m21) / s;
            qz = 0.25 * s;
        }

        const invLen = 1.0 / (Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1.0);
        out[0] = qx * invLen;
        out[1] = qy * invLen;
        out[2] = qz * invLen;
        out[3] = qw * invLen;
    }

    function slerpQuatInPlace(qArr, qOff, tx, ty, tz, tw, alpha) {
        let ax = qArr[qOff], ay = qArr[qOff + 1], az = qArr[qOff + 2], aw = qArr[qOff + 3];
        let dot = ax * tx + ay * ty + az * tz + aw * tw;
        if (dot < 0.0) {
            tx = -tx; ty = -ty; tz = -tz; tw = -tw;
            dot = -dot;
        }

        let rx, ry, rz, rw;
        if (dot > 0.9995) {
            rx = ax + (tx - ax) * alpha;
            ry = ay + (ty - ay) * alpha;
            rz = az + (tz - az) * alpha;
            rw = aw + (tw - aw) * alpha;
        } else {
            const theta0 = Math.acos(clamp(dot, -1.0, 1.0));
            const theta = theta0 * alpha;
            const sinTheta = Math.sin(theta);
            const sinTheta0 = Math.sin(theta0);
            const s0 = Math.cos(theta) - dot * sinTheta / sinTheta0;
            const s1 = sinTheta / sinTheta0;
            rx = s0 * ax + s1 * tx;
            ry = s0 * ay + s1 * ty;
            rz = s0 * az + s1 * tz;
            rw = s0 * aw + s1 * tw;
        }

        const invLen = 1.0 / (Math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw) || 1.0);
        qArr[qOff]     = rx * invLen;
        qArr[qOff + 1] = ry * invLen;
        qArr[qOff + 2] = rz * invLen;
        qArr[qOff + 3] = rw * invLen;
    }

    class DuLongFlock {
        constructor(maxSwords = 10000, initialCount = 900) {
            this.maxSwords = maxSwords;
            this.M = 200; // Spine Ring Buffer giữ nguyên dáng dài ~90 đơn vị

            this.params = {
                LFlock: 90.0,
                RMin: 0.25,
                RMax: 1.4,
                sigmaN: 0.60,
                sigmaB: 1.0,
                dMin: 0.78,
                kSep: 55.0,
                vCruise: 65.0,   // Tốc độ tối đa khi đầu rồng bám theo tay/chuột
                AMax: 3.6,
                NCycles: 3.0,
                omegaWave: 11.2,
                alphaSway: 0.30,
                phi0: 0.45,
                kp: 34.0,
                kv: 8.5,
                aMax: 340.0,
                kBank: 0.15,
                lambdaRot: 18.0,
                arenaX: 42.0,
                arenaY: 23.0,
                arenaZMin: -20.0,
                arenaZMax: 12.0
            };

            this.deltaS = this.params.LFlock / (this.M - 1);

            // 1. Spine Ring Buffer (M = 200)
            this.spinePos = new Float32Array(this.M * 3);
            this.spineT   = new Float32Array(this.M * 3);
            this.spineN   = new Float32Array(this.M * 3);
            this.spineB   = new Float32Array(this.M * 3);

            // 2. Static per-sword SoA
            this.slotU     = new Float32Array(maxSwords);
            this.slotAngle = new Float32Array(maxSwords);
            this.slotRad   = new Float32Array(maxSwords);
            this.slotRand  = new Float32Array(maxSwords);
            this.slotScale = new Float32Array(maxSwords);

            for (let i = 0; i < maxSwords; i++) {
                this.slotRand[i] = 0.25 + 0.75 * Math.sqrt(deterministicHash(i));
            }

            // 3. Quaternions
            this.swordQuat = new Float32Array(maxSwords * 4);
            for (let i = 0; i < maxSwords; i++) {
                this.swordQuat[i * 4 + 3] = 1.0;
            }

            // 4. Spatial Hash Grid
            this.cellHead  = new Int32Array(HASH_SIZE);
            this.nextSword = new Int32Array(maxSwords);

            // 5. Position-Tracking Leader + Soft Elastic Boundary
            this.leaderPos = new Float32Array([0.0, 0.0, -4.0]);
            this.leaderVel = new Float32Array([0.0, 0.0, 0.0]);
            this.leaderDir = new Float32Array([1.0, 0.0, 0.0]);
            this.leaderSpeed = 0.0;
            this.prevHeadT = new Float32Array([1.0, 0.0, 0.0]);
            this.headNormal = new Float32Array([0.0, 1.0, 0.0]);

            // Zero-GC scratch buffers
            this._tmpCenter = new Float32Array(3);
            this._tmpT = new Float32Array(3);
            this._tmpN = new Float32Array(3);
            this._tmpB = new Float32Array(3);
            this._tmpPPrev = new Float32Array(3);
            this._tmpPNext = new Float32Array(3);
            this._tmpT2 = new Float32Array(3);
            this._tmpN2 = new Float32Array(3);
            this._tmpB2 = new Float32Array(3);
            this._tmpQ = new Float32Array(4);
            this._tmpSep = new Float32Array(3);

            this.configuredN = -1;
            this.configuredRMax = -1;
            this.configureSlots(initialCount);
            this.resetSpine(0.0, 0.0, -4.0, 1.0, 0.0, 0.0);
        }

        configureSlots(N) {
            if (this.configuredN === N && this.configuredRMax === this.params.RMax) return;
            this.configuredN = N;
            this.configuredRMax = this.params.RMax;

            const RMin = this.params.RMin;
            const RMax = this.params.RMax;
            const BINS = 256;
            if (!this._cdf) this._cdf = new Float32Array(BINS + 1);
            const cdf = this._cdf;
            cdf[0] = 0.0;
            for (let b = 1; b <= BINS; b++) {
                const ub = (b - 0.5) / BINS;
                const rb = RMin + (RMax - RMin) * Math.sin(Math.PI * Math.pow(ub, 0.65));
                cdf[b] = cdf[b - 1] + rb * rb;
            }
            const totalW = cdf[BINS] || 1.0;
            for (let b = 1; b <= BINS; b++) cdf[b] /= totalW;

            let binPtr = 0;
            for (let i = 0; i < N; i++) {
                const targetF = (i + 0.5) / N;
                while (binPtr < BINS - 1 && cdf[binPtr + 1] < targetF) {
                    binPtr++;
                }
                const c0 = cdf[binPtr];
                const c1 = cdf[binPtr + 1];
                const frac = (c1 > c0) ? (targetF - c0) / (c1 - c0) : 0.0;
                const u = (binPtr + frac) / BINS;

                this.slotU[i] = u;
                this.slotAngle[i] = i * GOLDEN_ANGLE;
                const rEnv = RMin + (RMax - RMin) * Math.sin(Math.PI * Math.pow(u, 0.65));
                this.slotRad[i] = (i === 0) ? 0.0 : (rEnv * this.slotRand[i]);
                this.slotScale[i] = (i === 0) ? 2.1 : 1.0;
            }
        }

        setParams(partial) {
            if (!partial) return;
            for (const key in partial) {
                if (Object.prototype.hasOwnProperty.call(this.params, key) && Number.isFinite(partial[key])) {
                    this.params[key] = partial[key];
                }
            }
            this.deltaS = this.params.LFlock / (this.M - 1);
            if (this.configuredN > 0) {
                this.configuredRMax = -1;
                this.configureSlots(this.configuredN);
            }
        }

        applyPreset(presetId) {
            const p = DU_LONG_PRESETS[presetId];
            if (!p) return null;
            this.setParams({
                LFlock: p.LFlock,
                RMax: p.RMax,
                vCruise: p.vCruise,
                AMax: p.AMax,
                NCycles: p.NCycles,
                omegaWave: p.omegaWave
            });
            return p;
        }

        setTargetDirection(dx, dy, dz) {
            if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) return;
            const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (len < 1e-5) return;
            const nx = dx / len, ny = dy / len, nz = dz / len;
            // Khi đầu rồng đang lượn tại chỗ, xoay nhẹ hướng đầu tham chiếu theo hướng ngón trỏ
            if (this.leaderSpeed < 2.5) {
                this.leaderDir[0] = nx;
                this.leaderDir[1] = ny;
                this.leaderDir[2] = nz;
            }
        }

        _softClampPoint(x, y, z) {
            const p = this.params;
            const zMid = 0.5 * (p.arenaZMin + p.arenaZMax);
            const zHalf = 0.5 * (p.arenaZMax - p.arenaZMin);
            return [
                softBoundAxis(x, p.arenaX, 0.80),
                softBoundAxis(y, p.arenaY, 0.80),
                zMid + softBoundAxis(z - zMid, zHalf, 0.80)
            ];
        }

        resetSpine(hx = 0.0, hy = 0.0, hz = -4.0, dx = 1.0, dy = 0.0, dz = 0.0) {
            const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1.0;
            dx /= len; dy /= len; dz /= len;

            const bounded = this._softClampPoint(hx, hy, hz);
            this.leaderPos[0] = bounded[0];
            this.leaderPos[1] = bounded[1];
            this.leaderPos[2] = bounded[2];
            this.leaderVel[0] = 0.0; this.leaderVel[1] = 0.0; this.leaderVel[2] = 0.0;
            this.leaderSpeed = 0.0;
            this.leaderDir[0] = dx; this.leaderDir[1] = dy; this.leaderDir[2] = dz;
            this.prevHeadT[0] = dx; this.prevHeadT[1] = dy; this.prevHeadT[2] = dz;

            let ux = 0.0, uy = 1.0, uz = 0.0;
            if (Math.abs(dy) > 0.9) { ux = 1.0; uy = 0.0; uz = 0.0; }
            let nx = ux - (ux * dx + uy * dy + uz * dz) * dx;
            let ny = uy - (ux * dx + uy * dy + uz * dz) * dy;
            let nz = uz - (ux * dx + uy * dy + uz * dz) * dz;
            const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
            this.headNormal[0] = nx / nLen;
            this.headNormal[1] = ny / nLen;
            this.headNormal[2] = nz / nLen;

            const ds = this.deltaS;
            for (let k = 0; k < this.M; k++) {
                const k3 = k * 3;
                this.spinePos[k3]     = this.leaderPos[0] - dx * k * ds;
                this.spinePos[k3 + 1] = this.leaderPos[1] - dy * k * ds;
                this.spinePos[k3 + 2] = this.leaderPos[2] - dz * k * ds;
            }
            this.recomputeBishopFrames();
        }

        seedFromExistingState(posArr, velArr, fwdArr, N) {
            for (let i = 0; i < N; i++) {
                const i3 = i * 3;
                let fx = fwdArr[i3], fy = fwdArr[i3 + 1], fz = fwdArr[i3 + 2];
                const fLen = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1.0;
                fx /= fLen; fy /= fLen; fz /= fLen;

                quaternionFromForwardUp(fx, fy, fz, 0.0, 1.0, 0.0, this._tmpQ);
                const qOff = i * 4;
                this.swordQuat[qOff]     = this._tmpQ[0];
                this.swordQuat[qOff + 1] = this._tmpQ[1];
                this.swordQuat[qOff + 2] = this._tmpQ[2];
                this.swordQuat[qOff + 3] = this._tmpQ[3];
            }
        }

        /**
         * Đầu rồng bám trực tiếp vị trí tay/chuột (tx, ty, tz) với biên đàn hồi mềm (Soft Elastic Boundary)
         * và lượn nhẹ tại chỗ khi tay giữ yên.
         */
        _followTargetWithSoftBoundary(dt, timeNow, tx, ty, tz) {
            const p = this.params;
            const zMid = 0.5 * (p.arenaZMin + p.arenaZMax);
            const zHalf = 0.5 * (p.arenaZMax - p.arenaZMin);

            // 1. Nén mềm tọa độ mục tiêu vào vùng biên đàn hồi 20% (C-infinity tanh)
            const bx = softBoundAxis(tx, p.arenaX, 0.80);
            const by = softBoundAxis(ty, p.arenaY, 0.80);
            const bz = zMid + softBoundAxis(tz - zMid, zHalf, 0.80);

            // Lượn nhẹ tại chỗ khi tay đứng yên gần mục tiêu (chỉ kích hoạt mượt khi tốc độ & khoảng cách nhỏ)
            const dxRaw = bx - this.leaderPos[0];
            const dyRaw = by - this.leaderPos[1];
            const dzRaw = bz - this.leaderPos[2];
            const distToTarget = Math.sqrt(dxRaw * dxRaw + dyRaw * dyRaw + dzRaw * dzRaw);

            let goalX = bx;
            let goalY = by;
            let goalZ = bz;
            const hoverW = Math.max(0.0, 1.0 - distToTarget / 0.9) * Math.max(0.0, 1.0 - this.leaderSpeed / 5.0);
            if (hoverW > 0.001) {
                goalX += Math.cos(timeNow * 1.8) * 0.26 * hoverW;
                goalY += Math.sin(timeNow * 2.3) * 0.26 * hoverW;
                goalZ += Math.sin(timeNow * 1.5) * 0.16 * hoverW;
            }

            const gx = goalX - this.leaderPos[0];
            const gy = goalY - this.leaderPos[1];
            const gz = goalZ - this.leaderPos[2];
            const gDist = Math.sqrt(gx * gx + gy * gy + gz * gz);

            const vMax = p.vCruise;
            let desVx = 0.0, desVy = 0.0, desVz = 0.0;
            if (gDist > 1e-4) {
                const desiredSpeed = Math.min(vMax, gDist * 9.5);
                const invG = desiredSpeed / gDist;
                desVx = gx * invG;
                desVy = gy * invG;
                desVz = gz * invG;
            }

            const velAlpha = 1.0 - Math.exp(-15.0 * dt);
            this.leaderVel[0] += (desVx - this.leaderVel[0]) * velAlpha;
            this.leaderVel[1] += (desVy - this.leaderVel[1]) * velAlpha;
            this.leaderVel[2] += (desVz - this.leaderVel[2]) * velAlpha;

            const lSpd = Math.sqrt(
                this.leaderVel[0] * this.leaderVel[0] +
                this.leaderVel[1] * this.leaderVel[1] +
                this.leaderVel[2] * this.leaderVel[2]
            );
            this.leaderSpeed = lSpd;

            this.leaderPos[0] += this.leaderVel[0] * dt;
            this.leaderPos[1] += this.leaderVel[1] * dt;
            this.leaderPos[2] += this.leaderVel[2] * dt;

            // Giữ đầu rồng luôn nằm êm trong biên đàn hồi
            this.leaderPos[0] = softBoundAxis(this.leaderPos[0], p.arenaX, 0.80);
            this.leaderPos[1] = softBoundAxis(this.leaderPos[1], p.arenaY, 0.80);
            this.leaderPos[2] = zMid + softBoundAxis(this.leaderPos[2] - zMid, zHalf, 0.80);

            if (lSpd > 1.2) {
                const invS = 1.0 / lSpd;
                const nx = this.leaderVel[0] * invS;
                const ny = this.leaderVel[1] * invS;
                const nz = this.leaderVel[2] * invS;
                const dirAlpha = 1.0 - Math.exp(-16.0 * dt);
                let fx = this.leaderDir[0] + (nx - this.leaderDir[0]) * dirAlpha;
                let fy = this.leaderDir[1] + (ny - this.leaderDir[1]) * dirAlpha;
                let fz = this.leaderDir[2] + (nz - this.leaderDir[2]) * dirAlpha;
                const fLen = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1.0;
                this.leaderDir[0] = fx / fLen;
                this.leaderDir[1] = fy / fLen;
                this.leaderDir[2] = fz / fLen;
            }
        }

        _updateSpineArcLength() {
            const ds = this.deltaS;
            const M = this.M;

            this.spinePos[0] = this.leaderPos[0];
            this.spinePos[1] = this.leaderPos[1];
            this.spinePos[2] = this.leaderPos[2];

            let stepCount = 0;
            while (stepCount < 8) {
                const dx = this.leaderPos[0] - this.spinePos[3];
                const dy = this.leaderPos[1] - this.spinePos[4];
                const dz = this.leaderPos[2] - this.spinePos[5];
                const dStep = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (dStep < ds) break;

                const invD = 1.0 / dStep;
                const nx = this.spinePos[3] + dx * invD * ds;
                const ny = this.spinePos[4] + dy * invD * ds;
                const nz = this.spinePos[5] + dz * invD * ds;

                for (let k = M - 1; k >= 2; k--) {
                    const dst = k * 3;
                    const src = (k - 1) * 3;
                    this.spinePos[dst]     = this.spinePos[src];
                    this.spinePos[dst + 1] = this.spinePos[src + 1];
                    this.spinePos[dst + 2] = this.spinePos[src + 2];
                }
                this.spinePos[3] = nx;
                this.spinePos[4] = ny;
                this.spinePos[5] = nz;
                stepCount++;
            }

            this.recomputeBishopFrames();
        }

        recomputeBishopFrames() {
            const M = this.M;
            let t0x = this.leaderDir[0];
            let t0y = this.leaderDir[1];
            let t0z = this.leaderDir[2];
            const d01x = this.spinePos[0] - this.spinePos[3];
            const d01y = this.spinePos[1] - this.spinePos[4];
            const d01z = this.spinePos[2] - this.spinePos[5];
            const d01Len = Math.sqrt(d01x * d01x + d01y * d01y + d01z * d01z);
            if (d01Len > 0.25) {
                t0x = d01x / d01Len;
                t0y = d01y / d01Len;
                t0z = d01z / d01Len;
            }
            this.spineT[0] = t0x;
            this.spineT[1] = t0y;
            this.spineT[2] = t0z;

            parallelTransport(
                this.prevHeadT[0], this.prevHeadT[1], this.prevHeadT[2],
                t0x, t0y, t0z,
                this.headNormal[0], this.headNormal[1], this.headNormal[2],
                this.spineN, 0
            );
            this.headNormal[0] = this.spineN[0];
            this.headNormal[1] = this.spineN[1];
            this.headNormal[2] = this.spineN[2];
            this.prevHeadT[0] = t0x;
            this.prevHeadT[1] = t0y;
            this.prevHeadT[2] = t0z;

            this.spineB[0] = t0y * this.spineN[2] - t0z * this.spineN[1];
            this.spineB[1] = t0z * this.spineN[0] - t0x * this.spineN[2];
            this.spineB[2] = t0x * this.spineN[1] - t0y * this.spineN[0];

            for (let k = 1; k < M; k++) {
                const k3 = k * 3;
                const p3 = (k - 1) * 3;

                let tx = this.spinePos[p3]     - this.spinePos[k3];
                let ty = this.spinePos[p3 + 1] - this.spinePos[k3 + 1];
                let tz = this.spinePos[p3 + 2] - this.spinePos[k3 + 2];
                const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz);
                if (tLen > 1e-6) {
                    tx /= tLen; ty /= tLen; tz /= tLen;
                } else {
                    tx = this.spineT[p3]; ty = this.spineT[p3 + 1]; tz = this.spineT[p3 + 2];
                }
                this.spineT[k3] = tx; this.spineT[k3 + 1] = ty; this.spineT[k3 + 2] = tz;

                parallelTransport(
                    this.spineT[p3], this.spineT[p3 + 1], this.spineT[p3 + 2],
                    tx, ty, tz,
                    this.spineN[p3], this.spineN[p3 + 1], this.spineN[p3 + 2],
                    this.spineN, k3
                );

                const nx = this.spineN[k3], ny = this.spineN[k3 + 1], nz = this.spineN[k3 + 2];
                this.spineB[k3]     = ty * nz - tz * ny;
                this.spineB[k3 + 1] = tz * nx - tx * nz;
                this.spineB[k3 + 2] = tx * ny - ty * nx;
            }
        }

        sampleSpineAt(u, outCenter, outT, outN, outB) {
            const M = this.M;
            const f = clamp(u, 0.0, 1.0) * (M - 1);
            const k1 = Math.min(M - 2, Math.floor(f));
            const s = f - k1;
            const s2 = s * s;
            const s3 = s2 * s;

            const k0 = Math.max(0, k1 - 1) * 3;
            const i1 = k1 * 3;
            const i2 = (k1 + 1) * 3;
            const k3 = Math.min(M - 1, k1 + 2) * 3;

            const sp = this.spinePos;
            for (let c = 0; c < 3; c++) {
                const p0 = sp[k0 + c];
                const p1 = sp[i1 + c];
                const p2 = sp[i2 + c];
                const p3 = sp[k3 + c];
                outCenter[c] = 0.5 * (
                    (2.0 * p1) +
                    (-p0 + p2) * s +
                    (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * s2 +
                    (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * s3
                );
            }

            let tx = this.spineT[i1]     + (this.spineT[i2]     - this.spineT[i1])     * s;
            let ty = this.spineT[i1 + 1] + (this.spineT[i2 + 1] - this.spineT[i1 + 1]) * s;
            let tz = this.spineT[i1 + 2] + (this.spineT[i2 + 2] - this.spineT[i1 + 2]) * s;
            const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1.0;
            tx /= tLen; ty /= tLen; tz /= tLen;

            let nx = this.spineN[i1]     + (this.spineN[i2]     - this.spineN[i1])     * s;
            let ny = this.spineN[i1 + 1] + (this.spineN[i2 + 1] - this.spineN[i1 + 1]) * s;
            let nz = this.spineN[i1 + 2] + (this.spineN[i2 + 2] - this.spineN[i1 + 2]) * s;
            const dotTN = nx * tx + ny * ty + nz * tz;
            nx -= dotTN * tx; ny -= dotTN * ty; nz -= dotTN * tz;
            const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
            nx /= nLen; ny /= nLen; nz /= nLen;

            outT[0] = tx; outT[1] = ty; outT[2] = tz;
            outN[0] = nx; outN[1] = ny; outN[2] = nz;
            outB[0] = ty * nz - tz * ny;
            outB[1] = tz * nx - tx * nz;
            outB[2] = tx * ny - ty * nx;
        }

        _sampleWavePoint(u, timeNow, outPos, outT, outN, outB) {
            this.sampleSpineAt(u, outPos, outT, outN, outB);
            const p = this.params;
            const env = p.AMax * smoothstep(0.0, 0.14, u) * (1.0 - 0.25 * u * u);
            const phase = 2.0 * Math.PI * p.NCycles * u - p.omegaWave * timeNow;
            const wN = env * Math.sin(phase);
            const wB = env * p.alphaSway * Math.cos(phase + p.phi0);
            outPos[0] += wN * outN[0] + wB * outB[0];
            outPos[1] += wN * outN[1] + wB * outB[1];
            outPos[2] += wN * outN[2] + wB * outB[2];
        }

        _buildSpatialHash(posArr, N, invCellSize) {
            this.cellHead.fill(-1);
            for (let i = 0; i < N; i++) {
                const i3 = i * 3;
                const cx = Math.floor(posArr[i3]     * invCellSize);
                const cy = Math.floor(posArr[i3 + 1] * invCellSize);
                const cz = Math.floor(posArr[i3 + 2] * invCellSize);
                const h = ((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791)) & HASH_MASK;
                this.nextSword[i] = this.cellHead[h];
                this.cellHead[h] = i;
            }
        }

        _computeAnisotropicSeparation(i, tx, ty, tz, posArr, dMin, dMinSq, invCellSize, kSep, outSep) {
            const i3 = i * 3;
            const px = posArr[i3];
            const py = posArr[i3 + 1];
            const pz = posArr[i3 + 2];

            const cx0 = Math.floor(px * invCellSize);
            const cy0 = Math.floor(py * invCellSize);
            const cz0 = Math.floor(pz * invCellSize);

            let sx = 0.0, sy = 0.0, sz = 0.0;
            let neighborHits = 0;

            for (let ox = -1; ox <= 1; ox++) {
                const cx = (cx0 + ox) * 73856093;
                for (let oy = -1; oy <= 1; oy++) {
                    const cxy = cx ^ ((cy0 + oy) * 19349663);
                    for (let oz = -1; oz <= 1; oz++) {
                        const h = (cxy ^ ((cz0 + oz) * 83492791)) & HASH_MASK;
                        let j = this.cellHead[h];
                        let cellVisited = 0;
                        while (j !== -1 && cellVisited < 16) {
                            cellVisited++;
                            if (j !== i) {
                                const j3 = j * 3;
                                const dx = px - posArr[j3];
                                const dy = py - posArr[j3 + 1];
                                const dz = pz - posArr[j3 + 2];
                                const dSq = dx * dx + dy * dy + dz * dz;
                                if (dSq < dMinSq) {
                                    if (dSq > 1e-8) {
                                        const d = Math.sqrt(dSq);
                                        const w = 1.0 - d / dMin;
                                        const mag = kSep * w * w / d;
                                        const dPar = dx * tx + dy * ty + dz * tz;
                                        const parX = dPar * tx, parY = dPar * ty, parZ = dPar * tz;
                                        const perpX = dx - parX, perpY = dy - parY, perpZ = dz - parZ;
                                        sx += (1.35 * parX + 0.65 * perpX) * mag;
                                        sy += (1.35 * parY + 0.65 * perpY) * mag;
                                        sz += (1.35 * parZ + 0.65 * perpZ) * mag;
                                    } else {
                                        const sgn = (i & 1) ? 1.0 : -1.0;
                                        sx += tx * sgn * kSep * 0.5;
                                        sy += ty * sgn * kSep * 0.5;
                                        sz += tz * sgn * kSep * 0.5;
                                    }
                                    neighborHits++;
                                    if (neighborHits >= 12) {
                                        outSep[0] = sx; outSep[1] = sy; outSep[2] = sz;
                                        return;
                                    }
                                }
                            }
                            j = this.nextSword[j];
                        }
                    }
                }
            }

            outSep[0] = sx; outSep[1] = sy; outSep[2] = sz;
        }

        update(dt, timeNow, N, posArr, velArr, fwdArr, scaleArr, speedArr, matrixArray, targetX = 0.0, targetY = 0.0, targetZ = -4.0) {
            const clampedDt = Math.min(Math.max(dt, 0.001), 0.033);
            this.configureSlots(N);

            // 1. Đầu rồng bám trực tiếp vị trí tay/chuột trong biên đàn hồi mềm
            this._followTargetWithSoftBoundary(clampedDt, timeNow, targetX, targetY, targetZ);
            this._updateSpineArcLength();

            const p = this.params;
            const dMin = p.dMin;
            const dMinSq = dMin * dMin;
            const invCellSize = 1.0 / dMin;
            const vFlow = this.leaderSpeed;
            const vMaxCap = p.vCruise * 1.65;
            const kp = p.kp;
            const kv = p.kv;
            const aMax = p.aMax;
            const kSep = p.kSep;
            const kBank = p.kBank;
            const rotAlpha = 1.0 - Math.exp(-p.lambdaRot * clampedDt);
            const scaleAlpha = 1.0 - Math.exp(-10.0 * clampedDt);
            const sigmaN = p.sigmaN;
            const sigmaB = p.sigmaB;

            this._buildSpatialHash(posArr, N, invCellSize);

            const center = this._tmpCenter;
            const T = this._tmpT;
            const Nvec = this._tmpN;
            const Bvec = this._tmpB;
            const pPrev = this._tmpPPrev;
            const pNext = this._tmpPNext;
            const T2 = this._tmpT2;
            const N2 = this._tmpN2;
            const B2 = this._tmpB2;
            const qTmp = this._tmpQ;
            const sep = this._tmpSep;

            let totalSpeed = 0.0;
            const epsU = 0.008;

            for (let i = 0; i < N; i++) {
                const i3 = i * 3;
                const u = this.slotU[i];

                // Dáng sóng hẹp + Wave-Slope Tangent T_wave(u)
                this._sampleWavePoint(u, timeNow, center, T, Nvec, Bvec);
                const uPrev = u > epsU ? u - epsU : 0.0;
                const uNext = u + epsU < 1.0 ? u + epsU : 1.0;
                this._sampleWavePoint(uPrev, timeNow, pPrev, T2, N2, B2);
                this._sampleWavePoint(uNext, timeNow, pNext, T2, N2, B2);

                let twx = pPrev[0] - pNext[0];
                let twy = pPrev[1] - pNext[1];
                let twz = pPrev[2] - pNext[2];
                const twLen = Math.sqrt(twx * twx + twy * twy + twz * twz);
                if (twLen > 1e-5) {
                    twx /= twLen; twy /= twLen; twz /= twLen;
                } else {
                    twx = T[0]; twy = T[1]; twz = T[2];
                }

                // Mặt cắt Elip hẹp (0.60 : 1.0)
                const ang = this.slotAngle[i];
                const r = this.slotRad[i];
                const offN = r * sigmaN * Math.cos(ang);
                const offB = r * sigmaB * Math.sin(ang);

                const slotX = center[0] + offN * Nvec[0] + offB * Bvec[0];
                const slotY = center[1] + offN * Nvec[1] + offB * Bvec[1];
                const slotZ = center[2] + offN * Nvec[2] + offB * Bvec[2];

                const px = posArr[i3];
                const py = posArr[i3 + 1];
                const pz = posArr[i3 + 2];
                const vx = velArr[i3];
                const vy = velArr[i3 + 1];
                const vz = velArr[i3 + 2];

                this._computeAnisotropicSeparation(i, T[0], T[1], T[2], posArr, dMin, dMinSq, invCellSize, kSep, sep);

                // Vận tốc dòng chảy tỷ lệ theo tốc độ thực tế của đầu rồng + thành phần dao động sóng
                const vDesX = twx * vFlow;
                const vDesY = twy * vFlow;
                const vDesZ = twz * vFlow;

                let ax = kp * (slotX - px) + kv * (vDesX - vx) + sep[0];
                let ay = kp * (slotY - py) + kv * (vDesY - vy) + sep[1];
                let az = kp * (slotZ - pz) + kv * (vDesZ - vz) + sep[2];

                const aMag = Math.sqrt(ax * ax + ay * ay + az * az);
                if (aMag > aMax) {
                    const invA = aMax / aMag;
                    ax *= invA; ay *= invA; az *= invA;
                }

                let nvx = vx + ax * clampedDt;
                let nvy = vy + ay * clampedDt;
                let nvz = vz + az * clampedDt;
                let spd = Math.sqrt(nvx * nvx + nvy * nvy + nvz * nvz);
                if (spd > vMaxCap) {
                    const sr = vMaxCap / spd;
                    nvx *= sr; nvy *= sr; nvz *= sr;
                    spd = vMaxCap;
                }

                posArr[i3]     = px + nvx * clampedDt;
                posArr[i3 + 1] = py + nvy * clampedDt;
                posArr[i3 + 2] = pz + nvz * clampedDt;

                velArr[i3]     = nvx;
                velArr[i3 + 1] = nvy;
                velArr[i3 + 2] = nvz;

                speedArr[i] = spd;
                totalSpeed += spd;

                // Dual-State Wave Orientation: khi bay nhanh hướng theo vận tốc; khi lượn nhẹ tại chỗ hướng theo T_wave
                const velBlend = smoothstep(3.0, 14.0, spd);
                let vDirX = twx, vDirY = twy, vDirZ = twz;
                if (spd > 0.5) {
                    const invS = 1.0 / spd;
                    vDirX = nvx * invS;
                    vDirY = nvy * invS;
                    vDirZ = nvz * invS;
                }
                let fx = velBlend * vDirX + (1.0 - velBlend) * twx;
                let fy = velBlend * vDirY + (1.0 - velBlend) * twy;
                let fz = velBlend * vDirZ + (1.0 - velBlend) * twz;
                const fLen = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1.0;
                fx /= fLen; fy /= fLen; fz /= fLen;

                fwdArr[i3]     = fx;
                fwdArr[i3 + 1] = fy;
                fwdArr[i3 + 2] = fz;

                const aDotF = ax * fx + ay * fy + az * fz;
                const aNormX = ax - aDotF * fx;
                const aNormY = ay - aDotF * fy;
                const aNormZ = az - aDotF * fz;

                let upTx = Nvec[0] + kBank * aNormX * velBlend;
                let upTy = Nvec[1] + kBank * aNormY * velBlend;
                let upTz = Nvec[2] + kBank * aNormZ * velBlend;
                const upLen = Math.sqrt(upTx * upTx + upTy * upTy + upTz * upTz) || 1.0;
                upTx /= upLen; upTy /= upLen; upTz /= upLen;

                quaternionFromForwardUp(fx, fy, fz, upTx, upTy, upTz, qTmp);
                const qOff = i * 4;
                slerpQuatInPlace(this.swordQuat, qOff, qTmp[0], qTmp[1], qTmp[2], qTmp[3], rotAlpha);

                scaleArr[i] = scaleArr[i] + (this.slotScale[i] - scaleArr[i]) * scaleAlpha;
            }

            // Khóa khoảng cách bất đẳng hướng mềm (3 lần lặp trên đủ 27 ô lân cận, d_ij >= 0.96 * d_min)
            const lockDist = dMin * 0.96;
            const lockDistSq = lockDist * lockDist;
            for (let pass = 0; pass < 3; pass++) {
                this._buildSpatialHash(posArr, N, invCellSize);
                for (let i = 0; i < N; i++) {
                    const i3 = i * 3;
                    const px = posArr[i3];
                    const py = posArr[i3 + 1];
                    const pz = posArr[i3 + 2];
                    const tx = fwdArr[i3], ty = fwdArr[i3 + 1], tz = fwdArr[i3 + 2];
                    const cx0 = Math.floor(px * invCellSize);
                    const cy0 = Math.floor(py * invCellSize);
                    const cz0 = Math.floor(pz * invCellSize);
                    let dxAcc = 0.0, dyAcc = 0.0, dzAcc = 0.0;
                    let hits = 0;

                    for (let ox = -1; ox <= 1; ox++) {
                        const cx = (cx0 + ox) * 73856093;
                        for (let oy = -1; oy <= 1; oy++) {
                            const cxy = cx ^ ((cy0 + oy) * 19349663);
                            for (let oz = -1; oz <= 1; oz++) {
                                const h = (cxy ^ ((cz0 + oz) * 83492791)) & HASH_MASK;
                                let j = this.cellHead[h];
                                let visited = 0;
                                while (j !== -1 && visited < 16) {
                                    visited++;
                                    if (j !== i) {
                                        const j3 = j * 3;
                                        const dx = px - posArr[j3];
                                        const dy = py - posArr[j3 + 1];
                                        const dz = pz - posArr[j3 + 2];
                                        const dSq = dx * dx + dy * dy + dz * dz;
                                        if (dSq < lockDistSq) {
                                            if (dSq > 1e-8) {
                                                const d = Math.sqrt(dSq);
                                                const push = 0.85 * (lockDist - d) / d;
                                                const dPar = dx * tx + dy * ty + dz * tz;
                                                const parX = dPar * tx, parY = dPar * ty, parZ = dPar * tz;
                                                const perpX = dx - parX, perpY = dy - parY, perpZ = dz - parZ;
                                                dxAcc += (1.20 * parX + 0.85 * perpX) * push;
                                                dyAcc += (1.20 * parY + 0.85 * perpY) * push;
                                                dzAcc += (1.20 * parZ + 0.85 * perpZ) * push;
                                            } else {
                                                const sgn = (i & 1) ? 0.35 : -0.35;
                                                dxAcc += tx * sgn * lockDist;
                                                dyAcc += ty * sgn * lockDist;
                                                dzAcc += tz * sgn * lockDist;
                                            }
                                            hits++;
                                        }
                                    }
                                    j = this.nextSword[j];
                                }
                            }
                        }
                    }
                    if (hits > 0) {
                        const maxPush = lockDist * 1.25;
                        const pMag = Math.sqrt(dxAcc * dxAcc + dyAcc * dyAcc + dzAcc * dzAcc);
                        if (pMag > maxPush) {
                            const scP = maxPush / pMag;
                            dxAcc *= scP; dyAcc *= scP; dzAcc *= scP;
                        }
                        posArr[i3]     = px + dxAcc;
                        posArr[i3 + 1] = py + dyAcc;
                        posArr[i3 + 2] = pz + dzAcc;
                    }
                }
            }

            if (matrixArray) {
                for (let i = 0; i < N; i++) {
                    const i3 = i * 3;
                    const qOff = i * 4;
                    const qx = this.swordQuat[qOff];
                    const qy = this.swordQuat[qOff + 1];
                    const qz = this.swordQuat[qOff + 2];
                    const qw = this.swordQuat[qOff + 3];

                    const xx = qx * qx, yy = qy * qy, zz = qz * qz;
                    const xy = qx * qy, xz = qx * qz, yz = qy * qz;
                    const wx = qw * qx, wy = qw * qy, wz = qw * qz;

                    const curScale = scaleArr[i];
                    const mOff = i * 16;
                    matrixArray[mOff]      = (1.0 - 2.0 * (yy + zz)) * curScale;
                    matrixArray[mOff + 1]  = (2.0 * (xy + wz)) * curScale;
                    matrixArray[mOff + 2]  = (2.0 * (xz - wy)) * curScale;
                    matrixArray[mOff + 3]  = 0.0;

                    matrixArray[mOff + 4]  = (2.0 * (xy - wz)) * curScale;
                    matrixArray[mOff + 5]  = (1.0 - 2.0 * (xx + zz)) * curScale;
                    matrixArray[mOff + 6]  = (2.0 * (yz + wx)) * curScale;
                    matrixArray[mOff + 7]  = 0.0;

                    matrixArray[mOff + 8]  = (2.0 * (xz + wy)) * curScale;
                    matrixArray[mOff + 9]  = (2.0 * (yz - wx)) * curScale;
                    matrixArray[mOff + 10] = (1.0 - 2.0 * (xx + yy)) * curScale;
                    matrixArray[mOff + 11] = 0.0;

                    matrixArray[mOff + 12] = posArr[i3];
                    matrixArray[mOff + 13] = posArr[i3 + 1];
                    matrixArray[mOff + 14] = posArr[i3 + 2];
                    matrixArray[mOff + 15] = 1.0;
                }
            }

            return totalSpeed / Math.max(1, N);
        }

        measureSpacingViolationRatio(posArr, N, ratio = 0.70) {
            const dMin = this.params.dMin;
            const threshSq = (ratio * dMin) * (ratio * dMin);
            const invCellSize = 1.0 / dMin;
            this._buildSpatialHash(posArr, N, invCellSize);

            let violatingSwords = 0;
            for (let i = 0; i < N; i++) {
                const i3 = i * 3;
                const px = posArr[i3], py = posArr[i3 + 1], pz = posArr[i3 + 2];
                const cx0 = Math.floor(px * invCellSize);
                const cy0 = Math.floor(py * invCellSize);
                const cz0 = Math.floor(pz * invCellSize);
                let hit = false;
                for (let ox = -1; ox <= 1 && !hit; ox++) {
                    for (let oy = -1; oy <= 1 && !hit; oy++) {
                        for (let oz = -1; oz <= 1 && !hit; oz++) {
                            const h = (((cx0 + ox) * 73856093) ^ ((cy0 + oy) * 19349663) ^ ((cz0 + oz) * 83492791)) & HASH_MASK;
                            let j = this.cellHead[h];
                            while (j !== -1) {
                                if (j !== i) {
                                    const j3 = j * 3;
                                    const dx = px - posArr[j3];
                                    const dy = py - posArr[j3 + 1];
                                    const dz = pz - posArr[j3 + 2];
                                    if (dx * dx + dy * dy + dz * dz < threshSq) {
                                        hit = true;
                                        break;
                                    }
                                }
                                j = this.nextSword[j];
                            }
                        }
                    }
                }
                if (hit) violatingSwords++;
            }
            return violatingSwords / Math.max(1, N);
        }

        fillDebugBuffers(spineOut, waveOut, framePosOut, timeNow, frameStride = 10) {
            const M = this.M;
            const p = this.params;
            let fPtr = 0;
            for (let k = 0; k < M; k++) {
                const k3 = k * 3;
                const sx = this.spinePos[k3];
                const sy = this.spinePos[k3 + 1];
                const sz = this.spinePos[k3 + 2];
                spineOut[k3] = sx; spineOut[k3 + 1] = sy; spineOut[k3 + 2] = sz;

                const u = k / (M - 1);
                const env = p.AMax * smoothstep(0.0, 0.14, u) * (1.0 - 0.25 * u * u);
                const phase = 2.0 * Math.PI * p.NCycles * u - p.omegaWave * timeNow;
                const wN = env * Math.sin(phase);
                const wB = env * p.alphaSway * Math.cos(phase + p.phi0);
                waveOut[k3]     = sx + wN * this.spineN[k3]     + wB * this.spineB[k3];
                waveOut[k3 + 1] = sy + wN * this.spineN[k3 + 1] + wB * this.spineB[k3 + 1];
                waveOut[k3 + 2] = sz + wN * this.spineN[k3 + 2] + wB * this.spineB[k3 + 2];

                if (framePosOut && (k % frameStride === 0)) {
                    const axisLen = 2.4;
                    framePosOut[fPtr++] = sx; framePosOut[fPtr++] = sy; framePosOut[fPtr++] = sz;
                    framePosOut[fPtr++] = sx + this.spineT[k3] * axisLen;
                    framePosOut[fPtr++] = sy + this.spineT[k3 + 1] * axisLen;
                    framePosOut[fPtr++] = sz + this.spineT[k3 + 2] * axisLen;

                    framePosOut[fPtr++] = sx; framePosOut[fPtr++] = sy; framePosOut[fPtr++] = sz;
                    framePosOut[fPtr++] = sx + this.spineN[k3] * axisLen;
                    framePosOut[fPtr++] = sy + this.spineN[k3 + 1] * axisLen;
                    framePosOut[fPtr++] = sz + this.spineN[k3 + 2] * axisLen;

                    framePosOut[fPtr++] = sx; framePosOut[fPtr++] = sy; framePosOut[fPtr++] = sz;
                    framePosOut[fPtr++] = sx + this.spineB[k3] * axisLen;
                    framePosOut[fPtr++] = sy + this.spineB[k3 + 1] * axisLen;
                    framePosOut[fPtr++] = sz + this.spineB[k3 + 2] * axisLen;
                }
            }
            return fPtr / 3;
        }
    }

    return {
        GOLDEN_ANGLE,
        DU_LONG_PRESETS,
        DuLongFlock,
        quaternionFromForwardUp,
        parallelTransport,
        softBoundAxis
    };
}));
