// Runs the real `webostv` CLI (yargs, chalk, env-paths) in a child process, with the TV
// replaced by test-support/cli-fake-tv.js and HOME pointed at a temporary directory, so
// dependency updates that break the CLI fail here instead of for users.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const ROOT = new URL('..', import.meta.url);
const CLI = new URL('../cli/index.js', import.meta.url).pathname;
const FAKE_TV = new URL('../test-support/cli-fake-tv.js', import.meta.url).href;
const IP = '192.168.0.40';
const MAC = 'ab:cd:ef:fe:dc:ba';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'webostv-cli-test-'));
after(() => fs.rmSync(home, { recursive: true, force: true }));

function env(extra = {}) {
  const result = { ...process.env, HOME: home, USERPROFILE: home, FORCE_COLOR: '0', ...extra };
  // env-paths prefers the XDG directories on Linux, keep everything inside the temporary HOME
  for (const name of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME']) delete result[name];
  return result;
}

function run(args, { fakeTv = true, extraEnv } = {}) {
  const nodeArgs = fakeTv ? ['--import', FAKE_TV, CLI, ...args] : [CLI, ...args];
  const res = spawnSync(process.execPath, nodeArgs, { cwd: ROOT, env: env(extraEnv), encoding: 'utf8', timeout: 20000 });
  const calls = res.stdout.split('\n').filter((line) => line.startsWith('FAKE_TV ')).map((line) => JSON.parse(line.slice(8)));
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, output: res.stdout + res.stderr, calls };
}

// the TV calls of a run, without the connect
function tvCalls(result) {
  return result.calls.filter((call) => call.method !== 'connect');
}

test('the help lists every top-level command', () => {
  const res = run(['--help'], { fakeTv: false });
  assert.equal(res.status, 0, res.output);
  for (const command of ['pair <ip> <mac>', 'request <ip> <mac> <methodUri>', 'power <state>', 'volume <action>',
    'toast <ip> <mac> <message>', 'app <action>', 'settings <action>', 'luna-send <ip> <mac> <message>',
    'serviceMenu <ip> <mac>', 'ezAdjust <ip> <mac>']) {
    assert.ok(res.stdout.includes(command), `missing "${command}" in:\n${res.stdout}`);
  }
});

test('the command groups list their subcommands', () => {
  // yargs wraps long usage lines at 80 columns, so the subcommand and its arguments are checked separately
  const groups = {
    power: { on: ['<ip>', '<mac>'], off: ['<ip>', '<mac>'] },
    volume: { get: ['<ip>', '<mac>'], set: ['<volume>'], mute: ['<ip>'], unmute: ['<ip>'] },
    app: { 'get-id': ['<ip>', '<mac>'], launch: ['<appId>', '[appParams]'] },
    settings: { 'set-picture-mode': ['<pictureMode>'], 'set-sound-mode': ['<soundMode>'] }
  };
  for (const [group, subcommands] of Object.entries(groups)) {
    const res = run([group, '--help'], { fakeTv: false });
    assert.equal(res.status, 0, res.output);
    for (const [subcommand, args] of Object.entries(subcommands)) {
      for (const expected of [`${group} ${subcommand} `, ...args]) {
        assert.ok(res.stdout.includes(expected), `missing "${expected}" in ${group} help:\n${res.stdout}`);
      }
    }
  }
});

test('the options of a command are shown', () => {
  const res = run(['volume', 'set', '--help'], { fakeTv: false });
  assert.equal(res.status, 0, res.output);
  assert.match(res.stdout, /-t, --timeout/);
  assert.match(res.stdout, /-d, --debug/);
});

test('missing arguments are rejected before connecting to the TV', () => {
  const res = run(['volume', 'set', IP, MAC]);
  assert.notEqual(res.status, 0, res.output);
  assert.match(res.output, /Not enough non-option arguments/);
  assert.deepEqual(res.calls, [], 'no TV connection without all arguments');
});

test('volume set connects to the given TV and limits the volume to 100', () => {
  const res = run(['volume', 'set', IP, MAC, '150']);
  assert.equal(res.status, 0, res.output);
  assert.deepEqual(res.calls[0], { method: 'connect', args: [IP, MAC] });
  assert.deepEqual(tvCalls(res), [{ method: 'setVolumeLevel', args: [100] }]);
  assert.match(res.stdout, /SUCCESS\s+TV volume set to 100/);
});

test('volume set passes the volume to the TV as a number', () => {
  assert.deepEqual(tvCalls(run(['volume', 'set', IP, MAC, '25'])), [{ method: 'setVolumeLevel', args: [25] }]);
});

test('volume set refuses a volume that is not a number', () => {
  const res = run(['volume', 'set', IP, MAC, 'loud']);
  assert.match(res.stdout, /ERROR\s+Volume must be a number/);
  assert.deepEqual(res.calls, []);
});

test('volume get reports the TV volume', () => {
  const res = run(['volume', 'get', IP, MAC]);
  assert.equal(res.status, 0, res.output);
  assert.match(res.stdout, /Got current TV volume: 42/);
});

test('mute and unmute send the mute state', () => {
  assert.deepEqual(tvCalls(run(['volume', 'mute', IP, MAC])), [{ method: 'setMute', args: [true] }]);
  assert.deepEqual(tvCalls(run(['volume', 'unmute', IP, MAC])), [{ method: 'setMute', args: [false] }]);
});

