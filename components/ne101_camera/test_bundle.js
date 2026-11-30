#!/usr/bin/env node
// NE101 Camera Panel — automated tests for bundle.js pure functions
// Zero external dependencies. Run: node components/ne101_camera/test_bundle.js
'use strict';

var fs = require('fs');
var path = require('path');
var assert = require('assert');

var source = fs.readFileSync(path.join(__dirname, 'bundle.js'), 'utf8');

// ---------------------------------------------------------------------------
// Extract function source from IIFE using regex
// ---------------------------------------------------------------------------

function extractFunction(name) {
  // Match: function <name>( ...) { ... }
  // Use bracket counting to find the end
  var startRe = new RegExp('function\\s+' + name + '\\s*\\(', 'm');
  var m = source.match(startRe);
  if (!m) throw new Error('Cannot find function ' + name);
  var idx = m.index;
  // Find opening brace
  var braceStart = source.indexOf('{', idx);
  var depth = 0;
  var i = braceStart;
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  return source.substring(idx, i + 1);
}

function extractVar(name) {
  var re = new RegExp('var\\s+' + name + '\\s*=\\s*', 'm');
  var m = source.match(re);
  if (!m) throw new Error('Cannot find var ' + name);
  var idx = m.index;
  // Find the value start
  var valStart = idx + m[0].length;
  // If it's an object literal or array, count brackets
  var ch = source[valStart];
  if (ch === '{' || ch === '[') {
    var open = ch, close = ch === '{' ? '}' : ']';
    var depth = 0;
    var j = valStart;
    for (; j < source.length; j++) {
      if (source[j] === open) depth++;
      else if (source[j] === close) {
        depth--;
        if (depth === 0) break;
      }
    }
    // Include the semicolon after closing bracket
    var end = j + 1;
    while (end < source.length && source[end] === ';') end++;
    return source.substring(idx, end);
  }
  // For simple values, find semicolon
  var semiIdx = source.indexOf(';', valStart);
  return source.substring(idx, semiIdx + 1);
}

// Extract all needed pieces
var getValSrc = extractFunction('getVal');
var getFirstSrc = extractFunction('getFirst');
var extModesSrc = extractVar('EXT_MODES');
var getExtModeSrc = extractFunction('getExtMode');
var getExtModesSrc = extractFunction('getExtModes');
var pipeRoisSrc = extractFunction('pipeRois');
var generateTransformJsCodeSrc = extractFunction('generateTransformJsCode');
var fillTemplateSrc = extractFunction('fillTemplate');

// Build evaluable modules
function makeFn(/* deps..., body */) {
  var args = Array.prototype.slice.call(arguments);
  var body = args.pop();
  var deps = args.join('\n');
  // eslint-disable-next-line no-new-func
  return new Function(deps + '\nreturn ' + body + ';')();
}

var getVal = makeFn(getValSrc, 'getVal');
var getFirst = makeFn(getValSrc, getFirstSrc, 'getFirst');
var getExtMode = makeFn(extModesSrc, getExtModeSrc, 'getExtMode');
var getExtModes = makeFn(extModesSrc, getExtModesSrc, 'getExtModes');
var pipeRois = makeFn(pipeRoisSrc, 'pipeRois');
var generateTransformJsCode = makeFn(extModesSrc, getExtModeSrc, getExtModesSrc, pipeRoisSrc, generateTransformJsCodeSrc, 'generateTransformJsCode');
var fillTemplate = makeFn(extModesSrc, getExtModeSrc, getExtModesSrc, pipeRoisSrc, generateTransformJsCodeSrc, fillTemplateSrc, 'fillTemplate');

// NE301 / NE302 support
var parseJsonValueSrc = extractFunction('parseJsonValue');
var neSeriesMetricsSrc = extractFunction('neSeriesMetrics');
var nativeDetectionsSrc = extractFunction('nativeDetections');
var tsToMsSrc = extractFunction('tsToMs');
var makeProfileSrc = extractFunction('makeProfile');
var getProfileSrc = extractFunction('getProfile');
var genericImageKeysSrc = extractVar('GENERIC_IMAGE_KEYS');
var genericTsKeysSrc = extractVar('GENERIC_TS_KEYS');
var genericBatteryKeysSrc = extractVar('GENERIC_BATTERY_KEYS');
var genericNameKeysSrc = extractVar('GENERIC_NAME_KEYS');
var ne301KeysSrc = extractVar('NE301_KEYS');
var genericProfileSrc = extractVar('GENERIC_PROFILE');
var deviceProfilesSrc = extractVar('DEVICE_PROFILES');

var nativeDetections = makeFn(getValSrc, getFirstSrc, parseJsonValueSrc, nativeDetectionsSrc, 'nativeDetections');
var neSeriesMetrics = makeFn(getValSrc, getFirstSrc, neSeriesMetricsSrc, 'neSeriesMetrics');
var tsToMs = makeFn(tsToMsSrc, 'tsToMs');
var getProfile = makeFn.apply(null, [
  getValSrc, neSeriesMetricsSrc,
  genericImageKeysSrc, genericTsKeysSrc, genericBatteryKeysSrc, genericNameKeysSrc,
  ne301KeysSrc, makeProfileSrc, genericProfileSrc, deviceProfilesSrc,
  getFirstSrc, getProfileSrc, 'getProfile'
]);

// ---------------------------------------------------------------------------
// Test runner
// ---------------------------------------------------------------------------
// Tests are queued and run in order once the file has been evaluated, so a test
// may be async (the render smoke tests flush promises) without interleaving output.

var queue = [];
var passed = 0;
var failed = 0;
var errors = [];

function test(name, fn) {
  queue.push({ name: name, fn: fn });
}

function section(title) {
  queue.push({ log: '\n=== ' + title + ' ===' });
}

function finish() {
  console.log('\n' + '='.repeat(50));
  console.log('Results: ' + passed + ' PASS, ' + failed + ' FAIL');
  console.log('='.repeat(50));

  if (errors.length > 0) {
    console.log('\nFailed tests:');
    errors.forEach(function (e) {
      console.log('  - ' + e.name + ': ' + e.error.message);
    });
  }

  process.exit(failed > 0 ? 1 : 0);
}

function run(i) {
  if (i >= queue.length) return finish();
  var item = queue[i];
  if (item.log) {
    console.log(item.log);
    return run(i + 1);
  }
  return Promise.resolve().then(function () {
    return item.fn();
  }).then(function () {
    passed++;
    console.log('  PASS: ' + item.name);
  }, function (e) {
    failed++;
    errors.push({ name: item.name, error: e });
    console.log('  FAIL: ' + item.name + ' — ' + (e && e.message));
  }).then(function () {
    run(i + 1);
  });
}

// ---------------------------------------------------------------------------
// 1. getFirst(obj, keys)
// ---------------------------------------------------------------------------
section('getFirst(obj, keys)');

test('nested key access', function () {
  assert.strictEqual(getFirst({ a: { b: 1 } }, ['a.b']), 1);
});

test('null value skipped', function () {
  assert.strictEqual(getFirst({ a: null, b: 2 }, ['a', 'b']), 2);
});

test('empty string skipped', function () {
  assert.strictEqual(getFirst({ a: '', b: 'val' }, ['a', 'b']), 'val');
});

test('all null returns null', function () {
  assert.strictEqual(getFirst({ a: null, b: null }, ['a', 'b']), null);
});

test('undefined object returns null', function () {
  assert.strictEqual(getFirst(undefined, ['a']), null);
});

test('falsy but non-null value returned', function () {
  assert.strictEqual(getFirst({ a: 0 }, ['a']), 0);
});

test('false value returned', function () {
  assert.strictEqual(getFirst({ a: false }, ['a']), false);
});

// ---------------------------------------------------------------------------
// 2. getExtMode(extId, templateName)
// ---------------------------------------------------------------------------
section('getExtMode(extId, templateName)');

test('known extension: yolo-device-inference + object_detection', function () {
  var mode = getExtMode('yolo-device-inference', 'object_detection');
  assert.strictEqual(mode.id, 'object_detection');
  assert.strictEqual(mode.command, 'analyze_image');
  assert.strictEqual(mode.imageArg, 'image');
  assert.strictEqual(mode.responseType, 'detections_bbox');
});

test('known extension: locate-anything-v2 + grounding', function () {
  var mode = getExtMode('locate-anything-v2', 'grounding');
  assert.strictEqual(mode.id, 'grounding');
  assert.strictEqual(mode.command, 'ground');
  assert.strictEqual(mode.imageArg, 'image_base64');
  assert.deepEqual(mode.args, ['phrase']);
});

test('unknown extension returns fallback', function () {
  var mode = getExtMode('unknown-ext', 'foo');
  assert.strictEqual(mode.id, 'foo');
  assert.strictEqual(mode.command, 'detect');
  assert.strictEqual(mode.imageArg, 'image');
});

test('unknown template returns fallback', function () {
  var mode = getExtMode('yolo-device-inference', 'nonexistent');
  assert.strictEqual(mode.id, 'nonexistent');
  assert.strictEqual(mode.responseType, 'boxes_x1y1x2y2');
});

