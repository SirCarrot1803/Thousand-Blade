# KẾ HOẠCH KỸ THUẬT V2: HỆ THỐNG ĐIỀU KHIỂN VẠN KIẾM QUY TÔNG 3D (CHUẨN HÌNH KHỐI, TRẬN PHÁP & ĐỘ CHÍNH XÁC CV CAO)

---

## 1. CHẨN ĐOÁN NGUYÊN NHÂN THẤT BẠI CỦA BẢN V1 (ROOT CAUSE ANALYSIS)

Trước khi viết lại kiến trúc, cần giải quyết triệt để $4$ lỗi kỹ thuật cốt lõi đã khiến bản V1 chỉ tạo ra **"các đường hoa văn chuyển động"** và **"nhận diện tay kém chính xác"**:

| Vấn đề thực tế ở bản V1 | Nguyên nhân kỹ thuật gốc rễ | Giải pháp khắc phục triệt để ở bản V2 |
| :--- | :--- | :--- |
| **1. Không ra hình thanh kiếm, chỉ giống nét vẽ / hoa văn** | Dùng hình nón đơn (`ConeGeometry`) hoặc vẽ đoạn thẳng 2D (`cv2.polylines`) trên OpenCV; vật liệu phẳng lì không có chắn tay (hộ thủ), chuôi kiếm và không có tương phản sáng-tối. Khi $10.000$ hạt phát sáng cộng dồn (`AdditiveBlending`), toàn bộ bị cháy sáng thành mảng bết trắng. | Dựng **Mesh Thanh Kiếm Cổ Phong 3D đầy đủ bộ phận** (Lưỡi vát 4 cạnh + Sống kiếm + Hộ thủ cánh én + Chuôi + Đốc kiếm). Tách độ phát sáng giữa **Lưỡi kiếm (Metallic + Rim Glow)** và **Chuôi/Hộ thủ (Tối màu/Vàng đồng)** để giữ sắc nét đường viền kiếm (Silhouette). **Loại bỏ hoàn toàn vẽ 2D bằng OpenCV.** |
| **2. Chuyển động hỗn loạn, không thành "Kiếm Trận"** | Chỉ dùng lực hút/đẩy về $1$ điểm duy nhất. Kiếm bị dồn cục, đâm xuyên vào nhau, không có đội hình cụ thể và quay mũi lung tung khi tốc độ giảm về $0$. | Chuyển sang cơ chế **Parametric Formation Targets** (mỗi thanh kiếm $i$ có tọa độ toán học riêng trên Trận Pháp) + **Dual-State Orientation** (khi bay hướng theo vận tốc và nghiêng cánh; khi vào trận tự động chĩa mũi kiếm đồng loạt theo hướng chiến thuật). |
| **3. Nhận diện tay kém ($\approx 60\%$), hay nhảy loạn trạng thái** | Dùng điều kiện 2D thô sơ `tip.y < pip.y`. Hễ nghiêng bàn tay, xoay cổ tay, hoặc đưa tay xa/gần camera là sai hoàn toàn; ngón cái không nhận diện được; không có lọc chống nhiễu theo thời gian. | Thay bằng **Hệ thống chấm điểm 3D bất biến tỷ lệ & góc xoay** (tỷ số khoảng cách 3D chuẩn hóa theo kích thước tay + góc khớp Cosine) + **Ngưỡng trễ kép (Hysteresis)** + **Khóa ổn định 2 tầng (Temporal Consensus)** $\rightarrow$ độ chính xác đạt $> 96\%$. |
| **4. Mất chiều sâu 3D khi hiển thị số lượng lớn** | Tất cả kiếm có kích thước giống hệt nhau và không có lớp tiêu điểm, dẫn đến rối mắt khi lên $5.000 - 10.000$ thực thể. | Áp dụng **Phân tầng Thị giác (Visual Hierarchy)**: $1$ Chủ Kiếm khổng lồ (Hero Sword) + Lớp Cận cảnh sắc nét + Lớp Quần kiếm có suy giảm kích thước & độ sáng theo chiều sâu $Z$ (Depth Fog & Distance Attenuation). |

---

## 2. KIẾN TRÚC ĐỘC LẬP CHUẨN (CHỈ DÙNG RENDER 3D THỰC THỤ)

Để hiển thị đúng hình khối $3D$ của hàng nghìn đến vạn thanh kiếm có đổ bóng, phản xạ kim loại và kiểm tra chiều sâu (`Z-Buffer`), hệ thống **bắt buộc dùng GPU 3D Pipeline**:

