# KẾ HOẠCH KỸ THUẬT CHUYÊN BIỆT: DU LONG KIẾM TRẬN V2 (DẢI SÓNG TỐC ĐỘ CAO & TỰ CUỘN XOÁY TẠI RÌA)

## 1. TỔNG QUAN KHÁI NIỆM, Ý NGHĨA & ỨNG DỤNG

* **Khái niệm:** Kiến trúc **High-Speed Undulating Wave Ribbon** là mô hình điều khiển đàn kiếm bay theo dạng **một dải sóng dài, thon hẹp và tốc độ cao**, bám trực tiếp hướng chỉ của ngón tay trong không gian tự do và tự động chuyển sang trạng thái **cuộn xoáy $3\text{D}$ (Edge Vortex)** khi tiến tới rìa khung hình mà hướng chỉ tay vẫn giữ nguyên.
* **Ý nghĩa & Chức năng:** Loại bỏ cảm giác phình to kiểu đàn chim chậm chạp ở bản trước; tái tạo đúng khí thế sắc bén của "Du Long" với dòng chảy kiếm tốc độ cao, uốn lượn theo nhịp con sóng rõ ràng, giữ từng thanh kiếm tách bạch trong một dải hẹp và xử lý mượt mà tình huống giữ hướng chỉ tay liên tục mà không bị bay mất khỏi màn hình.
* **Ứng dụng:** Điều khiển kỹ xảo kiếm trận tương tác thời gian thực (Interactive VFX), cơ chế chiêu thức lướt sóng/triệu hồi rồng kiếm trong game hành động, và mô phỏng dòng hạt định hướng tốc độ cao.

## 2. TỔNG HỢP ĐIỀU CHỈNH SO VỚI BẢN TRƯỚC

| Yêu cầu cốt lõi | Hạn chế ở bản cũ (V1) | Thiết kế chuẩn hóa ở bản mới (V2) |
| :--- | :--- | :--- |
| **Hình dáng con sóng & Dải dài** | Chiều dài ngắn ($48 - 60$ đơn vị), sóng yếu, cảm giác giống khối đàn chim. | Kéo dài dải kiếm lên $80 - 105$ đơn vị ($M = 200$ nút xương sống), tăng biên độ và độ rõ của **sóng hình sin liên tục** có đỉnh/đáy sóng lướt dọc thân đàn. |
| **Thu hẹp chiều rộng đàn kiếm** | Mặt cắt hình thoi quá phình ($R_{\max} = 4.5 - 5.5$), nhìn bè và thô. | Thu gọn thành **dải ruy-băng thon hẹp** ($R_{\max} = 1.1 - 1.8$, tỉ lệ dẹt $1.0 : 0.6$), kết hợp **tách kiếm bất đẳng hướng** để vẫn giữ khoảng hở mà không làm phình bề ngang. |
| **Tăng tốc độ chuyển động** | Tốc độ chậm ($v_{cruise} = 24 - 30$), bẻ lái chậm ($\omega_{\max} = 3.2\text{ rad/s}$). | Đẩy tốc độ lên $v_{cruise} = 52 - 68$ đơn vị/giây, bẻ lái sắc nét ($\omega_{\max} = 5.2 - 6.8\text{ rad/s}$), sóng trượt nhanh ($\omega_1 = 9.5 - 12.5\text{ rad/s}$) kèm **lấy mẫu xương sống đa bước** chống gãy khúc. |
| **Xử lý rìa khung hình** | Biên mềm tự đẩy đàn bật ngược lại vào giữa màn hình. | Thay bằng **Máy trạng thái 2 chế độ (`CRUISE` $\leftrightarrow$ `EDGE_VORTEX`)**: chạm rìa mà tay vẫn chỉ ra ngoài thì **tự cuộn thành lốc xoáy kiếm** tại rìa; vừa đổi hướng tay vào trong thì lập tức **bung xoáy bay tiếp** theo hướng mới. |

## 3. KIẾN TRÚC PIPELINE 4 TẦNG

