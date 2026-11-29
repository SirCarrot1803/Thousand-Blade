/**
 * tests/test_gesture_classifier.js (V2)
 * Kiểm thử toàn diện hệ thống CV 3D:
 *   - OneEuroFilter & Vector3Filter
 *   - Hệ tọa độ cục bộ bàn tay (S_hand, n_palm, d_hand)
 *   - Chấm điểm 3D liên tục s_f in [0, 1] cho 5 ngón
 *   - Bất biến góc xoay (+-60 deg, lộn ngược 180 deg) & bất biến tỷ lệ xa/gần (0.3x -> 3.0x)
 *   - Ngưỡng trễ kép Hysteresis [0.42, 0.62]
 *   - Khóa ổn định 2 tầng (Sliding Window 4/5 + Debounce 120ms)
 *   - Phản hồi tức thì (< 40ms) cho Vạn Kiếm Tề Phát (Palm Push)
 *   - Xử lý biên & dữ liệu rỗng an toàn
 */

const assert = require('assert');
const {
    OneEuroFilter,
    Vector3Filter,
    normalizeLandmarks,
    calculateHandScale,
    calculatePalmNormal,
    calculateHandDirection
} = require('../web_app/js/HandTracker.js');

const {
    GESTURE_MODES,
    GESTURE_METADATA,
    scoreFinger3D,
    scoreThumb3D,
    GestureEngine
} = require('../web_app/js/GestureEngine.js');

let passCount = 0;
let failCount = 0;

function it(description, fn) {
    try {
        fn();
        console.log(`  ✓ ${description}`);
        passCount++;
    } catch (err) {
        console.error(`  ✗ ${description}`);
        console.error(`    ${err.message}`);
        failCount++;
    }
}

/**
 * Tạo bàn tay 3D giải phẫu chuẩn gồm 21 điểm mốc với cấu hình [thumb, index, middle, ring, pinky]
 * Hỗ trợ xoay góc 3D (rotZ, rotX) và phóng to/thu nhỏ (scale) để kiểm thử bất biến!
 */
function buildHandLandmarks(fingerOpenFlags, options = {}) {
    const scale = options.scale || 1.0;
    const rotZ = options.rotZ || 0.0;
    const rotX = options.rotX || 0.0;
    const offsetX = options.offsetX || 0.5;
    const offsetY = options.offsetY || 0.5;

    const pts = new Array(21);
    pts[0] = { x: 0.0, y: 0.0, z: 0.0 }; // Wrist

    // 4 ngón: Trỏ (5..8), Giữa (9..12), Nhẫn (13..16), Út (17..20)
    const mcpX = [-0.06, -0.02, 0.02, 0.06];
    const mcpY = [-0.14, -0.15, -0.14, -0.12];
    const bases = [5, 9, 13, 17];

    for (let f = 0; f < 4; f++) {
        const b = bases[f];
        const mx = mcpX[f];
        const my = mcpY[f];
        const isOpen = Boolean(fingerOpenFlags[f + 1]);

        pts[b] = { x: mx, y: my, z: 0.0 }; // MCP
        if (isOpen) {
            pts[b + 1] = { x: mx, y: my - 0.06, z: 0.0 }; // PIP
            pts[b + 2] = { x: mx, y: my - 0.10, z: 0.0 }; // DIP
            pts[b + 3] = { x: mx, y: my - 0.14, z: 0.0 }; // TIP
        } else {
            // Gập chặt vào lòng bàn tay (góc khớp PIP gập vuông góc/nhọn)
            pts[b + 1] = { x: mx, y: my - 0.04, z: -0.04 };
            pts[b + 2] = { x: mx, y: my + 0.01, z: -0.06 };
            pts[b + 3] = { x: mx, y: my + 0.03, z: -0.02 };
        }
    }

    // Ngón cái (1..4)
    const thumbOpen = Boolean(fingerOpenFlags[0]);
    pts[1] = { x: -0.05, y: -0.04, z: -0.01 };
    if (thumbOpen) {
        pts[2] = { x: -0.09, y: -0.08, z: -0.01 };
        pts[3] = { x: -0.14, y: -0.12, z: -0.01 };
        pts[4] = { x: -0.18, y: -0.16, z: -0.01 }; // Xa L17 và L5
    } else {
        pts[2] = { x: -0.06, y: -0.07, z: -0.02 };
        pts[3] = { x: -0.02, y: -0.10, z: -0.04 };
        pts[4] = { x:  0.02, y: -0.11, z: -0.04 }; // Khép ngang vào lòng bàn tay gần L5/L17
    }

    const cz = Math.cos(rotZ), sz = Math.sin(rotZ);
    const cx = Math.cos(rotX), sx = Math.sin(rotX);

    return pts.map(p => {
        // Rotate X
        const y1 = p.y * cx - p.z * sx;
        const z1 = p.y * sx + p.z * cx;
        // Rotate Z
        const x2 = p.x * cz - y1 * sz;
        const y2 = p.x * sz + y1 * cz;
        return {
            x: offsetX + x2 * scale,
            y: offsetY + y2 * scale,
            z: z1 * scale
        };
    });
}

