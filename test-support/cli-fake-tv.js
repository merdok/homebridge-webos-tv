// Preloaded with `node --import` by test/cli.test.js. Replaces the TV connection of the
// CLI with a fake controller, so the commands can run without a TV or network. Every
// call that reaches the TV is printed as a `FAKE_TV {...}` line for the test to check.
import WebosTvHelper from '../lib/tools/WebosTvHelper.js';

function record(method, args) {
  process.stdout.write(`FAKE_TV ${JSON.stringify({ method, args })}\n`);
}

let tvOn = true;

const values = {
  getVolumeLevel: () => 42,
  getForegroundAppAppId: () => 'com.webos.app.livetv',
  isTvOn: () => tvOn
};

const controller = new Proxy({}, {
  get(target, method) {
    if (method === 'then') return undefined; // not a thenable
    if (values[method]) return values[method];
    return async (...args) => {
      record(method, args);
      if (method === 'turnOff') tvOn = false;
      if (method === 'tvRequest') return { fake: 'response' };
      return undefined;
    };
  }
});

WebosTvHelper.connect = async (ip, mac) => {
  record('connect', [ip, mac]);
  if (process.env.FAKE_TV_FAIL) throw new Error('fake connection failure');
  return controller;
};

WebosTvHelper.turnOn = async (ip, mac, debug, timeout, broadcastAdr) => {
  record('turnOn', [ip, mac, broadcastAdr]);
};
