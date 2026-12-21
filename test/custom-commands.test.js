import assert from 'node:assert/strict';
import test from 'node:test';
import { createHarness } from '../test-support/webos-harness.js';

async function controllerWithSpies({ pointerSocket = true } = {}) {
  const { subject: controller } = await createHarness('controller');
  const requests = [];
  const socketSends = [];
  controller.connected = true;
  controller.tvRequest = async (uri, payload) => { requests.push({ uri, payload }); };
  // payloads are created inside the harness vm context, copy them so deepStrictEqual compares plain objects
  controller.pointerInputSocket = pointerSocket ? { send: (type, payload) => socketSends.push({ type, payload: payload && { ...payload } }) } : null;
  return { controller, requests, socketSends };
}

test('showInputPicker opens the input picker, whatever its case', async () => {
  // camelCase as documented, and upper-cased as remoteControlButtons passes it on
  for (const command of ['showInputPicker', 'SHOWINPUTPICKER']) {
    const { controller, requests, socketSends } = await controllerWithSpies();
    controller.sendRemoteInputSocketCommand(command);
    assert.deepEqual(requests, [{ uri: 'ssap://com.webos.surfacemanager/showInputPicker', payload: undefined }], command);
    assert.deepEqual(socketSends, [], `${command} does not use the remote input socket`);
  }
});

test('custom commands do not need the remote input socket', async () => {
  const { controller, requests } = await controllerWithSpies({ pointerSocket: false });
  controller.sendRemoteInputSocketCommand('showInputPicker');
  assert.equal(requests.length, 1);
});

test('remote keys still go through the remote input socket', async () => {
  const { controller, requests, socketSends } = await controllerWithSpies();
  controller.sendRemoteInputSocketCommand('HOME');
  controller.sendRemoteInputSocketCommand('CLICK');
  controller.sendRemoteInputSocketCommand('NOT_A_KEY');
  assert.deepEqual(socketSends, [{ type: 'button', payload: { name: 'HOME' } }, { type: 'click', payload: undefined }]);
  assert.deepEqual(requests, []);
});