| Thành phần | Phương án A: Web App Độc Lập (Khuyên dùng tối đa) | Phương án B: Python Desktop 3D Độc Lập |
| :--- | :--- | :--- |
| **3D Graphics Engine** | **Three.js (WebGL2)** + `EffectComposer` | **ModernGL (OpenGL 4.3 Core)** + `Pygame / GLFW` *(Tuyệt đối không vẽ bằng OpenCV)* |
| **Render $N$ thanh kiếm** | `THREE.InstancedMesh` ($1 - 2$ Draw Calls) | OpenGL `glDrawElementsInstanced` + `VBO/SSBO` |
| **Hiệu ứng Ánh sáng** | `UnrealBloomPass` có ngưỡng cắt (`threshold` $\ge 0.85$) + Custom Rim Shader | Multi-pass Framebuffer (FBO) Gaussian Bloom + PBR Lighting trong GLSL |
| **Thị giác máy tính** | `@mediapipe/tasks-vision` (HandLandmarker chạy WASM/GPU cục bộ) | `mediapipe` Python API chạy trên **Thread riêng biệt** (không block vòng lặp Render) |
| **Tính toán Vật lý** | `Float32Array` (Zero-GC Loop) hoặc WebGL2 GPGPU | **Numba (`@njit(parallel=True)`)** hoặc **GLSL Compute Shader** |
| **Tùy chỉnh Mật độ** | Thanh trượt trực tiếp: $500$ (Siêu nét) $\leftrightarrow 3.000$ (Cân bằng) $\leftrightarrow 10.000$ (Vạn kiếm) | Hỗ trợ mượt $10.000$ kiếm 3D ở $60 - 120\text{ FPS}$ nhờ Numba/Compute Shader |

---

## 3. THIẾT KẾ MÔ HÌNH & VẬT LIỆU THANH KIẾM 3D (SWORD ANATOMY)

Đây là phần quyết định người xem nhìn thấy **"Vạn thanh kiếm"** thay vì **"Vạn đường kẻ sáng"**.

### 3.1. Cấu trúc Hình học Đa Bộ phận (Procedural Low-Poly Xianxia Sword)
Xây dựng thanh kiếm theo tỷ lệ chuẩn kiếm cổ phong (tổng chiều dài chuẩn hóa $L = 3.2$ đơn vị, mũi kiếm hướng theo trục $+Z$, mặt phẳng bản kiếm nằm trên mặt $XZ$):

1. **Lưỡi kiếm (Blade — chiếm $74\%$ chiều dài, từ $z = 0.0$ đến $z = 2.4$):**
   * Mặt cắt ngang hình **thoi 4 cạnh (Diamond Cross-Section)** có đường sống kiếm nổi rõ ở giữa ($y = \pm 0.045$, $x = \pm 0.14$).
   * Thuôn nhẹ dần từ gốc đến $z = 1.9$, sau đó vuốt nhọn sắc về đỉnh mũi kiếm tại $(0, 0, 2.4)$.
   * Việc có sống kiếm vát 2 mái giúp ánh sáng phản xạ khác nhau ở 2 nửa lưỡi kiếm $\rightarrow$ mắt người lập tức nhận ra **kim loại sắc bén có khối 3D**.
2. **Hộ thủ / Chắn tay (Crossguard — tại $z = 0.0$):**
   * Hình cánh én/thoi dẹt mở rộng sang 2 bên theo trục $X$ (chiều rộng $w_g = 0.56$, gấp $4$ lần bề rộng lưỡi kiếm).
   * **Ý nghĩa thị giác:** Hộ thủ tạo thành chữ thập đặc trưng giúp bộ não nhận diện tức thì đó là **thanh kiếm** ngay cả khi thanh kiếm chỉ chiếm $15 - 20$ pixel trên màn hình.
3. **Chuôi kiếm (Hilt — từ $z = -0.65$ đến $z = 0.0$):**
   * Khối lăng trụ lục giác mảnh ($r = 0.045$).
4. **Đốc kiếm (Pommel — tại $z = -0.72$):**
   * Khối bát diện nhỏ ($r = 0.08$) tạo điểm kết thúc cân đối.

> **Tổng ngân sách hình học:** Chỉ khoảng $48 - 64$ tam giác/thanh kiếm. Với $10.000$ thanh kiếm, tổng số tam giác là $\approx 500.000$ tam giác — nằm hoàn toàn trong ngưỡng xử lý mượt $60\text{ FPS}$ của GPU tầm trung hiện đại khi vẽ bằng `InstancedMesh`.

