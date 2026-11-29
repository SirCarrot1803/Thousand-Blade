"""
python_app/du_long_flock.py
Kiến trúc Lai giữa Logic Chuyển động Bám Vị trí + Biên Đàn Hồi Mềm (Previous)
và Ngoại hình Dải Sóng Hẹp Tốc độ cao + Màu Tam Sắc (Hiện tại):
  - Đầu rồng bám trực tiếp vị trí đầu ngón trỏ / con trỏ chuột (biên đàn hồi mềm tanh 20%)
  - Multi-Step Arc-Length Spine (M = 200, L_flock = 90) + Bishop Frame (Parallel Transport)
  - Surging Wave Profile (N_cycles = 3.0, A_max = 3.6, omega_wave = 11.2) + Wave-Slope Tangent
  - Slim Elliptical Ribbon (R_max = 1.4, dẹt 0.60:1.0) + Anisotropic Spatial Separation O(N)
  - Dual-State Wave Orientation + Banking Roll + Vectorized Quaternion SLERP
"""

import math
import numpy as np

GOLDEN_ANGLE = 2.399963229728653

DU_LONG_PRESETS = {
    "DU_LONG_PHA_LANG": {
        "name": "Du Long Phá Lãng",
        "count": 900,
        "L_flock": 90.0,
        "R_max": 1.4,
        "v_cruise": 65.0,
        "A_max": 3.6,
        "N_cycles": 3.0,
        "omega_wave": 11.2,
    },
    "KIEM_TIEN_XUYEN_VAN": {
        "name": "Kiếm Tiễn Xuyên Vân",
        "count": 700,
        "L_flock": 105.0,
        "R_max": 0.95,
        "v_cruise": 80.0,
        "A_max": 2.6,
        "N_cycles": 3.5,
        "omega_wave": 12.6,
    },
    "HAI_TRIEU_KIEM_VU": {
        "name": "Hải Triều Kiếm Vũ",
        "count": 1800,
        "L_flock": 95.0,
        "R_max": 1.9,
        "v_cruise": 56.0,
        "A_max": 4.5,
        "N_cycles": 2.5,
        "omega_wave": 10.0,
    },
}


def soft_bound_axis(val, half_extent, soft_ratio=0.80):
    inner = half_extent * soft_ratio
    margin = max(1e-4, half_extent - inner)
    if abs(val) <= inner:
        return val
    sign = 1.0 if val >= 0.0 else -1.0
    excess = abs(val) - inner
    return sign * (inner + margin * math.tanh(excess / margin))


def _det_hash(indices):
    x = (indices.astype(np.uint32) + np.uint32(1)) * np.uint32(0x45D9F3B)
    x = (x ^ (x >> np.uint32(16))) * np.uint32(0x45D9F3B)
    x = x ^ (x >> np.uint32(16))
    return (x & np.uint32(0x00FFFFFF)).astype(np.float32) / np.float32(16777216.0)


def _rotate_around_axis(v, axis, theta):
    c = math.cos(theta)
    s = math.sin(theta)
    return v * c + np.cross(axis, v) * s + axis * (float(np.dot(axis, v)) * (1.0 - c))


def _parallel_transport(t_prev, t_curr, n_prev):
    r = np.cross(t_prev, t_curr)
    r_len = float(np.linalg.norm(r))
    if r_len > 1e-5:
        r_unit = r / r_len
        dot_t = max(-1.0, min(1.0, float(np.dot(t_prev, t_curr))))
        phi = math.acos(dot_t)
        n_cand = _rotate_around_axis(n_prev, r_unit, phi)
    else:
        n_cand = n_prev.copy()

    n_cand = n_cand - float(np.dot(n_cand, t_curr)) * t_curr
    n_len = float(np.linalg.norm(n_cand))
    if n_len > 1e-6:
        return (n_cand / n_len).astype(np.float32)

    up = np.array([1.0, 0.0, 0.0], dtype=np.float32) if abs(float(t_curr[1])) > 0.92 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
    fb = np.cross(up, t_curr)
    fb /= np.linalg.norm(fb) + 1e-6
    return fb.astype(np.float32)