1. **Tầng 1 — High-Response Finger Steering:** Trích xuất vector chỉ ngón trỏ $3\text{D}$ từ MediaPipe Hands, ánh xạ gương, giảm trọng số trục $Z$ và lọc mượt độ trễ thấp bằng One-Euro Filter.
2. **Tầng 2 — Leader State Machine (`CRUISE` / `EDGE_VORTEX`) & Multi-Step Spine:** Điều khiển đầu đàn bay tự do theo hướng chỉ tay ở tốc độ cao; tự động khóa tâm xoáy và cuộn vòng $3\text{D}$ khi chạm rìa; cập nhật mảng vòng xương sống theo bước cung cố định $\Delta s$ bằng vòng lặp đa bước.
3. **Tầng 3 — Slim Wave-Ribbon & Anisotropic Separation:** Cộng hàm sóng uốn lượn rõ nhịp vào xương sống, trải các thanh kiếm theo mặt cắt hẹp kéo dài, và dùng Spatial Hash Grid đẩy tách nhẹ để từng thanh kiếm sắc nét, không dính chùm.
4. **Tầng 4 — High-Speed Banking & Wave-Slope Visuals:** Căn mũi kiếm bám sát độ dốc con sóng và hướng cua, nghiêng bản kiếm khi bẻ lái hoặc cuộn xoáy, vẽ `InstancedMesh` kèm vệt đuôi kiếm khí mảnh.

## 4. CHI TIẾT TOÁN HỌC & THUẬT TOÁN TỪNG MODULE

### 4.1. Điều khiển Hướng Chỉ Tay Phản Hồi Nhanh (Directional Finger Steering)

Tính vector hướng chỉ từ các khớp ngón trỏ (`lm[5]` MCP, `lm[6]` PIP, `lm[8]` TIP):

$$
\vec{d}_{raw} = \text{Normalize}\Big(0.65\,(\vec{L}_8 - \vec{L}_6) + 0.35\,(\vec{L}_8 - \vec{L}_5)\Big)
$$

* **Ánh xạ góc nhìn gương:**
  $$
  \vec{d}_{mapped} = \text{Normalize}\big(-d_{raw, x},\; -d_{raw, y},\; \kappa_z \cdot (-d_{raw, z})\big)
  $$
  Với $\kappa_z \in [0.28, 0.38]$ để đàn kiếm lướt chủ yếu song song mặt phẳng màn hình, giúp người xem quan sát trọn vẹn hình dạng con sóng dài từ đầu đến đuôi.
* **Lọc mượt tốc độ cao:** Dùng **One-Euro Filter** tinh chỉnh cho phản hồi nhanh ($f_{c,\min} = 2.2\text{ Hz}$, $\beta = 0.08$) kết hợp vùng chết góc nhỏ $2.5^\circ$ để giữ đường bay thẳng mượt khi giữ yên tay nhưng đổi hướng tức thì khi vẫy ngón trỏ.

### 4.2. Máy Trạng Thái Đầu Đàn: Bay Tự Do (`CRUISE`) & Cuộn Xoáy Tại Rìa (`EDGE_VORTEX`)

Thay thế hoàn toàn cơ chế đẩy tường cũ bằng một **Finite State Machine (FSM)** $2$ trạng thái hoạt động trong vùng không gian hiển thị $\mathcal{B} = [-X_{\max}, X_{\max}] \times [-Y_{\max}, Y_{\max}] \times [Z_{\min}, Z_{\max}]$ (khuyến nghị $X_{\max} = 42$, $Y_{\max} = 23$, $Z \in [-20, 12]$).

#### Trạng thái 1: `CRUISE` (Bay tự do theo hướng chỉ tay)

* Đầu đàn tại $\vec{P}_{head}$ luôn bay với tốc độ cao $v_{cruise} \in [52, 68]$ đơn vị/giây theo hướng hiện tại $\hat{H}$.
* Mỗi frame $\Delta t$, xoay $\hat{H}$ về phía $\hat{D}_{finger}$ với giới hạn tốc độ góc $\omega_{\max} \in [5.2, 6.8]\text{ rad/s}$:
  $$
  \theta = \arccos\big(\text{clamp}(\hat{H} \cdot \hat{D}_{finger},\; -1,\; 1)\big), \quad \Delta \theta = \min(\theta,\; \omega_{\max} \Delta t)
  $$
* **Chống gập khi quay đầu $180^\circ$ (Anti-Deadlock U-Turn):** Khi $\hat{H} \cdot \hat{D}_{finger} < -0.90$, cộng vector lệch $\vec{b}_{uturn} = (0,\; 0.32,\; 0.16)$ trước khi tính trục xoay để tạo vòng cua chữ $U$ mở rộng, phô diễn rõ hoạt ảnh cả dải kiếm nối đuôi nhau quay đầu.
* **Không áp lực cản biên:** Khi còn trong $\mathcal{B}$, đàn kiếm bay hoàn toàn trung thực theo đúng hướng ngón tay chỉ.

#### Điều kiện Chuyển sang `EDGE_VORTEX` (Kích hoạt Cuộn Xoáy)

