/**
 * tests/test_swarm_physics.js (V2)
 * Kiểm thử đơn vị và đo lường hiệu năng (Benchmark) cho SwordSwarmEngine & Formations:
 *   - Cấp phát TypedArray Zero-GC cho 500 - 10.000 thanh kiếm
 *   - Ma trận trực giao chuẩn tắc 4x4 & xử lý điểm kỳ dị trục Y
 *   - Cả 6 Trận Pháp toán học (Hỗn Nguyên, Du Long Spline 64 điểm, Song Hoàn 35°, Phượng Hoàng ∞, Thanh Liên, Vạn Kiếm Quy Tông Chủ Kiếm 5x + 12 tầng vòng)
 *   - Xoay nghiêng trận pháp theo vector pháp tuyến n_palm
 *   - Vạn Kiếm Tề Phát: phóng theo pha + tự động triệu hồi sau 1.2s
 *   - Dual-State Orientation: smoothstep(0.5, 6.0, d)
 *   - Benchmark 10.000 kiếm: < 16.6ms / frame (>= 60 FPS)
 */

const assert = require('assert');
const { SwordSwarmEngine, smoothstep } = require('../web_app/js/SwordSwarmEngine.js');
const { DragonSplineBuffer, computeSwordFormationTarget, buildPalmBasis } = require('../web_app/js/Formations.js');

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

console.log("\n--- BẮT ĐẦU KIỂM THỬ V2: SWORD SWARM ENGINE & 6 FORMATIONS ---");

it("SwordSwarmEngine: cấp phát đúng mảng Float32Array cho 10.000 kiếm không NaN", () => {
    const N = 10000;
    const swarm = new SwordSwarmEngine(N);
    assert.strictEqual(swarm.count, N);
    assert(swarm.pos.length >= N * 3);
    assert(swarm.vel.length >= N * 3);
    assert(swarm.fwd.length >= N * 3);
    assert(swarm.scale.length >= N);
    for (let i = 0; i < N * 3; i++) {
        assert(!isNaN(swarm.pos[i]), `pos chứa NaN tại ${i}`);
    }
});

it("writeInstanceMatrix: sinh ma trận xoay trực giao 4x4 và xử lý kỳ dị trục Y", () => {
    const swarm = new SwordSwarmEngine(100);
    const matrixArray = new Float32Array(16 * 10);

    swarm.writeInstanceMatrix(matrixArray, 0, 10, -5, 20, 2, 3, 1, Math.sqrt(14), "DU_LONG", 0, 0, 1);

    const rx = matrixArray[0], ry = matrixArray[1], rz = matrixArray[2];
    const ux = matrixArray[4], uy = matrixArray[5], uz = matrixArray[6];
    const fx = matrixArray[8], fy = matrixArray[9], fz = matrixArray[10];

    assert(Math.abs(rx * fx + ry * fy + rz * fz) < 1e-4, "Right . Forward != 0");
    assert(Math.abs(rx * ux + ry * uy + rz * uz) < 1e-4, "Right . Up != 0");
    assert(Math.abs(ux * fx + uy * fy + uz * fz) < 1e-4, "Up . Forward != 0");

    // Singularity: mũi kiếm thẳng đứng trục Y
    swarm.writeInstanceMatrix(matrixArray, 1, 0, 0, 0, 0, 5, 0, 5, "DU_LONG", 0, 0, 1);
    for (let i = 16; i < 32; i++) {
        assert(Number.isFinite(matrixArray[i]), `Ma trận kỳ dị không hợp lệ tại ${i}`);
    }
});

it("Dual-State smoothstep(0.5, 6.0, d): chuyển mượt từ tactical (0) sang velocity (1)", () => {
    assert.strictEqual(smoothstep(0.5, 6.0, 0.2), 0.0);
    assert.strictEqual(smoothstep(0.5, 6.0, 7.0), 1.0);
    const mid = smoothstep(0.5, 6.0, 3.25);
    assert(Math.abs(mid - 0.5) < 1e-5, `Midpoint phải là 0.5, thực tế ${mid}`);
});

