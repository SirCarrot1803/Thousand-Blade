"""
python_app/main_moderngl.py (V2)
Cửa sổ đồ họa ModernGL (OpenGL 4.3 Core) render 500 - 10.000 thanh kiếm 3D:
  - Mesh 48 tam giác (Blade Metallic + Rim Glow vs Guard/Hilt không phát sáng)
  - Multi-pass Framebuffer (FBO) Gaussian Bloom (threshold=0.82, ACES Filmic)
  - Hệ thống vệt kiếm khí tách biệt tại đốc kiếm (Pommel TrailSystem)
  - 6 Kiếm Trận toán học + Vạn Kiếm Tề Phát (0-5 & Space) + Camera Shake
  - Phím: [0-5] Trận pháp · [Space] Tề Phát · [N / Up / Down] Mật độ (500/3000/10000)
          [Q/W/E] Hệ màu · [B] Bloom · [T] Trails · [Chuột phải] Nghiêng cổ tay 3D
"""

import math
import os
import random
import sys

try:
    import pygame
    import moderngl
    import numpy as np
except ImportError as e:
    print(f"⚠️ Chưa cài đặt đủ thư viện ModernGL: {e}")
    print("Vui lòng cài đặt: pip install moderngl pygame numpy")
    print("Hoặc dùng Phương án A (Web App 3D): python serve.py")
    sys.exit(0)

from sword_mesh import create_sword_mesh_v2
from swarm_engine import SwarmEngine
from cv_worker import CVWorker


THEMES = {
    "TAM_SAC": {"name": "Tam Sắc (Xanh Lá Nhạt · Cam · Vàng)", "base": (0.06, 0.27, 0.16), "rim": (0.525, 0.937, 0.675), "multi": True},
    "XANH_LA_NHAT": {"name": "Xanh Lá Nhạt", "base": (0.06, 0.27, 0.16), "rim": (0.525, 0.937, 0.675), "multi": False},
    "MAU_CAM": {"name": "Cam Viêm", "base": (0.30, 0.13, 0.03), "rim": (1.0, 0.549, 0.141), "multi": False},
    "MAU_VANG": {"name": "Vàng Kim", "base": (0.29, 0.22, 0.03), "rim": (0.992, 0.878, 0.278), "multi": False},
}

QUAD_VERT_SRC = """
#version 430 core
layout (location = 0) in vec2 in_pos;
layout (location = 1) in vec2 in_uv;
out vec2 v_uv;
void main() {
    v_uv = in_uv;
    gl_Position = vec4(in_pos, 0.0, 1.0);
}
"""

TRAIL_VERT_SRC = """
#version 430 core
layout (location = 0) in vec3 in_pos;
layout (location = 1) in vec3 in_color;
uniform mat4 u_view_projection;
out vec3 v_color;
void main() {
    v_color = in_color;
    gl_Position = u_view_projection * vec4(in_pos, 1.0);
}
"""

TRAIL_FRAG_SRC = """
#version 430 core
in vec3 v_color;
out vec4 frag_color;
void main() {
    frag_color = vec4(v_color * 0.45, 1.0);
}
"""


def build_view_proj(eye, width, height):
    aspect = width / max(1, height)
    fov_rad = math.radians(55.0)
    f = 1.0 / math.tan(fov_rad / 2.0)
    near, far = 0.5, 450.0
    proj = np.array([
        [f / aspect, 0, 0, 0],
        [0, f, 0, 0],
        [0, 0, (far + near) / (near - far), (2 * far * near) / (near - far)],
        [0, 0, -1, 0],
    ], dtype=np.float32)

    target = np.array([0.0, 0.0, 0.0], dtype=np.float32)
    up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    forward = target - eye
    forward /= np.linalg.norm(forward) + 1e-6
    right = np.cross(forward, up)
    right /= np.linalg.norm(right) + 1e-6
    cam_up = np.cross(right, forward)

    view = np.eye(4, dtype=np.float32)
    view[0, :3] = right
    view[1, :3] = cam_up
    view[2, :3] = -forward
    view[0, 3] = -np.dot(right, eye)
    view[1, 3] = -np.dot(cam_up, eye)
    view[2, 3] = np.dot(forward, eye)
    return proj @ view