Tại mỗi frame, tính vector pháp tuyến hướng ra ngoài biên $\vec{n}_{out}$ tại các mặt biên mà $\vec{P}_{head}$ vừa chạm tới (trong vùng lề $m_{edge} = 2.0$ đơn vị sát biên $\partial \mathcal{B}$). Chuyển sang `EDGE_VORTEX` ngay khi thỏa mãn đồng thời $2$ điều kiện:

1. $\vec{P}_{head}$ chạm vùng rìa $\partial \mathcal{B}$ (ít nhất một tọa độ $|x| \ge X_{\max} - m_{edge}$, $|y| \ge Y_{\max} - m_{edge}$, hoặc $z \notin [Z_{\min} + m_{edge}, Z_{\max} - m_{edge}]$).
2. Ngón tay vẫn đang chỉ hướng ra ngoài hoặc ép sát rìa:
   $$
   \hat{D}_{finger} \cdot \vec{n}_{out} > -0.20
   $$

#### Trạng thái 2: `EDGE_VORTEX` (Tự Cuộn Xoáy tại Rìa)

Ngay tại thời điểm bước vào trạng thái `EDGE_VORTEX`, hệ thống khởi tạo một **tâm xoáy cục bộ** và cho đầu đàn lượn theo quỹ đạo xoáy $3\text{D}$ tốc độ cao:

1. **Đặt tâm xoáy $\vec{C}_{vortex}$ nằm gọn bên trong khung hình:**
   Chọn bán kính vòng xoáy $R_{vortex} \in [6.5, 9.0]$ đơn vị và đặt tâm xoáy lùi vào phía trong theo hướng $-\vec{n}_{out}$ sao cho toàn bộ vòng xoáy không bị cắt ra khỏi mép màn hình:
   $$
   \vec{C}_{vortex} = \text{clampToBox}\big(\vec{P}_{head} - (R_{vortex} + 1.0)\,\vec{n}_{out},\; \mathcal{B}_{inner}\big)
   $$
   Trong đó $\mathcal{B}_{inner}$ là hộp $\mathcal{B}$ đã thu nhỏ mỗi cạnh vào trong một khoảng $R_{vortex} + 1.5$.

2. **Dựng mặt phẳng cuộn xoáy liên tục theo quán tính bay:**
   * Tính vector bán kính tức thời từ tâm xoáy tới đầu đàn: $\vec{r}_{head} = \vec{P}_{head} - \vec{C}_{vortex}$.
   * Xác định trục xoay của lốc xoáy: $\hat{A}_{vortex} = \text{Normalize}(\vec{r}_{head} \times \hat{H})$ (ưu tiên nghiêng trục gần về hướng camera $\vec{e}_z$ nếu góc quá dẹt để vòng xoáy đẹp mắt trực diện).
   * Tính bán kính mục tiêu có nhịp thở nhẹ (tạo cảm giác xoáy sống động như rồng cuộn):
     $$
     R_{target}(t) = R_{vortex} + 1.4 \sin(2.8 t)
     $$
   * Vector hướng bay tiếp tuyến kết hợp lực kéo giữ bán kính xoáy:
     $$
     \vec{T}_{orbit} = \text{Normalize}(\hat{A}_{vortex} \times \vec{r}_{head})
     $$
     $$
     \hat{D}_{vortex} = \text{Normalize}\Big(\vec{T}_{orbit} + k_r \cdot \big(R_{target}(t) - \|\vec{r}_{head}\|\big) \frac{\vec{r}_{head}}{\|\vec{r}_{head}\|} + 0.18 \sin(3.4 t)\,\hat{A}_{vortex}\Big)
     $$
   * Xoay $\hat{H}$ bám theo $\hat{D}_{vortex}$ với tốc độ góc cao $\omega_{vortex} = 1.6\,\omega_{\max}$ và tiếp tục tiến $\vec{P}_{head}$ với tốc độ $v_{cruise}$. Vì chiều dài xương sống rất dài ($L_{flock} \approx 90$ đơn vị $\approx 1.8 - 2.2$ vòng chu vi xoáy), **toàn bộ dải kiếm sẽ tự động cuộn thành $2$ tầng vòng xoáy lốc sắc nét** ngay tại góc rìa màn hình.

#### Điều kiện Thoát Xoáy về `CRUISE` (Instant Break-Out)

Để tránh nhấp nháy ở ngưỡng biên, áp dụng ngưỡng trễ (Hysteresis): ngay khi người dùng xoay ngón tay chỉ hướng quay vào bên trong màn hình:

$$
\hat{D}_{finger} \cdot \vec{n}_{out} < -0.35
$$

Hệ thống lập tức chuyển về `CRUISE`, xóa tâm xoáy $\vec{C}_{vortex}$ và bẻ lái đầu đàn thoát tiếp tuyến thẳng theo $\hat{D}_{finger}$. Cả dải kiếm đang cuộn sẽ **bung xoáy mượt mà** và vọt đi thành con sóng dài hướng sang phía bạn vừa chỉ.

