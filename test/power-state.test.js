import assert from 'node:assert/strict';
import test from 'node:test';
import Events from '../lib/Events.js';
import { createHarness } from '../test-support/webos-harness.js';

// A connected controller whose power state subscription is fed by the test, like right after a plugin restart.
async function connectedController() {
  const { subject: controller } = await createHarness('controller');
  let reportPowerState;
  controller.connected = true;
  controller.tvSubscribe = async (uri, payload, callback) => {
    if (uri.endsWith('/getPowerState')) reportPowerState = callback;
  };
  const events = [];
  for (const event of [Events.TV_TURNED_ON, Events.TV_TURNED_OFF, Events.SCREEN_STATE_CHANGED, Events.SCREEN_SAVER_TURNED_ON]) {
    controller.on(event, () => events.push(event));
  }
  await controller.subscribeToPowerStatusChange();
  return { controller, events, report: (state) => reportPowerState(null, { returnValue: true, ...state }) };
}

test('a TV first reported as active is on', async () => {
  const { controller, events, report } = await connectedController();
  report({ state: 'Active' });
  assert.equal(controller.isTvOn(), true);
  assert.equal(controller.isTvScreenOn(), true);
  assert.deepEqual(events, [Events.TV_TURNED_ON]);
});

test('a TV first reported with the screen off is on, with the screen off', async () => {
  const { controller, events, report } = await connectedController();
  report({ state: 'Screen Off' });
  assert.equal(controller.isTvOn(), true, 'the TV counts as on');
  assert.equal(controller.isTvScreenOn(), false, 'the screen counts as off');
  assert.deepEqual(events, [Events.TV_TURNED_ON]);
});

test('a TV first reported while the screen turns on is on, with the screen on', async () => {
  const { controller, events, report } = await connectedController();
  report({ state: 'Screen Off', processing: 'Screen On' });
  assert.equal(controller.isTvOn(), true);
  assert.equal(controller.isTvScreenOn(), true);
  assert.deepEqual(events, [Events.TV_TURNED_ON]);
});

test('a TV first reported in the screen saver is on', async () => {
  const { controller, events, report } = await connectedController();
  report({ state: 'Screen Saver' });
  assert.equal(controller.isTvOn(), true);
  assert.deepEqual(events, [Events.TV_TURNED_ON, Events.SCREEN_SAVER_TURNED_ON]);
});

test('turning the screen off and on while the TV is on does not turn the TV on again', async () => {
  const { controller, events, report } = await connectedController();
  report({ state: 'Active' });
  report({ state: 'Screen Off' });
  assert.equal(controller.isTvOn(), true);
  assert.equal(controller.isTvScreenOn(), false);
  report({ state: 'Screen Off', processing: 'Screen On' });
  assert.equal(controller.isTvScreenOn(), true);
  assert.deepEqual(events, [Events.TV_TURNED_ON, Events.SCREEN_STATE_CHANGED, Events.SCREEN_STATE_CHANGED]);
});

test('a TV that is going to standby is not reported as on', async () => {
  const { controller, events, report } = await connectedController();
  report({ state: 'Active', processing: 'Prepare Active Standby' });
  report({ state: 'Suspend' });
  assert.equal(controller.isTvOn(), false);
  assert.deepEqual(events, []);
});
