"""
python_app/cv_worker.py (V2)
Luồng riêng biệt (Multithreaded Worker) đọc Camera và chạy MediaPipe Hands với:
  - Chấm điểm duỗi ngón tay 3D liên tục s_f in [0, 1] (bất biến góc xoay & tỷ lệ)
  - Ngưỡng trễ kép Hysteresis [0.42, 0.62]
  - Khóa ổn định 2 tầng (Sliding Window 4/5 + Confirmation Debounce 120ms)
  - Bộ lọc One-Euro Filter (f_c_min = 1.2 Hz, beta = 0.04) cho P_hand và n_palm
  - Phát hiện tức thì Vạn Kiếm Tề Phát qua tốc độ tăng dS_hand/dt
"""

import math
import threading
import time


class OneEuroFilter:
    def __init__(self, min_cutoff=1.2, beta=0.04, d_cutoff=1.0):
        self.min_cutoff = min_cutoff
        self.beta = beta
        self.d_cutoff = d_cutoff
        self.x_prev = None
        self.dx_prev = 0.0
        self.t_prev = None

    @staticmethod
    def _alpha(cutoff, dt):
        tau = 1.0 / (2.0 * math.pi * cutoff)
        return 1.0 / (1.0 + tau / dt)

    def filter(self, x, t_ms):
        if self.t_prev is None:
            self.x_prev = x
            self.dx_prev = 0.0
            self.t_prev = t_ms
            return x
        dt = max((t_ms - self.t_prev) / 1000.0, 1e-4)
        self.t_prev = t_ms
        dx = (x - self.x_prev) / dt
        ad = self._alpha(self.d_cutoff, dt)
        edx = ad * dx + (1.0 - ad) * self.dx_prev
        self.dx_prev = edx
        cutoff = self.min_cutoff + self.beta * abs(edx)
        a = self._alpha(cutoff, dt)
        xf = a * x + (1.0 - a) * self.x_prev
        self.x_prev = xf
        return xf

    def reset(self):
        self.x_prev = None
        self.dx_prev = 0.0
        self.t_prev = None


class Vector3Filter:
    def __init__(self, min_cutoff=1.2, beta=0.04):
        self.fx = OneEuroFilter(min_cutoff, beta)
        self.fy = OneEuroFilter(min_cutoff, beta)
        self.fz = OneEuroFilter(min_cutoff, beta)

    def filter(self, x, y, z, t_ms):
        return [self.fx.filter(x, t_ms), self.fy.filter(y, t_ms), self.fz.filter(z, t_ms)]

    def reset(self):
        self.fx.reset()
        self.fy.reset()
        self.fz.reset()


def _clamp(val, lo, hi):
    return lo if val < lo else (hi if val > hi else val)


def _dist3d(a, b, aspect=1.0):
    dx = (a.x - b.x) * aspect
    dy = a.y - b.y
    dz = (getattr(a, "z", 0.0) - getattr(b, "z", 0.0)) * aspect
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def score_finger_3d(lm, mcp_idx, pip_idx, tip_idx, aspect=1.0):
    L0, Lmcp, Lpip, Ltip = lm[0], lm[mcp_idx], lm[pip_idx], lm[tip_idx]
    r_f = _dist3d(Ltip, L0, aspect) / (_dist3d(Lmcp, L0, aspect) + 1e-5)

    u1x = (Lmcp.x - Lpip.x) * aspect
    u1y = Lmcp.y - Lpip.y
    u1z = (getattr(Lmcp, "z", 0.0) - getattr(Lpip, "z", 0.0)) * aspect
    u1_len = math.sqrt(u1x * u1x + u1y * u1y + u1z * u1z) + 1e-5
    u1x /= u1_len; u1y /= u1_len; u1z /= u1_len

    u2x = (Ltip.x - Lpip.x) * aspect
    u2y = Ltip.y - Lpip.y
    u2z = (getattr(Ltip, "z", 0.0) - getattr(Lpip, "z", 0.0)) * aspect
    u2_len = math.sqrt(u2x * u2x + u2y * u2y + u2z * u2z) + 1e-5
    u2x /= u2_len; u2y /= u2_len; u2z /= u2_len

    dot = u1x * u2x + u1y * u2y + u1z * u2z
    c_f = _clamp((-dot - 0.2) / 0.75, 0.0, 1.0)
    r_score = _clamp((r_f - 1.15) / 0.65, 0.0, 1.0)
    return 0.55 * r_score + 0.45 * c_f