console.log("\n--- BẮT ĐẦU KIỂM THỬ V2: HAND TRACKER & GESTURE ENGINE 3D ---");

it("OneEuroFilter (1.2Hz, 0.04): khử rung tĩnh và bám sát chuyển động nhanh", () => {
    const filter = new OneEuroFilter(1.2, 0.04);
    let t = 0;
    filter.filter(10.0, t);
    let filtered = 10.0;
    for (let i = 0; i < 20; i++) {
        t += 16;
        filtered = filter.filter(10.0 + Math.sin(i) * 0.05, t);
    }
    assert(Math.abs(filtered - 10.0) < 0.03, `Nhiễu tĩnh còn cao: ${filtered}`);
    t += 16;
    const fast = filter.filter(50.0, t);
    assert(fast > 22.0, `Phản hồi nhanh bị trễ: ${fast}`);
});

it("Vector3Filter & normalizeLandmarks: bất biến tịnh tiến và trả về 60 đặc trưng", () => {
    const vFilter = new Vector3Filter(1.2, 0.04);
    assert.deepStrictEqual(vFilter.filter(1, 2, 3, 0), [1, 2, 3]);

    const lm = buildHandLandmarks([1, 1, 1, 1, 1], { offsetX: 0.2, offsetY: 0.3 });
    const shifted = buildHandLandmarks([1, 1, 1, 1, 1], { offsetX: 5.2, offsetY: -3.7 });
    const f1 = normalizeLandmarks(lm);
    const f2 = normalizeLandmarks(shifted);
    assert.strictEqual(f1.length, 60);
    for (let i = 0; i < 60; i++) {
        assert(Math.abs(f1[i] - f2[i]) < 1e-4, `Sai lệch bất biến tịnh tiến ở ${i}`);
    }
});

it("calculateHandScale, calculatePalmNormal, calculateHandDirection: đúng hình học 3D", () => {
    const lm = buildHandLandmarks([1, 1, 1, 1, 1]);
    const scale = calculateHandScale(lm);
    assert(scale > 0.14 && scale < 0.17, `S_hand bất thường: ${scale}`);

    const normal = calculatePalmNormal(lm);
    const lenN = Math.hypot(normal[0], normal[1], normal[2]);
    assert(Math.abs(lenN - 1.0) < 1e-4, `n_palm chưa chuẩn hóa: ${lenN}`);
    assert(Math.abs(normal[2]) > 0.9, `n_palm không vuông góc lòng bàn tay: ${normal}`);

    const dir = calculateHandDirection(lm);
    assert(dir[1] < -0.9, `d_hand phải hướng lên (-Y trong ảnh): ${dir}`);
});

