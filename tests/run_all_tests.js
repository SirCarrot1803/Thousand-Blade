/**
 * tests/run_all_tests.js
 * Test runner tự động chạy toàn bộ bộ kiểm thử của dự án Vạn Kiếm Quy Tông.
 */

const { execSync } = require('child_process');
const path = require('path');

const testSuites = [
    'test_gesture_classifier.js',
    'test_swarm_physics.js',
    'test_du_long_flock.js',
    'test_geometry_and_trails.js'
];

console.log("============================================================");
console.log("⚔️  VẠN KIẾM QUY TÔNG - HỆ THỐNG KIỂM THỬ TỰ ĐỘNG TOÀN DIỆN");
console.log("============================================================\n");

let allPassed = true;

for (const suite of testSuites) {
    const fullPath = path.join(__dirname, suite);
    console.log(`▶ Chạy bộ kiểm thử: ${suite}`);
    try {
        const output = execSync(`node "${fullPath}"`, { encoding: 'utf8' });
        console.log(output);
    } catch (err) {
        console.error(`❌ Thất bại trong ${suite}:`);
        console.error(err.stdout || err.message);
        allPassed = false;
    }
}

if (allPassed) {
    console.log("============================================================");
    console.log("✅ TẤT CẢ BỘ KIỂM THỬ ĐÃ ĐẠT 100% THÀNH CÔNG!");
    console.log("============================================================");
    process.exit(0);
} else {
    console.log("============================================================");
    console.log("❌ CÓ BỘ KIỂM THỬ BỊ LỖI!");
    console.log("============================================================");
    process.exit(1);
}