### 3.2. Kỹ thuật Tách Vật liệu & Kiểm soát Bloom (Chống "Cháy Sáng Bết Mảng")
Để $10.000$ thanh kiếm không dính vào nhau thành vệt sáng mù mịt, áp dụng **2 `InstancedMesh` dùng chung 1 bộ Ma trận biến đổi** (hoặc 1 Mesh duy nhất dùng **Vertex Colors + Custom Emissive Attribute**):

* **Vật liệu Lưỡi kiếm (Blade Material):**
  * Base Color tối hơn ánh sáng nền (Xanh ngọc sâu `#0a3b4c` hoặc Vàng đồng tối `#5a3d0c`), `metalness = 0.85`, `roughness = 0.25`.
  * Dùng **Fresnel / Rim Glow** trên mép lưỡi kiếm: chỉ phát sáng mạnh ở **cạnh sắc lưỡi kiếm** (`emissiveIntensity` điều chỉnh động theo vận tốc bay $\Vert{}\vec{v}_i\Vert{}$).
* **Vật liệu Hộ thủ & Chuôi (Guard & Hilt Material):**
  * Vàng cổ / Đồng đen (`#b8860b` / `#1e1b18`), **không phát sáng (`emissive = 0`)**. Điều này tạo độ tương phản đen-vàng-sáng giúp từng thanh kiếm tách bạch rõ ràng ngay cả khi bay sát nhau.
* **Cấu hình `UnrealBloomPass` chuẩn:**
  * `threshold = 0.82` (chỉ các cạnh kiếm tốc độ cao và lõi năng lượng mới phát hào quang, thân kiếm vẫn giữ nguyên chi tiết sắc nét).
  * `strength = 0.55` (vừa đủ tạo tiên khí, không làm nhòe hình kiếm).
  * `radius = 0.35`.
  * **Suy giảm độ sáng theo mật độ:** Khi người dùng tăng số lượng kiếm $N$ từ $1.000 \rightarrow 10.000$, hệ thống tự động giảm tỷ lệ phát sáng theo hệ số $k_{glow} = \sqrt{\frac{1000}{N}}$ và bật **Exponential Fog** để các lớp kiếm ở xa chìm vào không gian sâu thẳm.

---

## 4. HỆ THỐNG THỊ GIÁC MÁY TÍNH & NHẬN DIỆN CỬ CHỈ ĐỘ CHÍNH XÁC CAO ($> 96\%$)

Loại bỏ hoàn toàn logic so sánh $Y$ 2D. Xây dựng bộ nhận diện hình học 3D bất biến với khoảng cách xa/gần và góc xoay bàn tay.

### 4.1. Tiền xử lý & Hệ tọa độ Cục bộ Bàn tay
Từ $21$ điểm mốc 3D $\vec{L}_0, \dots, \vec{L}_{20}$ của MediaPipe (`worldLandmarks` hoặc `landmarks` đã hiệu chỉnh tỷ lệ khung hình):

1. **Kích thước chuẩn bàn tay (Scale Baseline):**
   $$S_{hand} = \Vert{}\vec{L}_9 - \vec{L}_0\Vert{}_2 + 10^{-5}$$
2. **Vector Pháp tuyến Lòng bàn tay ($\vec{n}_{palm}$):**
   Dùng để xoay nghiêng $3D$ toàn bộ trận pháp kiếm theo góc xoay cổ tay người dùng:
   $$\vec{v}_1 = \vec{L}_5 - \vec{L}_0, \quad \vec{v}_2 = \vec{L}_{17} - \vec{L}_0$$
   $$\vec{n}_{palm} = \frac{\vec{v}_1 \times \vec{v}_2}{\Vert{}\vec{v}_1 \times \vec{v}_2\Vert{}_2 + 10^{-5}}$$
3. **Hướng chỉ của bàn tay ($\vec{d}_{hand}$):**
   $$\vec{d}_{hand} = \frac{\vec{L}_9 - \vec{L}_0}{\Vert{}\vec{L}_9 - \vec{L}_0\Vert{}_2}$$

### 4.2. Chấm điểm Duỗi Ngón Tay 3D Liên tục (Continuous 3D Finger Scoring)
Thay vì True/False tức thời, mỗi ngón tay được chấm điểm liên tục $s_f \in [0, 1]$:

* **Với 4 ngón Trỏ, Giữa, Nhẫn, Út** (bộ chỉ số `(mcp, pip, dip, tip)` tương ứng):
  1. *Tỷ số khoảng cách 3D đến cổ tay:*
     $$r_f = \frac{\Vert{}\vec{L}_{tip} - \vec{L}_0\Vert{}_2}{\Vert{}\vec{L}_{mcp} - \vec{L}_0\Vert{}_2 + 10^{-5}}$$
     *(Ngón gập: $r_f \approx 0.95 - 1.15$; ngón duỗi thẳng: $r_f \approx 1.65 - 1.95$).*
  2. *Độ thẳng tại khớp giữa (PIP Joint Cosine):*
     $$\vec{u}_1 = \frac{\vec{L}_{mcp} - \vec{L}_{pip}}{\Vert{}\vec{L}_{mcp} - \vec{L}_{pip}\Vert{}_2}, \quad \vec{u}_2 = \frac{\vec{L}_{tip} - \vec{L}_{pip}}{\Vert{}\vec{L}_{tip} - \vec{L}_{pip}\Vert{}_2}$$
     $$c_f = \text{clamp}\left(\frac{-(\vec{u}_1 \cdot \vec{u}_2) - 0.2}{0.75}, 0, 1\right)$$
     *(Khi ngón thẳng, $\vec{u}_1 \cdot \vec{u}_2 \approx -1 \Rightarrow c_f = 1$; khi gập vuông góc hoặc khép chặt, $c_f \to 0$).*
  3. *Điểm tổng hợp của ngón:*
     $$s_f = 0.55 \cdot \text{clamp}\left(\frac{r_f - 1.15}{0.65}, 0, 1\right) + 0.45 \cdot c_f$$

* **Với Ngón Cái (Thumb — chống lỗi vểnh tự nhiên):**
  Đo đồng thời khoảng cách xuyên lòng bàn tay từ đầu ngón cái ($L_4$) tới khớp gốc ngón út ($L_{17}$) và khoảng cách tách khỏi khớp gốc ngón trỏ ($L_5$), chuẩn hóa theo $S_{hand}$:
  $$d_{cross} = \frac{\Vert{}\vec{L}_4 - \vec{L}_{17}\Vert{}_2}{S_{hand}}, \quad d_{index} = \frac{\Vert{}\vec{L}_4 - \vec{L}_5\Vert{}_2}{S_{hand}}$$
  $$s_{thumb} = 0.6 \cdot \text{clamp}\left(\frac{d_{cross} - 0.85}{0.55}, 0, 1\right) + 0.4 \cdot \text{clamp}\left(\frac{d_{index} - 0.45}{0.35}, 0, 1\right)$$

### 4.3. Ngưỡng Trễ Kép (Hysteresis) & Chống Nhấp Nháy 2 Tầng (Two-Stage Temporal Lock)
Đây là chìa khóa giúp trận pháp **không bao giờ bị giật loạn** khi người dùng chuyển từ thế này sang thế khác:

1. **Hysteresis cho từng ngón tay:**
   * Nếu ngón đang ở trạng thái ĐÓNG (`0`): chỉ chuyển sang MỞ (`1`) khi $s_f \ge 0.62$.
   * Nếu ngón đang ở trạng thái MỞ (`1`): chỉ chuyển sang ĐÓNG (`0`) khi $s_f \le 0.42$.
   * Vùng đệm $(0.42, 0.62)$ giữ nguyên trạng thái trước đó $\rightarrow$ triệt tiêu rung biên.
2. **Tầng 1 — Cửa sổ Bỏ phiếu (Sliding Window Voting):**
   Lưu lịch sử $5$ frame gần nhất; cử chỉ ứng viên phải chiếm tối thiểu $4/5$ phiếu.
3. **Tầng 2 — Thời gian Xác nhận (Confirmation Debounce):**
   Cử chỉ ứng viên phải duy trì ổn định liên tục tối thiểu $120\text{ ms}$ mới chính thức kích hoạt lệnh chuyển Trận Pháp (`activeFormation`). Riêng lệnh **Vạn Kiếm Tề Phát (Palm Push)** kiểm tra trực tiếp vận tốc tăng kích thước tay $\frac{dS_{hand}}{dt} > \theta_{push}$ khi đang ở trạng thái $5$ ngón để phản hồi tức thì ($< 40\text{ ms}$).
4. **Bộ lọc One-Euro Filter cho Tọa độ & Pháp tuyến:**
   Áp dụng độc lập cho tâm điều khiển $\vec{P}_{hand}(t)$ và vector pháp tuyến $\vec{n}_{palm}(t)$ với tham số khởi tạo $f_{c,\min} = 1.2\text{ Hz}$, $\beta = 0.04$ giúp tay đứng yên thì trận kiếm vững như bàn thạch, tay vung nhanh thì kiếm bám sát không có độ trễ.

