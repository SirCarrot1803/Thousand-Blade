/**
 * main.js (V2)
 * Vòng lặp điều khiển chính Vạn Kiếm Quy Tông V2:
 *   - Camera (0, 0, +85) nhìn về (0, 0, 0), Exponential Fog tạo chiều sâu Z
 *   - Dual InstancedMesh (SwordRenderer: Lưỡi kiếm Metallic+Rim vs Hộ thủ/Chuôi không phát sáng)
 *   - TrailSystem (Vệt kiếm khí tách biệt tại đốc kiếm)
 *   - PostFX (UnrealBloomPass threshold=0.82, strength=0.55, radius=0.35)
 *   - HandTracker + GestureEngine 3D + Debug CV Panel
 *   - Nền Camera AR mờ, 3 Hệ màu kiếm khí, Camera Shake & Mouse/Keyboard Fallback (0-5, Space)
 */

(function () {
    const CONFIG = {
        swordCount: 3000,
        maxSwords: 10000,
        fov: 55,
        bloomStrength: 0.55,
        simulationMode: false,
        showARBackground: false,
        showTrails: true,
        showDebugCV: false,
        showDebugSpine: false,
        showBanner: true,
        theme: "TAM_SAC"
    };

    const BASE_CAM_Z = 85.0;

    let scene, camera, renderer;
    let swordRenderer, swarmEngine, trailSystem, postFX;
    let handTracker, gestureEngine, soundFX;
    let videoEl, canvasEl;
    let arBgMesh = null;
    let arVideoTexture = null;
    let spineDebugGroup = null;
    let spineDebugLine = null;
    let waveDebugLine = null;
    let bishopDebugLines = null;

    let lastTime = performance.now();
    let frameCounter = 0;
    let fpsTimer = performance.now();
    let currentFps = 60;

    // Camera shake & rim boost cho Vạn Kiếm Tề Phát
    let shakeIntensity = 0.0;
    let rimBoost = 1.0;

    // Mouse Fallback (cho phép di chuyển tâm + giữ chuột phải để nghiêng pháp tuyến 3D)
    const mouseState = {
        x: 0, y: 0, z: 0,
        nx: 0, ny: 0, nz: 1,
        isRightDown: false,
        manualMode: null
    };

    async function init() {
        console.log("⚔️ Khởi động Vạn Kiếm Quy Tông V2 (Dual-Material 3D & CV 3D Engine)...");

        videoEl = document.getElementById('webcam-video');
        canvasEl = document.getElementById('three-canvas');

        initThree();
        initSwarmAndRenderer();
        initPostFX();
        initAudio();
        await initVision();

        setupEventListeners();
        setupHUD();
        updateFormationHUD("IDLE");

        requestAnimationFrame(renderLoop);
    }

    function initThree() {
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x000000);
        scene.fog = new THREE.FogExp2(0x000000, 0.0042);

        const width = window.innerWidth;
        const height = window.innerHeight;

        camera = new THREE.PerspectiveCamera(CONFIG.fov, width / height, 0.5, 450);
        camera.position.set(0, 0, BASE_CAM_Z);
        camera.lookAt(0, 0, 0);

        renderer = new THREE.WebGLRenderer({
            canvas: canvasEl,
            powerPreference: "high-performance",
            antialias: true,
            stencil: false,
            depth: true
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.0));
        renderer.setSize(width, height);
        renderer.outputEncoding = THREE.sRGBEncoding;

        // Hệ thống chiếu sáng làm nổi bật sống kiếm vát 4 cạnh & hộ thủ vàng đồng trên nền đêm đen
        const ambientLight = new THREE.AmbientLight(0x2d3a33, 0.72);
        scene.add(ambientLight);

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
        keyLight.position.set(28, 38, 60);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x86efac, 0.90);
        rimLight.position.set(-32, -24, -20);
        scene.add(rimLight);

        const coreLight = new THREE.PointLight(0xff8c24, 1.25, 140);
        coreLight.position.set(0, 0, 20);
        scene.add(coreLight);

        initProceduralEnvironment();
        initARBackgroundPlane();
    }

    function initProceduralEnvironment() {
        if (!THREE.PMREMGenerator) return;
        try {
            const pmrem = new THREE.PMREMGenerator(renderer);
            const envScene = new THREE.Scene();
            envScene.background = new THREE.Color(0x050706);

            const l1 = new THREE.DirectionalLight(0xdfffe8, 2.5);
            l1.position.set(1, 2, 2);
            envScene.add(l1);

            const l2 = new THREE.DirectionalLight(0xffaa44, 1.8);
            l2.position.set(-2, -1, 1);
            envScene.add(l2);

            const stripGeo = new THREE.PlaneGeometry(14, 3.5);
            const topStrip = new THREE.Mesh(stripGeo, new THREE.MeshBasicMaterial({ color: 0xa7f3d0, side: THREE.DoubleSide }));
            topStrip.position.set(0, 9, 4);
            topStrip.lookAt(0, 0, 0);
            envScene.add(topStrip);

            const sideStrip = new THREE.Mesh(stripGeo, new THREE.MeshBasicMaterial({ color: 0xffb347, side: THREE.DoubleSide }));
            sideStrip.position.set(-9, -3, 5);
            sideStrip.lookAt(0, 0, 0);
            envScene.add(sideStrip);

            const envRT = pmrem.fromScene(envScene, 0.04);
            scene.environment = envRT.texture;
            stripGeo.dispose();
            pmrem.dispose();
        } catch (e) {
            console.warn("[Main V2] Không thể tạo PMREM environment:", e);
        }
    }

    function initARBackgroundPlane() {
        if (!videoEl) return;
        arVideoTexture = new THREE.VideoTexture(videoEl);
        arVideoTexture.minFilter = THREE.LinearFilter;
        arVideoTexture.magFilter = THREE.LinearFilter;
        arVideoTexture.format = THREE.RGBAFormat;

        // Lật gương ngang trên UV để khớp chuyển động người dùng
        arVideoTexture.wrapS = THREE.RepeatWrapping;
        arVideoTexture.repeat.x = -1;
        arVideoTexture.offset.x = 1;

        const planeGeom = new THREE.PlaneGeometry(420, 240);
        const planeMat = new THREE.MeshBasicMaterial({
            map: arVideoTexture,
            color: new THREE.Color(0x384252), // Giảm sáng ~22% để nằm dưới bloom threshold 0.82
            depthWrite: false,
            depthTest: true,
            fog: false
        });
        arBgMesh = new THREE.Mesh(planeGeom, planeMat);
        arBgMesh.position.set(0, 0, -90);
        arBgMesh.visible = false;
        scene.add(arBgMesh);
    }

    function initSwarmAndRenderer() {
        const SwordRenderer = SwordRendererModule.SwordRenderer;
        const SwordSwarmEngine = SwordSwarmEngineModule.SwordSwarmEngine;
        const TrailSystem = TrailSystemModule.TrailSystem;

        swordRenderer = new SwordRenderer(scene, {
            count: CONFIG.swordCount,
            maxCapacity: CONFIG.maxSwords,
            theme: CONFIG.theme
        });

        swarmEngine = new SwordSwarmEngine(CONFIG.swordCount, {
            maxSwords: CONFIG.maxSwords,
            onPushRecall: () => {
                // Tự động cập nhật HUD sau khi hoàn tất triệu hồi Vạn Kiếm Tề Phát
                if (!mouseState.manualMode || mouseState.manualMode === "VAN_KIEM_TE_PHAT") {
                    mouseState.manualMode = "VAN_KIEM_QUY_TONG";
                }
                updateFormationHUD("VAN_KIEM_QUY_TONG");
            }
        });

        trailSystem = new TrailSystem(scene, {
            maxTracked: 1800,
            historyLen: 8,
            vThresh: 12.0
        });
        trailSystem.setColor(swordRenderer.currentTheme.trailColor);
        initSpineDebugVisuals();
    }

    function initSpineDebugVisuals() {
        if (!swarmEngine || !swarmEngine.duLongFlock || !scene) return;
        const M = swarmEngine.duLongFlock.M;
        spineDebugGroup = new THREE.Group();
        spineDebugGroup.visible = CONFIG.showDebugSpine;

        const spineGeo = new THREE.BufferGeometry();
        const spinePos = new Float32Array(M * 3);
        const spineAttr = new THREE.BufferAttribute(spinePos, 3);
        spineAttr.setUsage(THREE.DynamicDrawUsage);
        spineGeo.setAttribute('position', spineAttr);
        spineDebugLine = new THREE.Line(spineGeo, new THREE.LineBasicMaterial({ color: 0x86efac }));
        spineDebugLine.frustumCulled = false;
        spineDebugGroup.add(spineDebugLine);

        const waveGeo = new THREE.BufferGeometry();
        const wavePos = new Float32Array(M * 3);
        const waveAttr = new THREE.BufferAttribute(wavePos, 3);
        waveAttr.setUsage(THREE.DynamicDrawUsage);
        waveGeo.setAttribute('position', waveAttr);
        waveDebugLine = new THREE.Line(waveGeo, new THREE.LineBasicMaterial({ color: 0xff8c24 }));
        waveDebugLine.frustumCulled = false;
        spineDebugGroup.add(waveDebugLine);

        const stride = 10;
        const frameNodes = Math.ceil(M / stride);
        const frameVerts = frameNodes * 6;
        const framePos = new Float32Array(frameVerts * 3);
        const frameCol = new Float32Array(frameVerts * 3);
        for (let f = 0; f < frameNodes; f++) {
            const b = f * 18;
            // T = cyan, N = green, B = magenta
            frameCol[b] = 0.0; frameCol[b + 1] = 1.0; frameCol[b + 2] = 1.0;
            frameCol[b + 3] = 0.0; frameCol[b + 4] = 1.0; frameCol[b + 5] = 1.0;
            frameCol[b + 6] = 0.0; frameCol[b + 7] = 1.0; frameCol[b + 8] = 0.35;
            frameCol[b + 9] = 0.0; frameCol[b + 10] = 1.0; frameCol[b + 11] = 0.35;
            frameCol[b + 12] = 1.0; frameCol[b + 13] = 0.2; frameCol[b + 14] = 0.85;
            frameCol[b + 15] = 1.0; frameCol[b + 16] = 0.2; frameCol[b + 17] = 0.85;
        }
        const bishopGeo = new THREE.BufferGeometry();
        const bishopAttr = new THREE.BufferAttribute(framePos, 3);
        bishopAttr.setUsage(THREE.DynamicDrawUsage);
        bishopGeo.setAttribute('position', bishopAttr);
        bishopGeo.setAttribute('color', new THREE.BufferAttribute(frameCol, 3));
        bishopDebugLines = new THREE.LineSegments(bishopGeo, new THREE.LineBasicMaterial({ vertexColors: true }));
        bishopDebugLines.frustumCulled = false;
        spineDebugGroup.add(bishopDebugLines);

        scene.add(spineDebugGroup);
    }

    function initPostFX() {
        const PostFX = window.PostFXPipeline || window.PostProcessingPipeline;
        if (PostFX) {
            postFX = new PostFX(renderer, scene, camera, window.innerWidth, window.innerHeight);
            postFX.setBloomStrength(CONFIG.bloomStrength);
        }
    }

    function initAudio() {
        if (typeof SoundEffects !== 'undefined') {
            soundFX = new SoundEffects();
        }
    }

    async function initVision() {
        if (typeof GestureEngineModule !== 'undefined') {
            gestureEngine = new GestureEngineModule.GestureEngine({
                windowSize: 5,
                voteThreshold: 4,
                debounceMs: 120
            });
        }
        if (typeof HandTrackerModule !== 'undefined') {
            handTracker = new HandTrackerModule.HandTracker({
                videoElement: videoEl,
                onResults: onHandResults
            });
            await handTracker.init();
        }
    }

    function onHandResults(results) {
        if (!results) return;

        const cvFpsEl = document.getElementById('cv-fps');
        if (cvFpsEl) cvFpsEl.innerText = `${results.fps || 30} FPS`;

        let activeMode = swarmEngine.currentMode;
        if (gestureEngine) {
            const res = gestureEngine.update(results);
            activeMode = res.mode;

            // Nếu đang phát hiện tay trên camera thì ưu tiên điều khiển bằng cử chỉ
            if (results.numHands > 0 && !CONFIG.simulationMode) {
                mouseState.manualMode = null;
                applyFormation(res.mode, res);
            }

            if (CONFIG.showDebugCV) {
                updateDebugPanel(res.debug);
            }
        }

        if (results.numHands >= 1 && results.hands[0] && !CONFIG.simulationMode) {
            const h = results.hands[0];
            // Thế 1 ngón (Du Long) lái đầu đàn theo hướng chỉ ngón trỏ fingerDir; các thế khác bám lòng bàn tay
            const target = (activeMode === "DU_LONG") ? h.target : h.palmTarget;
            swarmEngine.setTarget(
                target[0], target[1], target[2],
                h.normal[0], h.normal[1], h.normal[2]
            );
            if (activeMode === "DU_LONG" && h.fingerDir) {
                swarmEngine.setFingerDirection(h.fingerDir[0], h.fingerDir[1], h.fingerDir[2]);
            }
        }
    }

    function applyFormation(mode, info = null) {
        if (mode === "VAN_KIEM_TE_PHAT") {
            if (!swarmEngine.pushActive) {
                swarmEngine.triggerPalmPush();
                shakeIntensity = 1.65;
                rimBoost = 1.9;
                if (soundFX) soundFX.playFormationChime("VAN_KIEM_TE_PHAT");
                updateFormationHUD("VAN_KIEM_TE_PHAT", info);
            }
            return;
        }

        if (swarmEngine.currentMode !== mode) {
            const changed = swarmEngine.setMode(mode);
            if (changed) {
                if (soundFX) soundFX.playFormationChime(mode);
                updateFormationHUD(mode, info);
            }
        }
    }

    function updateFormationHUD(mode, info = null) {
        const titleEl = document.getElementById('formation-title');
        const descEl = document.getElementById('formation-desc');
        const badgeEl = document.getElementById('formation-badge');
        const root = document.documentElement;

        const meta = info || (GestureEngineModule && GestureEngineModule.GESTURE_METADATA[mode]);
        if (meta) {
            if (titleEl) titleEl.innerText = meta.name;
            if (descEl) descEl.innerText = meta.description || "";
            if (badgeEl) badgeEl.innerText = meta.subtitle || mode;
            if (meta.color) {
                root.style.setProperty('--accent-glow', meta.color);
            }
        }

        document.querySelectorAll('.formation-btn').forEach(btn => {
            if (btn.getAttribute('data-mode') === mode) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    function updateDebugPanel(debug) {
        if (!debug) return;
        for (let i = 0; i < 5; i++) {
            const s = debug.scores[i] || 0;
            const open = debug.states[i] === 1;
            const bar = document.getElementById(`f-bar-${i}`);
            const val = document.getElementById(`f-val-${i}`);
            if (bar) {
                bar.style.width = `${Math.round(s * 100)}%`;
                bar.classList.toggle('open', open);
            }
            if (val) {
                val.innerText = s.toFixed(2);
            }
        }

        const n = debug.palmNormal || [0, 0, 1];
        const arrow = document.getElementById('normal-arrow');
        const tip = document.getElementById('normal-tip');
        if (arrow && tip) {
            const ax = (n[0] * 22).toFixed(1);
            const ay = (-n[1] * 22).toFixed(1);
            arrow.setAttribute('x2', ax);
            arrow.setAttribute('y2', ay);
            tip.setAttribute('cx', ax);
            tip.setAttribute('cy', ay);
        }

        const nVecEl = document.getElementById('debug-normal-vec');
        if (nVecEl) nVecEl.innerText = `(${n[0].toFixed(2)}, ${n[1].toFixed(2)}, ${n[2].toFixed(2)})`;

        const votesEl = document.getElementById('debug-votes');
        if (votesEl) votesEl.innerText = `${debug.voteCount}/${debug.windowSize}`;

        const debEl = document.getElementById('debug-debounce');
        if (debEl) debEl.innerText = `${Math.min(debug.debounceElapsedMs, debug.debounceRequiredMs).toFixed(0)}/${debug.debounceRequiredMs}ms`;

        const dsdtEl = document.getElementById('debug-dsdt');
        if (dsdtEl) dsdtEl.innerText = (debug.dSdt || 0).toFixed(2);

        const badge = document.getElementById('debug-lock-badge');
        if (badge) badge.innerText = debug.activeFormation;
    }

    function renderLoop(now) {
        requestAnimationFrame(renderLoop);

        const dt = Math.min((now - lastTime) / 1000.0, 0.05);
        lastTime = now;

        frameCounter++;
        if (now - fpsTimer >= 1000) {
            currentFps = Math.round((frameCounter * 1000) / (now - fpsTimer));
            frameCounter = 0;
            fpsTimer = now;
            const fpsEl = document.getElementById('render-fps');
            if (fpsEl) fpsEl.innerText = `${currentFps} FPS`;
        }

        // Mouse Fallback khi chưa bật Camera hoặc chưa thấy tay
        const hasHand = handTracker && handTracker.isTracking && handTracker.lastData.numHands > 0;
        if (CONFIG.simulationMode || !hasHand) {
            swarmEngine.setTarget(
                mouseState.x, mouseState.y, mouseState.z,
                mouseState.nx, mouseState.ny, mouseState.nz
            );
        }

        // Cập nhật vật lý đàn kiếm + Dual InstancedMesh matrices + aSpeed
        swarmEngine.update(dt, swordRenderer);

        // Cập nhật Debug Spine & Bishop Frame nếu bật
        if (spineDebugGroup) {
            const showSpine = CONFIG.showDebugSpine && swarmEngine.currentMode === "DU_LONG" && swarmEngine.duLongFlock;
            spineDebugGroup.visible = Boolean(showSpine);
            if (showSpine) {
                const spineArr = spineDebugLine.geometry.attributes.position.array;
                const waveArr = waveDebugLine.geometry.attributes.position.array;
                const bishopArr = bishopDebugLines.geometry.attributes.position.array;
                const vCount = swarmEngine.duLongFlock.fillDebugBuffers(spineArr, waveArr, bishopArr, swarmEngine.time, 10);
                spineDebugLine.geometry.attributes.position.needsUpdate = true;
                waveDebugLine.geometry.attributes.position.needsUpdate = true;
                bishopDebugLines.geometry.setDrawRange(0, vCount);
                bishopDebugLines.geometry.attributes.position.needsUpdate = true;
            }
        }

        // Cập nhật Vệt Kiếm Khí tách biệt tại đốc kiếm (hỗ trợ màu Tam Sắc từng thanh kiếm)
        if (trailSystem && CONFIG.showTrails) {
            trailSystem.update(swarmEngine, swordRenderer);
        }

        // Camera Shake & Rim Boost khi phóng Vạn Kiếm Tề Phát
        if (shakeIntensity > 0.005) {
            camera.position.x = (Math.random() - 0.5) * shakeIntensity;
            camera.position.y = (Math.random() - 0.5) * shakeIntensity;
            camera.position.z = BASE_CAM_Z + (Math.random() - 0.5) * shakeIntensity * 0.5;
            shakeIntensity *= Math.exp(-7.5 * dt);
        } else {
            camera.position.set(0, 0, BASE_CAM_Z);
        }

        if (rimBoost > 1.005) {
            rimBoost = 1.0 + (rimBoost - 1.0) * Math.exp(-3.0 * dt);
            swordRenderer.setRimBoost(rimBoost);
        } else if (rimBoost !== 1.0) {
            rimBoost = 1.0;
            swordRenderer.setRimBoost(1.0);
        }

        // Điều chế âm thanh theo động năng đàn kiếm
        if (soundFX) {
            soundFX.updateSwarmDynamics(swarmEngine.meanVelocity);
        }

        // AR Background Visibility
        if (arBgMesh) {
            arBgMesh.visible = Boolean(CONFIG.showARBackground && handTracker && handTracker.isTracking);
        }

        // Render qua PostFX (UnrealBloomPass threshold 0.82)
        if (postFX) {
            postFX.render();
        } else {
            renderer.render(scene, camera);
        }

        updateEnergyBar(swarmEngine.meanVelocity);
    }

    function updateEnergyBar(meanVel) {
        const bar = document.getElementById('energy-fill');
        const text = document.getElementById('energy-value');
        if (bar) {
            const percent = Math.min(Math.round((meanVel / 65.0) * 100), 100);
            bar.style.width = `${percent}%`;
            if (text) text.innerText = `${percent}%`;
        }
    }

    function setSwordDensity(count) {
        const clamped = Math.min(Math.max(count, 500), CONFIG.maxSwords);
        CONFIG.swordCount = clamped;
        const label = document.getElementById('label-sword-count');
        const slider = document.getElementById('slider-swords');
        if (label) label.innerText = `${clamped.toLocaleString()} Kiếm`;
        if (slider) slider.value = clamped;

        if (swarmEngine) swarmEngine.setSwordsCount(clamped);
        if (swordRenderer) swordRenderer.setCount(clamped);

        document.querySelectorAll('.preset-btn[data-count]').forEach(btn => {
            btn.classList.toggle('active', parseInt(btn.getAttribute('data-count'), 10) === clamped);
        });
    }

    function setTheme(themeId) {
        CONFIG.theme = themeId;
        if (swordRenderer) {
            swordRenderer.setTheme(themeId);
            if (trailSystem) {
                trailSystem.setColor(swordRenderer.currentTheme.trailColor);
            }
        }
        document.querySelectorAll('.theme-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-theme') === themeId);
        });
    }

    function setupEventListeners() {
        window.addEventListener('resize', () => {
            const w = window.innerWidth;
            const h = window.innerHeight;
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
            if (postFX) postFX.setSize(w, h);
        });

        window.addEventListener('contextmenu', (e) => {
            if (!e.target.closest('#hud-container')) e.preventDefault();
        });

        window.addEventListener('mousemove', (e) => {
            const normX = (e.clientX / window.innerWidth) * 2 - 1;
            const normY = -(e.clientY / window.innerHeight) * 2 + 1;

            if (mouseState.isRightDown || e.shiftKey) {
                // Nghiêng pháp tuyến n_palm 3D theo chuột để test nghiêng cổ tay
                const tiltX = Math.max(-0.8, Math.min(0.8, normX * 0.9));
                const tiltY = Math.max(-0.8, Math.min(0.8, normY * 0.9));
                const nz = Math.sqrt(Math.max(0.15, 1.0 - tiltX * tiltX - tiltY * tiltY));
                mouseState.nx = tiltX;
                mouseState.ny = tiltY;
                mouseState.nz = nz;
            } else {
                mouseState.x = normX * 48.0;
                mouseState.y = normY * 28.0;
            }
        });

        window.addEventListener('mousedown', (e) => {
            if (e.target.closest('.interactive')) return;
            if (soundFX) soundFX.resume();
            if (e.button === 2) {
                mouseState.isRightDown = true;
            } else if (e.button === 1) {
                applyFormation("VAN_KIEM_TE_PHAT");
            }
        });

        window.addEventListener('mouseup', (e) => {
            if (e.button === 2) {
                mouseState.isRightDown = false;
            }
        });

        window.addEventListener('keydown', (e) => {
            if (soundFX) soundFX.resume();

            switch (e.key) {
                case '0': mouseState.manualMode = "HON_NGUYEN"; applyFormation("HON_NGUYEN"); break;
                case '1': mouseState.manualMode = "DU_LONG"; applyFormation("DU_LONG"); break;
                case '2': mouseState.manualMode = "SONG_HOAN"; applyFormation("SONG_HOAN"); break;
                case '3': mouseState.manualMode = "PHUONG_HOANG"; applyFormation("PHUONG_HOANG"); break;
                case '4': mouseState.manualMode = "THANH_LIEN"; applyFormation("THANH_LIEN"); break;
                case '5': mouseState.manualMode = "VAN_KIEM_QUY_TONG"; applyFormation("VAN_KIEM_QUY_TONG"); break;
                case ' ':
                    e.preventDefault();
                    applyFormation("VAN_KIEM_TE_PHAT");
                    break;
                case 'c': case 'C': toggleCamera(); break;
                case 'm': case 'M': toggleAudio(); break;
                case 'd': case 'D': toggleDebugCV(); break;
                case 'b': case 'B': toggleBloom(); break;
                case 'h': case 'H': toggleHUD(); break;
                case 'a': case 'A': toggleARBackground(); break;
                case 't': case 'T': toggleTrails(); break;
                case 'v': case 'V': toggleDebugSpine(); break;
                case 'g': case 'G': toggleFormationBanner(); break;
                case 's': case 'S':
                    CONFIG.simulationMode = !CONFIG.simulationMode;
                    break;
            }
        });
    }

    function setupHUD() {
        const camBtn = document.getElementById('btn-toggle-camera');
        if (camBtn) camBtn.addEventListener('click', () => toggleCamera());

        const soundBtn = document.getElementById('btn-toggle-sound');
        if (soundBtn) soundBtn.addEventListener('click', () => toggleAudio());

        const debugBtn = document.getElementById('btn-toggle-debug');
        if (debugBtn) debugBtn.addEventListener('click', () => toggleDebugCV());

        const bannerBtn = document.getElementById('btn-toggle-banner');
        if (bannerBtn) bannerBtn.addEventListener('click', () => toggleFormationBanner());

        document.querySelectorAll('.formation-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                if (soundFX) soundFX.resume();
                const mode = btn.getAttribute('data-mode');
                mouseState.manualMode = mode;
                applyFormation(mode);
            });
        });

        const swordSlider = document.getElementById('slider-swords');
        if (swordSlider) {
            swordSlider.addEventListener('input', (e) => {
                setSwordDensity(parseInt(e.target.value, 10));
            });
        }

        document.querySelectorAll('.preset-btn[data-count]').forEach(btn => {
            btn.addEventListener('click', () => {
                setSwordDensity(parseInt(btn.getAttribute('data-count'), 10));
            });
        });

        const syncDuLongSliders = (params) => {
            const setVal = (id, lblId, val, digits) => {
                const el = document.getElementById(id);
                const lbl = document.getElementById(lblId);
                if (el) el.value = val;
                if (lbl) lbl.innerText = Number(val).toFixed(digits);
            };
            setVal('slider-dulong-vcruise', 'label-dulong-vcruise', params.vCruise, 0);
            setVal('slider-dulong-rmax', 'label-dulong-rmax', params.RMax, 2);
            setVal('slider-dulong-amax', 'label-dulong-amax', params.AMax, 1);
            setVal('slider-dulong-lflock', 'label-dulong-lflock', params.LFlock, 0);
        };

        document.querySelectorAll('.dulong-preset-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const presetId = btn.getAttribute('data-dulong-preset');
                if (swarmEngine && swarmEngine.duLongFlock) {
                    const preset = swarmEngine.duLongFlock.applyPreset(presetId);
                    if (preset) {
                        setSwordDensity(preset.count);
                        syncDuLongSliders(swarmEngine.duLongFlock.params);
                        mouseState.manualMode = "DU_LONG";
                        applyFormation("DU_LONG");
                    }
                }
                document.querySelectorAll('.dulong-preset-btn').forEach(b => {
                    b.classList.toggle('active', b.getAttribute('data-dulong-preset') === presetId);
                });
            });
        });

        const bindDuLongSlider = (sliderId, labelId, paramKey, digits) => {
            const el = document.getElementById(sliderId);
            const lbl = document.getElementById(labelId);
            if (!el) return;
            el.addEventListener('input', (e) => {
                const val = parseFloat(e.target.value);
                if (lbl) lbl.innerText = val.toFixed(digits);
                if (swarmEngine && swarmEngine.duLongFlock) {
                    swarmEngine.duLongFlock.setParams({ [paramKey]: val });
                }
            });
        };
        bindDuLongSlider('slider-dulong-vcruise', 'label-dulong-vcruise', 'vCruise', 0);
        bindDuLongSlider('slider-dulong-rmax', 'label-dulong-rmax', 'RMax', 2);
        bindDuLongSlider('slider-dulong-amax', 'label-dulong-amax', 'AMax', 1);
        bindDuLongSlider('slider-dulong-lflock', 'label-dulong-lflock', 'LFlock', 0);

        const chkShowBanner = document.getElementById('chk-show-banner');
        if (chkShowBanner) {
            chkShowBanner.addEventListener('change', (e) => {
                toggleFormationBanner(e.target.checked);
            });
        }

        const chkDebugSpine = document.getElementById('chk-debug-spine');
        if (chkDebugSpine) {
            chkDebugSpine.addEventListener('change', (e) => {
                CONFIG.showDebugSpine = e.target.checked;
            });
        }

        const bloomSlider = document.getElementById('slider-bloom');
        const bloomValLabel = document.getElementById('label-bloom-val');
        if (bloomSlider) {
            bloomSlider.addEventListener('input', (e) => {
                const val = parseFloat(e.target.value);
                if (bloomValLabel) bloomValLabel.innerText = val.toFixed(2);
                if (postFX) postFX.setBloomStrength(val);
            });
        }

        document.querySelectorAll('.theme-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                setTheme(btn.getAttribute('data-theme'));
            });
        });

        const chkAr = document.getElementById('chk-ar-bg');
        if (chkAr) {
            chkAr.addEventListener('change', (e) => {
                CONFIG.showARBackground = e.target.checked;
            });
        }

        const chkTrails = document.getElementById('chk-trails');
        if (chkTrails) {
            chkTrails.addEventListener('change', (e) => {
                CONFIG.showTrails = e.target.checked;
                if (trailSystem && trailSystem.lineSegments) {
                    trailSystem.lineSegments.visible = CONFIG.showTrails;
                    if (!CONFIG.showTrails) trailSystem.reset();
                }
            });
        }

        const settingsToggle = document.getElementById('btn-settings-toggle');
        const settingsPanel = document.getElementById('settings-panel');
        if (settingsToggle && settingsPanel) {
            settingsToggle.addEventListener('click', () => {
                settingsPanel.classList.toggle('hidden');
            });
        }
    }

    async function toggleCamera() {
        if (!handTracker) return;
        const camBtn = document.getElementById('btn-toggle-camera');
        const camPreview = document.getElementById('webcam-preview-box');
        const previewVideo = document.getElementById('webcam-preview');

        if (handTracker.isTracking) {
            handTracker.stopCamera();
            if (camBtn) camBtn.innerHTML = `📷 Bật Camera`;
            if (camPreview) camPreview.style.display = 'none';
            if (previewVideo) previewVideo.srcObject = null;
        } else {
            if (camBtn) camBtn.innerHTML = `⏳ Đang kết nối...`;
            const ok = await handTracker.startCamera();
            if (ok) {
                if (camBtn) camBtn.innerHTML = `🛑 Tắt Camera`;
                if (camPreview) camPreview.style.display = 'block';
                if (previewVideo && videoEl) previewVideo.srcObject = videoEl.srcObject;
                if (soundFX) soundFX.resume();
            } else {
                if (camBtn) camBtn.innerHTML = `⚠️ Thử lại Camera`;
                alert("Không thể mở Webcam. Bạn vẫn có thể điều khiển bằng Chuột + Phím 0-5 & Space!");
            }
        }
    }

    function toggleAudio() {
        if (!soundFX) return;
        const muted = soundFX.toggleMute();
        const soundBtn = document.getElementById('btn-toggle-sound');
        if (soundBtn) {
            soundBtn.innerHTML = muted ? `🔊 Âm Thanh` : `🔇 Tắt Âm`;
        }
    }

    function toggleDebugCV() {
        CONFIG.showDebugCV = !CONFIG.showDebugCV;
        const panel = document.getElementById('cv-debug-panel');
        if (panel) panel.classList.toggle('hidden', !CONFIG.showDebugCV);
    }

    function toggleBloom() {
        if (!postFX) return;
        postFX.enabled = !postFX.enabled;
    }

    function toggleHUD() {
        const hud = document.getElementById('hud-container');
        if (hud) hud.classList.toggle('hidden');
    }

    function toggleARBackground() {
        CONFIG.showARBackground = !CONFIG.showARBackground;
        const chkAr = document.getElementById('chk-ar-bg');
        if (chkAr) chkAr.checked = CONFIG.showARBackground;
    }

    function toggleTrails() {
        CONFIG.showTrails = !CONFIG.showTrails;
        const chkTrails = document.getElementById('chk-trails');
        if (chkTrails) chkTrails.checked = CONFIG.showTrails;
        if (trailSystem && trailSystem.lineSegments) {
            trailSystem.lineSegments.visible = CONFIG.showTrails;
            if (!CONFIG.showTrails) trailSystem.reset();
        }
    }

    function toggleDebugSpine() {
        CONFIG.showDebugSpine = !CONFIG.showDebugSpine;
        const chk = document.getElementById('chk-debug-spine');
        if (chk) chk.checked = CONFIG.showDebugSpine;
    }

    function toggleFormationBanner(forceState = null) {
        CONFIG.showBanner = (forceState !== null) ? Boolean(forceState) : !CONFIG.showBanner;
        const dash = document.getElementById('formation-dashboard');
        const btn = document.getElementById('btn-toggle-banner');
        const chk = document.getElementById('chk-show-banner');
        if (dash) dash.classList.toggle('hidden', !CONFIG.showBanner);
        if (btn) btn.classList.toggle('active', CONFIG.showBanner);
        if (chk) chk.checked = CONFIG.showBanner;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
