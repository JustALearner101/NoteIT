import { evaluateRegexSync, type RegexLabRequest } from './regex-eval-core'

const workerScope = globalThis as unknown as {
  onmessage: ((event: { data: RegexLabRequest }) => void) | null
  postMessage: (data: unknown) => void
}

workerScope.onmessage = (event) => {
  const res = evaluateRegexSync(event.data)
  workerScope.postMessage(res)
}