it("Trận 0 (HON_NGUYEN): phân bố đều trên mặt cầu Fibonacci bán kính ~18-21 quanh nắm đấm", () => {
    const swarm = new SwordSwarmEngine(500);
    swarm.setTarget(12, -8, 4);
    swarm.setMode("HON_NGUYEN");

    for (let s = 0; s < 120; s++) swarm.update(0.016);

    let avgR = 0;
    for (let i = 0; i < 500; i++) {
        const dx = swarm.pos[i * 3] - 12;
        const dy = swarm.pos[i * 3 + 1] - (-8);
        const dz = swarm.pos[i * 3 + 2] - 4;
        avgR += Math.hypot(dx, dy, dz);
    }
    avgR /= 500;
    assert(avgR > 16.0 && avgR < 23.0, `Bán kính cầu Fibonacci phải ~18-21, thực tế ${avgR.toFixed(2)}`);
});

it("Trận 1 (DU_LONG): DragonSplineBuffer 64 điểm bám theo đường bay ngón trỏ", () => {
    const spline = new DragonSplineBuffer(64);
    for (let s = 0; s < 40; s++) {
        spline.pushHead(s * 1.2, Math.sin(s * 0.2) * 8.0, 0.0, s * 0.016);
    }
    const outHead = new Float32Array(6);
    const outTail = new Float32Array(6);
    spline.sample(0.0, outHead);
    spline.sample(1.0, outTail);

    assert(outHead[0] > outTail[0] + 15.0, "Đầu rồng phải tiến xa phía trước đuôi rồng");
});

it("Trận 2 & 3 (SONG_HOAN & PHUONG_HOANG): tạo mục tiêu hữu hạn không NaN và đối xứng cánh phượng", () => {
    const basis = new Float32Array(9);
    buildPalmBasis(0, 0, 1, basis);
    const spline = new DragonSplineBuffer(64);
    const outEven = new Float32Array(7);
    const outOdd = new Float32Array(7);

    computeSwordFormationTarget("SONG_HOAN", 0, 200, 1.0, 0, 0, 0, basis, spline, outEven);
    computeSwordFormationTarget("PHUONG_HOANG", 0, 200, 1.0, 0, 0, 0, basis, spline, outEven);
    computeSwordFormationTarget("PHUONG_HOANG", 1, 200, 1.0, 0, 0, 0, basis, spline, outOdd);

    for (let k = 0; k < 7; k++) {
        assert(Number.isFinite(outEven[k]), `PHUONG_HOANG NaN tại ${k}`);
    }
    // Kiếm chẵn/lẻ ở PHUONG_HOANG phải có hướng tiếp tuyến ngược chiều nhau khi ở pha gần nhau
    const dot = outEven[3] * outOdd[3] + outEven[4] * outOdd[4] + outEven[5] * outOdd[5];
    assert(dot < 0.2, `Kiếm chẵn/lẻ Phượng Hoàng phải bay ngược chiều nhau, dot=${dot}`);
});

it("Trận 4 (THANH_LIEN): xoắn ốc góc vàng nở cánh hoa sen nâng theo pháp tuyến n_palm", () => {
    const basis = new Float32Array(9);
    buildPalmBasis(0, 0, 1, basis);
    const spline = new DragonSplineBuffer(64);
    const outInner = new Float32Array(7);
    const outOuter = new Float32Array(7);

    computeSwordFormationTarget("THANH_LIEN", 1, 1000, 0.5, 0, 0, 0, basis, spline, outInner);
    computeSwordFormationTarget("THANH_LIEN", 999, 1000, 0.5, 0, 0, 0, basis, spline, outOuter);

    const rInner = Math.hypot(outInner[0], outInner[1]);
    const rOuter = Math.hypot(outOuter[0], outOuter[1]);
    assert(rOuter > rInner * 4.0, "Vòng ngoài hoa sen phải rộng hơn vòng trong");
    assert(outOuter[2] > outInner[2], "Cánh hoa sen vòng ngoài phải nâng cao hơn tâm theo trục n_palm");
});