---

## 5. THIẾT KẾ 6 KIẾM TRẬN & ĐỘNG HỌC THANH KIẾM (FORMATIONS & KINEMATICS)

### 5.1. Bảng 6 Thế Tay Tương Ứng 6 Trận Pháp Chuẩn

| Cử chỉ (Số ngón mở) | Tên Trận Pháp | Cấu trúc Hình học Toán học cho thanh kiếm thứ $i \in [0, N-1]$ | Hướng Mũi Kiếm khi vào trận |
| :--- | :--- | :--- | :--- |
| **0 ngón** *(Nắm đấm)* | **Hỗn Nguyên Hộ Thể Trận** *(Kiếm Cầu)* | Phân bố đều trên mặt cầu bán kính $R$ bằng **Fibonacci Sphere**: $y_i = 1 - \frac{2i}{N-1}$, $r_i = \sqrt{1 - y_i^2}$, $\theta_i = i \cdot \Phi$ ($\Phi = \pi(3 - \sqrt{5})$). Khối cầu tự quay quanh 2 trục với tâm tại nắm tay. | Mũi kiếm nằm tiếp tuyến theo chiều quay quỹ đạo mặt cầu, bọc kín tạo khiên bảo vệ. |
| **1 ngón** *(Ngón trỏ)* | **Du Long Kiếm Trận** *(Rồng Kiếm Uốn Lượn)* | Lưu **Spline History Buffer** gồm $64$ điểm vị trí quá khứ của đầu ngón trỏ. Thanh kiếm $i$ bám theo điểm $u_i = \frac{i}{N}$ dọc đường cong kèm dao động xoắn ốc bán kính nhỏ: $\Delta r_i = A \sin(k \cdot u_i - \omega t)$. | $100\%$ hướng theo vector vận tốc $\vec{v}_i$ và nghiêng thân kiếm (Roll Banking) theo độ cong đường bay. |
| **2 ngón** *(Kiếm Chỉ: Trỏ + Giữa)* | **Hỗn Thiên Song Hoàn** *(Vòng Kiếm Đôi)* | Chia 2 vòng tròn đồng tâm nghiêng $35^\circ$ cắt chéo nhau quay quanh trục đầu kiếm chỉ. Bám sát cực nhạy theo hướng chỉ của 2 ngón tay. | Mũi kiếm xoay tiếp tuyến theo vòng xoay năng lượng, sẵn sàng lao theo hướng chỉ tay. |
| **3 ngón** *(Trỏ + Giữa + Nhẫn)* | **Phượng Hoàng Vô Cực** *(Quỹ đạo $\infty$)* | Quỹ đạo Lemniscate of Bernoulli trên mặt phẳng vuông góc $\vec{n}_{palm}$: $x = \frac{a \cos\tau}{1 + \sin^2\tau}$, $y = \frac{a \sin\tau \cos\tau}{1 + \sin^2\tau}$. Kiếm chẵn/lẻ bay ngược chiều nhau tạo cánh phượng đan xen. | Hướng theo tiếp tuyến quỹ đạo số $8$ với tốc độ cao, tạo vệt sáng chữ $\infty$ sống động. |
| **4 ngón** *(Trỏ $\rightarrow$ Út)* | **Thanh Liên Kiếm Trận** *(Hoa Sen Nở)* | Xoắn ốc **Góc Vàng (Phyllotaxis Spiral)** trên đĩa tròn: $\theta_i = i \cdot 137.508^\circ$, $r_i = c\sqrt{i}$, độ cong cánh hoa $z_i = h \cdot (r_i / R_{\max})^2 \cdot (1 + 0.15\sin\omega t)$. | Mũi kiếm hướng tỏa ra ngoài theo phương bán kính và hơi nâng lên như cánh hoa sen đang nở. |
| **5 ngón** *(Xòe cả bàn tay)* | **Vạn Kiếm Quy Tông** *(Đại Trận Đồng Tâm)* | **Kiếm $i = 0$ là Chủ Kiếm** (phóng to $5\times$) trấn tại tâm lòng bàn tay. $N-1$ thanh kiếm còn lại chia thành $K = 10 - 15$ vòng tròn đồng tâm, **vòng chẵn quay thuận, vòng lẻ quay ngược**, toàn bộ mặt phẳng trận xoay theo $\vec{n}_{palm}$. | **Toàn bộ mũi kiếm chĩa đồng loạt về phía trước (theo hướng $\vec{n}_{palm}$)** tạo áp lực thị giác hùng tráng. |
| **5 ngón + Đẩy tay nhanh** | **Vạn Kiếm Tề Phát** *(Bắn Loạt Phóng Kiếm)* | Kích hoạt xung lực dọc trục $\vec{n}_{palm}$ với độ trễ theo pha từ vòng trong ra vòng ngoài ($\Delta t_i \propto r_i$), sau $1.2\text{ s}$ tự động triệu hồi bay vòng cung quay lại trận pháp. | Chĩa thẳng hướng phóng với vận tốc cực đại, kích hoạt vệt sáng đuôi kiếm và tăng cường Bloom. |