### 4.3. Xương Sống Đa Bước & Hàm Sóng Uốn Lượn Rõ Nhịp

#### Bước A: Lấy mẫu Xương sống Đa Bước (Multi-Step Arc-Length Resampling)

Ở tốc độ cao ($v_{cruise} \approx 60$ đơn vị/giây), trong $1$ frame ($16.7\text{ ms}$) đầu đàn đi được $\approx 1.0$ đơn vị, lớn hơn bước chuẩn $\Delta s = 0.45$ đơn vị. Do đó, **bắt buộc dùng vòng lặp `while`** để chèn đủ số nút trung gian theo khoảng cách chính xác $\Delta s$:

* Duy trì Ring Buffer $M = 200$ nút ($L_{flock} = (M - 1) \cdot \Delta s \approx 89.5$ đơn vị).
* Khi $\|\vec{P}_{head} - C_1\| \ge \Delta s$, nội suy tuyến tính điểm mới cách $C_1$ đúng $\Delta s$ trên đoạn nối tới $\vec{P}_{head}$, đẩy vào Ring Buffer và lặp lại cho đến khi phần dư $< \Delta s$.
* Cập nhật hệ trục **Bishop Frame (Parallel Transport)** $(\vec{T}_k, \vec{N}_k, \vec{B}_k)$ cho các nút mới để đảm bảo dải sóng không bao giờ bị xoắn vặn đột ngột khi cuộn xoáy hay quay đầu $180^\circ$.

#### Bước B: Hàm Sóng Uốn Lượn Dạng Con Sóng (Surging Wave Profile)

Khác với sóng lụa biên độ yếu ở bản cũ, hàm sóng mới được thiết kế để **tạo rõ hình ảnh các đỉnh sóng và đáy sóng nối tiếp nhau trượt nhanh dọc theo dải kiếm**:

$$
\vec{W}(u, t) = A_{wave}(u) \Big[ \sin\big(2\pi N_{cycles}\, u - \omega_{wave} t\big)\,\vec{N}_{wave}(u) + \alpha_{sway} \cos\big(2\pi N_{cycles}\, u - \omega_{wave} t + \phi_0\big)\,\vec{B}_{wave}(u) \Big]
$$

Trong đó:
* $N_{cycles} \in [2.5, 3.5]$: Số bước sóng trọn vẹn hiện hữu đồng thời dọc chiều dài đàn kiếm (giúp nhìn một cái là thấy ngay $2.5 - 3$ nhịp sóng uốn lượn liên hoàn).
* $\omega_{wave} \in [9.5, 13.0]\text{ rad/s}$: Tần số góc cao để nhịp sóng cuộn chảy dứt khoát theo tốc độ bay.
* $\alpha_{sway} \in [0.25, 0.35]$: Giữ thành phần phụ nhỏ để sóng nổi rõ chủ đạo trên một mặt phẳng (đọc dáng sóng sắc nét hơn nhiều so với xoắn đều $2$ trục).
* **Hàm bao biên độ (Wave Envelope):**
  $$
  A_{wave}(u) = A_{\max} \cdot \text{smoothstep}(0.0,\; 0.14,\; u) \cdot \big(1 - 0.25\, u^2\big) \cdot \eta_{mode}
  $$
  * Đầu đàn ($u \to 0$) lên sóng rất nhanh ngay từ $14\%$ đầu tiên để cả thân rồng uốn lượn đồng đều, đuôi hơi dịu lại $25\%$ để vuốt nhọn tinh tế.
  * Hệ số $\eta_{mode} = 1.0$ khi ở `CRUISE`, tự động hạ mượt xuống $\eta_{mode} = 0.40$ khi đang ở `EDGE_VORTEX` để vòng xoáy kiếm gọn sắc, không bị xô lệch méo vòng.

### 4.4. Mặt Cắt Dải Hẹp (Slim Ribbon) & Tách Kiếm Bất Đẳng Hướng

Để đàn kiếm **hẹp gọn như dải lụa/con sóng kiếm** nhưng các thanh kiếm vẫn **có khoảng cách thoáng rõ, không dính chùm**:

1. **Mặt cắt ngang Elip hẹp (Slim Elliptical Ribbon):**
   Mỗi thanh kiếm $i \in \{0, \dots, N - 1\}$ có tọa độ dọc cố định $u_i = \frac{i + 0.5}{N}$ và góc vàng $\theta_i = i \cdot 2.399963\text{ rad}$.
   Bán kính mặt cắt được thu hẹp đáng kể:
   $$
   R(u_i) = R_{\min} + (R_{\max} - R_{\min}) \cdot \sin\big(\pi \cdot u_i^{0.65}\big)
   $$
   Với $R_{\min} = 0.25$, $R_{\max} \in [1.1, 1.8]$ (hẹp hơn gần $3\times$ so với bản cũ). Áp dụng tỉ lệ dẹt $(\sigma_N = 0.60,\; \sigma_B = 1.0)$ để tạo hình dải sóng có độ dày mỏng nhưng rộng vừa phải theo chiều ngang:
   $$
   r_i = R(u_i) \cdot \big(0.25 + 0.75\sqrt{\text{hash}(i)}\big)
   $$
   $$
   \vec{P}_{slot}(i) = \text{CatmullRom}(u_i) + \vec{W}(u_i, t) + r_i \big(\sigma_N \cos\theta_i\,\vec{N}(u_i) + \sigma_B \sin\theta_i\,\vec{B}(u_i)\big)
   $$

2. **Tách Kiếm Bất Đẳng Hướng (Anisotropic Spatial Separation):**
   Khi thu hẹp bề rộng đàn, nếu dùng lực đẩy đẳng hướng quá mạnh sẽ làm đàn bị phình to trở lại. Giải pháp:
   * Sử dụng **3D Spatial Hash Grid** với $d_{\min} \in [0.75, 1.05]$ đơn vị.
   * Khi hai kiếm $i, j$ gần hơn $d_{\min}$, phân tách vector đẩy $\vec{\delta} = \vec{P}_i - \vec{P}_j$ thành thành phần dọc thân đàn $\vec{\delta}_{\parallel} = (\vec{\delta} \cdot \vec{T}_i)\vec{T}_i$ và thành phần vuông góc $\vec{\delta}_{\perp} = \vec{\delta} - \vec{\delta}_{\parallel}$:
     $$
     \vec{F}_{sep}(i) = \sum_{d_{ij} < d_{\min}} k_{sep} \left(1 - \frac{d_{ij}}{d_{\min}}\right)^2 \frac{1.35\,\vec{\delta}_{\parallel} + 0.65\,\vec{\delta}_{\perp}}{d_{ij}}
     $$
   * **Hiệu quả:** Các thanh kiếm chủ yếu tự giãn cách **dọc theo chiều dài dải sóng** thay vì đẩy nhau phình rộng ra hai bên $\to$ giữ dải kiếm vừa **mảnh gọn sắc nét**, vừa **tách bạch từng thanh kiếm**.

### 4.5. Động Học Tốc Độ Cao, Bám Dốc Sóng & Quay Đầu Rõ Nét

1. **Vận tốc dòng chảy bao gồm cả độ dốc sóng:**
   Để mũi kiếm chúc lên khi leo đỉnh sóng và chúi xuống khi trượt đáy sóng (tạo cảm giác con sóng sống động thay vì kiếm bay nằm ngang cứng đơ), tính tiếp tuyến thực tế của dải sóng tại $u_i$:
   $$
   \vec{T}_{wave}(u_i) = \text{Normalize}\Big(\text{Point}_{wave}(u_i - \epsilon_u) - \text{Point}_{wave}(u_i + \epsilon_u)\Big)
   $$
   Vận tốc mong muốn của thanh kiếm $i$: $\vec{v}_{desired}(i) = v_{cruise} \cdot \vec{T}_{wave}(u_i)$.

2. **Bộ điều khiển PD tốc độ cao:**
   $$
   \vec{a}_i = k_p \big(\vec{P}_{slot}(i) - \vec{P}_i\big) + k_v \big(\vec{v}_{desired}(i) - \vec{v}_i\big) + \vec{F}_{sep}(i)
   $$
   Giới hạn gia tốc $\|\vec{a}_i\| \le a_{\max}$ (tăng lên $a_{\max} \in [260, 380]$ để bắt kịp nhịp cua tốc độ cao). Tích phân Semi-Implicit Euler với vận tốc chặn trong đoạn $[0.65\,v_{cruise},\; 1.45\,v_{cruise}]$.

3. **Nghiêng cánh sắc nét (High-Speed Banking Roll):**
   * Hướng mũi kiếm: $\hat{F}_i = \text{Normalize}(\vec{v}_i)$.
   * Gia tốc hướng tâm: $\vec{a}_{\perp, i} = \vec{a}_i - (\vec{a}_i \cdot \hat{F}_i)\hat{F}_i$.
   * Trục trên mục tiêu: $\vec{U}_{target, i} = \text{Normalize}\big(\vec{N}(u_i) + k_{bank} \cdot \vec{a}_{\perp, i}\big)$ với $k_{bank} \in [0.12, 0.18]$ (hạ nhẹ so với bản cũ vì $|\vec{a}_{\perp}|$ đã tăng lớn ở tốc độ cao).
   * Nội suy Quaternion bằng SLERP với $\lambda_{rot} \in [16, 22]$ để mũi kiếm phản xạ sắc sảo theo nhịp sóng và vòng cua.