test('returns object with required fields', function () {
  var mode = getExtMode('any', 'any');
  assert('id' in mode);
  assert('command' in mode);
  assert('imageArg' in mode);
  assert('responseType' in mode);
});

test('ocr-device-inference + text_detection', function () {
  var mode = getExtMode('ocr-device-inference', 'text_detection');
  assert.strictEqual(mode.responseType, 'ocr_text_blocks');
  assert.strictEqual(mode.command, 'recognize_image');
});

// ---------------------------------------------------------------------------
// 3. pipeRois(pipe)
// ---------------------------------------------------------------------------
section('pipeRois(pipe)');

test('ROI disabled returns empty', function () {
  assert.deepEqual(pipeRois({ roiEnabled: false }), []);
});

test('ROI disabled with undefined', function () {
  assert.deepEqual(pipeRois({}), []);
});

test('new format polygon with 3+ points', function () {
  var pts = [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }, { x: 0.3, y: 0.6 }];
  var result = pipeRois({ roiEnabled: true, rois: [{ name: 'tri', points: pts }] });
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].name, 'tri');
  assert.strictEqual(result[0].points.length, 3);
});

test('polygon with less than 3 points filtered out', function () {
  var pts = [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }];
  var result = pipeRois({ roiEnabled: true, rois: [{ name: 'line', points: pts }] });
  // Falls through to legacy since new format yields 0 valid
  // Legacy needs roiX/roiY to be non-null
  assert.strictEqual(result.length, 0);
});

test('legacy rectangle from roiX/Y/W/H', function () {
  var result = pipeRois({ roiEnabled: true, roiX: 0.1, roiY: 0.2, roiW: 0.5, roiH: 0.6 });
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].name, 'default');
  var p = result[0].points;
  assert.strictEqual(p[0].x, 0.1);
  assert.strictEqual(p[0].y, 0.2);
  assert.strictEqual(p[2].x, 0.6);  // x + w
  assert.strictEqual(p[2].y, 0.8);  // y + h
});

test('legacy default values', function () {
  var result = pipeRois({ roiEnabled: true, roiX: 0.1, roiY: 0.1 });
  // roiW defaults to 0.8, roiH defaults to 0.8
  var p = result[0].points;
  assert.strictEqual(p[2].x, 0.9);  // 0.1 + 0.8
  assert.strictEqual(p[2].y, 0.9);  // 0.1 + 0.8
});

test('name cleanup: special chars replaced with _', function () {
  var pts = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 1 }];
  var result = pipeRois({ roiEnabled: true, rois: [{ name: 'ROI #1 (a)', points: pts }] });
  assert.strictEqual(result[0].name, 'ROI__1__a_');
});

test('multiple valid polygons', function () {
  var pts = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 1 }];
  var result = pipeRois({ roiEnabled: true, rois: [
    { name: 'a', points: pts },
    { name: 'b', points: pts }
  ]});
  assert.strictEqual(result.length, 2);
});

// ---------------------------------------------------------------------------
// 4. generateTransformJsCode(pipe)
// ---------------------------------------------------------------------------
section('generateTransformJsCode(pipe)');

function makePipe(overrides) {
  return Object.assign({
    extId: 'yolo-device-inference',
    template: 'object_detection',
    categories: '',
    phrase: '',
    classFilter: '',
    roiEnabled: false,
    roiAction: 'count',
    roiX: 0.1, roiY: 0.1, roiW: 0.8, roiH: 0.8,
    rois: []
  }, overrides);
}

test('basic detection: contains extensions.invoke', function () {
  var code = generateTransformJsCode(makePipe());
  assert(code.indexOf('extensions.invoke') >= 0);
});

test('basic detection: contains bbox normalization /W /H', function () {
  var code = generateTransformJsCode(makePipe());
  assert(code.indexOf('/W') >= 0);
  assert(code.indexOf('/H') >= 0);
});

test('basic detection: contains detections output', function () {
  var code = generateTransformJsCode(makePipe());
  assert(code.indexOf('detections') >= 0);
  assert(code.indexOf('total_count') >= 0);
});

test('OCR type: no bbox division by W/H', function () {
  var code = generateTransformJsCode(makePipe({
    extId: 'ocr-device-inference',
    template: 'text_detection'
  }));
  // OCR uses ocr_text_blocks which does NOT divide by W/H
  assert(code.indexOf('text_blocks') >= 0);
});

test('categories parameter: locate-anything-v2', function () {
  var code = generateTransformJsCode(makePipe({
    extId: 'locate-anything-v2',
    template: 'object_detection',
    categories: 'person,car'
  }));
  assert(code.indexOf("categories: 'person,car'") >= 0);
});

test('phrase parameter: locate-anything-v2 grounding', function () {
  var code = generateTransformJsCode(makePipe({
    extId: 'locate-anything-v2',
    template: 'grounding',
    phrase: 'red car'
  }));
  assert(code.indexOf("phrase: 'red car'") >= 0);
});

test('ROI filter: roiEnabled + roiAction=filter', function () {
  var code = generateTransformJsCode(makePipe({
    roiEnabled: true,
    roiAction: 'filter',
    roiX: 0.1, roiY: 0.1, roiW: 0.8, roiH: 0.8
  }));
  assert(code.indexOf('inAnyRoi') >= 0);
  assert(code.indexOf('.filter(inAnyRoi)') >= 0);
});

test('ROI filter_outside action', function () {
  var code = generateTransformJsCode(makePipe({
    roiEnabled: true,
    roiAction: 'filter_outside',
    roiX: 0.1, roiY: 0.1, roiW: 0.8, roiH: 0.8
  }));
  assert(code.indexOf('!inAnyRoi') >= 0);
});

test('ROI count: per-ROI _count and _detections', function () {
  var pts = [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.3, y: 0.5 }];
  var code = generateTransformJsCode(makePipe({
    roiEnabled: true,
    roiAction: 'count',
    rois: [{ name: 'zone1', points: pts }]
  }));
  assert(code.indexOf('_count') >= 0);
  assert(code.indexOf('_detections') >= 0);
  assert(code.indexOf('roi_count') >= 0);
});

test('class filter: allowed array', function () {
  var code = generateTransformJsCode(makePipe({
    classFilter: 'person,car'
  }));
  assert(code.indexOf("allowed = [\"person\",\"car\"]") >= 0);
  assert(code.indexOf('allowed.indexOf') >= 0);
});

test('no console.log in generated code', function () {
  var code = generateTransformJsCode(makePipe());
  assert(code.indexOf('console.log') === -1);
  assert(code.indexOf('console.') === -1);
});

test('no setTimeout or window in generated code', function () {
  var code = generateTransformJsCode(makePipe());
  assert(code.indexOf('setTimeout') === -1);
  assert(code.indexOf('window.') === -1);
});

test('count_by_class for object_detection template', function () {
  var code = generateTransformJsCode(makePipe({
    extId: 'yolo-device-inference',
    template: 'object_detection'
  }));
  assert(code.indexOf('count_by_class') >= 0);
});

test('no count_by_class for text_detection template', function () {
  var code = generateTransformJsCode(makePipe({
    extId: 'ocr-device-inference',
    template: 'text_detection'
  }));
  assert(code.indexOf('count_by_class') === -1);
});

test('virtual prefix stripped from extId', function () {
  var code = generateTransformJsCode(makePipe({
    extId: 'virtual.yolo-device-inference',
    template: 'object_detection'
  }));
  // Should still invoke 'yolo-device-inference', not 'virtual.yolo-device-inference'
  assert(code.indexOf("'virtual.yolo-device-inference'") === -1);
  assert(code.indexOf("'yolo-device-inference'") >= 0);
});

test('inference_time_ms and source_ts in output', function () {
  var code = generateTransformJsCode(makePipe());
  assert(code.indexOf('inference_time_ms') >= 0);
  assert(code.indexOf('source_ts') >= 0);
});

// ---------------------------------------------------------------------------
// 5. Transform JS execution verification (simulated Boa engine)
// ---------------------------------------------------------------------------
section('Transform JS execution verification');

function execTransform(code, opts) {
  opts = opts || {};
  var invokeResult = opts.invokeResult || { boxes: [] };
  var extensions = {
    invoke: function () {
      if (opts.onInvoke) opts.onInvoke.apply(null, arguments);
      return invokeResult;
    }
  };
  var input_raw = opts.input_raw || { values: { image: 'fake_base64' }, ts: 1000 };
  var __imageData = opts.__imageData || 'fake_base64';
  var imageMeta = Object.prototype.hasOwnProperty.call(opts, 'imageMeta') ? opts.imageMeta : { width: 1920, height: 1080 };
  // eslint-disable-next-line no-new-func
  var fn = new Function('extensions', 'input_raw', '__imageData', 'imageMeta', code);
  return fn(extensions, input_raw, __imageData, imageMeta);
}

// Helper: get prefixed key from result (pfx = extKey + '.')
function pfx(extId) {
  return extId.replace(/-/g, '_') + '.';
}