### 5.2. Động lực học Chuyển Trận Mượt & Định hướng Kép (Dual-State Orientation)
Mỗi thanh kiếm $i$ có bộ trạng thái độc lập: Vị trí $\vec{P}_i$, Vận tốc $\vec{V}_i$, và Hướng hiện tại (Quaternion $\mathbf{q}_i$).

1. **Bộ điều khiển Arrival Steering (Hội tụ không bị vọt lố / không rung):**
   Cho $\vec{T}_i(t)$ là tọa độ mục tiêu của thanh kiếm $i$ trên trận pháp hiện tại:
   $$\vec{d}_i = \vec{T}_i(t) - \vec{P}_i, \quad d = \Vert{}\vec{d}_i\Vert{}_2$$
   $$v_{desired} = v_{\max} \cdot \min\left(1, \frac{d}{R_{slow}}\right)$$
   $$\vec{F}_{steer, i} = \text{clampLength}\left(\frac{\vec{d}_i}{d + \epsilon} v_{desired} - \vec{V}_i,\; F_{\max}\right)$$
   $$\vec{V}_i \leftarrow (\vec{V}_i + \vec{F}_{steer, i} \Delta t) \cdot \gamma_{damp}, \quad \vec{P}_i \leftarrow \vec{P}_i + \vec{V}_i \Delta t$$

2. **Hồ sơ Tốc độ theo Trận Pháp (Formation Speed Profiles):**
   Mỗi trận pháp có hệ số $(v_{\max}, F_{\max})$ riêng:
   * Trận hẹp & nhanh (`Phượng Hoàng`, `Du Long`): $F_{\max}$ cao ($3\times - 5\times$) để kiếm bám sát đường cong sắc bén.
   * Trận rộng & uy nghi (`Vạn Kiếm Quy Tông`, `Liên Hoa`): $v_{\max}$ vừa phải, chuyển động có độ trễ tự nhiên (inertia) để thấy từng lớp kiếm lượn vào hàng ngũ.

3. **Công thức Định hướng Kép (Chìa khóa để kiếm không quay mũi lung tung):**
   Tính hệ số pha trộn $\lambda_i \in [0, 1]$ dựa trên khoảng cách đến vị trí trận pháp $d = \Vert{}\vec{T}_i - \vec{P}_i\Vert{}_2$:
   $$\lambda_i = \text{smoothstep}(0.5,\; 6.0,\; d)$$
   * Khi đang bay đường dài ($d > 6.0 \Rightarrow \lambda_i = 1$): Vector mục tiêu hướng mũi kiếm là hướng bay $\hat{F}_{target} = \frac{\vec{V}_i}{\Vert{}\vec{V}_i\Vert{}_2}$, kèm độ nghiêng cánh (Roll) tỷ lệ với gia tốc ngang $\vec{a}_{\perp}$.
   * Khi đã vào hàng ngũ trận pháp ($d < 0.5 \Rightarrow \lambda_i = 0$): Vector mục tiêu hướng mũi kiếm chuyển mượt sang **hướng chiến thuật của Trận Pháp** $\hat{F}_{formation, i}$ (ví dụ: chĩa thẳng về trước ở thế Vạn Kiếm Quy Tông).
   * Nội suy góc quay mượt bằng **Spherical Linear Interpolation (SLERP)** hoặc damped forward-vector blending:
     $$\hat{F}_i^{(t)} = \text{normalize}\left(\text{lerp}(\hat{F}_i^{(t-1)},\; \text{normalize}(\lambda_i \hat{F}_{vel} + (1 - \lambda_i)\hat{F}_{formation, i}),\; 1 - e^{-12\Delta t})\right)$$

