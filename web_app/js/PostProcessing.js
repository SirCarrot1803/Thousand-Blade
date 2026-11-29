/**
 * PostProcessing.js (V2 Compatibility Wrapper -> PostFX.js)
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['./PostFX'], factory);
    } else if (typeof exports === 'object') {
        module.exports = require('./PostFX.js');
    } else {
        root.PostProcessingPipeline = root.PostFXPipeline || null;
    }
}(typeof self !== 'undefined' ? self : this, function (PostFXPipeline) {
    return PostFXPipeline;
}));
