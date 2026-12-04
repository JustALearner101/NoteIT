export interface RegexTestCase {
  id: string
  input: string
  shouldMatch: boolean
}

export interface RegexMatchEntry {
  index: number
  match: string
  captures: (string | undefined)[]
  groups?: Record<string, string>
  indices?: [number, number][]
}

export interface RegexTestCaseResult {
  id: string
  input: string
  shouldMatch: boolean
  actualMatched: boolean
  passed: boolean
}

export interface RegexLabRequest {
  pattern: string
  flags: string
  sample: string
  replacement?: string
  testCases?: RegexTestCase[]
  timeoutMs?: number
}

export interface RegexLabResult {
  ok: boolean
  timedOut: boolean
  matches: RegexMatchEntry[]
  replacedText?: string
  testResults: RegexTestCaseResult[]
  error?: string
  durationMs: number
}

export function evaluateRegexSync(req: RegexLabRequest): RegexLabResult {
  const started = Date.now()
  if (!req.pattern) {
    return {
      ok: true,
      timedOut: false,
      matches: [],
      testResults: (req.testCases ?? []).map((tc) => ({
        id: tc.id,
        input: tc.input,
        shouldMatch: tc.shouldMatch,
        actualMatched: false,
        passed: !tc.shouldMatch
      })),
      durationMs: Date.now() - started
    }
  }

  let re: RegExp
  try {
    re = new RegExp(req.pattern, req.flags)
  } catch (err) {
    return {
      ok: false,
      timedOut: false,
      matches: [],
      testResults: [],
      error: err instanceof Error ? err.message : 'Invalid regular expression',
      durationMs: Date.now() - started
    }
  }

  const matches: RegexMatchEntry[] = []
  if (re.global || re.sticky) {
    let m: RegExpExecArray | null
    while ((m = re.exec(req.sample)) !== null && matches.length < 500) {
      const mWithIndices = m as RegExpExecArray & { indices?: [number, number][] }
      matches.push({
        index: m.index,
        match: m[0],
        captures: m.slice(1),
        groups: m.groups ? { ...m.groups } : undefined,
        indices: mWithIndices.indices ? mWithIndices.indices.map((pair) => [...pair] as [number, number]) : undefined
      })
      if (m[0].length === 0) re.lastIndex++
    }
  } else {
    const m = re.exec(req.sample)
    if (m) {
      const mWithIndices = m as RegExpExecArray & { indices?: [number, number][] }
      matches.push({
        index: m.index,
        match: m[0],
        captures: m.slice(1),
        groups: m.groups ? { ...m.groups } : undefined,
        indices: mWithIndices.indices ? mWithIndices.indices.map((pair) => [...pair] as [number, number]) : undefined
      })
    }
  }

  const replacedText =
    req.replacement !== undefined ? req.sample.replace(new RegExp(req.pattern, req.flags), req.replacement) : undefined

  const caseFlags = req.flags.replace(/[gy]/g, '')
  const testResults: RegexTestCaseResult[] = (req.testCases ?? []).map((tc) => {
    const actualMatched = new RegExp(req.pattern, caseFlags).test(tc.input)
    return {
      id: tc.id,
      input: tc.input,
      shouldMatch: tc.shouldMatch,
      actualMatched,
      passed: actualMatched === tc.shouldMatch
    }
  })

  return {
    ok: true,
    timedOut: false,
    matches,
    replacedText,
    testResults,
    durationMs: Date.now() - started
  }
}
