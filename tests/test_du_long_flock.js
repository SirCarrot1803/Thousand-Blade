/**
 * tests/test_du_long_flock.js
 * Kiểm thử nghiệm thu cho Du Long Kiếm Trận (Lai: Bám vị trí + Biên đàn hồi mềm & Ngoại hình dải sóng hẹp V2):
 *   1. Position Tracking: đầu rồng bám trực tiếp vị trí mục tiêu (không tự bay mất khi tay đứng yên)
 *   2. Soft Elastic Boundary: khi đẩy mục tiêu vượt biên (vd x=120), đầu rồng bị nén mềm trong biên (-42..+42)
 *   3. Multi-Step Spine (M = 200, L ~ 90) & Bishop Frame không lật xoắn, tỉ lệ dài/rộng >= 25:1
 *   4. Spacing Audit: tỷ lệ đè khít d_ij < 0.70 * d_min luôn < 2%
 *   5. Benchmark >= 60 FPS (< 16.6ms/frame) cho Preset Phá Lãng (900) & Hải Triều (1800)
 */

const assert = require('assert');
const { DU_LONG_PRESETS, DuLongFlock, softBoundAxis } = require('../web_app/js/DuLongFlock.js');
const { SwordSwarmEngine } = require('../web_app/js/SwordSwarmEngine.js');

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

console.log("\n--- BẮT ĐẦU KIỂM THỬ: DU LONG KIẾM TRẬN (POSITION TRACKING + SOFT BOUNDARY + WAVE RIBBON) ---");

it("Position Tracking: đầu rồng bám trực tiếp vị trí tay/chuột và lượn nhẹ tại chỗ khi đứng yên", () => {
    const N = DU_LONG_PRESETS.DU_LONG_PHA_LANG.count;
    const swarm = new SwordSwarmEngine(N);
    swarm.setMode("DU_LONG");
    swarm.duLongFlock.resetSpine(0, 0, -4, 1, 0, 0);

    // Di chuyển mục tiêu sang (22, 10, -4)
    swarm.setTarget(22, 10, -4);
    for (let s = 0; s < 90; s++) swarm.update(0.016);
    const distAfterMove = Math.hypot(
        swarm.duLongFlock.leaderPos[0] - 22,
        swarm.duLongFlock.leaderPos[1] - 10
    );
    assert(distAfterMove < 2.0, `Đầu rồng phải bám tới gần mục tiêu (22, 10), sai số=${distAfterMove.toFixed(2)}`);

    // Giữ yên mục tiêu trong 3 giây -> đầu rồng vẫn ở quanh (22, 10), không trôi ra biên
    for (let s = 0; s < 180; s++) swarm.update(0.016);
    const distAfterHold = Math.hypot(
        swarm.duLongFlock.leaderPos[0] - 22,
        swarm.duLongFlock.leaderPos[1] - 10
    );
    assert(distAfterHold < 2.0, `Khi đứng yên đầu rồng phải giữ quanh mục tiêu, sai số=${distAfterHold.toFixed(2)}`);
});

it("Soft Elastic Boundary: nén mềm mượt mà trong vùng đệm 20% khi mục tiêu vượt xa biên", () => {
    const inside = softBoundAxis(20.0, 42.0, 0.80);
    assert.strictEqual(inside, 20.0);
    const pushedFar = softBoundAxis(150.0, 42.0, 0.80);
    assert(pushedFar > 33.6 && pushedFar < 42.0, `Biên đàn hồi phải nén mềm vào (33.6, 42.0), thực tế ${pushedFar.toFixed(3)}`);

    const swarm = new SwordSwarmEngine(500);
    swarm.setMode("DU_LONG");
    swarm.setTarget(120, -90, 50);
    for (let s = 0; s < 120; s++) swarm.update(0.016);
    assert(swarm.duLongFlock.leaderPos[0] <= 42.0 && swarm.duLongFlock.leaderPos[0] > 33.0);
    assert(swarm.duLongFlock.leaderPos[1] >= -23.0 && swarm.duLongFlock.leaderPos[1] < -18.0);
});

it("Ngoại hình Dải Sóng Hẹp (M=200, L~90, tỉ lệ >= 25:1) & Bishop Frame không lật xoắn", () => {
    const flock = new DuLongFlock(900, 900);
    flock.resetSpine(0, 0, -4, 1, 0, 0);
    for (let s = 0; s < 100; s++) {
        const tx = s * 0.32;
        const ty = Math.sin(s * 0.07) * 9.0 * Math.min(1.0, s / 20.0);
        flock._followTargetWithSoftBoundary(0.016, s * 0.016, tx, ty, -4.0);
        flock._updateSpineArcLength();
    }
    let spineLen = 0;
    for (let k = 1; k < flock.M; k++) {
        const k3 = k * 3, p3 = (k - 1) * 3;
        spineLen += Math.hypot(
            flock.spinePos[k3] - flock.spinePos[p3],
            flock.spinePos[k3 + 1] - flock.spinePos[p3 + 1],
            flock.spinePos[k3 + 2] - flock.spinePos[p3 + 2]
        );
        const tx = flock.spineT[k3], ty = flock.spineT[k3 + 1], tz = flock.spineT[k3 + 2];
        const nx = flock.spineN[k3], ny = flock.spineN[k3 + 1], nz = flock.spineN[k3 + 2];
        const bx = flock.spineB[k3], by = flock.spineB[k3 + 1], bz = flock.spineB[k3 + 2];
        assert(Math.abs(tx * nx + ty * ny + tz * nz) < 1e-3, `T.N != 0 tại k=${k}`);
        assert(Math.abs(nx * bx + ny * by + nz * bz) < 1e-3, `N.B != 0 tại k=${k}`);
        const nDot = nx * flock.spineN[p3] + ny * flock.spineN[p3 + 1] + nz * flock.spineN[p3 + 2];
        assert(nDot > 0.7, `Bishop Frame bị lật tại k=${k}, dot=${nDot}`);
    }
    assert(spineLen > 85.0, `Chiều dài xương sống phải ~90, thực tế ${spineLen.toFixed(2)}`);
    const ratioLW = flock.params.LFlock / (2.0 * flock.params.RMax);
    assert(ratioLW >= 25.0, `Tỉ lệ dài/rộng phải >= 25:1, thực tế ${ratioLW.toFixed(1)}:1`);
});

