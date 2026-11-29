"""
python_app/sword_mesh.py (V2)
Tạo dữ liệu đỉnh 3D Thanh Kiếm Cổ Phong 48 tam giác (Lưỡi vát 4 cạnh + Hộ thủ cánh én + Chuôi lục giác + Đốc bát diện).
Tách mat_id (1.0 = Blade, 0.0 = Guard/Hilt/Pommel) để đổ bóng kim khí & rim glow độc lập.
"""

import numpy as np


def _face_normal(va, vb, vc):
    n = np.cross(vb - va, vc - va)
    norm = np.linalg.norm(n)
    return n / (norm if norm > 1e-6 else 1.0)


def create_sword_mesh_v2(scale=0.85):
    """Trả về mảng float32 interleaved (N_verts, 11): pos(3), normal(3), color(3), mat_id(1), rim_weight(1)."""
    # 1. Blade (12 tam giác, z = 0.0 -> 2.4)
    blade_verts = np.array([
        [0.0, 0.0, 2.4],
        [0.0, 0.036, 1.9],
        [-0.105, 0.0, 1.9],
        [0.105, 0.0, 1.9],
        [0.0, -0.036, 1.9],
        [0.0, 0.045, 0.0],
        [-0.14, 0.0, 0.0],
        [0.14, 0.0, 0.0],
        [0.0, -0.045, 0.0],
    ], dtype=np.float32) * scale

    blade_indices = [
        0, 1, 2,  0, 3, 1,  0, 4, 3,  0, 2, 4,
        1, 5, 6,  1, 6, 2,  1, 3, 7,  1, 7, 5,
        4, 2, 6,  4, 6, 8,  4, 8, 7,  4, 7, 3,
    ]
    blade_rim = [1.0, 0.25, 1.0, 1.0, 0.25, 0.25, 0.95, 0.95, 0.25]
    blade_cols = [
        [1.0, 1.0, 1.0],
        [0.72, 0.78, 0.85], [1.0, 1.0, 1.0], [1.0, 1.0, 1.0], [0.72, 0.78, 0.85],
        [0.65, 0.72, 0.80], [0.95, 0.98, 1.0], [0.95, 0.98, 1.0], [0.65, 0.72, 0.80],
    ]

    rows = []
    for i in range(0, len(blade_indices), 3):
        ia, ib, ic = blade_indices[i], blade_indices[i + 1], blade_indices[i + 2]
        n = _face_normal(blade_verts[ia], blade_verts[ib], blade_verts[ic])
        for idx in (ia, ib, ic):
            p = blade_verts[idx]
            c = blade_cols[idx]
            rows.append([p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], 1.0, blade_rim[idx]])

    # 2. Crossguard + Hilt + Pommel (36 tam giác, mat_id = 0.0)
    guard_gold = [0.76, 0.56, 0.14]
    guard_dark = [0.48, 0.34, 0.08]
    hilt_dark = [0.14, 0.12, 0.11]
    pommel_gold = [0.82, 0.62, 0.16]

    hilt_verts = [
        [0.0, 0.07, 0.11], [0.0, -0.07, 0.11],
        [0.0, 0.065, -0.08], [0.0, -0.065, -0.08],
        [-0.18, 0.04, 0.03], [-0.18, -0.04, 0.03],
        [0.18, 0.04, 0.03], [0.18, -0.04, 0.03],
        [-0.36, 0.0, -0.10], [0.36, 0.0, -0.10],
    ]
    hilt_cols = [guard_dark if idx in (2, 3) else guard_gold for idx in range(10)]
    hilt_indices = [
        0, 2, 4,  2, 8, 4,  1, 5, 3,  3, 5, 8,
        0, 4, 1,  1, 4, 5,  4, 8, 5,  2, 3, 8,
        0, 6, 2,  2, 6, 9,  1, 3, 7,  3, 9, 7,
        0, 1, 6,  1, 7, 6,  6, 7, 9,  2, 9, 3,
    ]

    # Hexagonal hilt (12 tris)
    h_base = len(hilt_verts)
    r_hilt = 0.045
    for z_val in (-0.02, -0.65):
        for s in range(6):
            ang = (s / 6.0) * 2.0 * np.pi
            hilt_verts.append([np.cos(ang) * r_hilt, np.sin(ang) * r_hilt, z_val])
            hilt_cols.append(hilt_dark)
    for s in range(6):
        nxt = (s + 1) % 6
        t0, t1 = h_base + s, h_base + nxt
        b0, b1 = h_base + 6 + s, h_base + 6 + nxt
        hilt_indices.extend([t0, b0, t1, t1, b0, b1])

    # Octahedral pommel (8 tris)
    p_base = len(hilt_verts)
    r_pom = 0.08
    zc = -0.72
    pom_verts = [
        [0.0, 0.0, -0.64], [0.0, 0.0, -0.80],
        [r_pom, 0.0, zc], [0.0, r_pom, zc],
        [-r_pom, 0.0, zc], [0.0, -r_pom, zc],
    ]
    for pv in pom_verts:
        hilt_verts.append(pv)
        hilt_cols.append(pommel_gold)
    pom_tris = [
        0, 2, 3,  0, 3, 4,  0, 4, 5,  0, 5, 2,
        1, 3, 2,  1, 4, 3,  1, 5, 4,  1, 2, 5,
    ]
    hilt_indices.extend([p_base + idx for idx in pom_tris])

    hilt_verts_np = np.array(hilt_verts, dtype=np.float32) * scale
    for i in range(0, len(hilt_indices), 3):
        ia, ib, ic = hilt_indices[i], hilt_indices[i + 1], hilt_indices[i + 2]
        n = _face_normal(hilt_verts_np[ia], hilt_verts_np[ib], hilt_verts_np[ic])
        for idx in (ia, ib, ic):
            p = hilt_verts_np[idx]
            c = hilt_cols[idx]
            rows.append([p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], 0.0, 0.0])

    return np.array(rows, dtype=np.float32)
