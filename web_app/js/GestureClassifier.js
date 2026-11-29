/**
 * GestureClassifier.js (V2 Compatibility Wrapper -> GestureEngine.js)
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['./GestureEngine'], factory);
    } else if (typeof exports === 'object') {
        module.exports = require('./GestureEngine.js');
    } else {
        const engine = root.GestureEngineModule;
        root.GestureClassifierModule = engine ? {
            GESTURE_MODES: engine.GESTURE_MODES,
            FINGER_COUNT_TO_MODE: engine.FINGER_COUNT_TO_MODE,
            GESTURE_METADATA: engine.GESTURE_METADATA,
            GestureClassifier: engine.GestureEngine,
            GestureEngine: engine.GestureEngine,
            scoreFinger3D: engine.scoreFinger3D,
            scoreThumb3D: engine.scoreThumb3D
        } : {};
    }
}(typeof self !== 'undefined' ? self : this, function (GestureEngineModule) {
    return GestureEngineModule;
}));