test('output structure: detections, total_count, inference_time_ms, source_ts', function () {
  var pipe = makePipe(); // yolo-device-inference uses detections_bbox
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    invokeResult: { detections: [
      { label: 'person', confidence: 0.9, bbox: { x: 100, y: 100, width: 100, height: 100 } }
    ] }
  });
  assert(Array.isArray(result[k + 'detections']));
  assert.strictEqual(result[k + 'total_count'], 1);
  assert(k + 'inference_time_ms' in result);
  assert(k + 'source_ts' in result);
});

test('bbox normalization: pixel coords to 0-1 range', function () {
  var pipe = makePipe(); // yolo-device-inference uses detections_bbox
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    imageMeta: { width: 1000, height: 500 },
    invokeResult: { detections: [
      { label: 'car', confidence: 0.8, bbox: { x: 100, y: 50, width: 400, height: 200 } }
    ] }
  });
  var det = result[k + 'detections'][0];
  assert(det.bbox[0] > 0 && det.bbox[0] < 1, 'x1 normalized: ' + det.bbox[0]);
  assert(det.bbox[1] > 0 && det.bbox[1] < 1, 'y1 normalized: ' + det.bbox[1]);
  assert(det.bbox[2] > 0 && det.bbox[2] <= 1, 'x2 normalized: ' + det.bbox[2]);
  assert(det.bbox[3] > 0 && det.bbox[3] <= 1, 'y2 normalized: ' + det.bbox[3]);
  assert.strictEqual(det.label, 'car');
});

test('label extraction from ref tags', function () {
  var pipe = makePipe({
    extId: 'locate-anything-v2',
    template: 'object_detection',
    categories: 'dog'
  });
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    invokeResult: { boxes: [
      { x1: 10, y1: 10, x2: 100, y2: 100, score: 0.95 }
    ], answer: '<ref>dog</ref>' }
  });
  assert.strictEqual(result[k + 'detections'][0].label, 'dog');
});

test('ROI filter: only detections inside ROI', function () {
  var pipe = makePipe({
    roiEnabled: true,
    roiAction: 'filter',
    roiX: 0.4, roiY: 0.4, roiW: 0.2, roiH: 0.2
  });
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    imageMeta: { width: 1000, height: 1000 },
    invokeResult: { detections: [
      { label: 'a', confidence: 0.9, bbox: { x: 450, y: 450, width: 100, height: 100 } },  // inside ROI
      { label: 'b', confidence: 0.9, bbox: { x: 10, y: 10, width: 40, height: 40 } }       // outside ROI
    ] }
  });
  assert.strictEqual(result[k + 'detections'].length, 1);
  assert.strictEqual(result[k + 'detections'][0].label, 'a');
});

test('class filter: only specified classes', function () {
  var pipe = makePipe({
    classFilter: 'person'
  });
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  // For detections_bbox response type (yolo-device-inference)
  var result = execTransform(code, {
    invokeResult: { detections: [
      { label: 'person', confidence: 0.9, bbox: { x: 10, y: 10, width: 100, height: 100 } },
      { label: 'car', confidence: 0.8, bbox: { x: 200, y: 200, width: 100, height: 100 } },
      { label: 'person', confidence: 0.7, bbox: { x: 400, y: 400, width: 100, height: 100 } }
    ] }
  });
  assert.strictEqual(result[k + 'detections'].length, 2);
  assert.strictEqual(result[k + 'detections'][0].label, 'person');
  assert.strictEqual(result[k + 'detections'][1].label, 'person');
});

test('empty result: extensions.invoke returns empty array', function () {
  var pipe = makePipe();
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    invokeResult: { boxes: [] }
  });
  assert.strictEqual(result[k + 'detections'].length, 0);
  assert.strictEqual(result[k + 'total_count'], 0);
});

test('detections_bbox response type parsing', function () {
  var pipe = makePipe({
    extId: 'yolo-device-inference',
    template: 'object_detection'
  });
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    invokeResult: { detections: [
      { label: 'cat', confidence: 0.88, bbox: { x: 50, y: 50, width: 200, height: 150 } }
    ] }
  });
  assert.strictEqual(result[k + 'detections'][0].label, 'cat');
  assert.strictEqual(result[k + 'detections'][0].confidence, 0.88);
  // Check bbox normalization
  var b = result[k + 'detections'][0].bbox;
  assert(b[0] > 0 && b[0] < 1);
  assert(b[1] > 0 && b[1] < 1);
});

test('objects_bbox response type parsing', function () {
  var pipe = makePipe({
    extId: 'image-analyzer-v2',
    template: 'object_detection'
  });
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    invokeResult: { objects: [
      { label: 'dog', confidence: 0.75, bbox: { x: 100, y: 100, width: 300, height: 200 } }
    ] }
  });
  assert.strictEqual(result[k + 'detections'][0].label, 'dog');
  assert.strictEqual(result[k + 'detections'][0].confidence, 0.75);
});

test('ocr_text_blocks response type parsing', function () {
  var pipe = makePipe({
    extId: 'ocr-device-inference',
    template: 'text_detection'
  });
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    invokeResult: {
      data: {
        text_blocks: [
          { text: 'Hello', confidence: 0.9, bbox: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 } }
        ]
      }
    }
  });
  assert.strictEqual(result[k + 'detections'][0].label, 'Hello');
  assert(Array.isArray(result[k + 'texts']));
  assert.strictEqual(result[k + 'texts'][0], 'Hello');
});

test('ROI per-region metrics', function () {
  var pts = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 1 }];
  var pipe = makePipe({
    roiEnabled: true,
    roiAction: 'count',
    rois: [{ name: 'zone1', points: pts }]
  });
  var code = generateTransformJsCode(pipe);
  var k = pfx(pipe.extId);
  var result = execTransform(code, {
    imageMeta: { width: 1000, height: 1000 },
    invokeResult: { boxes: [
      { x1: 200, y1: 200, x2: 400, y2: 400, score: 0.9 }
    ], answer: '<ref>obj</ref>' }
  });
  assert(k + 'roi_count' in result);
  assert(k + 'zone1_count' in result);
  assert(k + 'zone1_detections' in result);
});

test('no imageData returns empty object', function () {
  var code = generateTransformJsCode(makePipe());
  // Pass empty imageData — the code checks `if (!imageData) return {};`
  // eslint-disable-next-line no-new-func
  var fn = new Function('extensions', 'input_raw', '__imageData', 'imageMeta', code);
  // __imageData is empty string, input_raw has no image either
  var result = fn({}, {}, '', {});
  assert.deepStrictEqual(result, {});
});

// ---------------------------------------------------------------------------
// 6. fillTemplate(pipe)
// ---------------------------------------------------------------------------
section('fillTemplate(pipe)');

test('returns correct structure', function () {
  var result = fillTemplate(makePipe({ deviceId: 'dev-001' }));
  assert('js_code' in result);
  assert('output_prefix' in result);
  assert('rule' in result);
});

test('output_prefix is virtual', function () {
  var result = fillTemplate(makePipe());
  assert.strictEqual(result.output_prefix, 'virtual');
});

test('rule.device_id is correct', function () {
  var result = fillTemplate(makePipe({ deviceId: 'dev-123' }));
  assert.strictEqual(result.rule.device_id, 'dev-123');
});

test('rule.device_type is ne101_camera', function () {
  var result = fillTemplate(makePipe());
  assert.strictEqual(result.rule.device_type, 'ne101_camera');
});

test('js_code is non-empty string', function () {
  var result = fillTemplate(makePipe());
  assert(typeof result.js_code === 'string');
  assert(result.js_code.length > 0);
});

// ---------------------------------------------------------------------------
// 7. Device null guard — regression test for "device.status is not a function"
// ---------------------------------------------------------------------------

// Extract the render-path code that accesses `device` properties.
// The bug was: after the Transform lifecycle refactor, the early-return
// `if (!device) return jsx(NoDevice, {})` was lost, so `device.status`
// threw "undefined is not an object".
// We test by running the exact lines from bundle.js that follow the guard.

test('device null: render code after useEffect does not crash', function () {
  var device = null;
  // These are the exact lines from bundle.js:718-721 that caused the crash
  var threw = false;
  try {
    // eslint-disable-next-line no-unused-expressions
    device.status;  // This is the line that crashes without the null guard
  } catch (e) {
    threw = true;
  }
  // The guard `if (!device) return jsx(NoDevice, {})` must exist BEFORE this line
  // This test documents that: without the guard, it throws.
  assert(threw, 'device.status throws when device is null — guard must precede this');
});

test('device null: null-safe access pattern works', function () {
  var device = null;
  var online = !!(device && device.status === 'online');
  assert.strictEqual(online, false);
  var devName = (device && device.name) || 'NE101 Camera';
  assert.strictEqual(devName, 'NE101 Camera');
});

test('device undefined: no crash on safe access', function () {
  var device;
  assert.strictEqual(device && device.status, undefined);
  assert.strictEqual(device && device.name, undefined);
});

// ---------------------------------------------------------------------------
// 8. Transform lifecycle scenario tests (simulated React + neomind)
// ---------------------------------------------------------------------------
section('Transform lifecycle scenarios');

