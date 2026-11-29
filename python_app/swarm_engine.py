"""
python_app/swarm_engine.py (V2)
Động cơ vật lý V2 (NumPy Vectorized, hỗ trợ tăng tốc Numba nếu có):
  - 6 Kiếm Trận toán học (Hỗn Nguyên, Du Long Spline 64 điểm, Song Hoàn 35°, Phượng Hoàng ∞, Thanh Liên Hoa Sen, Vạn Kiếm Quy Tông Chủ Kiếm 5x + 12 tầng vòng ngược chiều)
  - Vạn Kiếm Tề Phát (Phóng theo pha + tự động triệu hồi sau 1.2s)
  - Arrival Steering + Dual-State Orientation (xuất trực tiếp Ma trận 4x4 và tốc độ từng thanh kiếm)
"""

import math
import numpy as np

from du_long_flock import DuLongFlock

GOLDEN_ANGLE = math.pi * (3.0 - math.sqrt(5.0))

FORMATION_PROFILES = {
    "IDLE": (36.0, 160.0, 3.0, 0.45, 7.5),
    "HON_NGUYEN": (65.0, 320.0, 2.5, 0.45, 9.0),
    "DU_LONG": (115.0, 650.0, 2.0, 0.4, 12.0),
    "SONG_HOAN": (95.0, 520.0, 2.2, 0.4, 11.0),
    "PHUONG_HOANG": (105.0, 560.0, 2.2, 0.4, 11.0),
    "THANH_LIEN": (68.0, 340.0, 2.6, 0.45, 9.0),
    "VAN_KIEM_QUY_TONG": (78.0, 420.0, 2.2, 0.4, 10.5),
    "VAN_KIEM_TE_PHAT": (165.0, 720.0, 2.0, 0.35, 12.0),
}


def build_palm_basis(normal):
    nx, ny, nz = normal
    n_len = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
    N = np.array([nx / n_len, ny / n_len, nz / n_len], dtype=np.float32)
    up = np.array([1.0, 0.0, 0.0], dtype=np.float32) if abs(N[1]) > 0.94 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
    U = np.cross(up, N)
    U /= np.linalg.norm(U) + 1e-6
    V = np.cross(N, U)
    return U.astype(np.float32), V.astype(np.float32), N.astype(np.float32)


