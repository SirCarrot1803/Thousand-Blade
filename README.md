# ⚔️ Vạn Kiếm Quy Tông (Thousand Blade 3D Sword Swarm)

Ứng dụng mô phỏng & điều khiển bầy đàn lên tới **10.000 thanh kiếm 3D** theo thời gian thực bằng cử chỉ bàn tay qua Webcam (MediaPipe 3D) hoặc Chuột / Bàn phím.

Dự án bao gồm 2 phiên bản song song:
1. **Web App 3D (Khuyên dùng):** Three.js (Dual `InstancedMesh` + `UnrealBloomPass`) & MediaPipe Hands chạy trực tiếp trên trình duyệt ([web_app/](web_app/)).
2. **Python Native GPU (ModernGL):** Render phần cứng OpenGL 4.3 Core với Instanced Shaders, FBO Bloom & OpenCV Worker ([python_app/](python_app/)).

---

## ✨ Điểm nổi bật

- **Đồ họa 3D nền đêm đen (`#000000`) & Tam Sắc Kiếm Khí:**
  - Hệ màu mặc định **Tam Sắc** (`TAM_SAC`): xanh lá nhạt (`#86efac`) chủ đạo, điểm xuyết cam (`#ff8c24`) và vàng (`#fde047`), hỗ trợ chuyển nhanh từng đơn sắc.
  - Sáng viền Fresnel + phát sáng 35% đầu mũi kiếm theo vận tốc và vệt kiếm khí (`TrailSystem`) đồng bộ màu từng thanh kiếm.
- **Nhận diện cử chỉ 3D ổn định:** Làm mượt One-Euro Filter 3D, phân loại liên tục theo góc gập/duỗi khớp ngón, ngưỡng trễ kép (hysteresis) & khóa chống giật frame.
- **Du Long Kiếm Trận lai (Hybrid):** Kết hợp chuyển động bám trực tiếp vị trí đầu ngón trỏ / con trỏ chuột có **biên đàn hồi mềm** (`tanh` ở vùng đệm 20%) với ngoại hình **Dải Sóng Hẹp V2** (`M = 200` đốt, khung Bishop Frame liên tục, khóa khoảng cách bất đẳng hướng).
- **Dashboard hiển thị tên thế kiếm linh hoạt:** Có nút ẩn/hiện trực tiếp trên HUD (`🏷️ Tên Thế`), trong bảng Cài đặt hoặc bằng phím `G`.

---

## 🖐️ Danh sách Thế Kiếm (Cử chỉ 0–5 Ngón)

| Phím | Cử chỉ tay | Thế Kiếm | Mô tả |
| :--- | :--- | :--- | :--- |
| `0` | Nắm đấm (0 ngón) | **Hỗn Nguyên Hộ Thể Trận** | Vạn kiếm phân bố mặt cầu Fibonacci quay 2 trục bọc hộ thân |
| `1` | Kiếm chỉ (1 ngón) | **Du Long Kiếm Trận** | Dải sóng hẹp bám đầu ngón trỏ / chuột với biên đàn hồi mềm |
| `2` | Song chỉ (2 ngón) | **Hỗn Thiên Song Hoàn** | Hai vòng tròn đồng tâm nghiêng `35°` cắt chéo quanh tay |
| `3` | Tam tài (3 ngón) | **Phượng Hoàng Vô Cực** | Quỹ đạo Lemniscate hình `∞` với 2 luồng kiếm chẵn/lẻ ngược chiều |
| `4` | Tứ tượng (4 ngón) | **Thanh Liên Kiếm Trận** | Xoắn ốc góc vàng Phyllotaxis (`137.508°`) nở cánh hoa sen |
| `5` | Mở bàn tay (5 ngón) | **Vạn Kiếm Quy Tông** | Chủ Kiếm `5×` trấn tâm và 12 tầng vòng đồng loạt chĩa mũi theo lòng bàn tay |
| `Space` / Chuột giữa | Đẩy chưởng về camera (từ thế 5 ngón) | **Vạn Kiếm Tề Phát** | Phóng loạt kiếm từ tâm ra biên và tự triệu hồi sau `1.2s` |

---

## 🚀 Cách chạy ứng dụng

### Cách 1: Dùng trình khởi chạy nhanh (Windows)
Nhấp đúp hoặc chạy từ terminal:
```bat
start.bat
```
Sau đó chọn:
- `[1]` Chạy Web App 3D
- `[2]` Chạy App Local ModernGL 3D Native
- `[3]` Chạy Bộ Kiểm Thử Tự Động