test('toast shows the message on the TV', () => {
  const res = run(['toast', IP, MAC, 'Hello TV']);
  assert.deepEqual(tvCalls(res), [{ method: 'openToast', args: ['Hello TV', null, null, null] }]);
  assert.match(res.stdout, /SUCCESS\s+Toast shown!/);
});

test('app launch passes the parsed app parameters', () => {
  const res = run(['app', 'launch', IP, MAC, 'youtube.leanback.v4', '{"contentTarget":"https://www.youtube.com/tv?v=123"}']);
  assert.deepEqual(tvCalls(res), [{ method: 'launchApp', args: ['youtube.leanback.v4', { contentTarget: 'https://www.youtube.com/tv?v=123' }] }]);
});

test('app get-id reports the foreground app', () => {
  const res = run(['app', 'get-id', IP, MAC]);
  assert.match(res.stdout, /Got current active appId: com\.webos\.app\.livetv/);
});

test('request sends the parsed payload and prints the response', () => {
  const res = run(['request', IP, MAC, 'ssap://audio/setVolume', '{"volume":10}']);
  assert.deepEqual(tvCalls(res), [{ method: 'tvRequest', args: ['ssap://audio/setVolume', { volume: 10 }] }]);
  assert.match(res.stdout, /"fake": "response"/);
});

test('an invalid JSON payload is reported without connecting to the TV', () => {
  for (const args of [['request', IP, MAC, 'ssap://audio/setVolume', '{not json'], ['luna-send', IP, MAC, 'luna://x/y', '{not json']]) {
    const res = run(args);
    assert.match(res.stdout, /ERROR\s+.*JSON/, res.output);
    assert.deepEqual(res.calls, [], `no TV connection for ${args[0]}`);
  }
});

test('luna-send forwards the message and payload', () => {
  const res = run(['luna-send', IP, MAC, 'luna://com.webos.service.tvpower/power/turnOnScreenSaver', '{"a":1}']);
  assert.deepEqual(tvCalls(res), [{ method: 'lunaSend', args: ['luna://com.webos.service.tvpower/power/turnOnScreenSaver', { a: 1 }] }]);
});

test('settings set the picture and sound mode', () => {
  assert.deepEqual(tvCalls(run(['settings', 'set-picture-mode', IP, MAC, 'cinema'])), [{ method: 'setPictureMode', args: ['cinema'] }]);
  assert.deepEqual(tvCalls(run(['settings', 'set-sound-mode', IP, MAC, 'music'])), [{ method: 'setSoundMode', args: ['music'] }]);
});

test('power on passes the broadcast address and power off turns the TV off', () => {
  const on = run(['power', 'on', IP, MAC, '--broadcastAdr', '192.168.0.255']);
  assert.deepEqual(on.calls, [{ method: 'turnOn', args: [IP, MAC, '192.168.0.255'] }]);
  assert.match(on.stdout, /SUCCESS\s+TV turned on!/);

  const off = run(['power', 'off', IP, MAC]);
  assert.deepEqual(tvCalls(off), [{ method: 'turnOff', args: [] }]);
  assert.match(off.stdout, /SUCCESS\s+TV turned off!/);
});

test('service menu and ezAdjust open the menus', () => {
  assert.deepEqual(tvCalls(run(['serviceMenu', IP, MAC])), [{ method: 'openServiceMenu', args: [] }]);
  assert.deepEqual(tvCalls(run(['ezAdjust', IP, MAC])), [{ method: 'openEzAdjust', args: [] }]);
});

test('a failed TV connection is reported as an error', () => {
  const res = run(['volume', 'mute', IP, MAC], { extraEnv: { FAKE_TV_FAIL: '1' } });
  assert.match(res.stdout, /ERROR\s+fake connection failure/);
  assert.deepEqual(tvCalls(res), []);
});

test('the log labels are colored when color is enabled', () => {
  const res = run(['volume', 'set', IP, MAC, '20'], { extraEnv: { FORCE_COLOR: '1' } });
  // eslint-disable-next-line no-control-regex -- matching the ANSI color codes is the point of this test
  assert.match(res.stdout, /\u001b\[\d+m\s?INFO\s?\u001b\[\d+m/, 'INFO label has color codes');
  assert.match(res.stdout, /SUCCESS/);
});

test('stored TVs are saved in the config directory and read back', () => {
  const script = `
    import helper from './lib/tools/WebosTvHelper.js';
    const [command, name] = process.argv.slice(1);
    if (command === 'add') await helper.addTv(name, '${IP}', '${MAC}');
    else console.log(JSON.stringify(await helper.getStoredTv(name)));
  `;
  const node = (...args) => spawnSync(process.execPath, ['--input-type=module', '-e', script, ...args], { cwd: ROOT, env: env(), encoding: 'utf8' });

  const added = node('add', 'Living room');
  assert.equal(added.status, 0, added.stderr);
  const read = node('get', 'Living room');
  assert.equal(read.status, 0, read.stderr);
  assert.deepEqual(JSON.parse(read.stdout), { ip: IP, mac: MAC }, 'a new process reads the stored TV back');

  // the config directory differs per platform (e.g. ~/.config on Linux, ~/Library/Preferences on macOS)
  const devicesFiles = fs.readdirSync(home, { recursive: true }).filter((file) => path.basename(file) === 'devices.json');
  assert.equal(devicesFiles.length, 1, `devices.json is written inside HOME, found: ${devicesFiles}`);
});