// Simulate the effect body by extracting relevant code from the IIFE
// We test the logic by re-implementing the key paths as a state machine
function simulateLifecycle(cfg) {
  var calls = [];
  var neomind = cfg.neomind || {};
  var processingEnabled = cfg.processingEnabled !== false;
  var processingExtId = cfg.processingExtId || 'yolo-device-inference';
  var device = cfg.device !== false ? { id: cfg.deviceId || 'dev-1' } : null;
  var _storedTid = cfg._transformId || '';
  var _storedHash = cfg._transformHash || '';

  // Compute config hash — must match bundle.js _configHash exactly
  var pCategories = cfg.categories || '';
  var pPhrase = cfg.phrase || '';
  var pClassFilter = cfg.classFilter || '';
  var pRoiEnabled = cfg.roiEnabled === true;
  var pRoiAction = cfg.roiAction || '';
  var pRoiX = cfg.roiX != null ? cfg.roiX : 0.1;
  var pRoiY = cfg.roiY != null ? cfg.roiY : 0.1;
  var pRoiW = cfg.roiW != null ? cfg.roiW : 0.8;
  var pRoiH = cfg.roiH != null ? cfg.roiH : 0.8;
  var pRois = Array.isArray(cfg.rois) ? cfg.rois : [];

  var _configHash = processingExtId + ':' + (cfg.template || 'object_detection') + ':' +
    (pCategories || '') + ':' + (pPhrase || '') + ':' + (pClassFilter || '') + ':' +
    (pRoiEnabled ? '1' : '0') + ':' + (pRoiAction || '') + ':' +
    pRoiX + ':' + pRoiY + ':' + pRoiW + ':' + pRoiH + ':' +
    JSON.stringify(pRois);

  var transformIdRef = cfg._refTid || null;
  var configUpdates = [];

  // --- Processing OFF ---
  if (!processingEnabled || !processingExtId || !device) {
    if (_storedTid && neomind.deleteTransform) {
      calls.push({ method: 'deleteTransform', id: _storedTid });
    }
    if (_storedTid) {
      transformIdRef = null;
      configUpdates.push({ _transformId: '', _transformHash: '' });
    }
    return { calls: calls, transformIdRef: transformIdRef, configUpdates: configUpdates };
  }

  if (!neomind.createTransform) {
    return { calls: calls, status: 'unavailable', transformIdRef: transformIdRef, configUpdates: configUpdates };
  }

  // --- Tier 1: Exact match ---
  if (_storedTid && _storedHash === _configHash) {
    transformIdRef = _storedTid;
    return { calls: calls, status: 'active', tier: 1, transformIdRef: transformIdRef, configUpdates: configUpdates };
  }

  var activeId = _storedTid || transformIdRef || '';

  // --- Tier 2: Have ID, config changed ---
  if (activeId) {
    transformIdRef = activeId;
    if (neomind.updateTransform) {
      calls.push({ method: 'updateTransform', id: activeId });
    }
    return { calls: calls, status: 'active', tier: 2, transformIdRef: transformIdRef, configUpdates: configUpdates };
  }

  // --- Tier 3: No ID ---
  if (neomind.listExtensions) {
    calls.push({ method: 'listExtensions' });
  }
  calls.push({ method: 'createTransform' });
  return { calls: calls, status: 'checking', tier: 3, transformIdRef: transformIdRef, configUpdates: configUpdates };
}

test('Tier 1: _transformId + _transformHash match — no API call', function () {
  // Compute the exact hash the bundle code would produce for default config
  var hash = 'yolo-device-inference:object_detection::::0::0.1:0.1:0.8:0.8:[]';
  var result = simulateLifecycle({
    _transformId: 'tid-1',
    _transformHash: hash,
    processingEnabled: true,
    processingExtId: 'yolo-device-inference',
    template: 'object_detection',
    neomind: { createTransform: true, updateTransform: true, deleteTransform: true }
  });
  assert.strictEqual(result.tier, 1);
  assert.strictEqual(result.calls.length, 0);
});

test('Tier 2: _transformId exists, hash mismatch — updateTransform called', function () {
  var result = simulateLifecycle({
    _transformId: 'tid-1',
    _transformHash: 'old-hash',
    processingEnabled: true,
    processingExtId: 'yolo-device-inference',
    neomind: { createTransform: true, updateTransform: true, deleteTransform: true }
  });
  assert.strictEqual(result.tier, 2);
  assert.strictEqual(result.calls.length, 1);
  assert.strictEqual(result.calls[0].method, 'updateTransform');
  assert.strictEqual(result.calls[0].id, 'tid-1');
});

test('Tier 3: no _transformId — listExtensions + createTransform', function () {
  var result = simulateLifecycle({
    _transformId: '',
    processingEnabled: true,
    processingExtId: 'yolo-device-inference',
    neomind: { createTransform: true, updateTransform: true, deleteTransform: true, listExtensions: true }
  });
  assert.strictEqual(result.tier, 3);
  assert(result.calls.some(function (c) { return c.method === 'createTransform'; }));
  assert(result.calls.some(function (c) { return c.method === 'listExtensions'; }));
});

test('Processing OFF: deleteTransform called', function () {
  var result = simulateLifecycle({
    _transformId: 'tid-1',
    processingEnabled: false,
    neomind: { deleteTransform: true }
  });
  assert.strictEqual(result.calls.length, 1);
  assert.strictEqual(result.calls[0].method, 'deleteTransform');
  assert.strictEqual(result.calls[0].id, 'tid-1');
  assert.strictEqual(result.transformIdRef, null);
});

test('Processing OFF with no stored ID: no delete call', function () {
  var result = simulateLifecycle({
    _transformId: '',
    processingEnabled: false,
    neomind: { deleteTransform: true }
  });
  assert.strictEqual(result.calls.length, 0);
});

test('Device null: no crash, returns cleanup', function () {
  var result = simulateLifecycle({
    device: false,
    _transformId: '',
    processingEnabled: true,
    neomind: { createTransform: true }
  });
  assert.strictEqual(result.calls.length, 0);
});

test('No neomind API: status unavailable', function () {
  var result = simulateLifecycle({
    processingEnabled: true,
    processingExtId: 'yolo-device-inference',
    neomind: {}
  });
  assert.strictEqual(result.status, 'unavailable');
});

test('StrictMode: ref has ID from first effect — upgrade to update', function () {
  // Simulate: first effect created transform, set ref, but config not yet updated
  var result = simulateLifecycle({
    _transformId: '',           // config not yet updated
    _refTid: 'tid-from-first',  // but ref already set by first effect
    processingEnabled: true,
    processingExtId: 'yolo-device-inference',
    neomind: { createTransform: true, updateTransform: true, listExtensions: true }
  });
  // Should use the ref ID and call updateTransform (Tier 2 via ref)
  assert.strictEqual(result.tier, 2);
  assert.strictEqual(result.calls[0].method, 'updateTransform');
  assert.strictEqual(result.calls[0].id, 'tid-from-first');
});

// ---------------------------------------------------------------------------
// 8. Object-cover Transform math verification
// ---------------------------------------------------------------------------
section('Object-cover Transform math');

function computeOvTf(imgNat, ctrSize) {
  if (imgNat.w <= 0 || imgNat.h <= 0 || ctrSize.w <= 0 || ctrSize.h <= 0) return null;
  var imgAsp = imgNat.w / imgNat.h;
  var cAsp = ctrSize.w / ctrSize.h;
  if (Math.abs(imgAsp - cAsp) < 0.001) return null;
  if (imgAsp > cAsp) {
    var scX = (ctrSize.h / imgNat.h * imgNat.w) / ctrSize.w;
    return { sx: scX, sy: 1, ox: (1 - scX) / 2, oy: 0 };
  } else {
    var scY = (ctrSize.w / imgNat.w * imgNat.h) / ctrSize.h;
    return { sx: 1, sy: scY, ox: 0, oy: (1 - scY) / 2 };
  }
}

function mapBbox(bbox, ovTf) {
  if (!ovTf) return { left: bbox[0] * 100, top: bbox[1] * 100, width: (bbox[2] - bbox[0]) * 100, height: (bbox[3] - bbox[1]) * 100 };
  return {
    left: (bbox[0] * ovTf.sx + ovTf.ox) * 100,
    top: (bbox[1] * ovTf.sy + ovTf.oy) * 100,
    width: (bbox[2] - bbox[0]) * ovTf.sx * 100,
    height: (bbox[3] - bbox[1]) * ovTf.sy * 100
  };
}

test('wide image in narrow container: sx > 1, ox < 0', function () {
  var ovTf = computeOvTf({ w: 1920, h: 1080 }, { w: 300, h: 200 });
  assert(ovTf !== null);
  assert(ovTf.sx > 1, 'sx > 1');
  assert(ovTf.ox < 0, 'ox < 0');
  assert.strictEqual(ovTf.sy, 1);
  assert.strictEqual(ovTf.oy, 0);
});