def _quat_from_forward_up_batch(fwd, up_hint):
    N = fwd.shape[0]
    right = np.cross(up_hint, fwd)
    r_len = np.linalg.norm(right, axis=1, keepdims=True)
    bad = (r_len[:, 0] < 1e-5)
    if np.any(bad):
        fb_up = np.where(np.abs(fwd[bad, 1:2]) > 0.92, np.array([[1.0, 0.0, 0.0]], dtype=np.float32), np.array([[0.0, 1.0, 0.0]], dtype=np.float32))
        right[bad] = np.cross(fb_up, fwd[bad])
        r_len = np.linalg.norm(right, axis=1, keepdims=True)
    right /= np.maximum(r_len, 1e-6)
    up = np.cross(fwd, right)

    m00, m10, m20 = right[:, 0], right[:, 1], right[:, 2]
    m01, m11, m21 = up[:, 0], up[:, 1], up[:, 2]
    m02, m12, m22 = fwd[:, 0], fwd[:, 1], fwd[:, 2]

    q = np.empty((N, 4), dtype=np.float32)
    trace = m00 + m11 + m22

    c0 = trace > 0.0
    c1 = (~c0) & (m00 > m11) & (m00 > m22)
    c2 = (~c0) & (~c1) & (m11 > m22)
    c3 = (~c0) & (~c1) & (~c2)

    if np.any(c0):
        s = np.sqrt(trace[c0] + 1.0) * 2.0
        q[c0, 3] = 0.25 * s
        q[c0, 0] = (m21[c0] - m12[c0]) / s
        q[c0, 1] = (m02[c0] - m20[c0]) / s
        q[c0, 2] = (m10[c0] - m01[c0]) / s
    if np.any(c1):
        s = np.sqrt(np.maximum(1e-6, 1.0 + m00[c1] - m11[c1] - m22[c1])) * 2.0
        q[c1, 3] = (m21[c1] - m12[c1]) / s
        q[c1, 0] = 0.25 * s
        q[c1, 1] = (m01[c1] + m10[c1]) / s
        q[c1, 2] = (m02[c1] + m20[c1]) / s
    if np.any(c2):
        s = np.sqrt(np.maximum(1e-6, 1.0 + m11[c2] - m00[c2] - m22[c2])) * 2.0
        q[c2, 3] = (m02[c2] - m20[c2]) / s
        q[c2, 0] = (m01[c2] + m10[c2]) / s
        q[c2, 1] = 0.25 * s
        q[c2, 2] = (m12[c2] + m21[c2]) / s
    if np.any(c3):
        s = np.sqrt(np.maximum(1e-6, 1.0 + m22[c3] - m00[c3] - m11[c3])) * 2.0
        q[c3, 3] = (m10[c3] - m01[c3]) / s
        q[c3, 0] = (m02[c3] + m20[c3]) / s
        q[c3, 1] = (m12[c3] + m21[c3]) / s
        q[c3, 2] = 0.25 * s

    q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6)
    return q


def _slerp_batch(q_curr, q_target, alpha):
    dot = np.sum(q_curr * q_target, axis=1)
    flip = dot < 0.0
    qt = np.where(flip[:, None], -q_target, q_target)
    dot = np.abs(dot)

    close = dot > 0.9995
    out = np.empty_like(q_curr)
    if np.any(close):
        out[close] = q_curr[close] + (qt[close] - q_curr[close]) * alpha
    far = ~close
    if np.any(far):
        d_f = np.clip(dot[far], -1.0, 1.0)
        theta0 = np.arccos(d_f)
        theta = theta0 * alpha
        sin_t = np.sin(theta)
        sin_t0 = np.sin(theta0)
        s0 = (np.cos(theta) - d_f * sin_t / sin_t0)[:, None]
        s1 = (sin_t / sin_t0)[:, None]
        out[far] = s0 * q_curr[far] + s1 * qt[far]

    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)
    return out


