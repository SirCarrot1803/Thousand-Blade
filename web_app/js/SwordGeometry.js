/**
 * SwordGeometry.js (V2)
 * Tạo mesh Thanh Kiếm Cổ Phong 3D đầy đủ bộ phận (48 tam giác):
 *   1. Lưỡi kiếm (Blade: z = 0.0 -> 2.4, mặt cắt hình thoi 4 cạnh + sống kiếm nổi)
 *   2. Hộ thủ cánh én (Swallowtail Crossguard: z ~ 0.0, w_g = 0.72)
 *   3. Chuôi kiếm (Hexagonal Hilt: z = -0.65 -> 0.0, r = 0.045)
 *   4. Đốc kiếm (Octahedral Pommel: tâm z = -0.72, r = 0.08)
 * Tổng chiều dài chuẩn hóa L = 3.2 đơn vị, mũi kiếm hướng theo trục +Z.
 * Hỗ trợ tách 2 Mesh (Blade & Guard/Hilt) để kiểm soát vật liệu & Bloom độc lập.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['three'], factory);
    } else if (typeof exports === 'object') {
        let THREE;
        try { THREE = require('three'); } catch (e) { THREE = root ? root.THREE : null; }
        module.exports = factory(THREE);
    } else {
        root.SwordGeometryBuilder = factory(root.THREE);
    }
}(typeof self !== 'undefined' ? self : this, function (THREE) {

    function computeFaceNormal(vA, vB, vC) {
        const ax = vB[0] - vA[0], ay = vB[1] - vA[1], az = vB[2] - vA[2];
        const bx = vC[0] - vA[0], by = vC[1] - vA[1], bz = vC[2] - vA[2];
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
        return [nx / len, ny / len, nz / len];
    }

    function buildFlatGeometryData(vertices, indices, options = {}) {
        const { colorsByVertex = null, rimByVertex = null, defaultColor = [1, 1, 1] } = options;
        const triCount = indices.length / 3;
        const posArray = new Float32Array(indices.length * 3);
        const normArray = new Float32Array(indices.length * 3);
        const colArray = new Float32Array(indices.length * 3);
        const rimArray = rimByVertex ? new Float32Array(indices.length) : null;

        let pIdx = 0;
        let vIdx = 0;
        for (let i = 0; i < indices.length; i += 3) {
            const iA = indices[i];
            const iB = indices[i + 1];
            const iC = indices[i + 2];

            const vA = vertices[iA];
            const vB = vertices[iB];
            const vC = vertices[iC];
            const n = computeFaceNormal(vA, vB, vC);

            const verts = [vA, vB, vC];
            const idxs = [iA, iB, iC];

            for (let k = 0; k < 3; k++) {
                const v = verts[k];
                const id = idxs[k];
                posArray[pIdx]     = v[0];
                posArray[pIdx + 1] = v[1];
                posArray[pIdx + 2] = v[2];

                normArray[pIdx]     = n[0];
                normArray[pIdx + 1] = n[1];
                normArray[pIdx + 2] = n[2];

                const c = colorsByVertex ? colorsByVertex[id] : defaultColor;
                colArray[pIdx]     = c[0];
                colArray[pIdx + 1] = c[1];
                colArray[pIdx + 2] = c[2];

                if (rimArray) {
                    rimArray[vIdx] = rimByVertex[id];
                }
                pIdx += 3;
                vIdx += 1;
            }
        }

        return { posArray, normArray, colArray, rimArray, triangleCount: triCount };
    }

    function toBufferGeometry(data) {
        if (typeof THREE !== 'undefined' && THREE && THREE.BufferGeometry) {
            const geom = new THREE.BufferGeometry();
            geom.setAttribute('position', new THREE.BufferAttribute(data.posArray, 3));
            geom.setAttribute('normal', new THREE.BufferAttribute(data.normArray, 3));
            geom.setAttribute('color', new THREE.BufferAttribute(data.colArray, 3));
            if (data.rimArray) {
                geom.setAttribute('aRimWeight', new THREE.BufferAttribute(data.rimArray, 1));
            }
            geom.computeBoundingSphere();
            return geom;
        }
        return data;
    }

    /**
     * Tạo dữ liệu hình học tách riêng Blade và Guard/Hilt/Pommel
     */
    function createSwordPartsData(scale = 1.0) {
        // ============================================================
        // 1. LƯỠI KIẾM (BLADE): z = 0.0 -> 2.4 (12 tam giác)
        // ============================================================
        const bladeVerts = [
            // Tip (0)
            [0, 0, 2.4 * scale],
            // Shoulder z = 1.9 (1..4)
            [0, 0.036 * scale, 1.9 * scale],    // 1: Top ridge
            [-0.105 * scale, 0, 1.9 * scale],   // 2: Left cutting edge
            [0.105 * scale, 0, 1.9 * scale],    // 3: Right cutting edge
            [0, -0.036 * scale, 1.9 * scale],   // 4: Bottom ridge
            // Base z = 0.0 (5..8)
            [0, 0.045 * scale, 0.0],            // 5: Top ridge base
            [-0.14 * scale, 0, 0.0],            // 6: Left cutting edge base
            [0.14 * scale, 0, 0.0],             // 7: Right cutting edge base
            [0, -0.045 * scale, 0.0]            // 8: Bottom ridge base
        ];

        // Winding CCW nhìn từ ngoài vào
        const bladeIndices = [
            // Tip (4 tam giác)
            0, 1, 2,
            0, 3, 1,
            0, 4, 3,
            0, 2, 4,
            // Blade body (8 tam giác)
            1, 5, 6,   1, 6, 2,
            1, 3, 7,   1, 7, 5,
            4, 2, 6,   4, 6, 8,
            4, 8, 7,   4, 7, 3
        ];

        // Trọng số phát sáng mép kiếm: mép cắt & mũi = 1.0, sống kiếm = 0.25
        const bladeRimWeights = [
            1.0,        // 0: Tip
            0.25,       // 1: Top ridge shoulder
            1.0,        // 2: Left edge shoulder
            1.0,        // 3: Right edge shoulder
            0.25,       // 4: Bottom ridge shoulder
            0.25,       // 5: Top ridge base
            0.95,       // 6: Left edge base
            0.95,       // 7: Right edge base
            0.25        // 8: Bottom ridge base
        ];

        // Vertex colors nhấn mạnh sống kiếm đậm nhẹ để lộ khối 4 cạnh
        const bladeVertexColors = [
            [1.0, 1.0, 1.0],
            [0.72, 0.78, 0.85],
            [1.0, 1.0, 1.0],
            [1.0, 1.0, 1.0],
            [0.72, 0.78, 0.85],
            [0.65, 0.72, 0.80],
            [0.95, 0.98, 1.0],
            [0.95, 0.98, 1.0],
            [0.65, 0.72, 0.80]
        ];

        const bladeData = buildFlatGeometryData(bladeVerts, bladeIndices, {
            colorsByVertex: bladeVertexColors,
            rimByVertex: bladeRimWeights
        });

        // ============================================================
        // 2. HỘ THỦ CÁNH ÉN + CHUÔI + ĐỐC KIẾM (36 tam giác)
        // ============================================================
        const guardGold = [0.76, 0.56, 0.14];    // Vàng đồng cổ (#c28f24)
        const guardDark = [0.48, 0.34, 0.08];    // Vàng đồng tối
        const hiltDark  = [0.14, 0.12, 0.11];    // Đồng đen / gỗ mun (#241f1c)
        const pommelGold = [0.82, 0.62, 0.16];   // Vàng đốc kiếm

        const hiltVerts = [];
        const hiltColors = [];
        const hiltIndices = [];

        // --- A. Hộ thủ cánh én (Swallowtail Crossguard: z ~ 0.0, w_g = 0.72) ---
        // Trung tâm hình thoi + 2 cánh én vươn ra x = +-0.36, vuốt về z = -0.10
        const gBase = hiltVerts.length;
        const guardPoints = [
            [0.0,  0.07 * scale,  0.11 * scale],   // 0: Hub top-front
            [0.0, -0.07 * scale,  0.11 * scale],   // 1: Hub bot-front
            [0.0,  0.065 * scale, -0.08 * scale],  // 2: Hub top-back
            [0.0, -0.065 * scale, -0.08 * scale],  // 3: Hub bot-back
            [-0.18 * scale,  0.04 * scale,  0.03 * scale], // 4: Left shoulder top
            [-0.18 * scale, -0.04 * scale,  0.03 * scale], // 5: Left shoulder bot
            [ 0.18 * scale,  0.04 * scale,  0.03 * scale], // 6: Right shoulder top
            [ 0.18 * scale, -0.04 * scale,  0.03 * scale], // 7: Right shoulder bot
            [-0.36 * scale, 0.0, -0.10 * scale],   // 8: Left swallowtail wingtip
            [ 0.36 * scale, 0.0, -0.10 * scale]    // 9: Right swallowtail wingtip
        ];
        guardPoints.forEach((p, idx) => {
            hiltVerts.push(p);
            hiltColors.push((idx === 2 || idx === 3) ? guardDark : guardGold);
        });

        // 16 tam giác khép kín Hộ thủ cánh én (CCW hướng ra ngoài)
        const guardTris = [
            // Cánh trái (Hub -> Left shoulder -> Wingtip)
            0, 2, 4,   2, 8, 4,
            1, 5, 3,   3, 5, 8,
            0, 4, 1,   1, 4, 5,
            4, 8, 5,   2, 3, 8,
            // Cánh phải (Hub -> Right shoulder -> Wingtip)
            0, 6, 2,   2, 6, 9,
            1, 3, 7,   3, 9, 7,
            0, 1, 6,   1, 7, 6,
            6, 7, 9,   2, 9, 3
        ];
        for (let i = 0; i < guardTris.length; i++) {
            hiltIndices.push(gBase + guardTris[i]);
        }

        // --- B. Chuôi kiếm lục giác (Hexagonal Hilt: z = -0.65 -> 0.0, r = 0.045) ---
        const hBase = hiltVerts.length;
        const rHilt = 0.045 * scale;
        for (let s = 0; s < 6; s++) {
            const ang = (s / 6) * Math.PI * 2;
            const hx = Math.cos(ang) * rHilt;
            const hy = Math.sin(ang) * rHilt;
            hiltVerts.push([hx, hy, -0.02 * scale]); // top ring (s)
            hiltColors.push(hiltDark);
        }
        for (let s = 0; s < 6; s++) {
            const ang = (s / 6) * Math.PI * 2;
            const hx = Math.cos(ang) * rHilt;
            const hy = Math.sin(ang) * rHilt;
            hiltVerts.push([hx, hy, -0.65 * scale]); // bottom ring (6 + s)
            hiltColors.push(hiltDark);
        }
        for (let s = 0; s < 6; s++) {
            const next = (s + 1) % 6;
            const t0 = hBase + s;
            const t1 = hBase + next;
            const b0 = hBase + 6 + s;
            const b1 = hBase + 6 + next;
            hiltIndices.push(t0, b0, t1);
            hiltIndices.push(t1, b0, b1);
        }

        // --- C. Đốc kiếm bát diện (Octahedral Pommel: tâm z = -0.72, r = 0.08) ---
        const pBase = hiltVerts.length;
        const rPom = 0.08 * scale;
        const zPomCenter = -0.72 * scale;
        const pommelVerts = [
            [0, 0, -0.64 * scale],             // 0: Front (+z)
            [0, 0, -0.80 * scale],             // 1: Back (-z, tổng dài = 2.4 - (-0.8) = 3.2!)
            [ rPom, 0, zPomCenter],            // 2: +X
            [0,  rPom, zPomCenter],            // 3: +Y
            [-rPom, 0, zPomCenter],            // 4: -X
            [0, -rPom, zPomCenter]             // 5: -Y
        ];
        pommelVerts.forEach(p => {
            hiltVerts.push(p);
            hiltColors.push(pommelGold);
        });
        const pommelTris = [
            0, 2, 3,   0, 3, 4,   0, 4, 5,   0, 5, 2,
            1, 3, 2,   1, 4, 3,   1, 5, 4,   1, 2, 5
        ];
        for (let i = 0; i < pommelTris.length; i++) {
            hiltIndices.push(pBase + pommelTris[i]);
        }

        const hiltData = buildFlatGeometryData(hiltVerts, hiltIndices, {
            colorsByVertex: hiltColors
        });

        return {
            bladeData,
            hiltData,
            triangleCount: bladeData.triangleCount + hiltData.triangleCount,
            bladeTriangles: bladeData.triangleCount,
            hiltTriangles: hiltData.triangleCount,
            length: 3.2 * scale
        };
    }

    function createSwordPartsGeometry(scale = 1.0) {
        const parts = createSwordPartsData(scale);
        return {
            bladeGeometry: toBufferGeometry(parts.bladeData),
            hiltGeometry: toBufferGeometry(parts.hiltData),
            triangleCount: parts.triangleCount,
            bladeTriangles: parts.bladeTriangles,
            hiltTriangles: parts.hiltTriangles,
            length: parts.length
        };
    }

    // Backward-compatible single geometry API
    function createSwordGeometry(scale = 1.0) {
        const parts = createSwordPartsData(scale);
        const totalVerts = parts.bladeData.posArray.length + parts.hiltData.posArray.length;
        const posArray = new Float32Array(totalVerts);
        const normArray = new Float32Array(totalVerts);
        const colArray = new Float32Array(totalVerts);

        posArray.set(parts.bladeData.posArray, 0);
        posArray.set(parts.hiltData.posArray, parts.bladeData.posArray.length);
        normArray.set(parts.bladeData.normArray, 0);
        normArray.set(parts.hiltData.normArray, parts.bladeData.normArray.length);
        colArray.set(parts.bladeData.colArray, 0);
        colArray.set(parts.hiltData.colArray, parts.bladeData.colArray.length);

        return toBufferGeometry({
            posArray,
            normArray,
            colArray,
            triangleCount: parts.triangleCount
        });
    }

    return {
        createSwordPartsData,
        createSwordPartsGeometry,
        createSwordGeometry
    };
}));
