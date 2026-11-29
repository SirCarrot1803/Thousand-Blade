/**
 * SwordSwarmCPU.js (V2 Compatibility Wrapper -> SwordSwarmEngine.js)
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['./SwordSwarmEngine'], factory);
    } else if (typeof exports === 'object') {
        module.exports = require('./SwordSwarmEngine.js').SwordSwarmEngine;
    } else {
        root.SwordSwarmCPU = root.SwordSwarmEngineModule ? root.SwordSwarmEngineModule.SwordSwarmEngine : null;
    }
}(typeof self !== 'undefined' ? self : this, function (SwordSwarmEngineModule) {
    return SwordSwarmEngineModule ? SwordSwarmEngineModule.SwordSwarmEngine : null;
}));