### 5.3. Hệ thống Vệt Kiếm Khí (True Sword Trails)
* **Không dùng `AfterimagePass` cho toàn bộ màn hình** (vì sẽ làm nhòe cả hình dáng lưỡi kiếm thành vệt hoa văn!).
* Thay vào đó, tạo một `LineSegments` hoặc `RibbonMesh` độc lập dành cho $300 - 1.000$ thanh kiếm chủ lực (hoặc toàn bộ kiếm có $\Vert{}\vec{V}_i\Vert{} > v_{thresh}$): mỗi thanh kiếm lưu $6$ điểm lịch sử của **đốc kiếm** ($P_{pommel}$), vẽ dải mảnh mờ dần (`alpha` từ $0.45 \to 0.0$) nối phía sau đuôi kiếm. Kết quả: **thân kiếm phía trước sắc nét hoàn hảo, phía sau kéo dải kiếm khí mảnh bay lượn**.

---

## 6. CẤU TRÚC THƯ MỤC DỰ ÁN (WEB & PYTHON 3D ĐỘC LẬP)

```text
van-kiem-quy-tong-v2/
├── web_standalone/                     # PHƯƠNG ÁN A: WEB 3D ĐỘC LẬP (THREE.JS + WEBGL2)
│   ├── index.html                      # Entry point + HUD hiển thị thế tay & thanh trượt N kiếm
│   ├── src/
│   │   ├── main.js                     # Vòng lặp 60-144 FPS tách biệt với luồng Camera 30 FPS
│   │   ├── vision/
│   │   │   ├── HandTracker.js          # MediaPipe HandLandmarker + One-Euro Filter
│   │   │   └── GestureEngine.js        # Chấm điểm 3D + Hysteresis + 2-Stage Temporal Lock
│   │   ├── geometry/
│   │   │   └── SwordGeometryBuilder.js # Tạo Mesh Kiếm 3D chuẩn (Blade + Crossguard + Hilt)
│   │   ├── simulation/
│   │   │   ├── Formations.js           # Công thức 6 Trận pháp + Vạn Kiếm Tề Phát
│   │   │   └── SwordSwarmEngine.js     # Steering Physics + Dual-State Orientation + Zero-GC Matrix
│   │   └── rendering/
│   │       ├── SwordRenderer.js        # Dual InstancedMesh (Blade + Guard) + Rim Shader
│   │       ├── TrailSystem.js          # Hệ thống vệt kiếm khí tách biệt ở đuôi kiếm
│   │       └── PostFX.js               # Controlled UnrealBloomPass + Exponential Fog
│   └── package.json                    # Vite + Three.js + @mediapipe/tasks-vision
│
└── python_standalone/                  # PHƯƠNG ÁN B: PYTHON 3D ĐỘC LẬP (MODERNGL + NUMBA)
    ├── main.py                         # Cửa sổ GLFW/Pygame + Vòng lặp OpenGL 4.3
    ├── vision_thread.py                # Thread riêng đọc Webcam + MediaPipe + GestureEngine 3D
    ├── sword_mesh.py                   # Tạo đỉnh 3D (Vertices + Normals + Material ID) thanh kiếm
    ├── swarm_numba.py                  # Tính vật lý & ma trận 4x4 cho 10.000 kiếm bằng @njit(parallel=True)
    ├── shaders/
    │   ├── sword.vert                  # Vertex Shader đọc Instance Matrix + Lighting
    │   ├── sword.frag                  # Fragment Shader PBR Metallic + Edge Rim Glow
    │   └── bloom.frag                  # Post-processing Bloom có ngưỡng cắt chống cháy sáng
    └── requirements.txt                # moderngl, pygame-ce, numpy, numba, mediapipe, opencv-python
```

---

## 7. LỘ TRÌNH XÂY DỰNG TỪNG BƯỚC (MILESTONES)

### Bước 1: Kiểm chứng Hình Khối Thanh Kiếm 3D Đơn Lẻ & Bầy Đàn Tĩnh (Ngày 1)
* Xây dựng `SwordGeometryBuilder` và hiển thị $1$ thanh kiếm xoay cận cảnh trước camera để kiểm tra trực quan: thấy rõ **sống kiếm vát 4 cạnh, hộ thủ cánh én, chuôi kiếm, phản xạ ánh sáng kim loại và viền sáng mảnh**.
* Nhân bản lên $1.000 \rightarrow 10.000$ thanh bằng `InstancedMesh` với mảng ma trận trực tiếp (`Zero-GC`, không cấp phát đối tượng mới trong vòng lặp). Kiểm tra Bloom sao cho đứng gần hay xa đều nhìn rõ từng thanh kiếm.