class DuLongFlock:
    _NEIGHBOR_SHIFTS = np.array(
        [(ox << 24) + (oy << 12) + oz for ox in (-1, 0, 1) for oy in (-1, 0, 1) for oz in (-1, 0, 1)],
        dtype=np.int64,
    )

    def __init__(self, max_swords=10000, initial_count=900):
        self.max_swords = max_swords
        self.M = 200

        self.L_flock = 90.0
        self.R_min = 0.25
        self.R_max = 1.4
        self.sigma_n = 0.60
        self.sigma_b = 1.0
        self.d_min = 0.78
        self.k_sep = 55.0
        self.v_cruise = 65.0
        self.A_max = 3.6
        self.N_cycles = 3.0
        self.omega_wave = 11.2
        self.alpha_sway = 0.30
        self.phi0 = 0.45
        self.kp = 34.0
        self.kv = 8.5
        self.a_max = 340.0
        self.k_bank = 0.15
        self.lambda_rot = 18.0
        self.arena_x = 42.0
        self.arena_y = 23.0
        self.arena_z_min = -20.0
        self.arena_z_max = 12.0
        self.delta_s = self.L_flock / (self.M - 1)

        self.spine_pos = np.zeros((self.M, 3), dtype=np.float32)
        self.spine_T = np.zeros((self.M, 3), dtype=np.float32)
        self.spine_N = np.zeros((self.M, 3), dtype=np.float32)
        self.spine_B = np.zeros((self.M, 3), dtype=np.float32)

        all_idx = np.arange(max_swords, dtype=np.int32)
        self._all_rand = (0.25 + 0.75 * np.sqrt(_det_hash(all_idx))).astype(np.float32)
        self._all_angles = (all_idx.astype(np.float32) * GOLDEN_ANGLE).astype(np.float32)

        self._all_quat = np.zeros((max_swords, 4), dtype=np.float32)
        self._all_quat[:, 3] = 1.0

        self.leader_pos = np.array([0.0, 0.0, -4.0], dtype=np.float32)
        self.leader_vel = np.array([0.0, 0.0, 0.0], dtype=np.float32)
        self.leader_dir = np.array([1.0, 0.0, 0.0], dtype=np.float32)
        self.leader_speed = 0.0
        self.prev_head_T = np.array([1.0, 0.0, 0.0], dtype=np.float32)
        self.head_normal = np.array([0.0, 1.0, 0.0], dtype=np.float32)

        self.configured_n = -1
        self.configured_rmax = -1.0
        self.configure_slots(initial_count)
        self.reset_spine()

    def configure_slots(self, N):
        if self.configured_n == N and self.configured_rmax == self.R_max:
            return
        self.configured_n = N
        self.configured_rmax = self.R_max
        bins = 256
        ub = (np.arange(1, bins + 1, dtype=np.float32) - 0.5) / bins
        rb = self.R_min + (self.R_max - self.R_min) * np.sin(math.pi * np.power(ub, 0.65))
        cdf = np.concatenate(([0.0], np.cumsum(rb * rb, dtype=np.float32)))
        cdf /= max(1e-6, float(cdf[-1]))
        target_f = (np.arange(N, dtype=np.float32) + 0.5) / N
        self.slot_u = np.interp(target_f, cdf, np.linspace(0.0, 1.0, bins + 1, dtype=np.float32)).astype(np.float32)
        self.slot_angle = self._all_angles[:N]
        r_env = self.R_min + (self.R_max - self.R_min) * np.sin(math.pi * np.power(self.slot_u, 0.65))
        self.slot_rad = (r_env * self._all_rand[:N]).astype(np.float32)
        self.slot_rad[0] = 0.0
        self.slot_scale = np.ones(N, dtype=np.float32)
        self.slot_scale[0] = 2.1

    def apply_preset(self, preset_id):
        p = DU_LONG_PRESETS.get(preset_id)
        if not p:
            return None
        self.L_flock = p["L_flock"]
        self.R_max = p["R_max"]
        self.v_cruise = p["v_cruise"]
        self.A_max = p["A_max"]
        self.N_cycles = p["N_cycles"]
        self.omega_wave = p["omega_wave"]
        self.delta_s = self.L_flock / (self.M - 1)
        self.configured_rmax = -1.0
        if self.configured_n > 0:
            self.configure_slots(self.configured_n)
        return p

    def set_target_direction(self, dx, dy, dz):
        length = math.sqrt(dx * dx + dy * dy + dz * dz)
        if length < 1e-5 or not math.isfinite(length):
            return
        if self.leader_speed < 2.5:
            self.leader_dir[:] = [dx / length, dy / length, dz / length]

    def _soft_clamp_point(self, x, y, z):
        z_mid = 0.5 * (self.arena_z_min + self.arena_z_max)
        z_half = 0.5 * (self.arena_z_max - self.arena_z_min)
        return (
            soft_bound_axis(x, self.arena_x, 0.80),
            soft_bound_axis(y, self.arena_y, 0.80),
            z_mid + soft_bound_axis(z - z_mid, z_half, 0.80),
        )

    def reset_spine(self, hx=0.0, hy=0.0, hz=-4.0, dx=1.0, dy=0.0, dz=0.0):
        d = np.array([dx, dy, dz], dtype=np.float32)
        d /= np.linalg.norm(d) + 1e-6
        bx, by, bz = self._soft_clamp_point(hx, hy, hz)
        self.leader_pos[:] = [bx, by, bz]
        self.leader_vel[:] = [0.0, 0.0, 0.0]
        self.leader_speed = 0.0
        self.leader_dir[:] = d
        self.prev_head_T[:] = d

        up = np.array([1.0, 0.0, 0.0], dtype=np.float32) if abs(float(d[1])) > 0.9 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
        n = up - float(np.dot(up, d)) * d
        n /= np.linalg.norm(n) + 1e-6
        self.head_normal[:] = n

        k = np.arange(self.M, dtype=np.float32)[:, None]
        self.spine_pos[:] = self.leader_pos[None, :] - d[None, :] * (k * self.delta_s)
        self.recompute_bishop_frames()

    def seed_from_existing_state(self, vel, fwd, N):
        up = np.tile(np.array([0.0, 1.0, 0.0], dtype=np.float32), (N, 1))
        self._all_quat[:N] = _quat_from_forward_up_batch(fwd, up)

    def _follow_target_with_soft_boundary(self, dt, time_now, tx, ty, tz):
        bx, by, bz = self._soft_clamp_point(tx, ty, tz)
        dx_raw = bx - float(self.leader_pos[0])
        dy_raw = by - float(self.leader_pos[1])
        dz_raw = bz - float(self.leader_pos[2])
        dist = math.sqrt(dx_raw * dx_raw + dy_raw * dy_raw + dz_raw * dz_raw)

        gx, gy, gz = bx, by, bz
        if dist < 1.2:
            gx += math.cos(time_now * 2.2) * 0.65
            gy += math.sin(time_now * 2.9) * 0.65
            gz += math.sin(time_now * 1.7) * 0.35

        vx_g = gx - float(self.leader_pos[0])
        vy_g = gy - float(self.leader_pos[1])
        vz_g = gz - float(self.leader_pos[2])
        g_dist = math.sqrt(vx_g * vx_g + vy_g * vy_g + vz_g * vz_g)

        des_vx, des_vy, des_vz = 0.0, 0.0, 0.0
        if g_dist > 1e-4:
            des_spd = min(self.v_cruise, g_dist * 9.5)
            inv_g = des_spd / g_dist
            des_vx, des_vy, des_vz = vx_g * inv_g, vy_g * inv_g, vz_g * inv_g

        vel_alpha = 1.0 - math.exp(-15.0 * dt)
        self.leader_vel[0] += (des_vx - float(self.leader_vel[0])) * vel_alpha
        self.leader_vel[1] += (des_vy - float(self.leader_vel[1])) * vel_alpha
        self.leader_vel[2] += (des_vz - float(self.leader_vel[2])) * vel_alpha

        l_spd = float(np.linalg.norm(self.leader_vel))
        self.leader_speed = l_spd

        nx_p = float(self.leader_pos[0]) + float(self.leader_vel[0]) * dt
        ny_p = float(self.leader_pos[1]) + float(self.leader_vel[1]) * dt
        nz_p = float(self.leader_pos[2]) + float(self.leader_vel[2]) * dt
        self.leader_pos[:] = self._soft_clamp_point(nx_p, ny_p, nz_p)

        if l_spd > 1.2:
            inv_s = 1.0 / l_spd
            dir_alpha = 1.0 - math.exp(-16.0 * dt)
            fx = float(self.leader_dir[0]) + (float(self.leader_vel[0]) * inv_s - float(self.leader_dir[0])) * dir_alpha
            fy = float(self.leader_dir[1]) + (float(self.leader_vel[1]) * inv_s - float(self.leader_dir[1])) * dir_alpha
            fz = float(self.leader_dir[2]) + (float(self.leader_vel[2]) * inv_s - float(self.leader_dir[2])) * dir_alpha
            f_len = math.sqrt(fx * fx + fy * fy + fz * fz) or 1.0
            self.leader_dir[:] = [fx / f_len, fy / f_len, fz / f_len]

    def _update_spine_arc_length(self):
        ds = self.delta_s
        self.spine_pos[0] = self.leader_pos
        for _ in range(8):
            diff = self.leader_pos - self.spine_pos[1]
            d_step = float(np.linalg.norm(diff))
            if d_step < ds:
                break
            new_node = self.spine_pos[1] + (diff / d_step) * ds
            self.spine_pos[2:] = self.spine_pos[1:-1]
            self.spine_pos[1] = new_node
        self.recompute_bishop_frames()

    def recompute_bishop_frames(self):
        d01 = self.spine_pos[0] - self.spine_pos[1]
        d01_len = float(np.linalg.norm(d01))
        if d01_len > 0.08:
            t0 = (d01 / d01_len).astype(np.float32)
        else:
            t0 = self.leader_dir
        t0x, t0y, t0z = float(t0[0]), float(t0[1]), float(t0[2])
        self.spine_T[0] = (t0x, t0y, t0z)
        n0 = _parallel_transport(self.prev_head_T, t0, self.head_normal)
        self.spine_N[0] = n0
        self.head_normal[:] = n0
        self.prev_head_T[:] = (t0x, t0y, t0z)
        nx, ny, nz = float(n0[0]), float(n0[1]), float(n0[2])
        self.spine_B[0] = (t0y * nz - t0z * ny, t0z * nx - t0x * nz, t0x * ny - t0y * nx)

        diffs = self.spine_pos[:-1] - self.spine_pos[1:]
        lens = np.linalg.norm(diffs, axis=1)
        valid = lens > 1e-6
        t_all = np.empty_like(diffs)
        t_all[valid] = diffs[valid] / lens[valid, None]
        if not np.all(valid):
            for k in range(1, self.M):
                if not valid[k - 1]:
                    t_all[k - 1] = self.spine_T[0] if k == 1 else t_all[k - 2]
        self.spine_T[1:] = t_all

        t_list = t_all.tolist()
        px, py, pz = t0x, t0y, t0z
        n_arr = self.spine_N
        b_arr = self.spine_B
        for k in range(1, self.M):
            tx, ty, tz = t_list[k - 1]
            rx = py * tz - pz * ty
            ry = pz * tx - px * tz
            rz = px * ty - py * tx
            r_len = math.sqrt(rx * rx + ry * ry + rz * rz)
            if r_len > 1e-5:
                rx /= r_len; ry /= r_len; rz /= r_len
                dot_t = max(-1.0, min(1.0, px * tx + py * ty + pz * tz))
                phi = math.acos(dot_t)
                c = math.cos(phi); s = math.sin(phi); omc = 1.0 - c
                d_rn = rx * nx + ry * ny + rz * nz
                cx = ry * nz - rz * ny; cy = rz * nx - rx * nz; cz = rx * ny - ry * nx
                nx2 = nx * c + cx * s + rx * d_rn * omc
                ny2 = ny * c + cy * s + ry * d_rn * omc
                nz2 = nz * c + cz * s + rz * d_rn * omc
            else:
                nx2, ny2, nz2 = nx, ny, nz

            d_nt = nx2 * tx + ny2 * ty + nz2 * tz
            nx2 -= d_nt * tx; ny2 -= d_nt * ty; nz2 -= d_nt * tz
            nl = math.sqrt(nx2 * nx2 + ny2 * ny2 + nz2 * nz2)
            if nl > 1e-6:
                nx = nx2 / nl; ny = ny2 / nl; nz = nz2 / nl
            n_arr[k, 0] = nx; n_arr[k, 1] = ny; n_arr[k, 2] = nz
            b_arr[k, 0] = ty * nz - tz * ny
            b_arr[k, 1] = tz * nx - tx * nz
            b_arr[k, 2] = tx * ny - ty * nx
            px, py, pz = tx, ty, tz

    def _sample_spine_batch(self, u):
        M = self.M
        f = np.clip(u, 0.0, 1.0) * (M - 1)
        k1 = np.minimum(M - 2, np.floor(f).astype(np.int32))
        s = (f - k1)[:, None]
        s2 = s * s
        s3 = s2 * s

        k0 = np.maximum(0, k1 - 1)
        k2 = k1 + 1
        k3 = np.minimum(M - 1, k1 + 2)

        p0 = self.spine_pos[k0]
        p1 = self.spine_pos[k1]
        p2 = self.spine_pos[k2]
        p3 = self.spine_pos[k3]
        center = 0.5 * (
            (2.0 * p1)
            + (-p0 + p2) * s
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * s2
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * s3
        )

        T = self.spine_T[k1] + (self.spine_T[k2] - self.spine_T[k1]) * s
        T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-6)

        Nvec = self.spine_N[k1] + (self.spine_N[k2] - self.spine_N[k1]) * s
        Nvec -= np.sum(Nvec * T, axis=1, keepdims=True) * T
        Nvec /= np.maximum(np.linalg.norm(Nvec, axis=1, keepdims=True), 1e-6)

        Bvec = np.cross(T, Nvec)
        return center, T, Nvec, Bvec

    def _sample_wave_points(self, u, time_now):
        center, T, Nvec, Bvec = self._sample_spine_batch(u)
        su = np.clip(u / 0.14, 0.0, 1.0)
        env = (self.A_max * (su * su * (3.0 - 2.0 * su)) * (1.0 - 0.25 * u * u))[:, None]
        phase = (2.0 * math.pi * self.N_cycles * u - self.omega_wave * time_now)[:, None]
        w_pos = center + env * (np.sin(phase) * Nvec + self.alpha_sway * np.cos(phase + self.phi0) * Bvec)
        return w_pos, T, Nvec, Bvec

    def _compute_anisotropic_separation(self, pos, T, N):
        d_min = self.d_min
        d_min_sq = d_min * d_min
        k_sep = self.k_sep

        cell = np.floor(pos / d_min).astype(np.int64) + 1024
        keys = (cell[:, 0] << 24) | (cell[:, 1] << 12) | cell[:, 2]
        order = np.argsort(keys, kind="mergesort")
        s_keys = keys[order]
        s_pos = pos[order]

        t_keys = (keys[:, None] + self._NEIGHBOR_SHIFTS[None, :]).ravel()
        starts = np.searchsorted(s_keys, t_keys, side="left")
        ends = np.searchsorted(s_keys, t_keys, side="right")
        base_i = np.repeat(np.arange(N, dtype=np.int32), 27)

        f_sep = np.zeros((N, 3), dtype=np.float32)
        for slot in range(4):
            cand = starts + slot
            mask = cand < ends
            if not np.any(mask):
                break
            i_idx = base_i[mask]
            j_sorted = cand[mask]
            neq = order[j_sorted] != i_idx
            i_idx = i_idx[neq]
            j_sorted = j_sorted[neq]
            if i_idx.size == 0:
                continue

            diff = pos[i_idx] - s_pos[j_sorted]
            d2 = np.sum(diff * diff, axis=1)
            close = (d2 < d_min_sq) & (d2 > 1e-8)
            if np.any(close):
                ii = i_idx[close]
                df = diff[close]
                d = np.sqrt(d2[close])
                w = 1.0 - d / d_min
                mag = (k_sep * w * w / d)[:, None]
                ti = T[ii]
                d_par = np.sum(df * ti, axis=1, keepdims=True) * ti
                d_perp = df - d_par
                np.add.at(f_sep, ii, (1.35 * d_par + 0.65 * d_perp) * mag)

        return f_sep

    def _apply_anisotropic_lock(self, pos, fwd, N):
        d_min = self.d_min
        lock_dist = d_min * 0.92
        lock_dist_sq = lock_dist * lock_dist

        for _ in range(2):
            cell = np.floor(pos / d_min).astype(np.int64) + 1024
            keys = (cell[:, 0] << 24) | (cell[:, 1] << 12) | cell[:, 2]
            order = np.argsort(keys, kind="mergesort")
            s_keys = keys[order]
            s_pos = pos[order]

            t_keys = (keys[:, None] + self._NEIGHBOR_SHIFTS[None, :]).ravel()
            starts = np.searchsorted(s_keys, t_keys, side="left")
            ends = np.searchsorted(s_keys, t_keys, side="right")
            base_i = np.repeat(np.arange(N, dtype=np.int32), 27)

            dp = np.zeros((N, 3), dtype=np.float32)
            for slot in range(5):
                cand = starts + slot
                mask = cand < ends
                if not np.any(mask):
                    break
                i_idx = base_i[mask]
                j_sorted = cand[mask]
                neq = order[j_sorted] != i_idx
                i_idx = i_idx[neq]
                j_sorted = j_sorted[neq]
                if i_idx.size == 0:
                    continue

                diff = pos[i_idx] - s_pos[j_sorted]
                d2 = np.sum(diff * diff, axis=1)
                close = (d2 < lock_dist_sq) & (d2 > 1e-8)
                if np.any(close):
                    ii = i_idx[close]
                    df = diff[close]
                    d = np.sqrt(d2[close])
                    push = (0.70 * (lock_dist - d) / d)[:, None]
                    fi = fwd[ii]
                    d_par = np.sum(df * fi, axis=1, keepdims=True) * fi
                    d_perp = df - d_par
                    np.add.at(dp, ii, (1.25 * d_par + 0.75 * d_perp) * push)

            dp_mag = np.linalg.norm(dp, axis=1, keepdims=True)
            max_push = lock_dist * 0.90
            dp *= np.minimum(1.0, max_push / np.maximum(dp_mag, 1e-6))
            pos[:] = pos + dp

    def measure_spacing_violation_ratio(self, pos, N, ratio=0.70):
        d_min = self.d_min
        thresh_sq = (ratio * d_min) ** 2
        cell = np.floor(pos / d_min).astype(np.int64) + 1024
        keys = (cell[:, 0] << 24) | (cell[:, 1] << 12) | cell[:, 2]
        order = np.argsort(keys, kind="mergesort")
        s_keys = keys[order]
        s_pos = pos[order]
        violated = np.zeros(N, dtype=bool)

        t_keys = (keys[:, None] + self._NEIGHBOR_SHIFTS[None, :]).ravel()
        starts = np.searchsorted(s_keys, t_keys, side="left")
        ends = np.searchsorted(s_keys, t_keys, side="right")
        base_i = np.repeat(np.arange(N, dtype=np.int32), 27)

        for slot in range(6):
            cand = starts + slot
            mask = cand < ends
            if not np.any(mask):
                break
            i_idx = base_i[mask]
            j_sorted = cand[mask]
            neq = order[j_sorted] != i_idx
            i_idx = i_idx[neq]
            j_sorted = j_sorted[neq]
            if i_idx.size == 0:
                continue
            diff = pos[i_idx] - s_pos[j_sorted]
            d2 = np.sum(diff * diff, axis=1)
            violated[i_idx] |= (d2 < thresh_sq)

        return float(np.sum(violated)) / max(1, N)

    def update(self, dt, time_now, N, pos, vel, fwd, scale, speed, matrices, target_x=0.0, target_y=0.0, target_z=-4.0):
        dt = min(max(dt, 0.001), 0.033)
        self.configure_slots(N)

        self._follow_target_with_soft_boundary(dt, time_now, target_x, target_y, target_z)
        self._update_spine_arc_length()

        w_center, T, Nvec, Bvec = self._sample_wave_points(self.slot_u, time_now)
        eps_u = 0.008
        p_prev, _, _, _ = self._sample_wave_points(np.maximum(0.0, self.slot_u - eps_u), time_now)
        p_next, _, _, _ = self._sample_wave_points(np.minimum(1.0, self.slot_u + eps_u), time_now)
        t_wave = p_prev - p_next
        t_wave /= np.maximum(np.linalg.norm(t_wave, axis=1, keepdims=True), 1e-5)

        off_n = (self.slot_rad * self.sigma_n * np.cos(self.slot_angle))[:, None]
        off_b = (self.slot_rad * self.sigma_b * np.sin(self.slot_angle))[:, None]
        p_slot = w_center + off_n * Nvec + off_b * Bvec

        f_sep = self._compute_anisotropic_separation(pos, T, N)

        v_des = t_wave * self.leader_speed
        acc = self.kp * (p_slot - pos) + self.kv * (v_des - vel) + f_sep
        a_mag = np.linalg.norm(acc, axis=1, keepdims=True)
        acc *= np.minimum(1.0, self.a_max / np.maximum(a_mag, 1e-6))

        vel[:] = vel + acc * dt
        spd = np.linalg.norm(vel, axis=1, keepdims=True)
        v_max_cap = self.v_cruise * 1.65
        clamped_spd = np.minimum(spd, v_max_cap)
        vel *= clamped_spd / np.maximum(spd, 1e-6)
        speed[:] = clamped_spd[:, 0]
        pos[:] = pos + vel * dt

        # Dual-State Wave Orientation
        s_b = np.clip((clamped_spd[:, 0] - 3.0) / 11.0, 0.0, 1.0)
        vel_blend = (s_b * s_b * (3.0 - 2.0 * s_b))[:, None]
        v_dir = np.where(spd > 0.5, vel / np.maximum(spd, 1e-6), t_wave)
        fwd[:] = vel_blend * v_dir + (1.0 - vel_blend) * t_wave
        fwd /= np.maximum(np.linalg.norm(fwd, axis=1, keepdims=True), 1e-6)

        self._apply_anisotropic_lock(pos, fwd, N)

        a_dot_f = np.sum(acc * fwd, axis=1, keepdims=True)
        a_perp = acc - a_dot_f * fwd
        up_target = Nvec + self.k_bank * a_perp * vel_blend
        up_target /= np.maximum(np.linalg.norm(up_target, axis=1, keepdims=True), 1e-6)

        q_target = _quat_from_forward_up_batch(fwd, up_target)
        rot_alpha = 1.0 - math.exp(-self.lambda_rot * dt)
        q_curr = _slerp_batch(self._all_quat[:N], q_target, rot_alpha)
        self._all_quat[:N] = q_curr

        scale_alpha = 1.0 - math.exp(-10.0 * dt)
        scale[:] = scale + (self.slot_scale - scale) * scale_alpha

        qx, qy, qz, qw = q_curr[:, 0], q_curr[:, 1], q_curr[:, 2], q_curr[:, 3]
        xx, yy, zz = qx * qx, qy * qy, qz * qz
        xy, xz, yz = qx * qy, qx * qz, qy * qz
        wx, wy, wz = qw * qx, qw * qy, qw * qz

        sc = scale
        matrices[:, 0]  = (1.0 - 2.0 * (yy + zz)) * sc
        matrices[:, 1]  = (2.0 * (xy + wz)) * sc
        matrices[:, 2]  = (2.0 * (xz - wy)) * sc
        matrices[:, 3]  = 0.0

        matrices[:, 4]  = (2.0 * (xy - wz)) * sc
        matrices[:, 5]  = (1.0 - 2.0 * (xx + zz)) * sc
        matrices[:, 6]  = (2.0 * (yz + wx)) * sc
        matrices[:, 7]  = 0.0

        matrices[:, 8]  = (2.0 * (xz + wy)) * sc
        matrices[:, 9]  = (2.0 * (yz - wx)) * sc
        matrices[:, 10] = (1.0 - 2.0 * (xx + yy)) * sc
        matrices[:, 11] = 0.0

        matrices[:, 12:15] = pos
        matrices[:, 15] = 1.0