4. **Tối ưu thị giác cho dải kiếm tốc độ cao:**
   * **Vệt kiếm khí ngắn & sắc:** Gắn vệt đuôi dài $2.2 - 3.2\times$ thân kiếm phía sau đốc kiếm (`pommel`), mảnh và giảm độ sáng nhanh để tăng cảm giác tốc độ (speed lines) mà vẫn giữ nguyên đường nét lưỡi kiếm + hộ thủ phía trước.

## 5. CẤU TRÚC DỮ LIỆU ZERO-GC & PSEUDOCODE CẬP NHẬT FRAME

### 5.1. Biến Trạng Thái Bổ Sung cho FSM & Sóng

```
// Trạng thái Leader FSM
leaderState  : ENUM { CRUISE, EDGE_VORTEX }
leaderPos    : Vec3
leaderDir    : Vec3          // Vector hướng bay hiện tại H
vortexCenter : Vec3          // Tâm cuộn xoáy khi ở EDGE_VORTEX
vortexAxis   : Vec3          // Trục xoay của vòng xoáy
edgeNormal   : Vec3          // Pháp tuyến hướng ra ngoài của biên vừa chạm
waveBlend    : Float32       // Hệ số làm mượt biên độ sóng (1.0 <-> 0.4)

// Spine Ring Buffer kéo dài (M = 200 nút, L_flock ~ 90 đơn vị)
spinePos     : Float32Array[M * 3]
spineT       : Float32Array[M * 3]
spineN       : Float32Array[M * 3]
spineB       : Float32Array[M * 3]
```

### 5.2. Chu trình Cập nhật Chuẩn (`updateDuLongWaveV2`)

```
FUNCTION updateDuLongWaveV2(dt, fingerDirRaw, timeNow):
    dt = min(dt, 0.033)
    fingerDir = filterAndNormalizeFast(fingerDirRaw)

    // 1. MÁY TRẠNG THÁI ĐẦU ĐÀN: CRUISE <-> EDGE_VORTEX
    (atEdge, currentOutNormal) = checkBoundaryMargin(leaderPos, arenaBox, margin=2.0)

    IF leaderState == CRUISE:
        IF atEdge AND dot(fingerDir, currentOutNormal) > -0.20:
            leaderState = EDGE_VORTEX
            edgeNormal = currentOutNormal
            vortexCenter = computeSafeVortexCenter(leaderPos, edgeNormal, rVortex, arenaBox)
            vortexAxis = computeVortexAxis(leaderPos - vortexCenter, leaderDir)
            targetDir = computeVortexTangent(leaderPos, vortexCenter, vortexAxis, rVortex, timeNow)
        ELSE:
            targetDir = fingerDir
    ELSE: // leaderState == EDGE_VORTEX
        // Kiểm tra thoát xoáy ngay khi ngón tay chỉ hướng vào trong
        IF dot(fingerDir, edgeNormal) < -0.35:
            leaderState = CRUISE
            targetDir = fingerDir
        ELSE:
            // Nếu đầu đàn chạm biên phụ khác, cập nhật edgeNormal tổng hợp
            IF atEdge:
                edgeNormal = normalize(edgeNormal + 0.5 * currentOutNormal)
            targetDir = computeVortexTangent(leaderPos, vortexCenter, vortexAxis, rVortex, timeNow)

    // Làm mượt hệ số biên độ sóng khi ra/vào xoáy
    targetWaveBlend = (leaderState == EDGE_VORTEX) ? 0.40 : 1.0
    waveBlend = lerp(waveBlend, targetWaveBlend, 1 - exp(-6.0 * dt))

    // 2. BẺ LÁI TỐC ĐỘ CAO & CẬP NHẬT XƯƠNG SỐNG ĐA BƯỚC (MULTI-STEP)
    turnLimit = (leaderState == EDGE_VORTEX) ? (1.6 * omegaMax) : omegaMax
    leaderDir = steerWithTurnLimitAndUTurnGuard(leaderDir, targetDir, turnLimit, dt)
    leaderPos += leaderDir * vCruise * dt

    // Lấy mẫu đa bước chống đứt/gãy xương sống ở tốc độ cao
    stepCount = 0
    WHILE distance(leaderPos, spinePos[1]) >= deltaS AND stepCount < 8:
        newNode = spinePos[1] + normalize(leaderPos - spinePos[1]) * deltaS
        pushNewSpineNodeAndShiftRing(newNode)
        stepCount += 1
    spinePos[0] = leaderPos
    IF stepCount > 0:
        recomputeBishopFrames(spinePos, spineT, spineN, spineB)

    // 3. XÂY DỰNG SPATIAL HASH GRID O(N)
    fill(cellHead, -1)
    FOR i = 0 TO N - 1:
        h = hashCell(floor(swordPos[i] / dMin))
        nextSword[i] = cellHead[h]
        cellHead[h] = i

    // 4. CẬP NHẬT TỪNG THANH KIẾM TRÊN DẢI SÓNG HẸP
    FOR i = 0 TO N - 1:
        u = slotU[i]
        (center, T, Nvec, Bvec) = sampleSpineAt(u)
        waveOffset = computeSurgingWave(u, timeNow, Nvec, Bvec, waveBlend)
        waveTangent = computeWaveSlopeTangent(u, timeNow, waveBlend)

        pSlot = center + waveOffset + slotRad[i] * (0.60 * cos(slotAngle[i]) * Nvec + sin(slotAngle[i]) * Bvec)
        fSep = computeAnisotropicSeparation(i, T, swordPos, cellHead, nextSword, dMin, kSep)

        vDesired = waveTangent * vCruise
        acc = clampLength(kp * (pSlot - swordPos[i]) + kv * (vDesired - swordVel[i]) + fSep, aMax)

        swordVel[i] = clampLength(swordVel[i] + acc * dt, 0.65 * vCruise, 1.45 * vCruise)
        swordPos[i] += swordVel[i] * dt

        fwd = normalize(swordVel[i])
        accNormal = acc - dot(acc, fwd) * fwd
        upTarget = normalize(Nvec + kBank * accNormal)
        swordQuat[i] = slerp(swordQuat[i], quaternionFromLookAndUp(fwd, upTarget), 1 - exp(-lambdaRot * dt))

        writeInstanceMatrix(i, swordPos[i], swordQuat[i], swordScale[i])
```

