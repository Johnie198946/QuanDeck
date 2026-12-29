import assert from 'node:assert/strict';
import {orbitAt, orbitRate, projectOrbit} from '../src/components/ui/launchOrbit';

const core = 400;
const at = (radius: number, phase: number, time = 0) =>
  orbitAt({radius, phase, altitude: 0, speed: orbitRate(radius)}, time, core);

// A moving backdrop, even when tilted, cannot reproduce these simultaneous
// opposing motions, different scales and different angular rates.
const near = Math.PI / 2, far = -near;
assert.ok(at(1, near, .2).x > at(1, near).x);
assert.ok(at(1, far, .2).x < at(1, far).x);
assert.ok(at(1, near).scale > at(1, far).scale);
assert.ok(orbitRate(.65) > 2 * orbitRate(2));
assert.equal(projectOrbit(.6, far, 0, core).visible, 0);
assert.equal(projectOrbit(.6, near, 0, core).visible, 1);
assert.equal(projectOrbit(.3, near, 0, core).visible, 0);

// Resizing the launch window changes the projection size, not the orbit.
const orbit = {radius: 1.2, phase: .72, altitude: -.13, speed: orbitRate(1.2)};
const large = orbitAt(orbit, 3, core);
const small = orbitAt(orbit, 3, core/2);
assert.equal(large.x, small.x * 2);
assert.equal(large.y, small.y * 2);
assert.equal(large.scale, small.scale);
assert.equal(large.visible, small.visible);