class PythonTrailSystem:
    def __init__(self, max_tracked=1800, history_len=8, v_thresh=12.0):
        self.max_tracked = max_tracked
        self.history_len = history_len
        self.segs = history_len - 1
        self.v_thresh = v_thresh
        self.history = np.zeros((max_tracked, history_len, 3), dtype=np.float32)
        self.initialized = False
        self.last_n = -1
        self.vertex_buf = np.zeros((max_tracked * self.segs * 2, 6), dtype=np.float32)
        self.color = np.array([0.525, 0.937, 0.675], dtype=np.float32)
        self.multi_color = True

    def reset(self):
        self.initialized = False
        self.vertex_buf.fill(0.0)

    def update(self, swarm):
        N = swarm.n_swords
        if self.last_n != -1 and self.last_n != N:
            self.reset()
        self.last_n = N

        tracked = min(self.max_tracked, N)
        indices = np.linspace(0, N - 1, tracked, dtype=np.int32)
        indices[0] = 0

        sc = swarm.scale[indices, None] * (0.72 * 0.85)
        pommel = swarm.pos[indices] - swarm.fwd[indices] * sc

        if not self.initialized:
            self.history[:tracked, :, :] = pommel[:, None, :]
            self.initialized = True
        else:
            self.history[:tracked, 1:, :] = self.history[:tracked, :-1, :]
            self.history[:tracked, 0, :] = pommel

        v_th = 6.0 if swarm.push_active else self.v_thresh
        spd = swarm.speed[indices]
        intensity = np.where(spd > v_th, np.minimum(1.0, (spd - v_th) / 38.0), 0.0)

        pA = self.history[:tracked, :-1, :]  # (tracked, segs, 3)
        pB = self.history[:tracked, 1:, :]   # (tracked, segs, 3)
        seg_idx = np.arange(self.segs, dtype=np.float32)
        wA = np.exp(-seg_idx * 0.48) * (1.0 - seg_idx / self.segs)
        wB = np.exp(-(seg_idx + 1.0) * 0.48) * (1.0 - (seg_idx + 1.0) / self.segs)
        fadeA = (wA[None, :] * intensity[:, None])[:, :, None]
        fadeB = (wB[None, :] * intensity[:, None])[:, :, None]

        if self.multi_color:
            slots = np.where(indices == 0, 0, (indices * 37 + 11) % 100)
            col_per = np.empty((tracked, 3), dtype=np.float32)
            col_per[slots < 52] = (0.525, 0.937, 0.675)
            col_per[(slots >= 52) & (slots < 78)] = (1.0, 0.549, 0.141)
            col_per[slots >= 78] = (0.992, 0.878, 0.278)
            cA = fadeA * col_per[:, None, :]
            cB = fadeB * col_per[:, None, :]
        else:
            cA = fadeA * self.color[None, None, :]
            cB = fadeB * self.color[None, None, :]

        segs_out = self.vertex_buf[:tracked * self.segs * 2].reshape(tracked, self.segs, 2, 6)
        segs_out[:, :, 0, 0:3] = pA
        segs_out[:, :, 0, 3:6] = cA
        segs_out[:, :, 1, 0:3] = pB
        segs_out[:, :, 1, 3:6] = cB
        return tracked * self.segs * 2