def score_thumb_3d(lm, aspect=1.0):
    s_hand = _dist3d(lm[9], lm[0], aspect) + 1e-5
    d_cross = _dist3d(lm[4], lm[17], aspect) / s_hand
    d_index = _dist3d(lm[4], lm[5], aspect) / s_hand
    return 0.6 * _clamp((d_cross - 0.85) / 0.55, 0.0, 1.0) + 0.4 * _clamp((d_index - 0.45) / 0.35, 0.0, 1.0)


def calculate_palm_normal(lm, aspect=1.0, handedness=None):
    v1x = (lm[5].x - lm[0].x) * aspect
    v1y = -(lm[5].y - lm[0].y)
    v1z = -(getattr(lm[5], "z", 0.0) - getattr(lm[0], "z", 0.0)) * aspect

    v2x = (lm[17].x - lm[0].x) * aspect
    v2y = -(lm[17].y - lm[0].y)
    v2z = -(getattr(lm[17], "z", 0.0) - getattr(lm[0], "z", 0.0)) * aspect

    nx = v1y * v2z - v1z * v2y
    ny = v1z * v2x - v1x * v2z
    nz = v1x * v2y - v1y * v2x
    # Frame đã được cv2.flip(frame, 1) trước khi vào MediaPipe nên bàn tay trái
    # (labeled "Left") cần đảo dấu pháp tuyến để luôn hướng +Z về phía camera.
    if handedness == "Left":
        nx, ny, nz = -nx, -ny, -nz
    length = math.sqrt(nx * nx + ny * ny + nz * nz)
    if length < 1e-8:
        return [0.0, 0.0, 1.0]
    return [nx / length, ny / length, nz / length]


def calculate_finger_direction(lm, aspect=1.0, mirrored_input=True, kappa_z=0.33):
    """Directional Finger Steering cho Du Long Kiếm Trận V2: 0.65*(L8-L6) + 0.35*(L8-L5)."""
    if lm is None or len(lm) < 9:
        return [1.0, 0.0, 0.0]
    l5, l6, l8 = lm[5], lm[6], lm[8]
    rx = (0.65 * (l8.x - l6.x) + 0.35 * (l8.x - l5.x)) * aspect
    ry = 0.65 * (l8.y - l6.y) + 0.35 * (l8.y - l5.y)
    rz = (0.65 * (getattr(l8, "z", 0.0) - getattr(l6, "z", 0.0)) + 0.35 * (getattr(l8, "z", 0.0) - getattr(l5, "z", 0.0))) * aspect
    r_len = math.sqrt(rx * rx + ry * ry + rz * rz)
    if r_len < 1e-8:
        return [1.0, 0.0, 0.0]
    dx, dy, dz = rx / r_len, ry / r_len, rz / r_len
    mx = (1.0 if mirrored_input else -1.0) * dx
    my = -dy
    mz = kappa_z * (-dz)
    m_len = math.sqrt(mx * mx + my * my + mz * mz)
    if m_len < 1e-8:
        return [1.0, 0.0, 0.0]
    return [mx / m_len, my / m_len, mz / m_len]


FINGER_COUNT_TO_MODE = [
    "HON_NGUYEN",
    "DU_LONG",
    "SONG_HOAN",
    "PHUONG_HOANG",
    "THANH_LIEN",
    "VAN_KIEM_QUY_TONG",
]