it("Continuous 3D Scoring: điểm s_f phân tách rõ giữa gập (< 0.3) và duỗi (> 0.8)", () => {
    const openLm = buildHandLandmarks([1, 1, 1, 1, 1]);
    const closedLm = buildHandLandmarks([0, 0, 0, 0, 0]);

    assert(scoreThumb3D(openLm) > 0.78, `Thumb mở điểm thấp: ${scoreThumb3D(openLm)}`);
    assert(scoreThumb3D(closedLm) < 0.30, `Thumb đóng điểm cao: ${scoreThumb3D(closedLm)}`);

    assert(scoreFinger3D(openLm, 5, 6, 8) > 0.85, `Trỏ mở điểm thấp`);
    assert(scoreFinger3D(closedLm, 5, 6, 8) < 0.25, `Trỏ đóng điểm cao`);
});

it("Bất biến góc xoay (+-60 deg, lộn ngược 180 deg) & tỷ lệ (0.3x -> 3.0x) cho cả 6 thế tay (0-5 ngón)", () => {
    const expectedModes = [
        { flags: [0, 0, 0, 0, 0], mode: GESTURE_MODES.HON_NGUYEN },
        { flags: [0, 1, 0, 0, 0], mode: GESTURE_MODES.DU_LONG },
        { flags: [0, 1, 1, 0, 0], mode: GESTURE_MODES.SONG_HOAN },
        { flags: [0, 1, 1, 1, 0], mode: GESTURE_MODES.PHUONG_HOANG },
        { flags: [0, 1, 1, 1, 1], mode: GESTURE_MODES.THANH_LIEN },
        { flags: [1, 1, 1, 1, 1], mode: GESTURE_MODES.VAN_KIEM_QUY_TONG }
    ];

    const transforms = [
        { rotZ: 0, rotX: 0, scale: 1.0 },
        { rotZ: Math.PI / 3, rotX: 0.4, scale: 0.35 },   // Xoay +60 deg & ở xa
        { rotZ: -Math.PI / 3, rotX: -0.4, scale: 2.8 }, // Xoay -60 deg & sát camera
        { rotZ: Math.PI, rotX: 0.2, scale: 1.2 }        // Chúc tay ngược 180 deg
    ];

    let totalTrials = 0;
    let correctTrials = 0;

    for (const item of expectedModes) {
        for (const tr of transforms) {
            const engine = new GestureEngine({ windowSize: 5, voteThreshold: 4, debounceMs: 120 });
            const lm = buildHandLandmarks(item.flags, tr);
            let t = 0;
            let res = null;
            // Cho 6 frame qua cửa sổ 4/5 & qua 120ms debounce
            for (let f = 0; f < 6; f++) {
                res = engine.update({ numHands: 1, hands: [{ rawLandmarks: lm, aspectRatio: 1.0 }] }, t);
                t += 30;
            }
            totalTrials++;
            if (res.mode === item.mode) correctTrials++;
        }
    }

    const accuracy = correctTrials / totalTrials;
    assert(accuracy >= 0.95, `Độ chính xác CV phải >= 95%, thực tế: ${(accuracy * 100).toFixed(1)}% (${correctTrials}/${totalTrials})`);
});

it("Ngưỡng trễ kép Hysteresis (0.42 / 0.62): giữ nguyên trạng thái trong vùng đệm", () => {
    const engine = new GestureEngine();
    // Ban đầu trạng thái ngón trỏ = 0
    engine.updateHysteresis([0, 0.52, 0, 0, 0]);
    assert.strictEqual(engine.fingerStates[1], 0, "0.52 phải giữ nguyên trạng thái 0");

    // Vượt >= 0.62 -> chuyển sang 1
    engine.updateHysteresis([0, 0.64, 0, 0, 0]);
    assert.strictEqual(engine.fingerStates[1], 1, "0.64 phải bật sang trạng thái 1");

    // Rơi vào vùng đệm 0.50 -> giữ nguyên 1
    engine.updateHysteresis([0, 0.50, 0, 0, 0]);
    assert.strictEqual(engine.fingerStates[1], 1, "0.50 phải giữ nguyên trạng thái 1");

    // Tụt <= 0.42 -> chuyển về 0
    engine.updateHysteresis([0, 0.40, 0, 0, 0]);
    assert.strictEqual(engine.fingerStates[1], 0, "0.40 phải tắt về trạng thái 0");
});

