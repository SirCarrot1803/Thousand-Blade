/**
 * tests/test_geometry_and_trails.js (V2)
 * Kiểm thử cấu trúc thanh kiếm 3D (48 tam giác, L=3.2), SwordRenderer themes & k_glow,
 * và TrailSystem (lịch sử đốc kiếm & ngưỡng vận tốc).
 */

const assert = require('assert');
const SwordGeometryBuilder = require('../web_app/js/SwordGeometry.js');
const { SWORD_THEMES, SwordRenderer } = require('../web_app/js/SwordRenderer.js');
const { TrailSystem } = require('../web_app/js/TrailSystem.js');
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

console.log("\n--- BẮT ĐẦU KIỂM THỬ V2: SWORD GEOMETRY 3D, RENDERER & TRAILS ---");

it("SwordGeometryBuilder: tổng dài L=3.2 (-0.80 -> +2.40) và 48 tam giác (48-64 budget)", () => {
    const parts = SwordGeometryBuilder.createSwordPartsData(1.0);
    assert(parts.triangleCount >= 48 && parts.triangleCount <= 64, `Số tam giác phải trong [48,64], thực tế: ${parts.triangleCount}`);
    assert.strictEqual(parts.bladeTriangles, 12);
    assert.strictEqual(parts.hiltTriangles, 36);

    // Kiểm tra biên Z của Blade và Hilt
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 2; i < parts.bladeData.posArray.length; i += 3) {
        const z = parts.bladeData.posArray[i];
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
    }
    for (let i = 2; i < parts.hiltData.posArray.length; i += 3) {
        const z = parts.hiltData.posArray[i];
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
    }
    assert(Math.abs((maxZ - minZ) - 3.2) < 1e-4, `Tổng chiều dài kiếm phải bằng 3.2, thực tế ${(maxZ - minZ).toFixed(4)}`);

    // Kiểm tra pháp tuyến đơn vị & aRimWeight hợp lệ
    const norms = parts.bladeData.normArray;
    for (let i = 0; i < norms.length; i += 3) {
        const len = Math.hypot(norms[i], norms[i + 1], norms[i + 2]);
        assert(Math.abs(len - 1.0) < 1e-4, `Pháp tuyến lưỡi kiếm chưa chuẩn hóa tại ${i}: ${len}`);
    }
    const rim = parts.bladeData.rimArray;
    for (let i = 0; i < rim.length; i++) {
        assert(rim[i] >= 0.0 && rim[i] <= 1.0, `Rim weight ngoài [0,1]: ${rim[i]}`);
    }

    // Kiểm tra hướng pháp tuyến hắt ra ngoài (outward CCW winding) cho toàn bộ 48 tam giác (không bị CULL_FACE ẩn mất!)
    function assertOutward(posArr, normArr, startTri, endTri, center, label) {
        for (let t = startTri; t < endTri; t++) {
            const idx = t * 9;
            const cx = (posArr[idx] + posArr[idx + 3] + posArr[idx + 6]) / 3 - center[0];
            const cy = (posArr[idx + 1] + posArr[idx + 4] + posArr[idx + 7]) / 3 - center[1];
            const cz = (posArr[idx + 2] + posArr[idx + 5] + posArr[idx + 8]) / 3 - center[2];
            const dot = cx * normArr[idx] + cy * normArr[idx + 1] + cz * normArr[idx + 2];
            assert(dot > 0, `${label} tam giác ${t} bị lộn ngược vào trong (dot=${dot.toFixed(4)})`);
        }
    }
    assertOutward(parts.bladeData.posArray, parts.bladeData.normArray, 0, 12, [0, 0, 1.0], 'Blade');
    assertOutward(parts.hiltData.posArray, parts.hiltData.normArray, 0, 16, [0, 0, 0.0], 'Crossguard');
    assertOutward(parts.hiltData.posArray, parts.hiltData.normArray, 16, 28, [0, 0, -0.335], 'Hilt');
    assertOutward(parts.hiltData.posArray, parts.hiltData.normArray, 28, 36, [0, 0, -0.72], 'Pommel');
});

it("SwordRenderer: đầy đủ hệ màu Tam Sắc (Xanh lá nhạt · Cam · Vàng) & suy giảm độ sáng k_glow = sqrt(1000/N)", () => {
    assert(SWORD_THEMES.TAM_SAC && SWORD_THEMES.XANH_LA_NHAT && SWORD_THEMES.MAU_CAM && SWORD_THEMES.MAU_VANG);
    assert(SWORD_THEMES.THANH_VAN && SWORD_THEMES.HIEN_VIEN && SWORD_THEMES.HUYET_SAT);
    const renderer = new SwordRenderer(null, { count: 1000 });
    const c0 = renderer.getSwordTrailColor(0);
    assert(c0[1] > 0.85 && c0[0] > 0.4, "Chủ kiếm phải mang sắc xanh lá nhạt");
    const g1000 = renderer._computeGlowScale(1000);
    const g10000 = renderer._computeGlowScale(10000);
    assert(Math.abs(g1000 - 1.0) < 1e-4);
    assert(Math.abs(g10000 - Math.sqrt(0.1)) < 1e-4, `k_glow(10000) sai: ${g10000}`);
});

it("TrailSystem: lưu lịch sử 6 điểm đốc kiếm & chỉ phát sáng khi vượt ngưỡng tốc độ", () => {
    const swarm = new SwordSwarmEngine(100);
    const trails = new TrailSystem(null, { maxTracked: 50, vThresh: 14.0 });

    // Đứng yên (speed = 0 < 14) -> màu vệt phải bằng 0
    swarm.speed.fill(0.0);
    trails.update(swarm);
    assert.strictEqual(trails.colArray[0], 0.0);

    // Bay nhanh (speed = 50 > 14) -> màu vệt khác 0 và giảm dần về đuôi
    swarm.speed.fill(50.0);
    swarm.pos[0] = 10; swarm.pos[1] = 20; swarm.pos[2] = 30;
    trails.update(swarm);
    const headBrightness = trails.colArray[0] + trails.colArray[1] + trails.colArray[2];
    const tailBrightness = trails.colArray[3] + trails.colArray[4] + trails.colArray[5];
    assert(headBrightness > 0.1, `Vệt khi bay nhanh phải sáng, thực tế ${headBrightness}`);
    assert(headBrightness > tailBrightness, "Độ sáng vệt phải giảm dần từ đầu về đuôi");

    // Khi đổi mật độ N (ví dụ 100 -> 250), TrailSystem phải tự reset lịch sử để tránh vệt nối chéo màn hình
    swarm.setSwordsCount(250);
    swarm.pos[30] = -80; swarm.pos[31] = -80; swarm.pos[32] = -80;
    trails.update(swarm);
    // Điểm lịch sử seg 0 đầu & cuối của kiếm 1 phải trùng nhau ngay frame đầu sau reset
    const segStart = trails.segmentsPerSword * 6;
    assert.strictEqual(trails.posArray[segStart], trails.posArray[segStart + 3], "Trail phải reset lịch sử khi đổi mật độ N");
});

console.log(`\nKết quả: ${passCount} ĐẠT, ${failCount} THẤT BẠI\n`);
if (failCount > 0) process.exit(1);