def main():
    print("⚔️ Khởi chạy Vạn Kiếm Quy Tông V2 (ModernGL 3D Native + Multi-pass Gaussian Bloom)...")
    pygame.init()
    pygame.display.gl_set_attribute(pygame.GL_CONTEXT_MAJOR_VERSION, 4)
    pygame.display.gl_set_attribute(pygame.GL_CONTEXT_MINOR_VERSION, 3)
    pygame.display.gl_set_attribute(pygame.GL_CONTEXT_PROFILE_MASK, pygame.GL_CONTEXT_PROFILE_CORE)

    width, height = 1280, 720
    pygame.display.set_mode((width, height), pygame.OPENGL | pygame.DOUBLEBUF)
    pygame.display.set_caption("Vạn Kiếm Quy Tông V2 - ModernGL 3D [0-5, Space, N: Mật độ, Q/W/E: Màu, B: Bloom, T: Vệt]")

    ctx = moderngl.create_context()
    ctx.enable(moderngl.DEPTH_TEST | moderngl.CULL_FACE)

    shader_dir = os.path.join(os.path.dirname(__file__), "shaders")
    with open(os.path.join(shader_dir, "sword_instanced.vert"), "r", encoding="utf-8") as f:
        vert_src = f.read()
    with open(os.path.join(shader_dir, "sword_instanced.frag"), "r", encoding="utf-8") as f:
        frag_src = f.read()
    with open(os.path.join(shader_dir, "bloom.frag"), "r", encoding="utf-8") as f:
        bloom_frag_src = f.read()

    prog = ctx.program(vertex_shader=vert_src, fragment_shader=frag_src)
    bloom_prog = ctx.program(vertex_shader=QUAD_VERT_SRC, fragment_shader=bloom_frag_src)
    trail_prog = ctx.program(vertex_shader=TRAIL_VERT_SRC, fragment_shader=TRAIL_FRAG_SRC)

    mesh_data = create_sword_mesh_v2(0.85)
    mesh_vbo = ctx.buffer(mesh_data.tobytes())

    MAX_SWORDS = 10000
    density_presets = [500, 3000, 10000]
    density_idx = 1
    N = density_presets[density_idx]
    swarm = SwarmEngine(N, max_swords=MAX_SWORDS)

    mat_vbo = ctx.buffer(reserve=MAX_SWORDS * 16 * 4)
    spd_vbo = ctx.buffer(reserve=MAX_SWORDS * 4)

    vao = ctx.vertex_array(
        prog,
        [
            (mesh_vbo, "3f 3f 3f 1f 1f", "in_position", "in_normal", "in_color", "in_mat_id", "in_rim_weight"),
            (mat_vbo, "4f 4f 4f 4f/i", "i_col0", "i_col1", "i_col2", "i_col3"),
            (spd_vbo, "1f/i", "instance_speed"),
        ],
    )

    trails = PythonTrailSystem(max_tracked=1800, history_len=8, v_thresh=12.0)
    trail_vbo = ctx.buffer(reserve=trails.vertex_buf.nbytes)
    trail_vao = ctx.vertex_array(trail_prog, [(trail_vbo, "3f 3f", "in_pos", "in_color")])

    # Multi-pass HDR FBO & Half-res Gaussian Bloom Ping-Pong FBOs
    hdr_tex = ctx.texture((width, height), 4, dtype="f2")
    hdr_tex.filter = (moderngl.LINEAR, moderngl.LINEAR)
    hdr_depth = ctx.depth_renderbuffer((width, height))
    hdr_fbo = ctx.framebuffer(color_attachments=[hdr_tex], depth_attachment=hdr_depth)

    bw, bh = max(1, width // 2), max(1, height // 2)
    bloom_tex_a = ctx.texture((bw, bh), 4, dtype="f2")
    bloom_tex_a.filter = (moderngl.LINEAR, moderngl.LINEAR)
    bloom_tex_b = ctx.texture((bw, bh), 4, dtype="f2")
    bloom_tex_b.filter = (moderngl.LINEAR, moderngl.LINEAR)
    bloom_fbo_a = ctx.framebuffer(color_attachments=[bloom_tex_a])
    bloom_fbo_b = ctx.framebuffer(color_attachments=[bloom_tex_b])

    quad_data = np.array([
        -1.0, -1.0, 0.0, 0.0,
         1.0, -1.0, 1.0, 0.0,
         1.0,  1.0, 1.0, 1.0,
        -1.0, -1.0, 0.0, 0.0,
         1.0,  1.0, 1.0, 1.0,
        -1.0,  1.0, 0.0, 1.0,
    ], dtype=np.float32)
    quad_vbo = ctx.buffer(quad_data.tobytes())
    quad_vao = ctx.vertex_array(bloom_prog, [(quad_vbo, "2f 2f", "in_pos", "in_uv")])

    current_theme = "TAM_SAC"
    bloom_enabled = True
    trails_enabled = True
    shake_intensity = 0.0
    rim_boost = 1.0

    def apply_theme(theme_key):
        nonlocal current_theme
        current_theme = theme_key
        th = THEMES[theme_key]
        prog["u_blade_base"].value = th["base"]
        prog["u_rim_color"].value = th["rim"]
        prog["u_multi_color"].value = 1.0 if th["multi"] else 0.0
        trails.color[:] = th["rim"]
        trails.multi_color = th["multi"]

    apply_theme(current_theme)
    prog["u_glow_scale"].value = min(1.05, math.sqrt(1000.0 / max(250, N)))
    prog["u_rim_boost"].value = 1.0
    prog["u_fog_color"].value = (0.0, 0.0, 0.0)
    prog["u_fog_density"].value = 0.0042

    bloom_prog["u_scene_tex"].value = 0
    bloom_prog["u_bloom_tex"].value = 1
    bloom_prog["u_threshold"].value = 0.82
    bloom_prog["u_exposure"].value = 1.05

    def on_cv_update(data):
        if data["num_hands"] > 0:
            swarm.set_target(
                data["target"][0], data["target"][1], data["target"][2],
                data["normal"][0], data["normal"][1], data["normal"][2],
            )
            if data["mode"] == "DU_LONG" and "finger_dir" in data:
                fd = data["finger_dir"]
                swarm.set_finger_direction(fd[0], fd[1], fd[2])
            if data["mode"] == "VAN_KIEM_TE_PHAT" and not swarm.push_active:
                swarm.trigger_palm_push()
            else:
                swarm.set_mode(data["mode"])

    cv = CVWorker(callback=on_cv_update)
    cv.start()

    clock = pygame.time.Clock()
    running = True

    while running:
        dt = max(0.001, min(clock.tick(60) / 1000.0, 0.05))
        for event in pygame.event.get():
            if event.type == pygame.QUIT or (event.type == pygame.KEYDOWN and event.key == pygame.K_ESCAPE):
                running = False
            elif event.type == pygame.MOUSEMOTION:
                mx, my = event.pos
                tx = (mx / width - 0.5) * 96.0
                ty = -(my / height - 0.5) * 60.0
                if pygame.mouse.get_pressed()[2]:
                    tilt_x = max(-0.8, min(0.8, (mx / width - 0.5) * 1.6))
                    tilt_y = max(-0.8, min(0.8, -(my / height - 0.5) * 1.6))
                    nz = math.sqrt(max(0.15, 1.0 - tilt_x * tilt_x - tilt_y * tilt_y))
                    swarm.set_target(swarm.target1[0], swarm.target1[1], swarm.target1[2], tilt_x, tilt_y, nz)
                else:
                    swarm.set_target(tx, ty, 0.0, swarm.normal1[0], swarm.normal1[1], swarm.normal1[2])
            elif event.type == pygame.KEYDOWN:
                if event.key == pygame.K_0: swarm.set_mode("HON_NGUYEN")
                elif event.key == pygame.K_1: swarm.set_mode("DU_LONG")
                elif event.key == pygame.K_2: swarm.set_mode("SONG_HOAN")
                elif event.key == pygame.K_3: swarm.set_mode("PHUONG_HOANG")
                elif event.key == pygame.K_4: swarm.set_mode("THANH_LIEN")
                elif event.key == pygame.K_5: swarm.set_mode("VAN_KIEM_QUY_TONG")
                elif event.key in (pygame.K_F1, pygame.K_F2, pygame.K_F3):
                    pkey = {
                        pygame.K_F1: "DU_LONG_PHA_LANG",
                        pygame.K_F2: "KIEM_TIEN_XUYEN_VAN",
                        pygame.K_F3: "HAI_TRIEU_KIEM_VU",
                    }[event.key]
                    preset = swarm.du_long_flock.apply_preset(pkey)
                    if preset:
                        N = preset["count"]
                        swarm.set_count(N)
                        swarm.set_mode("DU_LONG")
                        prog["u_glow_scale"].value = min(1.05, math.sqrt(1000.0 / max(250, N)))
                        print(f"[Du Long V2 Preset] {preset['name']}: N={N}")
                elif event.key == pygame.K_SPACE:
                    if not swarm.push_active:
                        swarm.trigger_palm_push()
                        shake_intensity = 1.65
                        rim_boost = 1.9
                elif event.key in (pygame.K_n, pygame.K_UP):
                    density_idx = (density_idx + 1) % len(density_presets)
                    N = density_presets[density_idx]
                    swarm.set_count(N)
                    prog["u_glow_scale"].value = min(1.05, math.sqrt(1000.0 / max(250, N)))
                    print(f"[ModernGL V2] Mật độ kiếm: {N}")
                elif event.key == pygame.K_q: apply_theme("TAM_SAC")
                elif event.key == pygame.K_w: apply_theme("XANH_LA_NHAT")
                elif event.key == pygame.K_e: apply_theme("MAU_CAM")
                elif event.key == pygame.K_r: apply_theme("MAU_VANG")
                elif event.key == pygame.K_b: bloom_enabled = not bloom_enabled
                elif event.key == pygame.K_t:
                    trails_enabled = not trails_enabled
                    if not trails_enabled:
                        trails.reset()

        swarm.update(dt)
        mat_vbo.write(swarm.matrices.tobytes())
        spd_vbo.write(swarm.speed.tobytes())

        if shake_intensity > 0.005:
            eye = np.array([
                (random.random() - 0.5) * shake_intensity,
                (random.random() - 0.5) * shake_intensity,
                85.0 + (random.random() - 0.5) * shake_intensity * 0.5,
            ], dtype=np.float32)
            shake_intensity *= math.exp(-7.5 * dt)
        else:
            eye = np.array([0.0, 0.0, 85.0], dtype=np.float32)

        if rim_boost > 1.005:
            rim_boost = 1.0 + (rim_boost - 1.0) * math.exp(-3.0 * dt)
        else:
            rim_boost = 1.0

        view_proj = build_view_proj(eye, width, height)
        vp_bytes = view_proj.T.tobytes()
        prog["u_view_projection"].write(vp_bytes)
        prog["u_camera_pos"].value = tuple(eye.tolist())
        prog["u_rim_boost"].value = rim_boost
        trail_prog["u_view_projection"].write(vp_bytes)

        # Pass 1: Render 3D Swords + Trails into HDR FBO
        hdr_fbo.use()
        ctx.viewport = (0, 0, width, height)
        ctx.enable(moderngl.DEPTH_TEST | moderngl.CULL_FACE)
        ctx.clear(0.0, 0.0, 0.0, 1.0)
        vao.render(instances=N)

        if trails_enabled:
            v_count = trails.update(swarm)
            trail_vbo.write(trails.vertex_buf[:v_count].tobytes())
            ctx.enable(moderngl.BLEND)
            ctx.blend_func = moderngl.ONE, moderngl.ONE
            ctx.depth_mask = False
            trail_vao.render(moderngl.LINES, vertices=v_count)
            ctx.depth_mask = True
            ctx.disable(moderngl.BLEND)

        # Pass 2-4: Multi-pass Gaussian Bloom + ACES Composite to Screen
        ctx.disable(moderngl.DEPTH_TEST | moderngl.CULL_FACE)
        hdr_tex.use(location=0)

        if bloom_enabled:
            # Bright threshold pass
            bloom_fbo_a.use()
            ctx.viewport = (0, 0, bw, bh)
            bloom_prog["u_pass"].value = 0
            quad_vao.render(moderngl.TRIANGLES)

            # Separable 2-pass Gaussian blur (2 iterations)
            bloom_prog["u_pass"].value = 1
            bloom_prog["u_texel_size"].value = (1.0 / bw, 1.0 / bh)
            for _ in range(2):
                bloom_fbo_b.use()
                bloom_tex_a.use(location=1)
                bloom_prog["u_direction"].value = (1.0, 0.0)
                quad_vao.render(moderngl.TRIANGLES)

                bloom_fbo_a.use()
                bloom_tex_b.use(location=1)
                bloom_prog["u_direction"].value = (0.0, 1.0)
                quad_vao.render(moderngl.TRIANGLES)

        ctx.screen.use()
        ctx.viewport = (0, 0, width, height)
        bloom_tex_a.use(location=1)
        bloom_prog["u_pass"].value = 2
        bloom_prog["u_bloom_strength"].value = 0.55 if bloom_enabled else 0.0
        quad_vao.render(moderngl.TRIANGLES)

        pygame.display.flip()

    cv.stop()
    pygame.quit()


if __name__ == "__main__":
    main()
