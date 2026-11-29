/**
 * Formations.js (V2)
 * Định nghĩa 6 Kiếm Trận toán học + Vạn Kiếm Tề Phát (Palm Push & Auto-Recall 1.2s) + IDLE.
 * Cung cấp tọa độ mục tiêu T_i(t), hướng chiến thuật F_formation_i, tỷ lệ Hero Sword,
 * và hồ sơ tốc độ (vMax, FMax, R_slow, dampRate) cho từng trận pháp.
 * Thiết kế Zero-GC: không cấp phát object trong vòng lặp cập nhật.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof exports === 'object') {
        module.exports = factory();
    } else {
        root.FormationsModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    const GOLDEN_ANGLE = Math.PI * (3.0 - Math.sqrt(5.0)); // ~137.508 deg in rad

    const FORMATION_PROFILES = {
        IDLE: {
            vMax: 36.0,
            FMax: 160.0,
            rSlow: 3.0,
            dampRate: 0.45,
            kSteer: 7.5,
            heroScale: 3.8
        },
        HON_NGUYEN: {
            vMax: 65.0,
            FMax: 320.0,
            rSlow: 2.5,
            dampRate: 0.45,
            kSteer: 9.0,
            heroScale: 1.0
        },
        DU_LONG: {
            vMax: 115.0,
            FMax: 650.0,
            rSlow: 2.0,
            dampRate: 0.4,
            kSteer: 12.0,
            heroScale: 3.2
        },
        SONG_HOAN: {
            vMax: 95.0,
            FMax: 520.0,
            rSlow: 2.2,
            dampRate: 0.4,
            kSteer: 11.0,
            heroScale: 2.5
        },
        PHUONG_HOANG: {
            vMax: 105.0,
            FMax: 560.0,
            rSlow: 2.2,
            dampRate: 0.4,
            kSteer: 11.0,
            heroScale: 2.2
        },
        THANH_LIEN: {
            vMax: 68.0,
            FMax: 340.0,
            rSlow: 2.6,
            dampRate: 0.45,
            kSteer: 9.0,
            heroScale: 2.8
        },
        VAN_KIEM_QUY_TONG: {
            vMax: 78.0,
            FMax: 420.0,
            rSlow: 2.2,
            dampRate: 0.4,
            kSteer: 10.5,
            heroScale: 5.0
        },
        VAN_KIEM_TE_PHAT: {
            vMax: 165.0,
            FMax: 720.0,
            rSlow: 2.0,
            dampRate: 0.35,
            kSteer: 12.0,
            heroScale: 5.0
        }
    };

    /**
     * Bộ đệm lịch sử 64 điểm Spline cho thế 1 ngón (Du Long Kiếm Trận)
     */
    class DragonSplineBuffer {
        constructor(size = 64) {
            this.size = size;
            this.points = new Float32Array(size * 3);
            this.reset(0, 0, 0);
        }

        reset(x = 0, y = 0, z = 0) {
            for (let i = 0; i < this.size; i++) {
                const i3 = i * 3;
                // Khởi tạo đường cong chữ S tự nhiên phía sau đầu rồng
                const u = i / (this.size - 1);
                this.points[i3]     = x - u * 34.0;
                this.points[i3 + 1] = y + Math.sin(u * Math.PI * 2.0) * 6.0;
                this.points[i3 + 2] = z - u * 16.0;
            }
        }

        pushHead(hx, hy, hz, time) {
            const dx = hx - this.points[0];
            const dy = hy - this.points[1];
            const dz = hz - this.points[2];
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

            // Khi ngón tay di chuyển đủ khoảng cách, dịch chuyển toàn bộ spline
            if (dist > 0.45) {
                const steps = Math.min(4, Math.max(1, Math.floor(dist / 0.8)));
                for (let s = 0; s < steps; s++) {
                    for (let i = this.size - 1; i > 0; i--) {
                        const dst = i * 3;
                        const src = (i - 1) * 3;
                        this.points[dst]     = this.points[src];
                        this.points[dst + 1] = this.points[src + 1];
                        this.points[dst + 2] = this.points[src + 2];
                    }
                    const frac = (s + 1) / steps;
                    this.points[0] = hx - dx * (1.0 - frac);
                    this.points[1] = hy - dy * (1.0 - frac);
                    this.points[2] = hz - dz * (1.0 - frac);
                }
            } else {
                // Nếu ngón tay giữ yên, đầu rồng vẫn lượn nhẹ tạo sinh khí
                this.points[0] = hx + Math.cos(time * 2.4) * 0.6;
                this.points[1] = hy + Math.sin(time * 3.1) * 0.6;
                this.points[2] = hz;
            }
        }

        /**
         * Lấy mẫu vị trí & tiếp tuyến tại tham số u in [0, 1] (0 = đầu rồng, 1 = đuôi rồng)
         * Ghi vào out[0..2] (pos) và out[3..5] (tangent hướng về đầu rồng)
         */
        sample(u, out) {
            const clamped = u < 0 ? 0 : (u > 1 ? 1 : u);
            const fIdx = clamped * (this.size - 1);
            const idx0 = Math.floor(fIdx);
            const idx1 = Math.min(this.size - 1, idx0 + 1);
            const frac = fIdx - idx0;

            const i0 = idx0 * 3;
            const i1 = idx1 * 3;

            out[0] = this.points[i0]     + (this.points[i1]     - this.points[i0])     * frac;
            out[1] = this.points[i0 + 1] + (this.points[i1 + 1] - this.points[i0 + 1]) * frac;
            out[2] = this.points[i0 + 2] + (this.points[i1 + 2] - this.points[i0 + 2]) * frac;

            // Tiếp tuyến hướng về phía đầu (chỉ số nhỏ hơn)
            const prevIdx = Math.max(0, idx0 - 1) * 3;
            const nextIdx = Math.min(this.size - 1, idx0 + 1) * 3;
            let tx = this.points[prevIdx]     - this.points[nextIdx];
            let ty = this.points[prevIdx + 1] - this.points[nextIdx + 1];
            let tz = this.points[prevIdx + 2] - this.points[nextIdx + 2];
            const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz);
            if (tLen > 1e-4) {
                out[3] = tx / tLen;
                out[4] = ty / tLen;
                out[5] = tz / tLen;
            } else {
                out[3] = 0; out[4] = 0; out[5] = 1;
            }
        }
    }

    /**
     * Xây dựng hệ trục trực chuẩn (U, V, N) từ vector pháp tuyến lòng bàn tay n_palm
     * Ghi vào basis[0..8] = [Ux, Uy, Uz, Vx, Vy, Vz, Nx, Ny, Nz]
     */
    function buildPalmBasis(nx, ny, nz, basis) {
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
        const Nx = nx / len;
        const Ny = ny / len;
        const Nz = nz / len;

        // Tránh kỳ dị khi N song song trục Y
        let upX = 0.0, upY = 1.0, upZ = 0.0;
        if (Math.abs(Ny) > 0.94) {
            upX = 1.0; upY = 0.0; upZ = 0.0;
        }

        // U = normalize(up x N)
        let Ux = upY * Nz - upZ * Ny;
        let Uy = upZ * Nx - upX * Nz;
        let Uz = upX * Ny - upY * Nx;
        const uLen = Math.sqrt(Ux * Ux + Uy * Uy + Uz * Uz) || 1.0;
        Ux /= uLen; Uy /= uLen; Uz /= uLen;

        // V = N x U
        const Vx = Ny * Uz - Nz * Uy;
        const Vy = Nz * Ux - Nx * Uz;
        const Vz = Nx * Uy - Ny * Ux;

        basis[0] = Ux; basis[1] = Uy; basis[2] = Uz;
        basis[3] = Vx; basis[4] = Vy; basis[5] = Vz;
        basis[6] = Nx; basis[7] = Ny; basis[8] = Nz;
    }

    /**
     * Tính mục tiêu T_i(t) và hướng chiến thuật F_formation_i cho thanh kiếm thứ i.
     * Kết quả ghi vào out[0..6]:
     *   out[0..2] = Target Position (Tx, Ty, Tz)
     *   out[3..5] = Tactical Forward (Fx, Fy, Fz) (đã chuẩn hóa)
     *   out[6]    = Target Scale multiplier
     */
    const _splineTmp = new Float32Array(6);

    function computeSwordFormationTarget(mode, i, N, t, cx, cy, cz, basis, splineBuffer, out) {
        const Ux = basis[0], Uy = basis[1], Uz = basis[2];
        const Vx = basis[3], Vy = basis[4], Vz = basis[5];
        const Nx = basis[6], Ny = basis[7], Nz = basis[8];

        const safeN = N > 1 ? N : 2;
        const u = i / (safeN - 1);

        if (mode === "HON_NGUYEN") {
            // 0 NGÓN: Hỗn Nguyên Hộ Thể Trận (Fibonacci Sphere quay 2 trục)
            const y0 = 1.0 - 2.0 * u;
            const r0 = Math.sqrt(Math.max(0.0, 1.0 - y0 * y0));
            const theta = i * GOLDEN_ANGLE;
            const R = 18.0 + (i % 3) * 1.4;

            const sx = r0 * Math.cos(theta) * R;
            const sy = y0 * R;
            const sz = r0 * Math.sin(theta) * R;

            // Quay quanh trục Y (alpha) rồi quanh trục X (beta)
            const alpha = t * 0.85;
            const beta = t * 0.45;
            const ca = Math.cos(alpha), sa = Math.sin(alpha);
            const cb = Math.cos(beta), sb = Math.sin(beta);

            // Quay Y
            const x1 = sx * ca + sz * sa;
            const y1 = sy;
            const z1 = -sx * sa + sz * ca;

            // Quay X
            const lx = x1;
            const ly = y1 * cb - z1 * sb;
            const lz = y1 * sb + z1 * cb;

            out[0] = cx + lx;
            out[1] = cy + ly;
            out[2] = cz + lz;

            // Tiếp tuyến theo chiều quay quỹ đạo mặt cầu: omega x P_local
            // omega ~ (0.45, 0.85, 0)
            const wx = 0.45, wy = 0.85, wz = 0.0;
            let fx = wy * lz - wz * ly;
            let fy = wz * lx - wx * lz;
            let fz = wx * ly - wy * lx;
            const fLen = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1.0;
            out[3] = fx / fLen;
            out[4] = fy / fLen;
            out[5] = fz / fLen;
            out[6] = 1.0;
            return;
        }

        if (mode === "DU_LONG") {
            // 1 NGÓN: Du Long Kiếm Trận (Spline 64 điểm + dao động xoắn ốc)
            splineBuffer.sample(u, _splineTmp);
            const px = _splineTmp[0], py = _splineTmp[1], pz = _splineTmp[2];
            const tx = _splineTmp[3], ty = _splineTmp[4], tz = _splineTmp[5];

            if (i === 0) {
                // Đầu rồng (Hero Lead Sword)
                out[0] = px; out[1] = py; out[2] = pz;
                out[3] = tx; out[4] = ty; out[5] = tz;
                out[6] = 3.2;
                return;
            }

            // Dựng hệ trực chuẩn vuông góc với tiếp tuyến spline
            let rx = 0, ry = 1, rz = 0;
            if (Math.abs(ty) > 0.92) { rx = 1; ry = 0; rz = 0; }
            let b1x = ry * tz - rz * ty;
            let b1y = rz * tx - rx * tz;
            let b1z = rx * ty - ry * tx;
            const b1Len = Math.sqrt(b1x * b1x + b1y * b1y + b1z * b1z) || 1.0;
            b1x /= b1Len; b1y /= b1Len; b1z /= b1Len;
            const b2x = ty * b1z - tz * b1y;
            const b2y = tz * b1x - tx * b1z;
            const b2z = tx * b1y - ty * b1x;

            // Dao động xoắn ốc dọc thân rồng: Delta r_i = A * sin(k * u_i - omega * t)
            const spiralAngle = 22.0 * u - 5.5 * t + (i % 5) * 1.256;
            const amp = (1.4 + 2.8 * Math.sin(u * Math.PI)) * (0.75 + 0.35 * Math.sin(14.0 * u - 4.0 * t));

            const offX = (b1x * Math.cos(spiralAngle) + b2x * Math.sin(spiralAngle)) * amp;
            const offY = (b1y * Math.cos(spiralAngle) + b2y * Math.sin(spiralAngle)) * amp;
            const offZ = (b1z * Math.cos(spiralAngle) + b2z * Math.sin(spiralAngle)) * amp;

            out[0] = px + offX;
            out[1] = py + offY;
            out[2] = pz + offZ;
            out[3] = tx;
            out[4] = ty;
            out[5] = tz;
            out[6] = 1.0;
            return;
        }

        if (mode === "SONG_HOAN") {
            // 2 NGÓN: Hỗn Thiên Song Hoàn (2 vòng tròn đồng tâm nghiêng +-35 độ cắt chéo nhau)
            const ringIdx = i % 2;
            const ringSign = ringIdx === 0 ? 1.0 : -1.0;
            const tilt = ringSign * 0.610865; // +-35 độ
            const ct = Math.cos(tilt), st = Math.sin(tilt);

            const ringCount = Math.max(1, Math.floor(safeN / 2));
            const localIdx = Math.floor(i / 2);
            const angle = (localIdx / ringCount) * Math.PI * 2.0 + ringSign * t * 2.4;
            const R = 14.5 + (localIdx % 4) * 0.9;

            // Tọa độ trên vòng tròn cục bộ (mặt phẳng XY trước khi nghiêng quanh trục U)
            const rx0 = R * Math.cos(angle);
            const ry0 = R * Math.sin(angle);
            // Nghiêng +-35 độ quanh U
            const lx = rx0;
            const ly = ry0 * ct;
            const lz = ry0 * st;

            // Tiếp tuyến theo hướng quay
            const dAngle = ringSign;
            const tx0 = -Math.sin(angle) * dAngle;
            const ty0 = Math.cos(angle) * dAngle;
            const lfx = tx0;
            const lfy = ty0 * ct;
            const lfz = ty0 * st;

            out[0] = cx + lx * Ux + ly * Vx + lz * Nx;
            out[1] = cy + lx * Uy + ly * Vy + lz * Ny;
            out[2] = cz + lx * Uz + ly * Vz + lz * Nz;

            out[3] = lfx * Ux + lfy * Vx + lfz * Nx;
            out[4] = lfx * Uy + lfy * Vy + lfz * Ny;
            out[5] = lfx * Uz + lfy * Vz + lfz * Nz;
            out[6] = (i === 0) ? 2.2 : 1.0;
            return;
        }

        if (mode === "PHUONG_HOANG") {
            // 3 NGÓN: Phượng Hoàng Vô Cực (Lemniscate of Bernoulli trên mặt phẳng vuông góc n_palm)
            const dirSign = (i % 2 === 0) ? 1.0 : -1.0; // Kiếm chẵn/lẻ bay ngược chiều nhau
            const tau = (i / safeN) * Math.PI * 2.0 + dirSign * t * 1.75;
            const s = Math.sin(tau);
            const c = Math.cos(tau);
            const denom = 1.0 + s * s;
            const a = 30.0;

            const spread = ((i % 7) - 3) * 0.55;
            const x0 = (a * c) / denom;
            const y0 = (a * s * c) / denom + spread * 0.4;
            const z0 = Math.sin(2.0 * tau) * 3.5 * dirSign + spread * 0.35;

            // Đạo hàm chính xác theo tau để mũi kiếm hướng đúng tiếp tuyến quỹ đạo số 8
            const denom2 = denom * denom;
            const dxdt = (-a * s * denom - a * c * (2.0 * s * c)) / denom2;
            const dydt = (a * (c * c - s * s) * denom - a * (s * c) * (2.0 * s * c)) / denom2;
            const dzdt = 7.0 * Math.cos(2.0 * tau) * dirSign;

            let lfx = dxdt * dirSign;
            let lfy = dydt * dirSign;
            let lfz = dzdt * dirSign;
            const fLen = Math.sqrt(lfx * lfx + lfy * lfy + lfz * lfz) || 1.0;
            lfx /= fLen; lfy /= fLen; lfz /= fLen;

            out[0] = cx + x0 * Ux + y0 * Vx + z0 * Nx;
            out[1] = cy + x0 * Uy + y0 * Vy + z0 * Ny;
            out[2] = cz + x0 * Uz + y0 * Vz + z0 * Nz;

            out[3] = lfx * Ux + lfy * Vx + lfz * Nx;
            out[4] = lfx * Uy + lfy * Vy + lfz * Ny;
            out[5] = lfx * Uz + lfy * Vz + lfz * Nz;
            out[6] = (i === 0) ? 2.2 : 1.0;
            return;
        }

        if (mode === "THANH_LIEN") {
            // 4 NGÓN: Thanh Liên Kiếm Trận (Hoa Sen Nở - Xoắn ốc Góc Vàng Phyllotaxis)
            const Rmax = 28.0;
            const h = 11.5;
            const radialNorm = Math.sqrt((i + 0.5) / safeN);
            const r_i = Rmax * radialNorm;
            const theta_i = i * GOLDEN_ANGLE + t * 0.25;

            const breathe = 1.0 + 0.15 * Math.sin(t * 2.4);
            const z_i = h * (radialNorm * radialNorm) * breathe;

            const cosT = Math.cos(theta_i);
            const sinT = Math.sin(theta_i);
            const lx = r_i * cosT;
            const ly = r_i * sinT;
            const lz = z_i;

            out[0] = cx + lx * Ux + ly * Vx + lz * Nx;
            out[1] = cy + lx * Uy + ly * Vy + lz * Ny;
            out[2] = cz + lx * Uz + ly * Vz + lz * Nz;

            // Mũi kiếm tỏa ra ngoài theo phương bán kính và hơi nâng lên như cánh hoa sen đang nở
            const tiltOut = 0.78;
            const tiltUp = 0.45 + 0.35 * radialNorm;
            let lfx = cosT * tiltOut;
            let lfy = sinT * tiltOut;
            let lfz = tiltUp;
            const fLen = Math.sqrt(lfx * lfx + lfy * lfy + lfz * lfz) || 1.0;
            lfx /= fLen; lfy /= fLen; lfz /= fLen;

            out[3] = lfx * Ux + lfy * Vx + lfz * Nx;
            out[4] = lfx * Uy + lfy * Vy + lfz * Ny;
            out[5] = lfx * Uz + lfy * Vz + lfz * Nz;
            out[6] = (i === 0) ? 2.8 : 1.0;
            return;
        }

        if (mode === "VAN_KIEM_QUY_TONG" || mode === "VAN_KIEM_TE_PHAT") {
            // 5 NGÓN: Vạn Kiếm Quy Tông (Chủ Kiếm i=0 phóng to 5x + 12 tầng vòng đồng tâm xoay ngược chiều)
            if (i === 0) {
                out[0] = cx + 2.2 * Nx;
                out[1] = cy + 2.2 * Ny;
                out[2] = cz + 2.2 * Nz;
                out[3] = Nx;
                out[4] = Ny;
                out[5] = Nz;
                out[6] = 5.0; // Chủ Kiếm phóng to 5x
                return;
            }

            const K = 12; // 12 tầng vòng đồng tâm
            const uSub = (i - 1) / Math.max(1, safeN - 1);
            const ringIdx = Math.min(K - 1, Math.floor(Math.sqrt(uSub) * K));
            const ringR = 6.0 + ringIdx * 2.55;

            // Vòng chẵn quay thuận (+1), vòng lẻ quay ngược (-1)
            const dir = (ringIdx % 2 === 0) ? 1.0 : -1.0;
            const omega = dir * (1.35 / (1.0 + 0.1 * ringIdx));

            // Phân bố góc đều trong từng vòng dựa trên số lượng xấp xỉ của vòng đó
            const rStart = (ringIdx * ringIdx) / (K * K);
            const rEnd = ((ringIdx + 1) * (ringIdx + 1)) / (K * K);
            const localFrac = (uSub - rStart) / Math.max(1e-5, rEnd - rStart);
            const angle = localFrac * Math.PI * 2.0 + t * omega + ringIdx * 0.42;

            const lx = ringR * Math.cos(angle);
            const ly = ringR * Math.sin(angle);
            // Xếp lớp chiều sâu nhẹ từ trong ra ngoài để rõ tầng lớp 3D
            const lz = -ringIdx * 0.48;

            out[0] = cx + lx * Ux + ly * Vx + lz * Nx;
            out[1] = cy + lx * Uy + ly * Vy + lz * Ny;
            out[2] = cz + lx * Uz + ly * Vz + lz * Nz;

            // Toàn bộ mũi kiếm chĩa đồng loạt về phía trước theo hướng n_palm!
            out[3] = Nx;
            out[4] = Ny;
            out[5] = Nz;
            out[6] = 1.0;
            return;
        }

        // IDLE: Trận pháp tĩnh lặng tuần hoàn quanh tâm (0, 0, 0)
        if (i === 0) {
            out[0] = 0; out[1] = Math.sin(t * 1.4) * 1.2; out[2] = 2.0;
            out[3] = 0; out[4] = 0.12; out[5] = 0.99;
            out[6] = 3.8;
            return;
        }
        const idleAngle = u * Math.PI * 2.0 + t * 0.32;
        const ringBand = 18.0 + (i % 7) * 3.2;
        const ix = Math.cos(idleAngle) * ringBand;
        const iy = Math.sin(idleAngle) * (ringBand * 0.58) + Math.sin(idleAngle * 3.0 + t) * 2.2;
        const iz = Math.sin(idleAngle * 2.0 + t * 0.7) * 10.0;
        out[0] = ix; out[1] = iy; out[2] = iz;

        // Mũi kiếm hướng tiếp tuyến quỹ đạo IDLE
        let tfx = -Math.sin(idleAngle);
        let tfy = Math.cos(idleAngle) * 0.58;
        let tfz = Math.cos(idleAngle * 2.0 + t * 0.7) * 0.4;
        const tLen = Math.sqrt(tfx * tfx + tfy * tfy + tfz * tfz) || 1.0;
        out[3] = tfx / tLen;
        out[4] = tfy / tLen;
        out[5] = tfz / tLen;
        out[6] = 1.0;
    }

    return {
        GOLDEN_ANGLE,
        FORMATION_PROFILES,
        DragonSplineBuffer,
        buildPalmBasis,
        computeSwordFormationTarget
    };
}));