## 6. BẢNG THAM SỐ TINH CHỈNH CHUẨN (V2) & 3 PRESET

### 6.1. Bảng tham số cốt lõi (Nhanh — Hẹp — Dài — Sóng Rõ)

| Tham số | Ký hiệu | Giá trị khuyến nghị (V2) | Thay đổi so với V1 & Tác dụng |
| :--- | :---: | :---: | :--- |
| Số lượng thanh kiếm | $N$ | `700 – 1,500` (Web) / `3,500+` (GPU) | Mật độ vừa khít dọc dải dài, nhìn rõ từng thanh kiếm trong dải hẹp. |
| Chiều dài dải kiếm | $L_{flock}$ | `85 – 105` đơn vị ($M = 200$, $\Delta s = 0.45$) | **Tăng gần $2\times$** để tạo thành dải sóng dài uyển chuyển và cuộn đủ $2$ vòng khi xoáy. |
| Bề rộng dải kiếm | $R_{\min} / R_{\max}$ | `0.25` / `1.2 – 1.7` (dẹt $0.60 : 1.0$) | **Thu hẹp gần $3\times$**, dứt điểm tình trạng đàn bị bè rộng. |
| Khoảng cách tách | $d_{\min}$ / $k_{sep}$ | `0.80 – 1.00` / `45 – 65` | Dùng tách bất đẳng hướng để giãn dọc dải mà không làm phình bề rộng. |
| Tốc độ bay hành trình | $v_{cruise}$ | `54 – 68` đơn vị/giây | **Tăng hơn $2\times$**, tạo cảm giác vạn kiếm xé gió sắc bén. |
| Tốc độ góc bẻ lái | $\omega_{\max}$ | `5.2 – 6.8` rad/giây | Đổi hướng nhanh, dứt khoát nhưng vẫn giữ vòng cung chữ $U$ mượt. |
| Biên độ & Số nhịp sóng | $A_{\max}$ / $N_{cycles}$ | `3.2 – 4.2` / `2.8 – 3.5` sóng | Làm nổi bật rõ hình ảnh con sóng uốn lượn liên hoàn. |
| Tốc độ trượt của sóng | $\omega_{wave}$ | `10.0 – 13.0` rad/giây | Đồng bộ nhịp sóng dồn dập với tốc độ bay cao của đàn kiếm. |
| Bán kính cuộn xoáy rìa | $R_{vortex}$ | `7.0 – 8.5` đơn vị | Vòng xoáy gọn đẹp ngay tại góc biên, không bị tràn khỏi màn hình. |
| Độ nhạy PD & Xoay mũi | $k_p, k_v, \lambda_{rot}$ | `34.0`, `8.5`, `18.0` | Giúp kiếm bám sát dốc sóng và phản hồi tức thì khi bung xoáy. |