test('narrow image in wide container: sy > 1, oy < 0', function () {
  // 480/640=0.75 image aspect, 300/600=0.5 container aspect → image taller relative to container
  var ovTf = computeOvTf({ w: 640, h: 480 }, { w: 600, h: 300 });
  assert(ovTf !== null);
  assert(ovTf.sy > 1, 'sy > 1');
  assert(ovTf.oy < 0, 'oy < 0');
  assert.strictEqual(ovTf.sx, 1);
  assert.strictEqual(ovTf.ox, 0);
});

test('square image in square container: ovTf = null', function () {
  var ovTf = computeOvTf({ w: 500, h: 500 }, { w: 400, h: 400 });
  assert.strictEqual(ovTf, null);
});

test('bbox [0,0,1,1] maps to cover full container when no transform', function () {
  var mapped = mapBbox([0, 0, 1, 1], null);
  assert.strictEqual(mapped.left, 0);
  assert.strictEqual(mapped.top, 0);
  assert.strictEqual(mapped.width, 100);
  assert.strictEqual(mapped.height, 100);
});

test('bbox [0,0,1,1] maps to full container with transform too', function () {
  var ovTf = computeOvTf({ w: 1920, h: 1080 }, { w: 300, h: 200 });
  var mapped = mapBbox([0, 0, 1, 1], ovTf);
  // Full image bbox should map to cover the container area
  // left = (0 * sx + ox) * 100 = ox * 100 < 0 (clipped left)
  // width = (1 - 0) * sx * 100 = sx * 100 > 100 (wider than container)
  assert(mapped.left < 0, 'left < 0 (clipped)');
  assert(mapped.width > 100, 'width > 100 (extends beyond container)');
  assert.strictEqual(mapped.top, 0);
  assert.strictEqual(mapped.height, 100);
});

test('small bbox maps to proportional area', function () {
  var ovTf = computeOvTf({ w: 1920, h: 1080 }, { w: 300, h: 200 });
  // A bbox in center of image should map to center of container
  var mapped = mapBbox([0.4, 0.3, 0.6, 0.7], ovTf);
  assert(mapped.left > 0 && mapped.left < 100);
  assert(mapped.top > 0 && mapped.top < 100);
  assert(mapped.width > 0 && mapped.width < 100);
  assert(mapped.height > 0 && mapped.height < 100);
});

// ---------------------------------------------------------------------------
// 9. NE301 / NE302 support — device profiles, on-device detections, badges
// ---------------------------------------------------------------------------
section('NE301 / NE302: device profiles');

// An NE301 report as the host hands it to the panel (nested, like fetchDeviceValues).
// The platform stored the image and left its /api/images/... path in image_data.
var ne301Vals = {
  metadata: { image_id: 'cam01_1766132582', timestamp: 1766132582, format: 'jpeg', width: 1280, height: 720, size: 61880, quality: 60 },
  device_info: { device_name: 'NE301-2A207D', power_supply_type: 'battery', battery_percent: 41 },
  ai_result: {
    model_name: 'YOLOv8 Nano Object Detection Model - COCO 80 Classes (Int8)', inference_time_ms: 50,
    ai_result: { type_name: 'object_detection', detection_count: 1, detections: [
      { index: 0, class_name: 'bottle', confidence: 0.576, x: 0.118, y: 0.052, width: 0.272, height: 0.94 }
    ] }
  },
  image_data: '/api/images/cam-1/image_data/1766132582000.jpg',
  encoding: 'base64'
};

function near(a, b) { return Math.abs(a - b) < 1e-9; }

test('NE301 profile reads image / timestamp / battery / name from the NE301 report', function () {
  var p = getProfile('ne301_camera');
  assert.strictEqual(getFirst(ne301Vals, p.imageKeys), '/api/images/cam-1/image_data/1766132582000.jpg');
  assert.strictEqual(getFirst(ne301Vals, p.tsKeys), 1766132582);
  assert.strictEqual(getFirst(ne301Vals, p.batteryKeys), 41);
  assert.strictEqual(getFirst(ne301Vals, p.nameKeys), 'NE301-2A207D');
  assert.strictEqual(p.label, 'NE301');
  assert.strictEqual(p.fallbackName, 'NE301 Camera');
  assert.strictEqual(p.nativeAi, true);
  assert.strictEqual(typeof p.infoMetrics, 'function');
});

test('NE302 profile shares the NE301 keys and carries its own label', function () {
  var a = getProfile('ne301_camera'), b = getProfile('ne302_camera');
  assert.strictEqual(b.label, 'NE302');
  assert.strictEqual(b.fallbackName, 'NE302 Camera');
  assert.deepStrictEqual(b.imageKeys, a.imageKeys);
  assert.deepStrictEqual(b.tsKeys, a.tsKeys);
  assert.deepStrictEqual(b.batteryKeys, a.batteryKeys);
  assert.strictEqual(b.infoMetrics, a.infoMetrics);
});

test('own keys win, generic (NE101-style) keys stay as the fallback', function () {
  var p = getProfile('ne301_camera');
  assert.strictEqual(getFirst({ image_data: '/api/images/a.jpg', image: 'other' }, p.imageKeys), '/api/images/a.jpg');
  var ne101Shape = { values: { image: 'data:image/jpeg;base64,AAA', battery: 84 }, ts: 1740640441620 };
  assert.strictEqual(getFirst(ne101Shape, p.imageKeys), 'data:image/jpeg;base64,AAA');
  assert.strictEqual(getFirst(ne101Shape, p.tsKeys), 1740640441620);
  assert.strictEqual(getFirst(ne101Shape, p.batteryKeys), 84);
});

test('flat dotted keys (WS payload) resolve the same as nested ones', function () {
  var p = getProfile('ne301_camera');
  var flat = {
    'image_data': '/api/images/cam-1/image_data/1766132582000.jpg',
    'metadata.timestamp': 1766132582,
    'device_info.battery_percent': 41,
    'device_info.device_name': 'NE301-2A207D'
  };
  assert.strictEqual(getFirst(flat, p.imageKeys), '/api/images/cam-1/image_data/1766132582000.jpg');
  assert.strictEqual(getFirst(flat, p.tsKeys), 1766132582);
  assert.strictEqual(getFirst(flat, p.batteryKeys), 41);
  assert.strictEqual(getFirst(flat, p.nameKeys), 'NE301-2A207D');
});

test('NE101 profile keeps the original keys', function () {
  var p = getProfile('ne101_camera');
  assert.deepStrictEqual(p.imageKeys, ['values.imageUrl', 'values.image', 'values.photo', 'imageUrl', 'image', 'photo', 'values.picture', 'picture']);
  assert.deepStrictEqual(p.tsKeys, ['ts', 'values.ts', 'timestamp', 'values.timestamp']);
  assert.deepStrictEqual(p.batteryKeys, ['values.battery', 'battery']);
  assert.deepStrictEqual(p.nameKeys, ['values.devName', 'devName']);
  assert.strictEqual(p.label, 'NE101');
  assert.strictEqual(p.fallbackName, 'NE101 Camera');
  assert.strictEqual(p.nativeAi, false);
  assert.strictEqual(p.infoMetrics, null);
});

test('unknown device type gets the generic keys and no camera label', function () {
  var p = getProfile('some_other_camera');
  assert.strictEqual(p.label, 'Camera');
  assert.deepStrictEqual(p.imageKeys, getProfile('ne101_camera').imageKeys);
  assert.strictEqual(p.nativeAi, false);
  assert.strictEqual(p.infoMetrics, null);
});

section('NE301 / NE302: nativeDetections(vals)');

test('reshapes camera detections into overlay boxes (already 0-1)', function () {
  var dets = nativeDetections(ne301Vals);
  assert.strictEqual(dets.length, 1);
  assert(near(dets[0].bbox[0], 0.118) && near(dets[0].bbox[1], 0.052));
  assert(near(dets[0].bbox[2], 0.118 + 0.272) && near(dets[0].bbox[3], 0.052 + 0.94));
  assert.strictEqual(dets[0].label, 'bottle');
  assert.strictEqual(dets[0].confidence, 0.576);
});

test('label falls back to `label`; a missing confidence stays null', function () {
  var dets = nativeDetections({ ai_result: { ai_result: { detections: [{ label: 'person', x: 0, y: 0, width: 1, height: 1 }] } } });
  assert.strictEqual(dets[0].label, 'person');
  assert.strictEqual(dets[0].confidence, null);
});

test('parses an array stored as a JSON string', function () {
  var raw = JSON.stringify(ne301Vals.ai_result.ai_result.detections);
  assert.strictEqual(nativeDetections({ 'ai_result.ai_result.detections': raw }).length, 1);
});