class GestureEngine3D:
    def __init__(self, window_size=5, vote_threshold=4, debounce_ms=120.0):
        self.window_size = window_size
        self.vote_threshold = vote_threshold
        self.debounce_ms = debounce_ms
        self.finger_scores = [0.0] * 5
        self.finger_states = [0] * 5
        self.history = []
        self.pending_candidate = None
        self.pending_since = 0.0
        self.first_seen_time = {}
        self.active_formation = "IDLE"
        self.palm_push_until = 0.0

    def update(self, lm, aspect=1.0, dSdt=0.0, now_ms=None):
        if now_ms is None:
            now_ms = time.perf_counter() * 1000.0
        if lm is None:
            self.finger_scores = [0.0] * 5
            self.finger_states = [0] * 5
            return self._lock("IDLE", now_ms)

        self.finger_scores[0] = score_thumb_3d(lm, aspect)
        self.finger_scores[1] = score_finger_3d(lm, 5, 6, 8, aspect)
        self.finger_scores[2] = score_finger_3d(lm, 9, 10, 12, aspect)
        self.finger_scores[3] = score_finger_3d(lm, 13, 14, 16, aspect)
        self.finger_scores[4] = score_finger_3d(lm, 17, 18, 20, aspect)

        for i in range(5):
            if self.finger_states[i] == 0 and self.finger_scores[i] >= 0.62:
                self.finger_states[i] = 1
            elif self.finger_states[i] == 1 and self.finger_scores[i] <= 0.42:
                self.finger_states[i] = 0

        open_count = sum(self.finger_states)
        candidate = FINGER_COUNT_TO_MODE[min(5, max(0, open_count))]

        if dSdt > 0.36 and (self.active_formation == "VAN_KIEM_QUY_TONG" or open_count >= 4):
            self.palm_push_until = now_ms + 1300.0
            self.active_formation = "VAN_KIEM_TE_PHAT"
            self.pending_candidate = "VAN_KIEM_TE_PHAT"
            self.pending_since = now_ms
            self.history = ["VAN_KIEM_TE_PHAT"] * self.window_size
            return self.active_formation

        if now_ms < self.palm_push_until and self.active_formation == "VAN_KIEM_TE_PHAT":
            return "VAN_KIEM_TE_PHAT"

        return self._lock(candidate, now_ms)

    def _lock(self, candidate, now_ms):
        if candidate != self.active_formation and candidate not in self.first_seen_time:
            self.first_seen_time[candidate] = now_ms
        for k in list(self.first_seen_time.keys()):
            if k != candidate and k not in self.history:
                del self.first_seen_time[k]

        self.history.append(candidate)
        if len(self.history) > self.window_size:
            self.history.pop(0)

        counts = {}
        top_mode = candidate
        top_count = 0
        for m in self.history:
            counts[m] = counts.get(m, 0) + 1
            if counts[m] > top_count:
                top_count = counts[m]
                top_mode = m

        has_majority = (
            top_count >= self.vote_threshold
            if len(self.history) >= self.window_size
            else (top_count >= min(self.vote_threshold, len(self.history)) and len(self.history) >= 4)
        )
        if has_majority:
            if self.pending_candidate != top_mode:
                self.pending_candidate = top_mode
                self.pending_since = self.first_seen_time.get(top_mode, now_ms)
            if (now_ms - self.pending_since) >= self.debounce_ms:
                self.active_formation = top_mode
                self.first_seen_time.clear()
        elif self.pending_candidate != top_mode:
            self.pending_candidate = None
            self.pending_since = now_ms

        return self.active_formation