### 6.2. 3 Preset Chuyển Nhanh trên Giao Diện

| Preset | $N$ | $L_{flock}$ | $R_{\max}$ | $v_{cruise}$ | $A_{\max}$ | $N_{cycles}$ | Phong cách thị giác |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **1. Du Long Phá Lãng** *(Mặc định)* | `900` | `90` | `1.4` | `58` | `3.6` | `3.0` | Dải kiếm dài hẹp, $3$ nhịp sóng cuộn rất rõ, tốc độ nhanh và xoáy rìa uy lực. |
| **2. Kiếm Tiễn Xuyên Vân** *(Siêu hẹp & Nhanh)* | `700` | `105` | `0.95` | `68` | `2.6` | `3.5` | Dải mảnh sắc như tia kiếm khí kéo dài, đổi hướng chớp nhoáng. |
| **3. Hải Triều Kiếm Vũ** *(Dải sóng lớn)* | `1,800` | `95` | `1.9` | `52` | `4.5` | `2.5` | Con sóng biên độ cao, dày kiếm hơn cho cảm giác triều cường hùng tráng. |

## 7. LỘ TRÌNH KIỂM CHỨNG & TIÊU CHÍ NGHIỆM THU

### 7.1. Lộ trình 4 bước triển khai

1. **Bước 1 — Kiểm thử FSM `CRUISE` $\leftrightarrow$ `EDGE_VORTEX` & Multi-Step Spine:** Chạy chế độ vẽ đường xương sống debug bằng chuột/phím mũi tên ở $v_{cruise} = 60$. Xác nhận khi giữ hướng đâm ra mép trái/phải/trên/dưới, đường cong tự khóa tâm và cuộn thành vòng xoáy tròn đều; vừa đổi hướng vào trong thì bung thẳng ngay lập tức.
2. **Bước 2 — Tinh chỉnh Hình Sóng & Dải Hẹp:** Bật $900$ thanh kiếm $3\text{D}$ với $R_{\max} = 1.4$ và hàm sóng $N_{cycles} = 3.0$. Kiểm tra tỉ lệ dẹt mặt cắt và hệ số tách bất đẳng hướng sao cho bề rộng dải không bị phình nhưng đứng gần hay xa đều thấy từng thanh kiếm tách bạch.
3. **Bước 3 — Kiểm tra Độ Dốc Sóng & Banking Tốc Độ Cao:** Xác nhận mũi kiếm chúc lên/xuống mượt theo từng ngọn sóng và nghiêng lưỡi rõ nét khi bẻ cua $180^\circ$ hoặc cuộn xoáy tại rìa.
4. **Bước 4 — Gắn Vector Chỉ Tay MediaPipe 3D & HUD Sliders:** Nối $\hat{D}_{finger}$ từ webcam, hiển thị mũi tên hướng chỉ tay và trạng thái hiện tại (`CRUISE` / `EDGE_VORTEX`) trên HUD cùng thanh trượt chỉnh nhanh `vCruise`, `R_max`, `A_max`, `R_vortex`.

### 7.2. Tiêu chí Nghiệm thu Bắt buộc

* **Đúng dáng Dải Sóng Hẹp & Dài:** Quan sát toàn màn hình phải thấy rõ $1$ dải dài thanh mảnh có tối thiểu $2.5 - 3$ đỉnh sóng uốn lượn liên tục, tỉ lệ dài/rộng đạt $\ge 25 : 1$.
* **Tốc độ & Độ tách kiếm:** Ở tốc độ $v_{cruise} \ge 55$ đơn vị/giây, đường cong xương sống tuyệt đối không bị gãy khúc đa giác, và tỷ lệ cặp kiếm đè khít ($d_{ij} < 0.7\,d_{\min}$) luôn $< 2\%$.
* **Cuộn Xoáy Rìa & Bung Xoáy Chính xác:** Chỉ tay giữ nguyên sang mép phải $\to$ đàn kiếm tiến tới rìa phải rồi tự động cuộn thành lốc xoáy gọn trong khung hình; lập tức xoay ngón tay chỉ sang trái $\to$ vòng xoáy bung ra và cả dải sóng vọt nhanh về bên trái trong vòng $< 0.35\text{ s}$.
* **Hiệu năng:** Duy trì ổn định $\ge 60\text{ FPS}$ khi chạy đồng thời nhận diện tay MediaPipe và vòng lặp vật lý + Spatial Hash Grid.