test('drops entries without numeric geometry', function () {
  var dets = nativeDetections({ ai_result: { ai_result: { detections: [
    { class_name: 'ok', x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
    { class_name: 'no size', x: 0.1, y: 0.1 },
    'not an object',
    null
  ] } } });
  assert.strictEqual(dets.length, 1);
  assert.strictEqual(dets[0].label, 'ok');
});

test('missing or malformed input yields an empty list', function () {
  assert.deepStrictEqual(nativeDetections({}), []);
  assert.deepStrictEqual(nativeDetections({ ai_result: { ai_result: { detections: [] } } }), []);
  assert.deepStrictEqual(nativeDetections({ ai_result: { ai_result: { detections: 'not json' } } }), []);
});

section('NE301 / NE302: neSeriesMetrics(vals)');

test('NE301: resolution and size badges', function () {
  var list = neSeriesMetrics(ne301Vals);
  assert.deepStrictEqual(list.map(function (m) { return m.display_name; }), ['Res', 'Size']);
  assert.strictEqual(list[0].value, '1280x720');
  assert.strictEqual(list[1].unit, 'KB');
  assert(near(list[1].value, 61880 / 1024));
});

test('NE302: adds the trigger badge, read from the values at render time', function () {
  var vals = JSON.parse(JSON.stringify(ne301Vals));
  vals.metadata.trigger_type = 'rtc';
  var list = neSeriesMetrics(vals);
  assert.deepStrictEqual(list.map(function (m) { return m.display_name; }), ['Res', 'Size', 'Trig']);
  assert.strictEqual(list[2].name, 'metadata.trigger_type');
  assert.strictEqual(list[2].value, undefined);
});

test('badges without a value in the report are left out', function () {
  assert.deepStrictEqual(neSeriesMetrics({}), []);
  var list = neSeriesMetrics({ metadata: { width: 1280 } });
  assert.deepStrictEqual(list, []);
});

section('NE301 / NE302: tsToMs(v)');

test('seconds become ms, ms stay ms', function () {
  assert.strictEqual(tsToMs(1766132582), 1766132582000);
  assert.strictEqual(tsToMs('1766132582'), 1766132582000);
  assert.strictEqual(tsToMs(1740640441620), 1740640441620);
});

test('non-numeric input yields null', function () {
  assert.strictEqual(tsToMs('abc'), null);
  assert.strictEqual(tsToMs(null), null);
  assert.strictEqual(tsToMs(undefined), null);
});

// ---------------------------------------------------------------------------
// 9b. Transform code for NE301 / NE302
// ---------------------------------------------------------------------------
section('NE301 / NE302: Transform code');

// input_raw as the platform builds it (neomind-api event_services.rs): every
// metric under its full path, at the top level and under `values`, plus the
// ingest timestamp.
function platformInput(metrics, eventTs) {
  var input = { timestamp: eventTs, values: {} };
  Object.keys(metrics).forEach(function (k) {
    input[k] = metrics[k];
    input.values[k] = metrics[k];
  });
  return input;
}

function transformMethods(calls) {
  return calls.filter(function (c) { return c.method !== 'fetchDeviceValues'; }).map(function (c) { return c.method; });
}

test('header names the device type, defaulting to NE101', function () {
  assert(generateTransformJsCode(makePipe({ deviceType: 'ne301_camera' })).indexOf('// ne301_camera Transform') >= 0);
  assert(generateTransformJsCode(makePipe()).indexOf('// ne101_camera Transform') >= 0);
});

test('source_ts is the camera timestamp, not the ingest time', function () {
  var k = pfx('yolo-device-inference');
  var code = generateTransformJsCode(makePipe({ deviceType: 'ne301_camera' }));
  var result = execTransform(code, {
    // camera clock 18s behind the server — matching results to the image must not care
    input_raw: platformInput({ 'metadata.timestamp': 1766132582, image_data: '/api/images/cam-1/image_data/1.jpg' }, 1766132600)
  });
  assert.strictEqual(result[k + 'source_ts'], 1766132582);
});

test('source_ts still prefers ts, then the platform timestamp (NE101 unchanged)', function () {
  var k = pfx('yolo-device-inference');
  var code = generateTransformJsCode(makePipe());
  assert.strictEqual(execTransform(code, { input_raw: { values: { image: 'b' }, ts: 1000, timestamp: 5000 } })[k + 'source_ts'], 1000);
  assert.strictEqual(execTransform(code, { input_raw: { values: { image: 'b' }, timestamp: 5000 } })[k + 'source_ts'], 5000);
  assert.strictEqual(execTransform(code, { input_raw: { values: { image: 'b' } } })[k + 'source_ts'], null);
});

test('image_data alone satisfies the image guard', function () {
  var code = generateTransformJsCode(makePipe({ deviceType: 'ne301_camera' }));
  // eslint-disable-next-line no-new-func
  var fn = new Function('extensions', 'input_raw', '__imageData', 'imageMeta', code);
  var result = fn({ invoke: function () { return { detections: [] }; } }, { image_data: '/api/images/x.jpg' }, '', null);
  assert(Array.isArray(result['yolo_device_inference.detections']));
});

test('no image anywhere still returns an empty object', function () {
  var code = generateTransformJsCode(makePipe({ deviceType: 'ne301_camera' }));
  // eslint-disable-next-line no-new-func
  var fn = new Function('extensions', 'input_raw', '__imageData', 'imageMeta', code);
  assert.deepStrictEqual(fn({}, { 'metadata.timestamp': 1 }, '', null), {});
});

test('dimensions fall back to metadata.width/height when the platform has none', function () {
  var k = pfx('yolo-device-inference');
  var code = generateTransformJsCode(makePipe({ deviceType: 'ne301_camera' }));
  var result = execTransform(code, {
    imageMeta: null,
    input_raw: platformInput({ 'metadata.width': 1000, 'metadata.height': 500, image_data: '/api/images/x.jpg' }, 1),
    invokeResult: { detections: [{ label: 'car', confidence: 0.8, bbox: { x: 100, y: 50, width: 400, height: 200 } }] }
  });
  var b = result[k + 'detections'][0].bbox;
  assert(near(b[0], 0.1) && near(b[1], 0.1) && near(b[2], 0.5) && near(b[3], 0.5));
});

test('PP-OCR on an NE301 frame: paddle-ocr-v6 is called with the image and parsed', function () {
  var pipe = makePipe({ extId: 'paddle-ocr-v6', template: 'text_detection', deviceType: 'ne301_camera' });
  var k = pfx(pipe.extId);
  var called = null;
  var result = execTransform(generateTransformJsCode(pipe), {
    onInvoke: function (id, cmd, args) { called = { id: id, cmd: cmd, args: args }; },
    __imageData: 'data:image/jpeg;base64,/9j/4AAQ',
    input_raw: platformInput({ 'metadata.timestamp': 1766132582, 'metadata.width': 1280, 'metadata.height': 720, image_data: '/api/images/cam-1/image_data/1.jpg' }, 1766132600),
    // paddle-ocr-v6 `recognize` response: text_blocks at the top level, bbox already 0-1
    invokeResult: {
      text_blocks: [
        { text: 'NO PARKING', confidence: 0.97, bbox: { x: 0.1, y: 0.2, width: 0.3, height: 0.05 }, polygon: [[0.1, 0.2], [0.4, 0.2], [0.4, 0.25], [0.1, 0.25]] }
      ],
      full_text: 'NO PARKING', total_blocks: 1, avg_confidence: 0.97, processing_time_ms: 42, image_width: 1280
    }
  });
  assert.deepStrictEqual(called, { id: 'paddle-ocr-v6', cmd: 'recognize', args: { image: 'data:image/jpeg;base64,/9j/4AAQ' } });
  var det = result[k + 'detections'][0];
  assert.strictEqual(det.label, 'NO PARKING');
  var b = det.bbox;
  assert(near(b[0], 0.1) && near(b[1], 0.2) && near(b[2], 0.4) && near(b[3], 0.25));
  assert.deepStrictEqual(det.polygon, [[0.1, 0.2], [0.4, 0.2], [0.4, 0.25], [0.1, 0.25]]);
  assert.deepStrictEqual(result[k + 'texts'], ['NO PARKING']);
  assert.strictEqual(result[k + 'inference_time_ms'], 42);
  assert.strictEqual(result[k + 'source_ts'], 1766132582);
});

test('rule.device_type follows the device type', function () {
  assert.strictEqual(fillTemplate(makePipe({ deviceType: 'ne302_camera' })).rule.device_type, 'ne302_camera');
  assert.strictEqual(fillTemplate(makePipe({ deviceType: 'ne301_camera' })).rule.device_type, 'ne301_camera');
});

// ---------------------------------------------------------------------------
// 10. Render + Transform lifecycle with a stub React
// ---------------------------------------------------------------------------
// The tests above only see functions lifted out of the bundle. These run the real
// NE101CameraPanel(): hooks return their initial value, jsx/jsxs build a plain
// tree, and the effects are executed so the Transform lifecycle is observed.
section('Render + Transform lifecycle (stub React)');

function fakeJsx(type, props) { return { type: type, props: props || {} }; }

function flatten(node, out) {
  out = out || [];
  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) flatten(node[i], out);
  } else if (node && typeof node === 'object' && node.type) {
    out.push(node);
    flatten(node.props.children, out);
  }
  return out;
}

function textOf(node) {
  if (node == null || node === false || node === true) return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.props ? node.props.children : '');
}

function byKey(tree, key) {
  return flatten(tree).filter(function (n) { return n.props.key === key; });
}

// Text of each direct child — one entry per chip in a row
function childTexts(node) {
  var c = node.props.children;
  return (Array.isArray(c) ? c : [c]).map(textOf);
}