it("Spacing Audit: tỷ lệ đè khít d_ij < 0.70 * d_min luôn < 2% khi uốn lượn gấp", () => {
    const N = DU_LONG_PRESETS.DU_LONG_PHA_LANG.count;
    const swarm = new SwordSwarmEngine(N);
    swarm.setMode("DU_LONG");
    swarm.duLongFlock.resetSpine(0, 0, -4, 1, 0, 0);
    for (let s = 0; s < 140; s++) {
        swarm.setTarget(Math.sin(s * 0.08) * 26.0, Math.cos(s * 0.12) * 14.0, -4.0);
        swarm.update(0.016);
    }
    const violationRatio = swarm.duLongFlock.measureSpacingViolationRatio(swarm.pos, N, 0.70);
    assert(violationRatio < 0.02, `Tỷ lệ đè khít d_ij < 0.70*d_min phải < 2%, thực tế ${(violationRatio * 100).toFixed(2)}%`);
});

it("Benchmark DU_LONG (Phá Lãng 900 & Hải Triều 1800): < 16.6ms/frame (>= 60 FPS)", () => {
    for (const preset of [DU_LONG_PRESETS.DU_LONG_PHA_LANG, DU_LONG_PRESETS.HAI_TRIEU_KIEM_VU]) {
        const N = preset.count;
        const swarm = new SwordSwarmEngine(N);
        swarm.duLongFlock.applyPreset(preset.id);
        swarm.setMode("DU_LONG");
        const mockRenderer = {
            bladeMesh: { instanceMatrix: { array: new Float32Array(N * 16), needsUpdate: false } },
            speedAttribute: { array: new Float32Array(N), needsUpdate: false }
        };

        for (let w = 0; w < 10; w++) {
            swarm.setTarget(Math.cos(w * 0.1) * 20, Math.sin(w * 0.1) * 12, -4);
            swarm.update(0.016, mockRenderer);
        }

        const start = process.hrtime.bigint();
        const frames = 60;
        for (let f = 0; f < frames; f++) {
            swarm.setTarget(Math.cos(f * 0.08) * 22, Math.sin(f * 0.11) * 12, -4);
            swarm.update(0.016, mockRenderer);
        }
        const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
        const msPerFrame = elapsedMs / frames;
        console.log(`    ⚡ Du Long [${preset.name}, N=${N}]: ${msPerFrame.toFixed(2)} ms/frame (${(1000 / msPerFrame).toFixed(1)} FPS)`);
        assert(msPerFrame < 16.6, `Quá ngưỡng 16.6ms cho N=${N}: ${msPerFrame.toFixed(2)}ms`);
    }
});

it("Regression: gọi setFingerDirection ở thế DU_LONG và chuyển qua lại giữa các thế không đóng băng", () => {
    const swarm = new SwordSwarmEngine(1500);
    swarm.setMode("HON_NGUYEN");
    for (let i = 0; i < 15; i++) swarm.update(0.016);

    swarm.setMode("DU_LONG");
    swarm.setFingerDirection(0.8, 0.5, -0.2);
    swarm.setTarget(14, 7, -4);
    for (let i = 0; i < 20; i++) {
        swarm.setFingerDirection(Math.cos(i * 0.1), Math.sin(i * 0.1), -0.1);
        swarm.update(0.016);
    }
    const pAfterDuLong = [swarm.pos[0], swarm.pos[1], swarm.pos[2]];
    assert(Number.isFinite(pAfterDuLong[0]) && Math.hypot(pAfterDuLong[0], pAfterDuLong[1]) > 0.1, "Đàn kiếm phải di chuyển trong thế DU_LONG");

    swarm.setMode("SONG_HOAN");
    for (let i = 0; i < 20; i++) swarm.update(0.016);
    const movedAfterSwitch = Math.hypot(swarm.pos[0] - pAfterDuLong[0], swarm.pos[1] - pAfterDuLong[1], swarm.pos[2] - pAfterDuLong[2]);
    assert(movedAfterSwitch > 0.2, "Sau khi chuyển từ DU_LONG sang SONG_HOAN đàn kiếm phải tiếp tục di chuyển");
});

console.log(`\nKết quả: ${passCount} ĐẠT, ${failCount} THẤT BẠI\n`);
if (failCount > 0) process.exit(1);