it("Khóa ổn định 2 tầng: chặn nhiễu 1 frame & chặn chuyển sớm trước 120ms", () => {
    const engine = new GestureEngine({ windowSize: 5, voteThreshold: 4, debounceMs: 120 });
    const lm5 = buildHandLandmarks([1, 1, 1, 1, 1]);
    const lm0 = buildHandLandmarks([0, 0, 0, 0, 0]);

    // Ổn định ở 5 ngón (VAN_KIEM_QUY_TONG)
    let t = 0;
    for (let i = 0; i < 6; i++) {
        engine.update({ numHands: 1, hands: [{ rawLandmarks: lm5 }] }, t);
        t += 30;
    }
    assert.strictEqual(engine.activeFormation, GESTURE_MODES.VAN_KIEM_QUY_TONG);

    // 1 frame nhiễu nắm đấm -> không được nhảy
    engine.update({ numHands: 1, hands: [{ rawLandmarks: lm0 }] }, t);
    t += 30;
    assert.strictEqual(engine.activeFormation, GESTURE_MODES.VAN_KIEM_QUY_TONG);

    // 4 frame nắm đấm liên tiếp trong vòng 90ms (< 120ms debounce) -> chưa đổi activeFormation
    const tStart = t;
    engine.update({ numHands: 1, hands: [{ rawLandmarks: lm0 }] }, tStart);
    engine.update({ numHands: 1, hands: [{ rawLandmarks: lm0 }] }, tStart + 25);
    engine.update({ numHands: 1, hands: [{ rawLandmarks: lm0 }] }, tStart + 50);
    const earlyRes = engine.update({ numHands: 1, hands: [{ rawLandmarks: lm0 }] }, tStart + 75);
    assert.strictEqual(earlyRes.mode, GESTURE_MODES.VAN_KIEM_QUY_TONG, "Chưa đủ 120ms không được chuyển trận");

    // Đủ >= 120ms ổn định -> chuyển sang HON_NGUYEN
    const confirmedRes = engine.update({ numHands: 1, hands: [{ rawLandmarks: lm0 }] }, tStart + 140);
    assert.strictEqual(confirmedRes.mode, GESTURE_MODES.HON_NGUYEN, "Đủ 4/5 phiếu và >= 120ms phải chuyển sang HON_NGUYEN");
});

it("Vạn Kiếm Tề Phát (Palm Push): kích hoạt tức thì (< 40ms) khi đang ở thế 5 ngón", () => {
    const engine = new GestureEngine({ windowSize: 5, voteThreshold: 4, debounceMs: 120 });
    const lm5 = buildHandLandmarks([1, 1, 1, 1, 1]);

    let t = 0;
    for (let i = 0; i < 6; i++) {
        engine.update({ numHands: 1, hands: [{ rawLandmarks: lm5, dSdt: 0.0 }] }, t);
        t += 30;
    }
    assert.strictEqual(engine.activeFormation, GESTURE_MODES.VAN_KIEM_QUY_TONG);

    // Đẩy tay đột ngột (dSdt = 0.65 > 0.36) chỉ trong 16ms
    const pushRes = engine.update({
        numHands: 1,
        hands: [{ rawLandmarks: lm5, dSdt: 0.65 }],
        isPalmPush: true
    }, t + 16);
    assert.strictEqual(pushRes.mode, GESTURE_MODES.VAN_KIEM_TE_PHAT);
});

it("Biên & Dữ liệu rỗng: xử lý an toàn null/empty không crash", () => {
    const engine = new GestureEngine();
    const res1 = engine.update(null, 100);
    assert.strictEqual(res1.mode, GESTURE_MODES.IDLE);

    const res2 = engine.update({ numHands: 0, hands: [] }, 250);
    assert.strictEqual(res2.mode, GESTURE_MODES.IDLE);

    for (const key in GESTURE_MODES) {
        assert(GESTURE_METADATA[key] && GESTURE_METADATA[key].name, `Thiếu metadata cho ${key}`);
    }
});

console.log(`\nKết quả: ${passCount} ĐẠT, ${failCount} THẤT BẠI\n`);
if (failCount > 0) process.exit(1);