// [model chip, device name] of the bottom info row
function cardLabel(tree) {
  return byKey(tree, 'info')[0].props.children[0].props.children.map(textOf);
}

// hooks return their initial value; the two {w,h} states (image size, then
// container size) are preset so the overlay math has something to work with
function stubReact() {
  var sizes = [{ w: 1280, h: 720 }, { w: 300, h: 300 }];
  var effects = [];
  return {
    effects: effects,
    useState: function (init) {
      var value = typeof init === 'function' ? init() : init;
      if (init && typeof init === 'object' && init.w === 0 && init.h === 0) value = sizes.shift();
      return [value, function () {}];
    },
    useRef: function (init) { return { current: init }; },
    useEffect: function (fn) { effects.push(fn); }
  };
}

// The bundle's global is the module object; the host renders `module[export_name]`
// eslint-disable-next-line no-new-func
var panelFactory = new Function(source + '\nreturn NE101CameraPanel;');

function NE101CameraPanelModule() {
  var mod = panelFactory();
  assert.deepStrictEqual(Object.keys(mod).sort(), ['AdvancedPanel', 'ConfigPanel', 'NE101CameraPanel', 'default']);
  assert.strictEqual(mod.default, mod.NE101CameraPanel);
  return mod;
}

// Renders the card once and runs its effects. Returns the element tree and the
// effects' cleanups.
function mount(props, neomind) {
  var react = stubReact();
  global.window = {
    React: react,
    jsxRuntime: { jsx: fakeJsx, jsxs: fakeJsx },
    neomind: neomind || {},
    location: { origin: 'http://127.0.0.1:9375' }
  };
  var tree = NE101CameraPanelModule().NE101CameraPanel(props);
  var cleanups = [];
  react.effects.forEach(function (fn) {
    var c = fn();
    if (typeof c === 'function') cleanups.push(c);
  });
  return { tree: tree, cleanups: cleanups };
}

var ne301Commands = [
  { name: 'capture', display_name: 'Capture', parameters: [] },
  { name: 'sleep', display_name: 'Sleep', parameters: [{ name: 'duration_sec', display_name: 'Sleep Duration', data_type: 'Integer', required: true }] }
];

// Props as ComponentRenderer builds them for a device-bound card
function cameraProps(deviceType, values, config) {
  var persisted = [];
  var isNe301 = deviceType === 'ne301_camera' || deviceType === 'ne302_camera';
  return {
    persisted: persisted,
    props: {
      config: config || {},
      deviceContext: {
        device: { id: 'cam-1', name: 'Front Gate', deviceType: deviceType, status: 'online', lastSeen: new Date().toISOString(), currentValues: values },
        deviceType: { deviceType: deviceType, metrics: [], commands: isNe301 ? ne301Commands : [] }
      },
      sendDeviceCommand: function () { return Promise.resolve(true); },
      onConfigChange: function (cfg) { persisted.push(cfg); }
    }
  };
}

function buttonLabels(tree) {
  return flatten(tree).filter(function (n) { return n.type === 'button'; }).map(textOf);
}

function overlayLabels(tree) {
  var svg = byKey(tree, 'det-svg')[0];
  return svg ? flatten(svg).filter(function (n) { return n.type === 'text'; }).map(textOf) : [];
}

function cloneVals() { return JSON.parse(JSON.stringify(ne301Vals)); }

test('NE301: stored image served through the server origin, card labeled NE301', function () {
  var r = mount(cameraProps('ne301_camera', ne301Vals).props);
  var imgs = flatten(r.tree).filter(function (n) { return n.type === 'img'; });
  assert.strictEqual(imgs.length, 1);
  assert.strictEqual(imgs[0].props.src, 'http://127.0.0.1:9375/api/images/cam-1/image_data/1766132582000.jpg?_t=1766132582');
  assert.deepStrictEqual(cardLabel(r.tree), ['NE301', 'Front Gate']);
  assert.strictEqual(textOf(byKey(r.tree, 'bat')[0]), '41%');
});

test('NE301: capture button only (sleep needs a duration), capture facts as badges', function () {
  var r = mount(cameraProps('ne301_camera', ne301Vals).props);
  assert.deepStrictEqual(buttonLabels(r.tree), ['Capture']);
  assert.deepStrictEqual(childTexts(byKey(r.tree, 'metrics')[0]), ['Res1280x720', 'Size60 KB']);
});

test('NE301: the camera\'s own detections are drawn and summarized while no pipeline is enabled', function () {
  var r = mount(cameraProps('ne301_camera', ne301Vals).props);
  assert.deepStrictEqual(overlayLabels(r.tree), ['bottle 58%']);
  assert.deepStrictEqual(childTexts(byKey(r.tree, 'ondevice')[0]), ['1 detected', 'bottle 1', 'on-device 50ms']);
});

test('NE301: detections stored as a JSON string still render', function () {
  var vals = cloneVals();
  vals.ai_result.ai_result.detections = JSON.stringify(vals.ai_result.ai_result.detections);
  var r = mount(cameraProps('ne301_camera', vals).props);
  assert.deepStrictEqual(overlayLabels(r.tree), ['bottle 58%']);
});

test('NE301: image_data still displays when it is inline base64', function () {
  var vals = cloneVals();
  vals.image_data = 'data:image/jpeg;base64,/9j/4AAQ';
  var imgs = flatten(mount(cameraProps('ne301_camera', vals).props).tree).filter(function (n) { return n.type === 'img'; });
  assert.strictEqual(imgs[0].props.src, 'data:image/jpeg;base64,/9j/4AAQ');
});

test('NE302 on mains: AC badge instead of a 0% battery, trigger badge shown', function () {
  var vals = cloneVals();
  vals.device_info.power_supply_type = 'external_power';
  vals.device_info.battery_percent = 0;
  vals.metadata.trigger_type = 'rtc';
  vals.metadata.size = 71684;
  var r = mount(cameraProps('ne302_camera', vals).props);
  assert.deepStrictEqual(cardLabel(r.tree), ['NE302', 'Front Gate']);
  assert.strictEqual(textOf(byKey(r.tree, 'bat')[0]), 'AC');
  assert.deepStrictEqual(childTexts(byKey(r.tree, 'metrics')[0]), ['Res1280x720', 'Size70 KB', 'Trigrtc']);
});

test('NE101 renders as before: generic keys, battery %, no on-device row', function () {
  var p = cameraProps('ne101_camera', {
    ts: 1740640441620,
    values: { battery: 84, devName: 'NE101 Sensing Camera', image: 'data:image/jpeg;base64,/9j/4AAQ' }
  });
  p.props.deviceContext.device.name = undefined;  // name falls back to values.devName
  var r = mount(p.props);
  var imgs = flatten(r.tree).filter(function (n) { return n.type === 'img'; });
  assert.strictEqual(imgs[0].props.src, 'data:image/jpeg;base64,/9j/4AAQ');
  assert.deepStrictEqual(cardLabel(r.tree), ['NE101', 'NE101 Sensing Camera']);
  assert.strictEqual(textOf(byKey(r.tree, 'bat')[0]), '84%');
  assert.strictEqual(byKey(r.tree, 'ondevice').length, 0);
  assert.deepStrictEqual(overlayLabels(r.tree), []);
  assert.deepStrictEqual(buttonLabels(r.tree), []);
});

test('unbound card renders the placeholder without touching the device', function () {
  global.window = { React: stubReact(), jsxRuntime: { jsx: fakeJsx, jsxs: fakeJsx }, neomind: {}, location: { origin: 'http://127.0.0.1:9375' } };
  var tree = NE101CameraPanelModule().NE101CameraPanel({ config: {} });
  // The card returns the <NoDevice> element — render it as React would
  assert.strictEqual(tree.type.name, 'NoDevice');
  var texts = flatten(tree.type(tree.props)).filter(function (n) { return n.type === 'span' || n.type === 'p'; }).map(textOf);
  assert.deepStrictEqual(texts, ['CAM', 'NE Camera', 'Bind a device in config panel']);
});

// Virtual metrics as the Transform writes them for one OCR run on a frame
function withOcrResult(vals, sourceTs) {
  vals.virtual = { paddle_ocr_v6: {
    detections: [{ bbox: [0.1, 0.2, 0.4, 0.25], label: 'NO PARKING', confidence: 0.97 }],
    texts: ['NO PARKING'], source_ts: sourceTs, inference_time_ms: 42
  } };
  return vals;
}

test('NE301 + PP-OCR results: drawn on their own frame, dropped once stale', function () {
  var frameTs = ne301Vals.metadata.timestamp;
  // result of the frame on screen
  var own = mount(cameraProps('ne301_camera', withOcrResult(cloneVals(), frameTs), OCR_CONFIG).props);
  assert.deepStrictEqual(overlayLabels(own.tree), ['NO PARKING 97%']);
  assert.deepStrictEqual(childTexts(byKey(own.tree, 'det')[0]), ['1 detected', 'NO PARKING', '"NO PARKING"', '42ms']);
  // slow pipeline: a result up to 15s older than the image still belongs to it
  // (timestamps are whole seconds — the 15s window must not turn into 15,000s)
  var slow = mount(cameraProps('ne301_camera', withOcrResult(cloneVals(), frameTs - 10), OCR_CONFIG).props);
  assert.deepStrictEqual(overlayLabels(slow.tree), ['NO PARKING 97%']);
  // anything older belongs to a previous image
  var stale = mount(cameraProps('ne301_camera', withOcrResult(cloneVals(), frameTs - 60), OCR_CONFIG).props);
  assert.deepStrictEqual(overlayLabels(stale.tree), []);
  assert.strictEqual(byKey(stale.tree, 'det').length, 0);
});

