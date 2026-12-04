import {
  evaluateRegexSync,
  type RegexLabRequest,
  type RegexLabResult
} from './regex-eval-core'

export type {
  RegexLabRequest,
  RegexLabResult,
  RegexMatchEntry,
  RegexTestCase,
  RegexTestCaseResult
} from './regex-eval-core'

export interface RegexPreset {
  id: string
  name: string
  pattern: string
  flags: string
  sample: string
}

export const BUILTIN_REGEX_PRESETS: readonly RegexPreset[] = [
  {
    id: 'iso-8601',
    name: 'ISO 8601 Timestamp',
    pattern: '(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})T(?<hour>\\d{2}):(?<min>\\d{2}):(?<sec>\\d{2})(?:\\.\\d+)?(?:Z|[+-]\\d{2}:\\d{2})',
    flags: 'gd',
    sample: 'Event logged at 2026-12-04T15:30:00.123Z and synced 2026-12-04T22:30:00+07:00'
  },
  {
    id: 'ipv4-cidr',
    name: 'IPv4 / CIDR Block',
    pattern: '\\b(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)(?:\\.(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)){3}(?:\\/(?:3[0-2]|[12]?\\d))?\\b',
    flags: 'g',
    sample: 'Allow 10.24.0.0/16 and gateway 192.168.1.1; reject 999.1.1.1'
  },
  {
    id: 'semver',
    name: 'Semantic Version (SemVer)',
    pattern: '\\bv?(?<major>0|[1-9]\\d*)\\.(?<minor>0|[1-9]\\d*)\\.(?<patch>0|[1-9]\\d*)(?:-(?<prerelease>[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+(?<build>[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?\\b',
    flags: 'g',
    sample: 'Released v3.0.0-alpha.3+build.42 replacing 2.14.0'
  },
  {
    id: 'uuid',
    name: 'UUID (v1-v8)',
    pattern: '\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\\b',
    flags: 'g',
    sample: 'req_id=01938f1c-4d2a-7b8e-9c12-3456789abcde'
  },
  {
    id: 'log-severity',
    name: 'Structured Log Severity Line',
    pattern: '^(?<ts>\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}:\\d{2})\\s+\\[(?<level>DEBUG|INFO|WARN|ERROR|FATAL)\\]\\s+(?<msg>.+)$',
    flags: 'gm',
    sample: '2026-12-04 22:01:12 [INFO] Worker booted\n2026-12-04 22:01:15 [ERROR] Connection refused'
  },
  {
    id: 'sql-bind-param',
    name: 'SQL Named Bind Parameter (:param)',
    pattern: '(?<!:):(?<param>[A-Za-z_][A-Za-z0-9_]*)',
    flags: 'g',
    sample: 'SELECT * FROM orders WHERE tenant_id = :tenant_id AND created_at >= :start_date::timestamptz'
  }
]

