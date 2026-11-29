/**
 * SoundEffects.js
 * Hệ thống âm thanh tương tác thời gian thực bằng Web Audio API thuần (Procedural Audio Synth).
 * Tự động biến đổi âm sắc kiếm ngân, tiếng gió rít bão kiếm theo vận tốc trung bình của đàn kiếm.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof exports === 'object') {
        module.exports = factory();
    } else {
        root.SoundEffects = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    class SoundEffects {
        constructor() {
            this.ctx = null;
            this.masterGain = null;
            this.isMuted = true; // Mặc định tắt âm để tuân thủ Autoplay Policy của trình duyệt
            this.isInitialized = false;

            // Bộ tổng hợp tiếng kiếm ngân (Metallic Blade Resonator)
            this.bladeOsc = null;
            this.bladeGain = null;
            this.bladeFilter = null;

            // Bộ tổng hợp tiếng gió rít (Swarm Wind Whoosh)
            this.windNoiseNode = null;
            this.windFilter = null;
            this.windGain = null;

            this.volume = 0.5;
        }

        init() {
            if (this.isInitialized || typeof window === 'undefined') return;

            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) {
                console.warn("[SoundFX] Web Audio API không được hỗ trợ.");
                return;
            }

            this.ctx = new AudioCtx();

            // Master Gain
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.setValueAtTime(this.isMuted ? 0 : this.volume, this.ctx.currentTime);
            this.masterGain.connect(this.ctx.destination);

            this.setupBladeResonator();
            this.setupWindGenerator();

            this.isInitialized = true;
            console.log("[SoundFX] Web Audio Synth đã được khởi tạo.");
        }

        resume() {
            if (!this.isInitialized) {
                this.init();
            }
            if (this.ctx && this.ctx.state === 'suspended') {
                this.ctx.resume();
            }
        }

        setupBladeResonator() {
            if (!this.ctx) return;

            // Âm thanh kim khí ngân vang (Harmonic Blade Drone)
            this.bladeOsc = this.ctx.createOscillator();
            this.bladeOsc.type = 'sawtooth';
            this.bladeOsc.frequency.setValueAtTime(220, this.ctx.currentTime); // Nốt A3

            this.bladeFilter = this.ctx.createBiquadFilter();
            this.bladeFilter.type = 'bandpass';
            this.bladeFilter.frequency.setValueAtTime(880, this.ctx.currentTime);
            this.bladeFilter.Q.setValueAtTime(8.0, this.ctx.currentTime);

            this.bladeGain = this.ctx.createGain();
            this.bladeGain.gain.setValueAtTime(0.04, this.ctx.currentTime);

            this.bladeOsc.connect(this.bladeFilter);
            this.bladeFilter.connect(this.bladeGain);
            this.bladeGain.connect(this.masterGain);

            this.bladeOsc.start();
        }

        setupWindGenerator() {
            if (!this.ctx) return;

            // Tạo buffer tiếng ồn trắng (White noise)
            const bufferSize = this.ctx.sampleRate * 2;
            const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
            const output = noiseBuffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                output[i] = Math.random() * 2 - 1;
            }

            const whiteNoise = this.ctx.createBufferSource();
            whiteNoise.buffer = noiseBuffer;
            whiteNoise.loop = true;

            // Bộ lọc Lowpass điều chế theo vận tốc kiếm
            this.windFilter = this.ctx.createBiquadFilter();
            this.windFilter.type = 'lowpass';
            this.windFilter.frequency.setValueAtTime(300, this.ctx.currentTime);
            this.windFilter.Q.setValueAtTime(2.5, this.ctx.currentTime);

            this.windGain = this.ctx.createGain();
            this.windGain.gain.setValueAtTime(0.06, this.ctx.currentTime);

            whiteNoise.connect(this.windFilter);
            this.windFilter.connect(this.windGain);
            this.windGain.connect(this.masterGain);

            whiteNoise.start();
        }

        /**
         * Điều biến tần số và âm lượng liên tục theo vận tốc trung bình đàn kiếm
         */
        updateSwarmDynamics(meanVelocity) {
            if (!this.isInitialized || !this.ctx || this.isMuted) return;

            const t = this.ctx.currentTime;
            const normalizedSpeed = Math.min(Math.max(meanVelocity / 15.0, 0.0), 3.0);

            // Điều chỉnh tiếng ngân kiếm (Pitch & Resonant cutoff)
            if (this.bladeOsc && this.bladeFilter && this.bladeGain) {
                const targetFreq = 180 + normalizedSpeed * 260; // 180Hz -> ~960Hz
                this.bladeOsc.frequency.setTargetAtTime(targetFreq, t, 0.1);

                const filterFreq = 600 + normalizedSpeed * 1200;
                this.bladeFilter.frequency.setTargetAtTime(filterFreq, t, 0.1);

                const bladeVol = 0.02 + Math.min(normalizedSpeed * 0.05, 0.12);
                this.bladeGain.gain.setTargetAtTime(bladeVol, t, 0.1);
            }

            // Điều chỉnh tiếng gió rít vạn kiếm xé gió
            if (this.windFilter && this.windGain) {
                const windCutoff = 250 + normalizedSpeed * 2200; // 250Hz -> 6850Hz
                this.windFilter.frequency.setTargetAtTime(windCutoff, t, 0.08);

                const windVol = 0.03 + Math.min(normalizedSpeed * 0.15, 0.25);
                this.windGain.gain.setTargetAtTime(windVol, t, 0.08);
            }
        }

        /**
         * Âm thanh bộc phát khi tung chưởng Vạn Kiếm Xuyên Tâm (Palm Push)
         */
        playPalmPushBoom() {
            if (!this.isInitialized || !this.ctx || this.isMuted) return;

            const t = this.ctx.currentTime;

            // Sub bass impact
            const boomOsc = this.ctx.createOscillator();
            const boomGain = this.ctx.createGain();

            boomOsc.type = 'sine';
            boomOsc.frequency.setValueAtTime(140, t);
            boomOsc.frequency.exponentialRampToValueAtTime(32, t + 0.5);

            boomGain.gain.setValueAtTime(0.5, t);
            boomGain.gain.exponentialRampToValueAtTime(0.001, t + 0.6);

            boomOsc.connect(boomGain);
            boomGain.connect(this.masterGain);

            boomOsc.start(t);
            boomOsc.stop(t + 0.6);

            // High metallic clash
            const clashOsc = this.ctx.createOscillator();
            const clashGain = this.ctx.createGain();

            clashOsc.type = 'triangle';
            clashOsc.frequency.setValueAtTime(1200, t);
            clashOsc.frequency.exponentialRampToValueAtTime(400, t + 0.3);

            clashGain.gain.setValueAtTime(0.2, t);
            clashGain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);

            clashOsc.connect(clashGain);
            clashGain.connect(this.masterGain);

            clashOsc.start(t);
            clashOsc.stop(t + 0.35);
        }

        /**
         * Âm thanh chuyển đổi Kiếm Quyết (Formation Switch Chime)
         */
        playFormationChime(mode) {
            if (!this.isInitialized || !this.ctx || this.isMuted) return;

            const t = this.ctx.currentTime;
            const chimeOsc = this.ctx.createOscillator();
            const chimeGain = this.ctx.createGain();

            let freq = 440.0; // A4
            if (mode === "HON_NGUYEN" || mode === "FIST_ORBIT")           freq = 493.88; // B4
            if (mode === "DU_LONG" || mode === "SWORD_FINGER")           freq = 587.33; // D5
            if (mode === "SONG_HOAN")                                    freq = 659.25; // E5
            if (mode === "PHUONG_HOANG")                                 freq = 783.99; // G5
            if (mode === "THANH_LIEN" || mode === "OPEN_SHIELD")         freq = 880.00; // A5
            if (mode === "VAN_KIEM_QUY_TONG" || mode === "DUAL_HANDS")   freq = 1046.50; // C6
            if (mode === "VAN_KIEM_TE_PHAT" || mode === "PALM_PUSH")     { this.playPalmPushBoom(); return; }

            chimeOsc.type = 'sine';
            chimeOsc.frequency.setValueAtTime(freq, t);

            chimeGain.gain.setValueAtTime(0.12, t);
            chimeGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);

            chimeOsc.connect(chimeGain);
            chimeGain.connect(this.masterGain);

            chimeOsc.start(t);
            chimeOsc.stop(t + 0.45);
        }

        setVolume(vol) {
            this.volume = Math.max(0, Math.min(vol, 1.0));
            if (this.masterGain && this.ctx && !this.isMuted) {
                this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
            }
        }

        toggleMute() {
            if (!this.isInitialized) {
                this.init();
            }
            this.resume();
            this.isMuted = !this.isMuted;
            if (this.masterGain && this.ctx) {
                const targetVal = this.isMuted ? 0.0 : this.volume;
                this.masterGain.gain.setTargetAtTime(targetVal, this.ctx.currentTime, 0.05);
            }
            return this.isMuted;
        }
    }

    return SoundEffects;
}));
