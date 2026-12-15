import { afterEach, describe, expect, it } from 'vitest';
import {
  getAppZoomFactor,
  getZoomedBoundingClientRect,
  getZoomedViewportSize,
  parseCssZoomValue,
  scalePointerDelta,
  toZoomedCssPx,
} from '@/lib/viewport-zoom';

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;

afterEach(() => {
  Object.defineProperty(globalThis, 'window', {
    value: originalWindow,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: originalDocument,
    configurable: true,
    writable: true,
  });
});

describe('viewport-zoom utilities', () => {
  it('parses numeric, percentage, and default CSS zoom strings safely', () => {
    expect(parseCssZoomValue('0.9')).toBeCloseTo(0.9);
    expect(parseCssZoomValue('90%')).toBeCloseTo(0.9);
    expect(parseCssZoomValue('normal')).toBe(1);
    expect(parseCssZoomValue('')).toBe(1);
    expect(parseCssZoomValue('0')).toBe(1);
    expect(parseCssZoomValue('-0.5')).toBe(1);
    expect(parseCssZoomValue(undefined)).toBe(1);
  });

  it('converts viewport coordinates and bounding rects back to zoomed CSS pixels', () => {
    expect(toZoomedCssPx(270, 0.9)).toBeCloseTo(300);
    expect(toZoomedCssPx(180, 0.9)).toBeCloseTo(200);
    expect(scalePointerDelta(90, 0.9)).toBeCloseTo(100);
    expect(toZoomedCssPx(200, 1)).toBe(200);

    const fakeElement = {
      getBoundingClientRect: () => ({
        left: 270,
        top: 180,
        right: 360,
        bottom: 216,
        width: 90,
        height: 36,
      }),
    } as unknown as Element;

    const zoomed = getZoomedBoundingClientRect(fakeElement, 0.9);
    expect(zoomed.left).toBeCloseTo(300);
    expect(zoomed.top).toBeCloseTo(200);
    expect(zoomed.right).toBeCloseTo(400);
    expect(zoomed.bottom).toBeCloseTo(240);
    expect(zoomed.width).toBeCloseTo(100);
    expect(zoomed.height).toBeCloseTo(40);
  });

  it('reads zoom factor and computes zoomed viewport dimensions when window/document exist', () => {
    Object.defineProperty(globalThis, 'document', {
      value: { documentElement: {} },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: {
        innerWidth: 1440,
        innerHeight: 900,
        getComputedStyle: () => ({
          zoom: '0.9',
          getPropertyValue: () => '0.9',
        }),
      },
      configurable: true,
      writable: true,
    });

    expect(getAppZoomFactor()).toBeCloseTo(0.9);
    const size = getZoomedViewportSize();
    expect(size.width).toBeCloseTo(1600);
    expect(size.height).toBeCloseTo(1000);
  });
});