const TOKEN_DESCRIPTIONS: [RegExp, string][] = [
  [/^\^/, 'Start of string (or line with /m flag)'],
  [/^\$/, 'End of string (or line with /m flag)'],
  [/^\\d/, 'Any ASCII digit [0-9]'],
  [/^\\D/, 'Any non-digit character'],
  [/^\\w/, 'Any word character [A-Za-z0-9_]'],
  [/^\\W/, 'Any non-word character'],
  [/^\\s/, 'Any whitespace character'],
  [/^\\S/, 'Any non-whitespace character'],
  [/^\\b/, 'Word boundary'],
  [/^\(\?<([A-Za-z_][A-Za-z0-9_]*)>/, 'Named capturing group'],
  [/^\(\?:/, 'Non-capturing group'],
  [/^\(\?=/, 'Positive lookahead'],
  [/^\(\?!/, 'Negative lookahead'],
  [/^\(\?<=/, 'Positive lookbehind'],
  [/^\(\?<!/, 'Negative lookbehind'],
  [/^\{\d+(?:,\d*)?\}/, 'Quantifier range'],
  [/^\+/, 'One or more of the preceding token'],
  [/^\*/, 'Zero or more of the preceding token'],
  [/^\?/, 'Zero or one (or lazy quantifier)'],
  [/^\./, 'Any character except newline'],
  [/^\[[^\]]+\]/, 'Character class'],
  [/^\|/, 'Alternation (OR)']
]

export function explainRegexPattern(
  pattern: string,
  flags: string
): { token: string; explanation: string }[] {
  const out: { token: string; explanation: string }[] = []
  let i = 0
  while (i < pattern.length) {
    const slice = pattern.slice(i)
    let matched = false
    for (const [re, desc] of TOKEN_DESCRIPTIONS) {
      const m = re.exec(slice)
      if (m) {
        const extra = m[1] ? ` "${m[1]}"` : ''
        out.push({ token: m[0], explanation: `${desc}${extra}` })
        i += m[0].length
        matched = true
        break
      }
    }
    if (!matched) {
      if (slice.startsWith('\\') && slice.length >= 2) {
        out.push({ token: slice.slice(0, 2), explanation: `Escaped literal "${slice[1]}"` })
        i += 2
      } else if (slice[0] === '(') {
        out.push({ token: '(', explanation: 'Start capturing group' })
        i++
      } else if (slice[0] === ')') {
        out.push({ token: ')', explanation: 'End group' })
        i++
      } else {
        out.push({ token: slice[0], explanation: `Literal character "${slice[0]}"` })
        i++
      }
    }
  }
  if (flags) {
    out.push({ token: `/${flags}`, explanation: `Flags: ${flags.split('').join(', ')}` })
  }
  return out
}

const NODE_WORKER_SCRIPT = `
const { parentPort, workerData } = require('node:worker_threads');
const req = workerData;
const started = Date.now();
try {
  const re = new RegExp(req.pattern, req.flags);
  const matches = [];
  if (re.global || re.sticky) {
    let m;
    while ((m = re.exec(req.sample)) !== null && matches.length < 500) {
      matches.push({
        index: m.index,
        match: m[0],
        captures: m.slice(1),
        groups: m.groups ? { ...m.groups } : undefined,
        indices: m.indices ? m.indices.map((p) => [...p]) : undefined
      });
      if (m[0].length === 0) re.lastIndex++;
    }
  } else {
    const m = re.exec(req.sample);
    if (m) {
      matches.push({
        index: m.index,
        match: m[0],
        captures: m.slice(1),
        groups: m.groups ? { ...m.groups } : undefined,
        indices: m.indices ? m.indices.map((p) => [...p]) : undefined
      });
    }
  }
  const replacedText = req.replacement !== undefined
    ? req.sample.replace(new RegExp(req.pattern, req.flags), req.replacement)
    : undefined;
  const caseFlags = req.flags.replace(/[gy]/g, '');
  const testResults = (req.testCases || []).map((tc) => {
    const actualMatched = new RegExp(req.pattern, caseFlags).test(tc.input);
    return { id: tc.id, input: tc.input, shouldMatch: tc.shouldMatch, actualMatched, passed: actualMatched === tc.shouldMatch };
  });
  parentPort.postMessage({ ok: true, timedOut: false, matches, replacedText, testResults, durationMs: Date.now() - started });
} catch (err) {
  parentPort.postMessage({ ok: false, timedOut: false, matches: [], testResults: [], error: err && err.message ? err.message : 'Invalid regex', durationMs: Date.now() - started });
}
`

const BROWSER_WORKER_SCRIPT = `
self.onmessage = function(event) {
  var req = event.data;
  var started = Date.now();
  try {
    var re = new RegExp(req.pattern, req.flags);
    var matches = [];
    if (re.global || re.sticky) {
      var m;
      while ((m = re.exec(req.sample)) !== null && matches.length < 500) {
        matches.push({
          index: m.index,
          match: m[0],
          captures: m.slice(1),
          groups: m.groups ? Object.assign({}, m.groups) : undefined,
          indices: m.indices ? m.indices.map(function(p) { return [p[0], p[1]]; }) : undefined
        });
        if (m[0].length === 0) re.lastIndex++;
      }
    } else {
      var single = re.exec(req.sample);
      if (single) {
        matches.push({
          index: single.index,
          match: single[0],
          captures: single.slice(1),
          groups: single.groups ? Object.assign({}, single.groups) : undefined,
          indices: single.indices ? single.indices.map(function(p) { return [p[0], p[1]]; }) : undefined
        });
      }
    }
    var replacedText = req.replacement !== undefined
      ? req.sample.replace(new RegExp(req.pattern, req.flags), req.replacement)
      : undefined;
    var caseFlags = req.flags.replace(/[gy]/g, '');
    var testResults = (req.testCases || []).map(function(tc) {
      var actualMatched = new RegExp(req.pattern, caseFlags).test(tc.input);
      return { id: tc.id, input: tc.input, shouldMatch: tc.shouldMatch, actualMatched: actualMatched, passed: actualMatched === tc.shouldMatch };
    });
    self.postMessage({ ok: true, timedOut: false, matches: matches, replacedText: replacedText, testResults: testResults, durationMs: Date.now() - started });
  } catch (err) {
    self.postMessage({ ok: false, timedOut: false, matches: [], testResults: [], error: err && err.message ? err.message : 'Invalid regex', durationMs: Date.now() - started });
  }
};
`

export async function evaluateRegexWithTimeout(req: RegexLabRequest): Promise<RegexLabResult> {
  const timeoutMs = req.timeoutMs ?? 500
  if (!req.pattern) {
    return evaluateRegexSync(req)
  }

  // Browser / Electron Renderer: Blob Web Worker (works under file:// origin without CORS issues)
  const globalWorker = (globalThis as { Worker?: new (url: string, opts?: { type?: string }) => {
    terminate: () => void
    postMessage: (msg: unknown) => void
    onmessage: ((event: { data: RegexLabResult }) => void) | null
    onerror: ((err: { message?: string }) => void) | null
  } }).Worker

  if (typeof globalThis !== 'undefined' && 'window' in globalThis && globalWorker && typeof Blob !== 'undefined') {
    let blobUrl: string | null = null
    try {
      blobUrl = URL.createObjectURL(new Blob([BROWSER_WORKER_SCRIPT], { type: 'application/javascript' }))
      const worker = new globalWorker(blobUrl)
      return await new Promise<RegexLabResult>((resolve) => {
        let settled = false
        const cleanup = () => {
          worker.terminate()
          if (blobUrl) URL.revokeObjectURL(blobUrl)
        }
        const timer = setTimeout(() => {
          if (settled) return
          settled = true
          cleanup()
          resolve({
            ok: false,
            timedOut: true,
            matches: [],
            testResults: [],
            error: 'Regex evaluation timed out (backtracking limit)',
            durationMs: timeoutMs
          })
        }, timeoutMs)

        worker.onmessage = (event) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          cleanup()
          resolve(event.data)
        }
        worker.onerror = () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          cleanup()
          resolve(evaluateRegexSync(req))
        }
        worker.postMessage(req)
      })
    } catch {
      if (blobUrl) URL.revokeObjectURL(blobUrl)
      return evaluateRegexSync(req)
    }
  }

  // Node / Vitest: worker_threads
  const { Worker: NodeWorker } = await import('node:worker_threads')
  return await new Promise<RegexLabResult>((resolve) => {
    let settled = false
    const worker = new NodeWorker(NODE_WORKER_SCRIPT, {
      eval: true,
      workerData: req
    })
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      void worker.terminate()
      resolve({
        ok: false,
        timedOut: true,
        matches: [],
        testResults: [],
        error: 'Regex evaluation timed out (backtracking limit)',
        durationMs: timeoutMs
      })
    }, timeoutMs)

    worker.on('message', (msg: RegexLabResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void worker.terminate()
      resolve(msg)
    })
    worker.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void worker.terminate()
      resolve({
        ok: false,
        timedOut: false,
        matches: [],
        testResults: [],
        error: err.message || 'Regex worker error',
        durationMs: timeoutMs
      })
    })
  })
}