class SwarmEngine:
    def __init__(self, n_swords=3000, max_swords=None):
        self.max_swords = max(n_swords, max_swords or n_swords)
        self.n_swords = n_swords
        rng = np.random.default_rng(42)
        self._all_idx = np.arange(self.max_swords, dtype=np.float32)

        angles = (self._all_idx / max(1, n_swords - 1)) * 2.0 * math.pi * 13.0
        rads = 8.0 + rng.random(self.max_swords).astype(np.float32) * 34.0
        self._all_pos = np.column_stack((
            np.cos(angles) * rads,
            (rng.random(self.max_swords).astype(np.float32) - 0.5) * 32.0,
            (rng.random(self.max_swords).astype(np.float32) - 0.5) * 28.0,
        )).astype(np.float32)

        self._all_vel = np.zeros((self.max_swords, 3), dtype=np.float32)
        self._all_fwd = np.tile(np.array([0.0, 0.0, 1.0], dtype=np.float32), (self.max_swords, 1))
        self._all_scale = np.ones(self.max_swords, dtype=np.float32)
        self._all_scale[0] = 3.8
        self._all_speed = np.zeros(self.max_swords, dtype=np.float32)
        self._all_matrices = np.zeros((self.max_swords, 16), dtype=np.float32)

        self._bind_active_views()

        # Spline 64 điểm & Bộ mô phỏng Du Long Directional Ribbon-Flock Steering
        self.spline_size = 64
        self.spline = np.zeros((self.spline_size, 3), dtype=np.float32)
        self._reset_spline(0.0, 0.0, 0.0)
        self.du_long_flock = DuLongFlock(max_swords=self.max_swords, initial_count=self.n_swords)

        self.mode = "IDLE"
        self.target1 = np.array([0.0, 0.0, 0.0], dtype=np.float32)
        self.normal1 = np.array([0.0, 0.0, 1.0], dtype=np.float32)
        self.time = 0.0

        self.push_active = False
        self.push_elapsed = 0.0
        self.push_duration = 1.2
        self.recall_duration = 0.95
        self.push_axis = np.array([0.0, 0.0, 1.0], dtype=np.float32)
        self.push_origin = np.array([0.0, 0.0, 0.0], dtype=np.float32)

    def _bind_active_views(self):
        N = self.n_swords
        self.idx = self._all_idx[:N]
        self.u = self.idx / max(1, N - 1)
        self.pos = self._all_pos[:N]
        self.vel = self._all_vel[:N]
        self.fwd = self._all_fwd[:N]
        self.scale = self._all_scale[:N]
        self.speed = self._all_speed[:N]
        self.matrices = self._all_matrices[:N]

    def set_count(self, new_count):
        self.n_swords = max(100, min(int(new_count), self.max_swords))
        self._bind_active_views()

    def _reset_spline(self, x, y, z):
        us = np.linspace(0.0, 1.0, self.spline_size, dtype=np.float32)
        self.spline[:, 0] = x - us * 34.0
        self.spline[:, 1] = y + np.sin(us * math.pi * 2.0) * 6.0
        self.spline[:, 2] = z - us * 16.0

    def _push_spline_head(self, hx, hy, hz):
        diff = np.array([hx, hy, hz], dtype=np.float32) - self.spline[0]
        dist = float(np.linalg.norm(diff))
        if dist > 0.45:
            self.spline[1:] = self.spline[:-1]
            self.spline[0] = [hx, hy, hz]
        else:
            self.spline[0] = [
                hx + math.cos(self.time * 2.4) * 0.6,
                hy + math.sin(self.time * 3.1) * 0.6,
                hz,
            ]

    def set_target(self, x, y, z, nx=0.0, ny=0.0, nz=1.0):
        self.target1[0] = x
        self.target1[1] = y
        self.target1[2] = z
        n_len = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        self.normal1[:] = [nx / n_len, ny / n_len, nz / n_len]

    def set_finger_direction(self, dx, dy, dz):
        if hasattr(self.du_long_flock, "set_target_direction"):
            self.du_long_flock.set_target_direction(dx, dy, dz)

    def trigger_palm_push(self):
        self.mode = "VAN_KIEM_TE_PHAT"
        self.push_active = True
        self.push_elapsed = 0.0
        self.push_axis[:] = self.normal1
        self.push_origin[:] = self.target1

    def set_mode(self, mode):
        if mode == "VAN_KIEM_TE_PHAT":
            if not self.push_active:
                self.trigger_palm_push()
            return
        if self.push_active and self.push_elapsed < self.push_duration + 0.4:
            return
        if self.mode == mode:
            return
        self.mode = mode
        self.push_active = False
        if mode == "DU_LONG":
            self._reset_spline(self.target1[0], self.target1[1], self.target1[2])
            self.du_long_flock.configure_slots(self.n_swords)
            d = self.du_long_flock.leader_dir
            self.du_long_flock.reset_spine(
                float(self.target1[0]), float(self.target1[1]), float(self.target1[2]),
                float(d[0]), float(d[1]), float(d[2]),
            )
            self.du_long_flock.seed_from_existing_state(self.vel, self.fwd, self.n_swords)

    def _compute_targets(self, mode, t):
        N = self.n_swords
        cx, cy, cz = self.target1
        U, V, N_vec = build_palm_basis(self.normal1)
        targets = np.zeros((N, 3), dtype=np.float32)
        f_form = np.zeros((N, 3), dtype=np.float32)
        t_scale = np.ones(N, dtype=np.float32)

        if mode == "HON_NGUYEN":
            y0 = 1.0 - 2.0 * self.u
            r0 = np.sqrt(np.maximum(0.0, 1.0 - y0 * y0))
            theta = self.idx * GOLDEN_ANGLE
            R = 18.0 + (self.idx % 3) * 1.4
            sx, sy, sz = r0 * np.cos(theta) * R, y0 * R, r0 * np.sin(theta) * R

            ca, sa = math.cos(t * 0.85), math.sin(t * 0.85)
            cb, sb = math.cos(t * 0.45), math.sin(t * 0.45)
            x1, y1, z1 = sx * ca + sz * sa, sy, -sx * sa + sz * ca
            lx, ly, lz = x1, y1 * cb - z1 * sb, y1 * sb + z1 * cb

            targets[:, 0] = cx + lx
            targets[:, 1] = cy + ly
            targets[:, 2] = cz + lz

            fx = 0.85 * lz
            fy = -0.45 * lz
            fz = 0.45 * ly - 0.85 * lx
            f_form = np.column_stack((fx, fy, fz))

        elif mode == "DU_LONG":
            f_idx = self.u * (self.spline_size - 1)
            i0 = np.floor(f_idx).astype(np.int32)
            i1 = np.minimum(self.spline_size - 1, i0 + 1)
            frac = (f_idx - i0)[:, None]
            base_p = self.spline[i0] + (self.spline[i1] - self.spline[i0]) * frac

            prev_i = np.maximum(0, i0 - 1)
            next_i = np.minimum(self.spline_size - 1, i0 + 1)
            tang = self.spline[prev_i] - self.spline[next_i]
            tang /= (np.linalg.norm(tang, axis=1, keepdims=True) + 1e-4)

            up = np.tile(np.array([0.0, 1.0, 0.0], dtype=np.float32), (N, 1))
            up[np.abs(tang[:, 1]) > 0.92] = [1.0, 0.0, 0.0]
            b1 = np.cross(up, tang)
            b1 /= (np.linalg.norm(b1, axis=1, keepdims=True) + 1e-4)
            b2 = np.cross(tang, b1)

            sp_ang = 22.0 * self.u - 5.5 * t + (self.idx % 5) * 1.256
            amp = (1.4 + 2.8 * np.sin(self.u * math.pi)) * (0.75 + 0.35 * np.sin(14.0 * self.u - 4.0 * t))
            targets = base_p + (b1 * np.cos(sp_ang)[:, None] + b2 * np.sin(sp_ang)[:, None]) * amp[:, None]
            targets[0] = base_p[0]
            f_form = tang
            t_scale[0] = 3.2

        elif mode == "SONG_HOAN":
            ring_sign = np.where((self.idx % 2) == 0, 1.0, -1.0)
            tilt = ring_sign * 0.610865
            ct, st = np.cos(tilt), np.sin(tilt)
            local_idx = np.floor(self.idx / 2.0)
            ring_cnt = max(1, N // 2)
            ang = (local_idx / ring_cnt) * 2.0 * math.pi + ring_sign * t * 2.4
            R = 14.5 + (local_idx % 4) * 0.9
            lx, ry0 = R * np.cos(ang), R * np.sin(ang)
            ly, lz = ry0 * ct, ry0 * st
            targets = self.target1 + lx[:, None] * U + ly[:, None] * V + lz[:, None] * N_vec

            lfx, ty0 = -np.sin(ang) * ring_sign, np.cos(ang) * ring_sign
            lfy, lfz = ty0 * ct, ty0 * st
            f_form = lfx[:, None] * U + lfy[:, None] * V + lfz[:, None] * N_vec
            t_scale[0] = 2.2

        elif mode == "PHUONG_HOANG":
            dir_sign = np.where((self.idx % 2) == 0, 1.0, -1.0)
            tau = self.u * 2.0 * math.pi + dir_sign * t * 1.75
            s, c = np.sin(tau), np.cos(tau)
            denom = 1.0 + s * s
            a = 30.0
            spread = ((self.idx % 7) - 3) * 0.55
            x0 = (a * c) / denom
            y0 = (a * s * c) / denom + spread * 0.4
            z0 = np.sin(2.0 * tau) * 3.5 * dir_sign + spread * 0.35
            targets = self.target1 + x0[:, None] * U + y0[:, None] * V + z0[:, None] * N_vec

            denom2 = denom * denom
            dxdt = (-a * s * denom - a * c * (2.0 * s * c)) / denom2
            dydt = (a * (c * c - s * s) * denom - a * (s * c) * (2.0 * s * c)) / denom2
            dzdt = 7.0 * np.cos(2.0 * tau) * dir_sign
            f_form = (dxdt * dir_sign)[:, None] * U + (dydt * dir_sign)[:, None] * V + (dzdt * dir_sign)[:, None] * N_vec
            t_scale[0] = 2.2

        elif mode == "THANH_LIEN":
            Rmax, h = 28.0, 11.5
            r_norm = np.sqrt((self.idx + 0.5) / max(1, N))
            r_i = Rmax * r_norm
            theta_i = self.idx * GOLDEN_ANGLE + t * 0.25
            z_i = h * (r_norm ** 2) * (1.0 + 0.15 * math.sin(t * 2.4))
            ct, st = np.cos(theta_i), np.sin(theta_i)
            targets = self.target1 + (r_i * ct)[:, None] * U + (r_i * st)[:, None] * V + z_i[:, None] * N_vec
            f_form = (0.78 * ct)[:, None] * U + (0.78 * st)[:, None] * V + (0.45 + 0.35 * r_norm)[:, None] * N_vec
            t_scale[0] = 2.8

        elif mode in ("VAN_KIEM_QUY_TONG", "VAN_KIEM_TE_PHAT"):
            K = 12
            u_sub = np.maximum(0.0, (self.idx - 1.0) / max(1, N - 1))
            ring_idx = np.minimum(K - 1, np.floor(np.sqrt(u_sub) * K).astype(np.int32))
            ring_r = 6.0 + ring_idx * 2.55
            dir_r = np.where((ring_idx % 2) == 0, 1.0, -1.0)
            omega = dir_r * (1.35 / (1.0 + 0.1 * ring_idx))

            r_start = (ring_idx ** 2) / (K * K)
            r_end = ((ring_idx + 1) ** 2) / (K * K)
            local_frac = (u_sub - r_start) / np.maximum(1e-5, r_end - r_start)
            ang = local_frac * 2.0 * math.pi + t * omega + ring_idx * 0.42
            lx, ly = ring_r * np.cos(ang), ring_r * np.sin(ang)
            lz = -ring_idx * 0.48
            targets = self.target1 + lx[:, None] * U + ly[:, None] * V + lz[:, None] * N_vec
            targets[0] = self.target1 + 2.2 * N_vec
            f_form[:] = N_vec
            t_scale[0] = 5.0

        else:
            # IDLE
            idle_ang = self.u * 2.0 * math.pi + t * 0.32
            ring_band = 18.0 + (self.idx % 7) * 3.2
            targets[:, 0] = np.cos(idle_ang) * ring_band
            targets[:, 1] = np.sin(idle_ang) * (ring_band * 0.58) + np.sin(idle_ang * 3.0 + t) * 2.2
            targets[:, 2] = np.sin(idle_ang * 2.0 + t * 0.7) * 10.0
            targets[0] = [0.0, math.sin(t * 1.4) * 1.2, 2.0]
            f_form[:, 0] = -np.sin(idle_ang)
            f_form[:, 1] = np.cos(idle_ang) * 0.58
            f_form[:, 2] = np.cos(idle_ang * 2.0 + t * 0.7) * 0.4
            f_form[0] = [0.0, 0.12, 0.99]
            t_scale[0] = 3.8

        f_form /= (np.linalg.norm(f_form, axis=1, keepdims=True) + 1e-5)
        return targets, f_form, t_scale

    def update(self, dt=0.016):
        dt = min(max(dt, 0.001), 0.05)
        self.time += dt
        t = self.time
        N = self.n_swords

        mode = self.mode
        is_launching = False
        is_recalling = False
        if self.push_active:
            self.push_elapsed += dt
            if self.push_elapsed < self.push_duration:
                is_launching = True
                mode = "VAN_KIEM_TE_PHAT"
            elif self.push_elapsed < self.push_duration + self.recall_duration:
                is_recalling = True
                mode = "VAN_KIEM_QUY_TONG"
            else:
                self.push_active = False
                self.mode = "VAN_KIEM_QUY_TONG"
                mode = "VAN_KIEM_QUY_TONG"

        if mode == "DU_LONG" and not is_launching and not is_recalling:
            self.du_long_flock.update(
                dt, t, N,
                self.pos, self.vel, self.fwd, self.scale, self.speed, self.matrices,
                float(self.target1[0]), float(self.target1[1]), float(self.target1[2]),
            )
            return

        if mode == "DU_LONG":
            self._push_spline_head(self.target1[0], self.target1[1], self.target1[2])

        targets, f_form, t_scale = self._compute_targets(mode, t)
        v_max, f_max, r_slow, damp_rate, k_steer = FORMATION_PROFILES.get(mode, FORMATION_PROFILES["IDLE"])
        if is_recalling:
            v_max, f_max, k_steer = 120.0, 580.0, 10.0

        diff = targets - self.pos
        dist = np.linalg.norm(diff, axis=1)

        if is_launching:
            radial_norm = np.sqrt(self.idx / max(1, N - 1))
            phase_delay = radial_norm * 0.35
            launched = self.push_elapsed >= phase_delay

            # Charging swords
            v_des = v_max * np.minimum(1.0, dist / r_slow)
            acc = ((diff / (dist[:, None] + 1e-5)) * v_des[:, None] - self.vel) * k_steer

            # Launched swords
            spread = (targets - self.push_origin) * 0.65
            thrust = 155.0 + (self.idx % 7) * 5.0
            thrust[0] = 185.0
            des_vel = self.push_axis * thrust[:, None] + spread
            acc_launch = (des_vel - self.vel) * 14.0
            acc[launched] = acc_launch[launched]
            dist[launched] = 25.0
        else:
            if is_recalling:
                rec_prog = (self.push_elapsed - self.push_duration) / self.recall_duration
                arc_str = math.sin(rec_prog * math.pi) * 18.0
                side_ang = self.idx * 2.39996
                diff[:, 0] += np.cos(side_ang) * arc_str
                diff[:, 1] += np.sin(side_ang) * arc_str
                dist = np.linalg.norm(diff, axis=1)

            v_des = v_max * np.minimum(1.0, dist / r_slow)
            acc = ((diff / (dist[:, None] + 1e-5)) * v_des[:, None] - self.vel) * k_steer

        f_mag = np.linalg.norm(acc, axis=1, keepdims=True)
        clamp_ratio = np.minimum(1.0, f_max / (f_mag + 1e-5))
        acc *= clamp_ratio

        damp = math.exp(-damp_rate * dt)
        self.vel = (self.vel + acc * dt) * damp
        self.pos += self.vel * dt
        self.speed = np.linalg.norm(self.vel, axis=1)

        # Dual-State Orientation
        if mode == "DU_LONG":
            sp_s = np.clip((self.speed - 0.15) / 2.35, 0.0, 1.0)
            lam = sp_s * sp_s * (3.0 - 2.0 * sp_s)
        else:
            s = np.clip((dist - 0.5) / 5.5, 0.0, 1.0)
            lam = s * s * (3.0 - 2.0 * s)

        f_vel = np.where(self.speed[:, None] > 0.15, self.vel / (self.speed[:, None] + 1e-5), f_form)
        des_f = lam[:, None] * f_vel + (1.0 - lam[:, None]) * f_form
        des_f /= (np.linalg.norm(des_f, axis=1, keepdims=True) + 1e-5)

        orient_alpha = 1.0 - math.exp(-12.0 * dt)
        self.fwd += (des_f - self.fwd) * orient_alpha
        self.fwd /= (np.linalg.norm(self.fwd, axis=1, keepdims=True) + 1e-5)

        scale_alpha = 1.0 - math.exp(-8.0 * dt)
        self.scale += (t_scale - self.scale) * scale_alpha

        # Xây dựng ma trận 4x4 Column-Major cho OpenGL Instancing
        up_world = np.tile(np.array([0.0, 1.0, 0.0], dtype=np.float32), (N, 1))
        up_world[np.abs(self.fwd[:, 1]) > 0.94] = [1.0, 0.0, 0.0]

        right = np.cross(up_world, self.fwd)
        right /= (np.linalg.norm(right, axis=1, keepdims=True) + 1e-5)
        up = np.cross(self.fwd, right)

        sc = self.scale[:, None]
        self.matrices[:, 0:3] = right * sc
        self.matrices[:, 3] = 0.0
        self.matrices[:, 4:7] = up * sc
        self.matrices[:, 7] = 0.0
        self.matrices[:, 8:11] = self.fwd * sc
        self.matrices[:, 11] = 0.0
        self.matrices[:, 12:15] = self.pos
        self.matrices[:, 15] = 1.0