### Cách 2: Chạy Web App 3D (Khuyên dùng)
Yêu cầu Python 3 (dùng thư viện chuẩn, không cần cài thêm gói):
```powershell
python serve.py
```
Mở trình duyệt tại:
```text
http://localhost:8000/web_app/index.html
```
> *Lưu ý:* Nếu máy dùng Python 3.12 riêng (`%LOCALAPPDATA%\Programs\Python\Python312\python.exe`), `start.bat` sẽ tự ưu tiên dùng bản đó.

### Cách 3: Chạy bản Python Native GPU (ModernGL)
Cài đặt các thư viện cần thiết (khuyến nghị Python 3.12):
```powershell
pip install numpy pygame moderngl opencv-python mediapipe
```
Khởi chạy từ thư mục gốc:
```powershell
python python_sword_swarm_ar.py
```
*(Nếu môi trường thiếu `mediapipe.solutions.hands` hoặc không có webcam, ứng dụng tự động fallback mượt sang điều khiển bằng chuột & bàn phím.)*

---

## 🎮 Điều khiển & Phím tắt

### Chuột & Camera
- **Di chuyển chuột:** Điều khiển tâm trận pháp / đầu rồng Du Long (khi tắt camera hoặc không thấy tay).
- **Giữ chuột phải + kéo (hoặc `Shift` + di chuyển chuột):** Xoay nghiêng pháp tuyến 3D của trận kiếm.
- **Chuột giữa / `Space`:** Kích hoạt **Vạn Kiếm Tề Phát**.

### Phím tắt Web App
- `0` – `5`: Chuyển nhanh 6 thế kiếm
- `Space`: Vạn Kiếm Tề Phát
- `C`: Bật / Tắt Camera AI
- `M`: Bật / Tắt Âm thanh
- `G`: Ẩn / Hiện Dashboard tên thế kiếm
- `T`: Bật / Tắt vệt kiếm khí (Trails)
- `B`: Bật / Tắt hiệu ứng Bloom
- `D`: Bật / Tắt bảng Debug CV 3D
- `V`: Bật / Tắt khung xương & Bishop Frame (trong thế Du Long)
- `H`: Ẩn / Hiện toàn bộ HUD
- `A`: Bật / Tắt nền Camera AR
- `S`: Chế độ mô phỏng chuột (bỏ qua nhận diện tay)

### Phím tắt bản Python ModernGL
- `0` – `5`, `Space`: Chuyển 6 thế kiếm / Vạn Kiếm Tề Phát
- `F1` / `F2` / `F3`: Chuyển Preset Du Long (*Du Long Phá Lãng* `900`, *Kiếm Tiễn Xuyên Vân* `700`, *Hải Triều Kiếm Vũ* `1800`)
- `Q` / `W` / `E` / `R`: Đổi bảng màu (*Tam Sắc*, *Xanh Lá Nhạt*, *Cam*, *Vàng*)
- `N` / `↑`: Thay đổi mật độ số lượng kiếm
- `B` / `T`: Bật / Tắt Bloom & Vệt kiếm khí
- `Esc`: Thoát

---

## 🧪 Kiểm thử tự động

- **Bộ kiểm thử JavaScript** (Yêu cầu Node.js):
  ```powershell
  node tests/run_all_tests.js
  ```
- **Bộ kiểm thử Python V2** (Yêu cầu `numpy`, `pygame`, `moderngl`):
  ```powershell
  python tests/test_python_v2.py
  ```

---

## 📁 Cấu trúc thư mục

```text
THOUSAND BLADE/
├── web_app/                    # Web App 3D (Three.js + MediaPipe + HUD)
│   ├── index.html
│   ├── css/style.css
│   ├── assets/models/          # Trọng số cử chỉ & model kiếm low-poly
│   └── js/                     # SwarmEngine, DuLongFlock, HandTracker, Shaders/PostFX
├── python_app/                 # Ứng dụng Desktop ModernGL + OpenCV Worker
│   ├── main_moderngl.py
│   ├── swarm_engine.py
│   ├── du_long_flock.py
│   ├── cv_worker.py
│   └── shaders/                # GLSL Vertex & Fragment Shaders
├── ai_training/                # Thu thập dữ liệu landmark & huấn luyện MLP cử chỉ
├── tests/                      # Unit test & Benchmark hiệu năng JS / Python
├── serve.py                    # Web server cục bộ cho web_app
├── python_sword_swarm_ar.py    # Điểm khởi chạy bản ModernGL
├── start.bat                   # Menu khởi chạy nhanh trên Windows
└── .gitignore
```
