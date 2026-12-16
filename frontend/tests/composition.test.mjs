import assert from "node:assert/strict";
import test from "node:test";
import { computeCompositionRect } from "../src/editor/renderFrame.js";

test("landscape sources scale down to fit without distortion", () => {
  assert.deepEqual(computeCompositionRect(1920, 1080, 1280, 720), {
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  });
});

test("portrait sources are centered with pillarboxing", () => {
  assert.deepEqual(computeCompositionRect(720, 1280, 1280, 720), {
    x: 437,
    y: 0,
    width: 405,
    height: 720,
  });
});

test("smaller sources remain at natural size by default", () => {
  assert.deepEqual(computeCompositionRect(640, 360, 1280, 720), {
    x: 320,
    y: 180,
    width: 640,
    height: 360,
  });
});

test("explicit upscale mode can fill the output while preserving aspect ratio", () => {
  assert.deepEqual(computeCompositionRect(640, 360, 1280, 720, true), {
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  });
});

test("mixed aspect ratio uses letterboxing instead of stretching", () => {
  assert.deepEqual(computeCompositionRect(1000, 1000, 1600, 900), {
    x: 350,
    y: 0,
    width: 900,
    height: 900,
  });
});
