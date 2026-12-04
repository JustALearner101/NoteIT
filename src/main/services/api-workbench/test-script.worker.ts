/**
 * Self-contained worker_threads script string so Vitest and production
 * electron-vite bundles can spawn an isolated VM sandbox without path issues.
 */
export const TEST_SCRIPT_WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const vm = require('node:vm');

try {
  const envMap = Object.assign(Object.create(null), workerData.env || {});
  const envUpdates = Object.create(null);

  const expectFn = (actual) => ({
    toBe(expected) {
      if (!Object.is(actual, expected)) {
        throw new Error('Expected ' + JSON.stringify(actual) + ' to be ' + JSON.stringify(expected));
      }
    },
    toEqual(expected) {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error('Expected ' + JSON.stringify(actual) + ' to equal ' + JSON.stringify(expected));
      }
    },
    toBeTruthy() {
      if (!actual) {
        throw new Error('Expected value to be truthy');
      }
    },
    toContain(item) {
      if (typeof actual === 'string' && !actual.includes(String(item))) {
        throw new Error('Expected string to contain ' + String(item));
      }
      if (Array.isArray(actual) && !actual.includes(item)) {
        throw new Error('Expected array to contain ' + JSON.stringify(item));
      }
    }
  });

  const sandbox = Object.create(null);
  sandbox.req = Object.freeze(workerData.req || {});
  sandbox.res = Object.freeze(workerData.res || {});
  sandbox.env = Object.freeze({
    get(key) {
      return Object.prototype.hasOwnProperty.call(envMap, key) ? envMap[key] : undefined;
    },
    set(key, val) {
      const s = String(val);
      envMap[key] = s;
      envUpdates[key] = s;
    }
  });
  sandbox.expect = expectFn;

  const ctx = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false }
  });

  vm.runInContext(workerData.script, ctx, {
    timeout: 3000,
    microtaskMode: 'afterEvaluate'
  });

  parentPort.postMessage({ status: 'passed', envUpdates });
} catch (err) {
  const isTimeout = err && (err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' || /timed out/i.test(String(err.message || '')));
  parentPort.postMessage({
    status: isTimeout ? 'timed_out' : 'script_error',
    error: err && err.message ? err.message : String(err),
    envUpdates: {}
  });
}
`