class CVWorker(threading.Thread):
    def __init__(self, callback=None):
        super().__init__(daemon=True)
        self.callback = callback
        self.running = False
        self.gesture_engine = GestureEngine3D()
        self.filter_palm = Vector3Filter(1.2, 0.04)
        self.filter_tip = Vector3Filter(1.2, 0.04)
        self.filter_normal = Vector3Filter(1.2, 0.04)
        self.filter_finger_dir = Vector3Filter(2.2, 0.08)
        self.finger_deadzone_cos = math.cos(math.radians(2.5))
        self.prev_finger_dir = None
        self.scale_filter = OneEuroFilter(2.5, 0.05)
        self.last_scale = None
        self.last_scale_t = 0.0
        self.latest_data = {
            "mode": "IDLE",
            "target": [0.0, 0.0, 0.0],
            "normal": [0.0, 0.0, 1.0],
            "finger_dir": [1.0, 0.0, 0.0],
            "num_hands": 0,
        }

    def run(self):
        self.running = True
        try:
            import cv2
            import mediapipe as mp
        except ImportError:
            print("[CVWorker V2] Thiếu OpenCV/MediaPipe. Chạy ở chế độ Mouse/Keyboard Fallback.")
            self._run_simulation()
            return

        if not hasattr(mp, "solutions") or not hasattr(mp.solutions, "hands"):
            print("[CVWorker V2] Gói mediapipe hiện tại chỉ có Tasks API (thiếu mp.solutions.hands). Chạy Mouse/Keyboard Fallback.")
            self._run_simulation()
            return

        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            print("[CVWorker V2] Không thể kết nối Webcam. Chạy ở chế độ Mouse/Keyboard Fallback.")
            self._run_simulation()
            return

        mp_hands = mp.solutions.hands
        hands = mp_hands.Hands(
            max_num_hands=1,
            model_complexity=1,
            min_detection_confidence=0.65,
            min_tracking_confidence=0.6,
        )

        while self.running and cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                time.sleep(0.01)
                continue

            h_img, w_img = frame.shape[:2]
            aspect = w_img / max(1.0, float(h_img))
            frame = cv2.flip(frame, 1)
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            results = hands.process(rgb)
            now_ms = time.perf_counter() * 1000.0

            if results.multi_hand_landmarks:
                lm = results.multi_hand_landmarks[0].landmark
                world_lm = (
                    results.multi_hand_world_landmarks[0].landmark
                    if getattr(results, "multi_hand_world_landmarks", None)
                    else None
                )
                handedness = (
                    results.multi_handedness[0].classification[0].label
                    if getattr(results, "multi_handedness", None)
                    else "Right"
                )

                raw_scale = _dist3d(lm[9], lm[0], aspect)
                smooth_scale = self.scale_filter.filter(raw_scale, now_ms)
                dSdt = 0.0
                if self.last_scale is not None and self.last_scale_t > 0.0:
                    dt = max((now_ms - self.last_scale_t) / 1000.0, 0.008)
                    dSdt = (smooth_scale - self.last_scale) / dt
                self.last_scale = smooth_scale
                self.last_scale_t = now_ms

                score_lm = world_lm if world_lm is not None else lm
                score_aspect = 1.0 if world_lm is not None else aspect
                mode = self.gesture_engine.update(score_lm, score_aspect, dSdt, now_ms)

                # Lưu ý: frame đã cv2.flip(frame, 1) nên không cần 1.0 - x nữa
                p_ref = lm[8] if mode == "DU_LONG" else lm[9]
                raw_x = (p_ref.x - 0.5) * 96.0
                raw_y = -(p_ref.y - 0.5) * 60.0
                raw_z = -(getattr(p_ref, "z", 0.0)) * 60.0

                filt = self.filter_tip if mode == "DU_LONG" else self.filter_palm
                sx, sy, sz = filt.filter(raw_x, raw_y, raw_z, now_ms)

                raw_n = calculate_palm_normal(score_lm, score_aspect, handedness)
                snx, sny, snz = self.filter_normal.filter(raw_n[0], raw_n[1], raw_n[2], now_ms)
                n_len = math.sqrt(snx * snx + sny * sny + snz * snz) or 1.0

                raw_fd = calculate_finger_direction(score_lm, score_aspect, mirrored_input=True, kappa_z=0.33)
                fx, fy, fz = self.filter_finger_dir.filter(raw_fd[0], raw_fd[1], raw_fd[2], now_ms)
                fd_len = math.sqrt(fx * fx + fy * fy + fz * fz) or 1.0
                smooth_fd = [fx / fd_len, fy / fd_len, fz / fd_len]
                if self.prev_finger_dir is not None:
                    dot_fd = (
                        smooth_fd[0] * self.prev_finger_dir[0]
                        + smooth_fd[1] * self.prev_finger_dir[1]
                        + smooth_fd[2] * self.prev_finger_dir[2]
                    )
                    if dot_fd > self.finger_deadzone_cos:
                        smooth_fd = self.prev_finger_dir
                    else:
                        self.prev_finger_dir = smooth_fd
                else:
                    self.prev_finger_dir = smooth_fd

                self.latest_data = {
                    "mode": mode,
                    "target": [sx, sy, sz],
                    "normal": [snx / n_len, sny / n_len, snz / n_len],
                    "finger_dir": smooth_fd,
                    "num_hands": len(results.multi_hand_landmarks),
                }
            else:
                self.gesture_engine.update(None, 1.0, 0.0, now_ms)
                self.filter_palm.reset()
                self.filter_tip.reset()
                self.filter_normal.reset()
                self.filter_finger_dir.reset()
                self.prev_finger_dir = None
                self.scale_filter.reset()
                self.last_scale = None
                self.latest_data["num_hands"] = 0
                self.latest_data["mode"] = self.gesture_engine.active_formation

            if self.callback:
                self.callback(self.latest_data)

            time.sleep(0.015)

        cap.release()

    def _run_simulation(self):
        while self.running:
            time.sleep(0.05)

    def stop(self):
        self.running = False