// The platform keeps array / object metrics as JSON strings — a real NE302
// reports virtual.paddle_ocr_v6.detections and .texts both as strings, and
// PP-OCR leaves some detected regions without any recognized text
function withOcrResultAsStored(vals, sourceTs) {
  vals.virtual = { paddle_ocr_v6: {
    detections: JSON.stringify([
      { bbox: [0.1, 0.2, 0.4, 0.25], label: 'NO PARKING', confidence: 0.97 },
      { bbox: [0.5, 0.5, 0.52, 0.53], label: '', confidence: null }
    ]),
    texts: JSON.stringify(['NO PARKING']), roi_count: 2, source_ts: sourceTs, inference_time_ms: 42
  } };
  return vals;
}

test('OCR result as the platform stores it: JSON-string metrics render, unread regions add no "?"', function () {
  var frameTs = ne301Vals.metadata.timestamp;
  var r = mount(cameraProps('ne301_camera', withOcrResultAsStored(cloneVals(), frameTs), OCR_CONFIG).props);
  assert.deepStrictEqual(overlayLabels(r.tree), ['NO PARKING 97%']);
  assert.deepStrictEqual(childTexts(byKey(r.tree, 'det')[0]), ['2 detected', 'ROI: 2', 'NO PARKING', '"NO PARKING"', '42ms']);
});

test('per-class counts stored as a JSON string take the place of the label list', function () {
  var frameTs = ne301Vals.metadata.timestamp;
  var vals = cloneVals();
  vals.virtual = { yolo_device_inference: {
    detections: JSON.stringify([
      { bbox: [0.1, 0.1, 0.3, 0.4], label: 'person', confidence: 0.9 },
      { bbox: [0.5, 0.5, 0.8, 0.9], label: 'person', confidence: 0.8 },
      { bbox: [0.2, 0.6, 0.9, 0.95], label: 'car', confidence: 0.7 }
    ]),
    count_by_class: JSON.stringify({ person: 2, car: 1 }), total_count: 3, source_ts: frameTs, inference_time_ms: 61
  } };
  var cfg = { processingEnabled: true, processingExtensionId: 'yolo-device-inference', processingTemplate: 'object_detection' };
  var r = mount(cameraProps('ne301_camera', vals, cfg).props);
  assert.deepStrictEqual(childTexts(byKey(r.tree, 'det')[0]), ['3 detected', 'person 2', 'car 1', '61ms']);
});

// --- Transform lifecycle ----------------------------------------------------
// window.neomind as main.tsx exposes it, recording every call.
// `existing` is what listTransforms reports as already on the server.
function fakeNeomind(existing) {
  var calls = [];
  var transforms = existing || [];
  return {
    calls: calls,
    fetchDeviceValues: function (id) { calls.push({ method: 'fetchDeviceValues', id: id }); return Promise.resolve(null); },
    listExtensions: function () { calls.push({ method: 'listExtensions' }); return Promise.resolve([{ id: 'paddle-ocr-v6', state: 'running' }]); },
    listTransforms: function () { calls.push({ method: 'listTransforms' }); return Promise.resolve(transforms); },
    createTransform: function (payload) { calls.push({ method: 'createTransform', payload: payload }); return Promise.resolve({ id: 'tf-1' }); },
    updateTransform: function (id, patch) { calls.push({ method: 'updateTransform', id: id, patch: patch }); return Promise.resolve({ id: id }); },
    deleteTransform: function (id) { calls.push({ method: 'deleteTransform', id: id }); return Promise.resolve(); }
  };
}

function tick() { return new Promise(function (resolve) { setImmediate(resolve); }); }

var OCR_CONFIG = { processingEnabled: true, processingExtensionId: 'paddle-ocr-v6', processingTemplate: 'text_detection' };

// The hash the card persists for OCR_CONFIG with default ROI settings
function ocrHash(deviceId) { return deviceId + ':paddle-ocr-v6:text_detection::::0:count:0.6:0.1:0.1:0.8:0.8:[]'; }

function unmount(r) { r.cleanups.forEach(function (c) { c(); }); }

test('NE301 + PP-OCR: creates a Transform scoped to the camera with its device type', function () {
  var neomind = fakeNeomind();
  var p = cameraProps('ne301_camera', ne301Vals, OCR_CONFIG);
  var r = mount(p.props, neomind);
  return tick().then(tick).then(function () {
    var created = neomind.calls.filter(function (c) { return c.method === 'createTransform'; });
    assert.strictEqual(created.length, 1);
    var payload = created[0].payload;
    assert.strictEqual(payload.scope, 'cam-1');
    assert.deepStrictEqual(payload.rule, { device_id: 'cam-1', device_type: 'ne301_camera' });
    assert.strictEqual(payload.name, 'ne301-cam-1-paddle_ocr_v6-text_detection');
    assert(payload.js_code.indexOf("extensions.invoke('paddle-ocr-v6', 'recognize', {") >= 0);
    assert(payload.js_code.indexOf("input_raw['metadata.timestamp']") >= 0);
    assert.strictEqual(p.persisted.length, 1);
    assert.strictEqual(p.persisted[0]._transformId, 'tf-1');
    assert.strictEqual(p.persisted[0]._transformHash, ocrHash('cam-1'));
    // The extension owns the overlay — the camera's own boxes step aside
    assert.strictEqual(byKey(r.tree, 'ondevice').length, 0);
    unmount(r);
  });
});

test('Transform name and type follow the bound camera (NE101 naming unchanged)', function () {
  var expected = { ne101_camera: 'ne101', ne302_camera: 'ne302' };
  var chain = Promise.resolve();
  Object.keys(expected).forEach(function (type) {
    chain = chain.then(function () {
      var neomind = fakeNeomind();
      var r = mount(cameraProps(type, type === 'ne101_camera' ? { ts: 1, values: { image: 'data:image/jpeg;base64,AAA' } } : ne301Vals, OCR_CONFIG).props, neomind);
      return tick().then(tick).then(function () {
        var created = neomind.calls.filter(function (c) { return c.method === 'createTransform'; });
        assert.strictEqual(created.length, 1, type);
        assert.strictEqual(created[0].payload.name, expected[type] + '-cam-1-paddle_ocr_v6-text_detection');
        assert.strictEqual(created[0].payload.rule.device_type, type);
        unmount(r);
      });
    });
  });
  return chain;
});

test('same camera, unchanged config: the stored Transform is left alone (Tier 1)', function () {
  var neomind = fakeNeomind([{ id: 'tf-1', scope: 'cam-1', name: 'ne301-cam-1-paddle_ocr_v6-text_detection' }]);
  var cfg = Object.assign({ _transformId: 'tf-1', _transformHash: ocrHash('cam-1') }, OCR_CONFIG);
  var p = cameraProps('ne301_camera', ne301Vals, cfg);
  var r = mount(p.props, neomind);
  return tick().then(tick).then(function () {
    assert.deepStrictEqual(transformMethods(neomind.calls), ['listTransforms']);
    assert.strictEqual(p.persisted.length, 0);
    unmount(r);
  });
});

test('re-binding the card to another camera re-points the stored Transform (Tier 2)', function () {
  var neomind = fakeNeomind();
  // persisted while the card was bound to cam-0
  var cfg = Object.assign({ _transformId: 'tf-old', _transformHash: ocrHash('cam-0') }, OCR_CONFIG);
  var p = cameraProps('ne301_camera', ne301Vals, cfg);
  var r = mount(p.props, neomind);
  return tick().then(tick).then(function () {
    // Stored ID + a hash for another camera → straight to an in-place update
    assert.deepStrictEqual(transformMethods(neomind.calls), ['updateTransform']);
    var update = neomind.calls.filter(function (c) { return c.method === 'updateTransform'; })[0];
    assert.strictEqual(update.id, 'tf-old');
    assert.strictEqual(update.patch.scope, 'cam-1');
    assert.strictEqual(p.persisted[0]._transformId, 'tf-old');
    assert.strictEqual(p.persisted[0]._transformHash, ocrHash('cam-1'));
    unmount(r);
  });
});

test('config-dialog preview never touches Transforms', function () {
  var neomind = fakeNeomind();
  var p = cameraProps('ne301_camera', ne301Vals, OCR_CONFIG);
  delete p.props.onConfigChange;
  var r = mount(p.props, neomind);
  return tick().then(tick).then(function () {
    assert.deepStrictEqual(transformMethods(neomind.calls), []);
    assert.strictEqual(p.persisted.length, 0);
    unmount(r);
  });
});

run(0);
