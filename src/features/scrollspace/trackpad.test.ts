// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { attachScrollTrackpad } from './trackpad';

it('converts cumulative WebKit scale to anchored increments and consumes overlapping wheel samples once', () => {
  const port = document.createElement('div');
  vi.spyOn(port, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 20, 800, 600));
  const pinch = vi.fn(() => true);
  const wheel = vi.fn((event: WheelEvent) => event.preventDefault());
  const detach = attachScrollTrackpad(port, {pinch, wheel}, () => 2);
  function dispatch(type: string, scale: number) {
    const event = new MouseEvent(type, { clientX: 150, clientY: 80, cancelable: true });
    Object.defineProperty(event, 'scale', {value: scale});
    return port.dispatchEvent(event);
  }
  try {
    expect(dispatch('gesturestart', 1)).toBe(false);
    expect(dispatch('gesturechange', 1.5)).toBe(false);
    expect(port.dispatchEvent(new WheelEvent('wheel', {ctrlKey:true, deltaY:-20, cancelable:true}))).toBe(false);
    expect(dispatch('gestureend', 1.2)).toBe(false);
    expect(pinch.mock.calls).toHaveLength(3);
    expect(pinch).toHaveBeenLastCalledWith(1.2 / 1.5, {x:50, y:30});
    expect(dispatch('gesturechange', 1.4)).toBe(true);
    expect(wheel).not.toHaveBeenCalled();
    expect(port.dispatchEvent(new WheelEvent('wheel', {deltaY:30, cancelable:true}))).toBe(false);
    expect(wheel).toHaveBeenCalledTimes(1);
    expect(pinch).toHaveBeenCalledTimes(3);
  } finally { detach(); }
  expect(dispatch('gesturestart', 1)).toBe(true);
});