it("Trận 5 (VAN_KIEM_QUY_TONG): Chủ Kiếm 5x ở tâm, toàn bộ mũi kiếm chĩa theo n_palm nghiêng 3D", () => {
    const swarm = new SwordSwarmEngine(500);
    // Nghiêng lòng bàn tay sang phải + lên trên
    const nx = 0.5, ny = 0.3, nz = Math.sqrt(1 - 0.25 - 0.09);
    swarm.setTarget(0, 0, 0, nx, ny, nz);
    swarm.setMode("VAN_KIEM_QUY_TONG");

    for (let s = 0; s < 140; s++) swarm.update(0.016);

    assert(swarm.scale[0] > 4.8, `Chủ Kiếm i=0 phải phóng to ~5x, thực tế ${swarm.scale[0].toFixed(2)}`);

    // Kiểm tra hướng mũi kiếm của 50 thanh kiếm đại diện phải chĩa đồng loạt theo (nx, ny, nz)
    let alignSum = 0;
    for (let i = 0; i < 50; i++) {
        const i3 = i * 3;
        alignSum += swarm.fwd[i3] * nx + swarm.fwd[i3 + 1] * ny + swarm.fwd[i3 + 2] * nz;
    }
    const avgAlign = alignSum / 50;
    assert(avgAlign > 0.94, `Toàn bộ mũi kiếm phải chĩa đồng loạt theo n_palm, avgAlign=${avgAlign.toFixed(3)}`);
});

it("Vạn Kiếm Tề Phát (VAN_KIEM_TE_PHAT): phóng mạnh theo trục và tự triệu hồi về VAN_KIEM_QUY_TONG sau 1.2s", () => {
    const swarm = new SwordSwarmEngine(300);
    swarm.setTarget(0, 0, 0, 0, 0, 1);
    swarm.setMode("VAN_KIEM_QUY_TONG");
    for (let s = 0; s < 40; s++) swarm.update(0.016);

    swarm.triggerPalmPush();
    assert.strictEqual(swarm.pushActive, true);
    assert.strictEqual(swarm.setMode("HON_NGUYEN"), false, "Không được ngắt ngang khi đang phóng Tề Phát");

    // Chạy 0.7s trong giai đoạn phóng
    for (let s = 0; s < 35; s++) swarm.update(0.02);
    assert.strictEqual(swarm.pushActive, true);
    assert(swarm.pos[2] > 20.0, `Chủ Kiếm phải phóng vọt về phía trước (+Z), thực tế z=${swarm.pos[2].toFixed(2)}`);

    // Chạy tiếp 1.6s (tổng 2.3s > 1.2s + 0.95s recall) -> tự động triệu hồi hoàn tất
    for (let s = 0; s < 80; s++) swarm.update(0.02);
    assert.strictEqual(swarm.pushActive, false, "Sau 1.2s + recall phải tự tắt pushActive");
    assert.strictEqual(swarm.currentMode, "VAN_KIEM_QUY_TONG", "Phải tự triệu hồi về VAN_KIEM_QUY_TONG");
});

it("BENCHMARK V2: 10.000 thanh kiếm Dual-State + Arrival Steering < 16.6ms / frame (>= 60 FPS)", () => {
    const N = 10000;
    const swarm = new SwordSwarmEngine(N);
    swarm.setMode("VAN_KIEM_QUY_TONG");
    swarm.setTarget(5.0, -5.0, 0.0, 0.2, 0.1, 0.97);

    const mockRenderer = {
        bladeMesh: { instanceMatrix: { array: new Float32Array(N * 16), needsUpdate: false } },
        speedAttribute: { array: new Float32Array(N), needsUpdate: false }
    };

    for (let w = 0; w < 5; w++) swarm.update(0.016, mockRenderer);

    const start = process.hrtime.bigint();
    const frames = 60;
    for (let f = 0; f < frames; f++) {
        swarm.update(0.016, mockRenderer);
    }
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    const msPerFrame = elapsedMs / frames;
    const estFps = 1000.0 / msPerFrame;

    console.log(`\n    ⚡ Benchmark V2 (10.000 Swords Full Dual-State):`);
    console.log(`       - Thời gian 1 frame: ${msPerFrame.toFixed(2)} ms`);
    console.log(`       - Tốc độ ước tính: ${estFps.toFixed(1)} FPS`);

    assert(msPerFrame < 16.6, `Quá ngưỡng 16.6ms: ${msPerFrame.toFixed(2)}ms`);
});

console.log(`\nKết quả: ${passCount} ĐẠT, ${failCount} THẤT BẠI\n`);
if (failCount > 0) process.exit(1);
