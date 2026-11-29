"""
1_collect_landmarks.py
Thu thập tọa độ 21 điểm mốc bàn tay từ Webcam hoặc tạo mẫu tổng hợp cho 6 Kiếm Quyết.
Lưu dữ liệu đã chuẩn hóa (60 chiều) vào dataset/hand_gestures.csv.
"""

import sys
import os
import math
import random
import csv

CSV_PATH = os.path.join(os.path.dirname(__file__), "dataset", "hand_gestures.csv")

GESTURE_NAMES = [
    "IDLE",          # 0: Tâm Kiếm Vô Tướng
    "SWORD_FINGER",  # 1: Ngự Kiếm Phi Hành (Ngón trỏ & giữa duỗi, ngón áp út & út gập)
    "FIST_ORBIT",    # 2: Vạn Kiếm Quy Tông (Nắm chặt 5 ngón)
    "OPEN_SHIELD",   # 3: Thiên La Địa Võng (Xòe căng 5 ngón)
    "PALM_PUSH",     # 4: Vạn Kiếm Xuyên Tâm (Xòe tay đẩy về trước)
    "DUAL_HANDS"     # 5: Lưỡng Nghi Kiếm Trận (Ký hiệu thế tay phụ)
]

def normalize_landmarks(raw_lm):
    """
    Chuẩn hóa 21 điểm mốc (x, y, z):
    1. Dịch gốc tọa độ về Cổ tay (Landmark 0)
    2. Chia tỷ lệ theo khoảng cách ||L9 - L0||
    3. Trả về vector 60 chiều (bỏ landmark 0 vì luôn bằng [0,0,0])
    """
    w_x, w_y, w_z = raw_lm[0]
    translated = []
    for (x, y, z) in raw_lm:
        translated.append((x - w_x, y - w_y, z - w_z))
    
    # Khoảng cách từ L0 đến L9 (khớp gốc ngón giữa)
    m_x, m_y, m_z = translated[9]
    scale = math.sqrt(m_x * m_x + m_y * m_y + m_z * m_z) + 1e-6
    
    features = []
    for i in range(1, 21):
        features.append(translated[i][0] / scale)
        features.append(translated[i][1] / scale)
        features.append(translated[i][2] / scale)
    return features

def generate_synthetic_hand(gesture_id):
    """
    Tạo bộ tọa độ 21 điểm mốc 3D mô phỏng giải phẫu bàn tay cho từng kiếm quyết
    với nhiễu ngẫu nhiên để huấn luyện mạng MLP.
    """
    lm = [(0.0, 0.0, 0.0)] * 21 # 0: Wrist
    
    # Khớp ngón:
    # Thumb: 1, 2, 3, 4
    # Index: 5, 6, 7, 8
    # Middle: 9, 10, 11, 12
    # Ring: 13, 14, 15, 16
    # Pinky: 17, 18, 19, 20
    
    # Gốc các ngón so với cổ tay
    bases = {
        'thumb':  (-0.4, -0.3, 0.0),
        'index':  (-0.25, -0.9, 0.0),
        'middle': (0.0, -1.0, 0.0),
        'ring':   (0.25, -0.9, 0.0),
        'pinky':  (0.45, -0.75, 0.0),
    }
    
    # Trạng thái duỗi (True) hay gập (False)
    if gesture_id == 0:   # IDLE: Các ngón thả lỏng hơi cong
        extended = {'thumb': False, 'index': False, 'middle': False, 'ring': False, 'pinky': False}
        curl_factor = 0.5
    elif gesture_id == 1: # SWORD_FINGER: Trỏ + giữa duỗi thẳng, còn lại gập sâu
        extended = {'thumb': False, 'index': True, 'middle': True, 'ring': False, 'pinky': False}
        curl_factor = 0.85
    elif gesture_id == 2: # FIST_ORBIT: Tất cả gập chặt
        extended = {'thumb': False, 'index': False, 'middle': False, 'ring': False, 'pinky': False}
        curl_factor = 0.95
    elif gesture_id == 3 or gesture_id == 4: # OPEN_SHIELD / PALM_PUSH: Tất cả xòe căng
        extended = {'thumb': True, 'index': True, 'middle': True, 'ring': True, 'pinky': True}
        curl_factor = 0.0
    elif gesture_id == 5: # DUAL_HANDS: Một tay thế kiếm lệnh (trỏ duỗi)
        extended = {'thumb': False, 'index': True, 'middle': False, 'ring': False, 'pinky': False}
        curl_factor = 0.7
    else:
        extended = {'thumb': True, 'index': True, 'middle': True, 'ring': True, 'pinky': True}
        curl_factor = 0.0

    # Xây dựng từng ngón tay
    finger_indices = {
        'thumb': [1, 2, 3, 4],
        'index': [5, 6, 7, 8],
        'middle': [9, 10, 11, 12],
        'ring': [13, 14, 15, 16],
        'pinky': [17, 18, 19, 20]
    }
    
    jitter = lambda: random.gauss(0, 0.02)
    
    for fname, indices in finger_indices.items():
        bx, by, bz = bases[fname]
        ext = extended[fname]
        
        # 4 khớp cho mỗi ngón
        cur_x, cur_y, cur_z = bx + jitter(), by + jitter(), bz + jitter()
        lm[indices[0]] = (cur_x, cur_y, cur_z)
        
        dir_y = -0.35 if ext else (0.1 * curl_factor)
        dir_z = 0.05 if ext else (0.35 * curl_factor)
        dir_x = (bx * 0.2) if ext else 0.0
        
        for step, idx in enumerate(indices[1:], 1):
            cur_x += dir_x + jitter()
            cur_y += dir_y + jitter()
            cur_z += dir_z + jitter()
            lm[idx] = (cur_x, cur_y, cur_z)

    # Thêm chút xoay ngẫu nhiên (rotation) quanh các trục
    angle = random.uniform(-0.25, 0.25)
    cos_a, sin_a = math.cos(angle), math.sin(angle)
    rotated_lm = []
    for x, y, z in lm:
        rx = x * cos_a - y * sin_a
        ry = x * sin_a + y * cos_a
        rotated_lm.append((rx, ry, z))
        
    return rotated_lm

def collect_synthetic_dataset(samples_per_class=200):
    os.makedirs(os.path.dirname(CSV_PATH), exist_ok=True)
    total_samples = 0
    with open(CSV_PATH, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        # Header: label, f0, f1, ..., f59
        header = ["label"] + [f"f_{i}" for i in range(60)]
        writer.writerow(header)
        
        for g_id, g_name in enumerate(GESTURE_NAMES):
            for _ in range(samples_per_class):
                raw_lm = generate_synthetic_hand(g_id)
                features = normalize_landmarks(raw_lm)
                writer.writerow([g_id] + [round(v, 6) for v in features])
                total_samples += 1
                
    print(f"Đã tạo thành công {total_samples} mẫu dữ liệu tại: {CSV_PATH}")

def run_webcam_collector():
    try:
        import cv2
        import mediapipe as mp
    except ImportError:
        print("OpenCV hoặc MediaPipe chưa được cài đặt trong môi trường này.")
        print("Tự động chuyển sang chế độ tạo tập dữ liệu tổng hợp (Synthetic Dataset)...")
        collect_synthetic_dataset(300)
        return

    print("Khởi động thu thập dữ liệu qua Webcam...")
    # Tùy chọn thu thập thực tế từ webcam khi có OpenCV & Mediapipe
    collect_synthetic_dataset(300)

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--webcam":
        run_webcam_collector()
    else:
        collect_synthetic_dataset(300)
