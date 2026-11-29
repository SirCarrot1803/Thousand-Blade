"""
tests/test_python_v2.py
Kiểm thử cho hệ thống Python 3D V2 (sword_mesh, cv_worker.GestureEngine3D, swarm_engine.SwarmEngine, shaders).
"""

import math
import os
import sys
import unittest
from types import SimpleNamespace

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PYTHON_APP = os.path.join(ROOT, "python_app")
if PYTHON_APP not in sys.path:
    sys.path.insert(0, PYTHON_APP)

import numpy as np
from sword_mesh import create_sword_mesh_v2
from swarm_engine import SwarmEngine
from cv_worker import GestureEngine3D, calculate_palm_normal


def make_hand(flags, rot_z=0.0, scale=1.0):
    pts = [None] * 21
    pts[0] = (0.0, 0.0, 0.0)
    mcp_x = [-0.06, -0.02, 0.02, 0.06]
    mcp_y = [-0.14, -0.15, -0.14, -0.12]
    bases = [5, 9, 13, 17]
    for f in range(4):
        b = bases[f]
        mx, my = mcp_x[f], mcp_y[f]
        pts[b] = (mx, my, 0.0)
        if flags[f + 1]:
            pts[b + 1] = (mx, my - 0.06, 0.0)
            pts[b + 2] = (mx, my - 0.10, 0.0)
            pts[b + 3] = (mx, my - 0.14, 0.0)
        else:
            pts[b + 1] = (mx, my - 0.04, -0.04)
            pts[b + 2] = (mx, my + 0.01, -0.06)
            pts[b + 3] = (mx, my + 0.03, -0.02)

    pts[1] = (-0.05, -0.04, -0.01)
    if flags[0]:
        pts[2] = (-0.09, -0.08, -0.01)
        pts[3] = (-0.14, -0.12, -0.01)
        pts[4] = (-0.18, -0.16, -0.01)
    else:
        pts[2] = (-0.06, -0.07, -0.02)
        pts[3] = (-0.02, -0.10, -0.04)
        pts[4] = (0.02, -0.11, -0.04)

    cz, sz = math.cos(rot_z), math.sin(rot_z)
    out = []
    for x, y, z in pts:
        xr = x * cz - y * sz
        yr = x * sz + y * cz
        out.append(SimpleNamespace(x=0.5 + xr * scale, y=0.5 + yr * scale, z=z * scale))
    return out