### Bước 2: Xây dựng & Kiểm thử Độc lập Bộ Nhận diện Cử chỉ 3D (Ngày 2)
* Cài đặt `GestureEngine` (chấm điểm 3D + góc khớp + Hysteresis + 2-Stage Lock).
* Tạo màn hình Debug hiển thị thanh điểm $s_f \in [0, 1]$ cho cả $5$ ngón tay và mũi tên pháp tuyến $\vec{n}_{palm}$.
* **Bài test bắt buộc:** Xoay nghiêng bàn tay $\pm 60^\circ$, đưa tay sát camera ($30\text{ cm}$) và ra xa ($1.5\text{ m}$), liên tục đổi từ $0 \rightarrow 5$ ngón. Chỉ chuyển sang Bước 3 khi tỷ lệ nhận diện đúng đạt $\ge 95\%$ và không bị nhảy trạng thái giả.

### Bước 3: Lập trình 6 Trận Pháp & Định hướng Kép (Ngày 3 - 4)
* Viết module `Formations.js` (hoặc `swarm_numba.py`) triển khai đầy đủ 6 trận pháp + cơ chế **Chủ Kiếm + 10 tầng vòng quay ngược chiều** cho thế Vạn Kiếm Quy Tông.
* Tích hợp **Dual-State Orientation** để kiếm lượn mượt khi chuyển trận và đồng loạt chĩa mũi sắc bén khi đứng trận.
* Gắn vector pháp tuyến $\vec{n}_{palm}$ để nghiêng cả trận kiếm 3D theo góc cổ tay.
* Thêm chế độ **Mouse Fallback** (tự động điều khiển bằng chuột + phím số `0-5` khi không bật camera để dễ debug hoạt ảnh).

### Bước 4: Tối ưu Hiệu năng, Vệt Kiếm Khí & Trải nghiệm Điện ảnh (Ngày 5)
* Bổ sung `TrailSystem` nối từ đốc kiếm (chỉ kích hoạt khi bay nhanh / phóng kiếm).
* Tích hợp **Vạn Kiếm Tề Phát** (bắt gia tốc đẩy tay về phía trước) kèm hiệu ứng rung camera nhẹ (Camera Shake) và âm thanh tổng hợp (Web Audio API / Pygame Sound: tiếng kiếm ngân + gió rít theo vận tốc trung bình đàn kiếm).
* Bổ sung bảng điều khiển nhanh (HUD Toggle): chỉnh số lượng kiếm ($500 - 10.000$), độ sáng Bloom, bật/tắt nền Camera AR mờ phía sau, đổi hệ màu kiếm khí (Thanh Vân Lam / Hiên Viên Kim / Huyết Sát Hồng).

---

## 8. TIÊU CHÍ NGHIỆM THU CHẤT LƯỢNG (ACCEPTANCE CRITERIA)

Ứng dụng chỉ được coi là hoàn thiện khi vượt qua đủ $5$ tiêu chí kiểm tra thực tế sau:

1. **Độ nhận diện Hình dáng Kiếm:** Dừng khung hình (Screenshot) ở bất kỳ thời điểm nào, người xem phải nhìn thấy rõ ràng cấu trúc **lưỡi kiếm nhọn + thanh chắn tay (hộ thủ) + chuôi kiếm** có chiều sâu 3D, tuyệt đối không bị bết thành chấm tròn hay đường hoa văn.
2. **Độ sắc nét của Trận Pháp:** Ở thế $5$ ngón (`Vạn Kiếm Quy Tông`), phải thấy rõ **Chủ Kiếm ở tâm** cùng các **vòng kiếm đồng tâm xếp lớp xoay ngược chiều** và toàn bộ mũi kiếm đồng loạt hướng về phía trước. Ở thế $1$ ngón (`Du Long`), đàn kiếm uốn lượn rõ ràng thành dải rồng theo nét di chuyển của ngón tay.
3. **Độ chính xác CV:** Thử nghiệm xoay tay nghiêng $45^\circ$ và thay đổi khoảng cách xa/gần camera; nhận diện đúng cả $6$ thế tay ($0 - 5$ ngón) đạt $\ge 95\%$, không nhấp nháy sai khi chuyển cử chỉ.
4. **Độ trễ & Độ mượt:** Đạt ổn định $60\text{ FPS}$ ở mức $3.000 - 10.000$ kiếm trên máy tính phổ thông; chuyển đổi giữa các trận pháp hoàn tất gọn gàng trong $0.6 - 1.2\text{ giây}$ mà không bị rung lắc vị trí mục tiêu.
5. **Tương tác Tự nhiên:** Xoay nghiêng lòng bàn tay thì cả đại trận kiếm xoay nghiêng 3D tương ứng; đẩy mạnh lòng bàn tay về phía camera thì kích hoạt ngay đợt phóng kiếm đồng loạt.