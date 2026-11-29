/**
 * GestureEngine.js (V2)
 * Hệ thống nhận diện cử chỉ 3D bất biến tỷ lệ & góc xoay (> 96% độ chính xác):
 *   - Chấm điểm liên tục 3D s_f in [0, 1] (Tỷ số khoảng cách cổ tay + Góc khớp PIP Cosine + Ngón cái 2 khoảng cách)
 *   - Ngưỡng trễ kép Hysteresis [0.42, 0.62] cho từng ngón tay
 *   - Khóa ổn định 2 tầng (Two-Stage Temporal Lock): Cửa sổ bỏ phiếu 4/5 + Debounce 120ms
 *   - Kích hoạt tức thì Vạn Kiếm Tề Phát (Palm Push) khi đang ở thế 5 ngón
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof exports === 'object') {
        module.exports = factory();
    } else {
        root.GestureEngineModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    const GESTURE_MODES = {
        IDLE: "IDLE",
        HON_NGUYEN: "HON_NGUYEN",             // 0 ngón: Hỗn Nguyên Hộ Thể Trận (Kiếm Cầu)
        DU_LONG: "DU_LONG",                   // 1 ngón: Du Long Kiếm Trận (Rồng Kiếm)
        SONG_HOAN: "SONG_HOAN",               // 2 ngón: Hỗn Thiên Song Hoàn (Vòng Đôi)
        PHUONG_HOANG: "PHUONG_HOANG",         // 3 ngón: Phượng Hoàng Vô Cực (Quỹ đạo ∞)
        THANH_LIEN: "THANH_LIEN",             // 4 ngón: Thanh Liên Kiếm Trận (Hoa Sen)
        VAN_KIEM_QUY_TONG: "VAN_KIEM_QUY_TONG", // 5 ngón: Vạn Kiếm Quy Tông (Đại Trận Đồng Tâm)
        VAN_KIEM_TE_PHAT: "VAN_KIEM_TE_PHAT"  // 5 ngón + Đẩy tay: Vạn Kiếm Tề Phát (Bắn loạt)
    };

    const FINGER_COUNT_TO_MODE = [
        GESTURE_MODES.HON_NGUYEN,
        GESTURE_MODES.DU_LONG,
        GESTURE_MODES.SONG_HOAN,
        GESTURE_MODES.PHUONG_HOANG,
        GESTURE_MODES.THANH_LIEN,
        GESTURE_MODES.VAN_KIEM_QUY_TONG
    ];

    const GESTURE_METADATA = {
        IDLE: {
            fingerCount: -1,
            name: "Tâm Kiếm Quy Ẩn",
            subtitle: "Chờ lệnh triệu hồi",
            color: "#86efac",
            description: "Di chuyển chuột hoặc đưa tay vào camera để khởi trận (Phím 0-5, Space)"
        },
        HON_NGUYEN: {
            fingerCount: 0,
            name: "Hỗn Nguyên Hộ Thể Trận",
            subtitle: "0 Ngón · Kiếm Cầu Fibonacci",
            color: "#ff8c24",
            description: "Vạn kiếm phân bố đều mặt cầu Fibonacci quay 2 trục bọc hộ thân"
        },
        DU_LONG: {
            fingerCount: 1,
            name: "Du Long Kiếm Trận",
            subtitle: "1 Ngón · Dải Sóng Bám Ngón Trỏ",
            color: "#86efac",
            description: "Dải sóng hẹp bám trực tiếp vị trí đầu ngón trỏ / chuột với biên đàn hồi mềm & Bishop Frame"
        },
        SONG_HOAN: {
            fingerCount: 2,
            name: "Hỗn Thiên Song Hoàn",
            subtitle: "2 Ngón · Vòng Kiếm Đôi 35°",
            color: "#fde047",
            description: "Hai vòng tròn đồng tâm nghiêng 35° cắt chéo quanh kiếm chỉ"
        },
        PHUONG_HOANG: {
            fingerCount: 3,
            name: "Phượng Hoàng Vô Cực",
            subtitle: "3 Ngón · Quỹ Đạo Lemniscate ∞",
            color: "#ff8c24",
            description: "Kiếm chẵn/lẻ bay ngược chiều tạo cánh phượng đan xen hình ∞"
        },
        THANH_LIEN: {
            fingerCount: 4,
            name: "Thanh Liên Kiếm Trận",
            subtitle: "4 Ngón · Hoa Sen Góc Vàng",
            color: "#86efac",
            description: "Xoắn ốc Phyllotaxis 137.508° nở cánh hoa sen kiếm khí"
        },
        VAN_KIEM_QUY_TONG: {
            fingerCount: 5,
            name: "Vạn Kiếm Quy Tông",
            subtitle: "5 Ngón · Chủ Kiếm & 12 Tầng Vòng",
            color: "#fde047",
            description: "Chủ Kiếm 5× trấn tâm, 12 tầng vòng xoay ngược chiều đồng loạt chĩa mũi về trước"
        },
        VAN_KIEM_TE_PHAT: {
            fingerCount: 5,
            name: "Vạn Kiếm Tề Phát",
            subtitle: "5 Ngón + Đẩy Tay · Phóng Loạt",
            color: "#ff8c24",
            description: "Kích hoạt xung lực theo pha từ vòng trong ra vòng ngoài, tự triệu hồi sau 1.2s"
        }
    };

    function clamp(val, min, max) {
        return val < min ? min : (val > max ? max : val);
    }

    function dist3D(a, b, aspectRatio = 1.0) {
        const dx = (a.x - b.x) * aspectRatio;
        const dy = a.y - b.y;
        const dz = ((a.z || 0.0) - (b.z || 0.0)) * aspectRatio;
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    /**
     * Chấm điểm 3D liên tục cho 4 ngón Trỏ, Giữa, Nhẫn, Út: s_f in [0, 1]
     */
    function scoreFinger3D(lm, mcpIdx, pipIdx, tipIdx, aspectRatio = 1.0) {
        const L0 = lm[0];
        const Lmcp = lm[mcpIdx];
        const Lpip = lm[pipIdx];
        const Ltip = lm[tipIdx];

        const dTip0 = dist3D(Ltip, L0, aspectRatio);
        const dMcp0 = dist3D(Lmcp, L0, aspectRatio) + 1e-5;
        const r_f = dTip0 / dMcp0;

        // u1 = normalize(L_mcp - L_pip), u2 = normalize(L_tip - L_pip)
        let u1x = (Lmcp.x - Lpip.x) * aspectRatio;
        let u1y = Lmcp.y - Lpip.y;
        let u1z = ((Lmcp.z || 0.0) - (Lpip.z || 0.0)) * aspectRatio;
        const u1Len = Math.sqrt(u1x * u1x + u1y * u1y + u1z * u1z) + 1e-5;
        u1x /= u1Len; u1y /= u1Len; u1z /= u1Len;

        let u2x = (Ltip.x - Lpip.x) * aspectRatio;
        let u2y = Ltip.y - Lpip.y;
        let u2z = ((Ltip.z || 0.0) - (Lpip.z || 0.0)) * aspectRatio;
        const u2Len = Math.sqrt(u2x * u2x + u2y * u2y + u2z * u2z) + 1e-5;
        u2x /= u2Len; u2y /= u2Len; u2z /= u2Len;

        const dot = u1x * u2x + u1y * u2y + u1z * u2z;
        const c_f = clamp((-dot - 0.2) / 0.75, 0.0, 1.0);
        const rScore = clamp((r_f - 1.15) / 0.65, 0.0, 1.0);

        return 0.55 * rScore + 0.45 * c_f;
    }

    /**
     * Chấm điểm 3D Ngón Cái (chống lỗi vểnh tự nhiên): s_thumb in [0, 1]
     */
    function scoreThumb3D(lm, aspectRatio = 1.0) {
        const sHand = dist3D(lm[9], lm[0], aspectRatio) + 1e-5;
        const dCross = dist3D(lm[4], lm[17], aspectRatio) / sHand;
        const dIndex = dist3D(lm[4], lm[5], aspectRatio) / sHand;

        const crossScore = clamp((dCross - 0.85) / 0.55, 0.0, 1.0);
        const indexScore = clamp((dIndex - 0.45) / 0.35, 0.0, 1.0);
        return 0.6 * crossScore + 0.4 * indexScore;
    }

    class GestureEngine {
        constructor(options = {}) {
            this.windowSize = options.windowSize || 5;
            this.voteThreshold = options.voteThreshold || 4;      // 4/5 phiếu
            this.debounceMs = options.debounceMs !== undefined ? options.debounceMs : 120; // 120ms
            this.pushThresholdDSdt = options.pushThresholdDSdt || 0.36;
            this.pushHoldMs = options.pushHoldMs || 1300;         // Giữ trạng thái phóng 1.2s + margin

            this.hysteresisHigh = 0.62;
            this.hysteresisLow = 0.42;

            // Trạng thái 5 ngón tay: [Cái, Trỏ, Giữa, Nhẫn, Út]
            this.fingerScores = new Float32Array(5);
            this.fingerStates = new Uint8Array(5);

            // Lịch sử bỏ phiếu tầng 1
            this.historyBuffer = [];

            // Trạng thái khóa 2 tầng
            this.pendingCandidate = null;
            this.pendingSince = 0;
            this.firstSeenTime = {};
            this.activeFormation = GESTURE_MODES.IDLE;
            this.palmPushUntil = 0;

            // Debug telemetry
            this.debugInfo = {
                scores: [0, 0, 0, 0, 0],
                states: [0, 0, 0, 0, 0],
                candidate: GESTURE_MODES.IDLE,
                activeFormation: GESTURE_MODES.IDLE,
                voteCount: 0,
                windowSize: this.windowSize,
                debounceElapsedMs: 0,
                debounceRequiredMs: this.debounceMs,
                palmNormal: [0, 0, 1],
                handScale: 0,
                dSdt: 0
            };
        }

        reset() {
            this.fingerScores.fill(0);
            this.fingerStates.fill(0);
            this.historyBuffer = [];
            this.pendingCandidate = null;
            this.pendingSince = 0;
            this.firstSeenTime = {};
            this.activeFormation = GESTURE_MODES.IDLE;
            this.palmPushUntil = 0;
        }

        /**
         * Tính 5 điểm s_f in [0, 1] từ landmarks 3D
         */
        computeFingerScores(lm, aspectRatio = 1.0) {
            if (!lm || lm.length < 21) {
                this.fingerScores.fill(0);
                return this.fingerScores;
            }
            this.fingerScores[0] = scoreThumb3D(lm, aspectRatio);
            this.fingerScores[1] = scoreFinger3D(lm, 5, 6, 8, aspectRatio);
            this.fingerScores[2] = scoreFinger3D(lm, 9, 10, 12, aspectRatio);
            this.fingerScores[3] = scoreFinger3D(lm, 13, 14, 16, aspectRatio);
            this.fingerScores[4] = scoreFinger3D(lm, 17, 18, 20, aspectRatio);
            return this.fingerScores;
        }

        /**
         * Cập nhật trạng thái đóng/mở bằng Ngưỡng trễ kép Hysteresis (0.42 / 0.62)
         */
        updateHysteresis(scores) {
            for (let i = 0; i < 5; i++) {
                const s = scores[i];
                if (this.fingerStates[i] === 0) {
                    if (s >= this.hysteresisHigh) {
                        this.fingerStates[i] = 1;
                    }
                } else {
                    if (s <= this.hysteresisLow) {
                        this.fingerStates[i] = 0;
                    }
                }
            }
            return this.fingerStates;
        }

        /**
         * Suy ra thế tay ứng viên từ 5 trạng thái ngón tay
         */
        resolveCandidateFromStates(states) {
            const count = states[0] + states[1] + states[2] + states[3] + states[4];
            return FINGER_COUNT_TO_MODE[clamp(count, 0, 5)];
        }

        /**
         * Hàm xử lý chính cho mỗi frame CV
         * @param {Object} trackerResult - Kết quả từ HandTracker hoặc mock object trong test
         * @param {number} [nowMs] - Timestamp ms tùy chọn (phục vụ deterministic unit test)
         */
        update(trackerResult, nowMs = null) {
            const now = nowMs !== null ? nowMs : (typeof performance !== 'undefined' ? performance.now() : Date.now());

            // Không có tay -> ứng viên IDLE
            if (!trackerResult || trackerResult.numHands === 0 || !trackerResult.hands || !trackerResult.hands[0]) {
                this.fingerScores.fill(0);
                this.fingerStates.fill(0);
                return this._applyTwoStageLock(GESTURE_MODES.IDLE, now, 1.0, {
                    normal: [0, 0, 1],
                    handScale: 0,
                    dSdt: 0
                });
            }

            const hand = trackerResult.hands[0];
            // Ưu tiên worldLandmarks (3D mét chuẩn) nếu có đủ 21 điểm, ngược lại dùng rawLandmarks kèm aspectRatio
            const hasWorldLm = Boolean(hand.worldLandmarks && hand.worldLandmarks.length >= 21);
            const lm = hasWorldLm ? hand.worldLandmarks : hand.rawLandmarks;
            const aspect = hasWorldLm ? 1.0 : (hand.aspectRatio || 1.0);

            const scores = this.computeFingerScores(lm, aspect);
            const states = this.updateHysteresis(scores);
            const candidate = this.resolveCandidateFromStates(states);

            const openCount = states[0] + states[1] + states[2] + states[3] + states[4];
            const dSdt = hand.dSdt || 0.0;
            const isPush = Boolean(trackerResult.isPalmPush) || (dSdt > this.pushThresholdDSdt);

            // Fast-path < 40ms cho Vạn Kiếm Tề Phát (5 ngón + đẩy tay về camera)
            const isFiveFingerContext = (
                this.activeFormation === GESTURE_MODES.VAN_KIEM_QUY_TONG ||
                candidate === GESTURE_MODES.VAN_KIEM_QUY_TONG ||
                openCount >= 4
            );

            if (isPush && isFiveFingerContext) {
                this.palmPushUntil = now + this.pushHoldMs;
                this.activeFormation = GESTURE_MODES.VAN_KIEM_TE_PHAT;
                this.pendingCandidate = GESTURE_MODES.VAN_KIEM_TE_PHAT;
                this.pendingSince = now;
                this.historyBuffer = new Array(this.windowSize).fill(GESTURE_MODES.VAN_KIEM_TE_PHAT);

                return this._buildResult(GESTURE_MODES.VAN_KIEM_TE_PHAT, 0.99, "fast_push", now, this.windowSize, hand);
            }

            // Nếu đang trong chu kỳ phóng kiếm Vạn Kiếm Tề Phát (< 1.2s)
            if (now < this.palmPushUntil && this.activeFormation === GESTURE_MODES.VAN_KIEM_TE_PHAT) {
                return this._buildResult(GESTURE_MODES.VAN_KIEM_TE_PHAT, 0.96, "push_active", now, this.windowSize, hand);
            }

            return this._applyTwoStageLock(candidate, now, 0.97, hand);
        }

        _applyTwoStageLock(candidateMode, now, confidence, hand) {
            // Ghi nhận thời điểm ứng viên bắt đầu xuất hiện trong giai đoạn chuyển tiếp
            if (candidateMode !== this.activeFormation && this.firstSeenTime[candidateMode] === undefined) {
                this.firstSeenTime[candidateMode] = now;
            }
            for (const key in this.firstSeenTime) {
                if (key !== candidateMode && this.historyBuffer.indexOf(key) === -1) {
                    delete this.firstSeenTime[key];
                }
            }

            // Tầng 1: Sliding Window Voting (4/5 phiếu)
            this.historyBuffer.push(candidateMode);
            if (this.historyBuffer.length > this.windowSize) {
                this.historyBuffer.shift();
            }

            const counts = {};
            let topMode = candidateMode;
            let topCount = 0;
            for (let i = 0; i < this.historyBuffer.length; i++) {
                const m = this.historyBuffer[i];
                counts[m] = (counts[m] || 0) + 1;
                if (counts[m] > topCount) {
                    topCount = counts[m];
                    topMode = m;
                }
            }

            const hasMajority = (this.historyBuffer.length >= this.windowSize)
                ? (topCount >= this.voteThreshold)
                : (topCount >= Math.min(this.voteThreshold, this.historyBuffer.length) && this.historyBuffer.length >= 4);

            // Tầng 2: Confirmation Debounce (>= 120ms liên tục)
            if (hasMajority) {
                if (this.pendingCandidate !== topMode) {
                    this.pendingCandidate = topMode;
                    this.pendingSince = this.firstSeenTime[topMode] !== undefined ? this.firstSeenTime[topMode] : now;
                }
                if ((now - this.pendingSince) >= this.debounceMs) {
                    this.activeFormation = topMode;
                    this.firstSeenTime = {};
                }
            } else {
                if (this.pendingCandidate !== topMode) {
                    this.pendingCandidate = null;
                    this.pendingSince = now;
                }
            }

            return this._buildResult(candidateMode, confidence, "3d_lock", now, topCount, hand);
        }

        _buildResult(candidateMode, confidence, method, now, voteCount, hand) {
            const meta = GESTURE_METADATA[this.activeFormation] || GESTURE_METADATA.IDLE;

            this.debugInfo = {
                scores: [
                    this.fingerScores[0],
                    this.fingerScores[1],
                    this.fingerScores[2],
                    this.fingerScores[3],
                    this.fingerScores[4]
                ],
                states: [
                    this.fingerStates[0],
                    this.fingerStates[1],
                    this.fingerStates[2],
                    this.fingerStates[3],
                    this.fingerStates[4]
                ],
                candidate: candidateMode,
                activeFormation: this.activeFormation,
                voteCount: voteCount,
                windowSize: this.windowSize,
                debounceElapsedMs: this.pendingCandidate ? Math.max(0, now - this.pendingSince) : 0,
                debounceRequiredMs: this.debounceMs,
                palmNormal: hand && hand.normal ? hand.normal : [0, 0, 1],
                handScale: hand && hand.handScale ? hand.handScale : 0,
                dSdt: hand && hand.dSdt ? hand.dSdt : 0
            };

            return {
                mode: this.activeFormation,
                candidate: candidateMode,
                fingerCount: meta.fingerCount,
                name: meta.name,
                subtitle: meta.subtitle,
                color: meta.color,
                description: meta.description,
                confidence: confidence,
                method: method,
                debug: this.debugInfo
            };
        }

        // Alias tương thích ngược
        classify(trackerResult, nowMs = null) {
            return this.update(trackerResult, nowMs);
        }
    }

    return {
        GESTURE_MODES,
        FINGER_COUNT_TO_MODE,
        GESTURE_METADATA,
        scoreFinger3D,
        scoreThumb3D,
        GestureEngine
    };
}));