class TestPythonV2(unittest.TestCase):
    def test_sword_mesh_v2(self):
        mesh = create_sword_mesh_v2(1.0)
        self.assertEqual(mesh.shape, (48 * 3, 11))
        self.assertFalse(np.isnan(mesh).any())
        z_min, z_max = float(mesh[:, 2].min()), float(mesh[:, 2].max())
        self.assertAlmostEqual(z_max - z_min, 3.2, places=4)
        # Blade mat_id == 1.0 (36 verts), Guard/Hilt == 0.0 (108 verts)
        self.assertEqual(int((mesh[:, 9] > 0.5).sum()), 12 * 3)
        self.assertEqual(int((mesh[:, 9] < 0.5).sum()), 36 * 3)

        # Kiểm tra hướng pháp tuyến hắt ra ngoài (outward CCW) cho cả 48 tam giác
        def check_outward(start_tri, end_tri, center, label):
            for t in range(start_tri, end_tri):
                v = mesh[t * 3 : t * 3 + 3]
                centroid = v[:, :3].mean(axis=0) - np.array(center, dtype=np.float32)
                norm = v[0, 3:6]
                self.assertGreater(float(np.dot(centroid, norm)), 0.0, f"{label} tri {t} inward")

        check_outward(0, 12, (0.0, 0.0, 1.0), "Blade")
        check_outward(12, 28, (0.0, 0.0, 0.0), "Crossguard")
        check_outward(28, 40, (0.0, 0.0, -0.335), "Hilt")
        check_outward(40, 48, (0.0, 0.0, -0.72), "Pommel")

    def test_cv_worker_3d_all_gestures_and_lock(self):
        cases = [
            ([0, 0, 0, 0, 0], "HON_NGUYEN"),
            ([0, 1, 0, 0, 0], "DU_LONG"),
            ([0, 1, 1, 0, 0], "SONG_HOAN"),
            ([0, 1, 1, 1, 0], "PHUONG_HOANG"),
            ([0, 1, 1, 1, 1], "THANH_LIEN"),
            ([1, 1, 1, 1, 1], "VAN_KIEM_QUY_TONG"),
        ]
        for flags, expected in cases:
            eng = GestureEngine3D()
            lm = make_hand(flags, rot_z=math.radians(55), scale=1.8)
            t = 0.0
            mode = "IDLE"
            for _ in range(6):
                mode = eng.update(lm, aspect=1.0, dSdt=0.0, now_ms=t)
                t += 30.0
            self.assertEqual(mode, expected)

        # Palm Push fast path
        eng = GestureEngine3D()
        lm5 = make_hand([1, 1, 1, 1, 1])
        for f in range(6):
            eng.update(lm5, 1.0, 0.0, f * 30.0)
        mode = eng.update(lm5, 1.0, dSdt=0.6, now_ms=196.0)
        self.assertEqual(mode, "VAN_KIEM_TE_PHAT")

        # In make_hand(), thumb is at -X and pinky at +X (flipped selfie LEFT hand -> +Z)
        n_left = calculate_palm_normal(lm5, 1.0, "Left")
        self.assertAlmostEqual(math.sqrt(sum(c * c for c in n_left)), 1.0, places=4)
        self.assertGreater(n_left[2], 0.9, f"Flipped Left palm facing camera must point +Z, got {n_left}")

        # Mirrored X: thumb at +X and pinky at -X (flipped selfie RIGHT hand -> +Z)
        lm_right = [SimpleNamespace(x=1.0 - p.x, y=p.y, z=p.z) for p in lm5]
        n_right = calculate_palm_normal(lm_right, 1.0, "Right")
        self.assertGreater(n_right[2], 0.9, f"Flipped Right palm facing camera must point +Z, got {n_right}")

    def test_swarm_engine_all_formations(self):
        swarm = SwarmEngine(400)
        for mode in ["HON_NGUYEN", "DU_LONG", "SONG_HOAN", "PHUONG_HOANG", "THANH_LIEN", "VAN_KIEM_QUY_TONG"]:
            swarm.set_target(3.0, -2.0, 0.0, 0.3, 0.2, 0.93)
            swarm.set_mode(mode)
            for _ in range(40):
                swarm.update(0.016)
            self.assertFalse(np.isnan(swarm.matrices).any())

        # Hero Sword 5x in VAN_KIEM_QUY_TONG
        for _ in range(80):
            swarm.update(0.016)
        self.assertGreater(float(swarm.scale[0]), 4.8)

        # Palm Push & 1.2s Recall
        swarm.trigger_palm_push()
        self.assertTrue(swarm.push_active)
        for _ in range(120):
            swarm.update(0.02)
        self.assertFalse(swarm.push_active)
        self.assertEqual(swarm.mode, "VAN_KIEM_QUY_TONG")

    def test_shader_files_exist_and_nonempty(self):
        vert_p = os.path.join(PYTHON_APP, "shaders", "sword_instanced.vert")
        frag_p = os.path.join(PYTHON_APP, "shaders", "sword_instanced.frag")
        bloom_p = os.path.join(PYTHON_APP, "shaders", "bloom.frag")
        with open(vert_p, "r", encoding="utf-8") as f:
            vert = f.read()
        with open(frag_p, "r", encoding="utf-8") as f:
            frag = f.read()
        with open(bloom_p, "r", encoding="utf-8") as f:
            bloom = f.read()
        self.assertIn("i_col0", vert)
        self.assertIn("v_mat_id", frag)
        self.assertIn("u_fog_density", frag)
        self.assertIn("aces_filmic", bloom)

    def test_moderngl_offscreen_fbo_bloom_pipeline(self):
        import moderngl
        from main_moderngl import QUAD_VERT_SRC, TRAIL_VERT_SRC, TRAIL_FRAG_SRC, PythonTrailSystem, build_view_proj

        ctx = moderngl.create_standalone_context()
        ctx.enable(moderngl.DEPTH_TEST | moderngl.CULL_FACE)

        shader_dir = os.path.join(PYTHON_APP, "shaders")
        with open(os.path.join(shader_dir, "sword_instanced.vert"), "r", encoding="utf-8") as f:
            vert_src = f.read()
        with open(os.path.join(shader_dir, "sword_instanced.frag"), "r", encoding="utf-8") as f:
            frag_src = f.read()
        with open(os.path.join(shader_dir, "bloom.frag"), "r", encoding="utf-8") as f:
            bloom_frag_src = f.read()

        prog = ctx.program(vertex_shader=vert_src, fragment_shader=frag_src)
        bloom_prog = ctx.program(vertex_shader=QUAD_VERT_SRC, fragment_shader=bloom_frag_src)
        trail_prog = ctx.program(vertex_shader=TRAIL_VERT_SRC, fragment_shader=TRAIL_FRAG_SRC)

        w, h = 320, 180
        mesh_data = create_sword_mesh_v2(0.85)
        mesh_vbo = ctx.buffer(mesh_data.tobytes())
        swarm = SwarmEngine(500, max_swords=1000)
        swarm.set_mode("VAN_KIEM_QUY_TONG")
        for _ in range(10):
            swarm.update(0.016)

        mat_vbo = ctx.buffer(swarm.matrices.tobytes())
        spd_vbo = ctx.buffer(swarm.speed.tobytes())
        vao = ctx.vertex_array(
            prog,
            [
                (mesh_vbo, "3f 3f 3f 1f 1f", "in_position", "in_normal", "in_color", "in_mat_id", "in_rim_weight"),
                (mat_vbo, "4f 4f 4f 4f/i", "i_col0", "i_col1", "i_col2", "i_col3"),
                (spd_vbo, "1f/i", "instance_speed"),
            ],
        )

        trails = PythonTrailSystem(max_tracked=200)
        v_count = trails.update(swarm)
        trail_vbo = ctx.buffer(trails.vertex_buf[:v_count].tobytes())
        trail_vao = ctx.vertex_array(trail_prog, [(trail_vbo, "3f 3f", "in_pos", "in_color")])

        hdr_tex = ctx.texture((w, h), 4, dtype="f2")
        hdr_fbo = ctx.framebuffer(color_attachments=[hdr_tex], depth_attachment=ctx.depth_renderbuffer((w, h)))
        bloom_tex_a = ctx.texture((w // 2, h // 2), 4, dtype="f2")
        bloom_tex_b = ctx.texture((w // 2, h // 2), 4, dtype="f2")
        bloom_fbo_a = ctx.framebuffer(color_attachments=[bloom_tex_a])
        bloom_fbo_b = ctx.framebuffer(color_attachments=[bloom_tex_b])
        out_fbo = ctx.framebuffer(color_attachments=[ctx.texture((w, h), 4)])

        quad = np.array([-1,-1,0,0, 1,-1,1,0, 1,1,1,1, -1,-1,0,0, 1,1,1,1, -1,1,0,1], dtype=np.float32)
        quad_vao = ctx.vertex_array(bloom_prog, [(ctx.buffer(quad.tobytes()), "2f 2f", "in_pos", "in_uv")])

        eye = np.array([0.0, 0.0, 85.0], dtype=np.float32)
        vp = build_view_proj(eye, w, h).T.tobytes()
        prog["u_view_projection"].write(vp)
        prog["u_camera_pos"].value = (0.0, 0.0, 85.0)
        prog["u_blade_base"].value = (0.04, 0.23, 0.30)
        prog["u_rim_color"].value = (0.0, 0.97, 1.0)
        prog["u_glow_scale"].value = 1.0
        prog["u_rim_boost"].value = 1.0
        prog["u_fog_color"].value = (0.016, 0.024, 0.059)
        prog["u_fog_density"].value = 0.0048
        trail_prog["u_view_projection"].write(vp)

        hdr_fbo.use()
        ctx.clear(0.016, 0.024, 0.059, 1.0)
        vao.render(instances=500)
        trail_vao.render(moderngl.LINES, vertices=v_count)

        ctx.disable(moderngl.DEPTH_TEST | moderngl.CULL_FACE)
        hdr_tex.use(location=0)
        bloom_prog["u_scene_tex"].value = 0
        bloom_prog["u_bloom_tex"].value = 1
        bloom_prog["u_threshold"].value = 0.82
        bloom_prog["u_exposure"].value = 1.05
        bloom_prog["u_bloom_strength"].value = 0.55

        bloom_fbo_a.use()
        ctx.viewport = (0, 0, w // 2, h // 2)
        bloom_prog["u_pass"].value = 0
        quad_vao.render(moderngl.TRIANGLES)

        bloom_fbo_b.use()
        bloom_tex_a.use(location=1)
        bloom_prog["u_pass"].value = 1
        bloom_prog["u_texel_size"].value = (2.0 / w, 2.0 / h)
        bloom_prog["u_direction"].value = (1.0, 0.0)
        quad_vao.render(moderngl.TRIANGLES)

        bloom_fbo_a.use()
        bloom_tex_b.use(location=1)
        bloom_prog["u_direction"].value = (0.0, 1.0)
        quad_vao.render(moderngl.TRIANGLES)

        out_fbo.use()
        ctx.viewport = (0, 0, w, h)
        bloom_tex_a.use(location=1)
        bloom_prog["u_pass"].value = 2
        quad_vao.render(moderngl.TRIANGLES)

        pixels = np.frombuffer(out_fbo.read(components=4), dtype=np.uint8).reshape(h, w, 4)
        # Verify swords actually rendered (non-uniform pixels above clear background)
        self.assertGreater(int(pixels[:, :, :3].max()), 80, "ModernGL rendered output has no visible sword highlights")
        ctx.release()

    def test_du_long_directional_ribbon_flock(self):
        from du_long_flock import DU_LONG_PRESETS, soft_bound_axis

        self.assertEqual(soft_bound_axis(15.0, 42.0, 0.80), 15.0)
        bounded = soft_bound_axis(120.0, 42.0, 0.80)
        self.assertTrue(33.6 < bounded < 42.0)

        N = DU_LONG_PRESETS["DU_LONG_PHA_LANG"]["count"]
        swarm = SwarmEngine(N)
        swarm.set_mode("DU_LONG")
        swarm.set_finger_direction(0.8, 0.5, -0.2)
        swarm.du_long_flock.reset_spine(0.0, 0.0, -4.0, 1.0, 0.0, 0.0)
        swarm.set_target(20.0, 9.0, -4.0)
        for _ in range(90):
            swarm.update(0.016)
        err = math.hypot(float(swarm.du_long_flock.leader_pos[0]) - 20.0, float(swarm.du_long_flock.leader_pos[1]) - 9.0)
        self.assertLess(err, 2.0, f"Head did not track target position: err={err:.2f}")

        # Curved sweeping motion + Spacing Audit (< 2%)
        for s in range(120):
            swarm.set_finger_direction(math.cos(s * 0.08), math.sin(s * 0.08), -0.1)
            swarm.set_target(math.sin(s * 0.08) * 26.0, math.cos(s * 0.12) * 14.0, -4.0)
            swarm.update(0.016)
        self.assertFalse(np.isnan(swarm.matrices).any())
        viol_ratio = swarm.du_long_flock.measure_spacing_violation_ratio(swarm.pos, N, 0.70)
        self.assertLess(viol_ratio, 0.02, f"Spacing violation ratio too high: {viol_ratio:.4f}")

        p_before_switch = swarm.pos[0].copy()
        swarm.set_mode("SONG_HOAN")
        for _ in range(20):
            swarm.update(0.016)
        self.assertGreater(float(np.linalg.norm(swarm.pos[0] - p_before_switch)), 0.2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
