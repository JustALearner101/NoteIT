import { describe, expect, it } from 'vitest'
import { createSentenceChunker, stripMarkdownForSpeech } from './voice-chunker'

describe('stripMarkdownForSpeech', () => {
  it('removes code fences, markdown syntax, and raw URLs cleanly', () => {
    const md = [
      '## Architecture Overview',
      'Check [the docs](https://example.com/a/b) and run `npm test`.',
      '```ts',
      'const secret = 123',
      '```',
      '- **Fast** and _clean_'
    ].join('\n')

    const clean = stripMarkdownForSpeech(md)
    expect(clean).toBe('Architecture Overview Check the docs and run npm test. Fast and clean')
  })
})

describe('createSentenceChunker', () => {
  it('splits streamed tokens at sentence boundaries without splitting decimals or abbreviations', () => {
    const chunker = createSentenceChunker(18)
    const s1 = chunker.push('We upgraded to v2.4 today, e.g. faster ')
    expect(s1).toEqual([])

    const s2 = chunker.push('builds and Pi equals 3.14 now. Next, ')
    expect(s2).toEqual(['We upgraded to v2.4 today, e.g. faster builds and Pi equals 3.14 now.'])

    const s3 = chunker.push('check the logs!')
    expect(s3).toEqual(['Next, check the logs!'])

    expect(chunker.flush()).toBeNull()
  })

  it('skips fenced code blocks during streaming', () => {
    const chunker = createSentenceChunker(12)
    const out1 = chunker.push('Here is the solution right here. ```ts\nconst x = 1\n``` ')
    const out2 = chunker.push('Let me know if that helps.')
    const tail = chunker.flush()
    expect([...out1, ...out2, ...(tail ? [tail] : [])]).toEqual([
      'Here is the solution right here.',
      'Let me know if that helps.'
    ])
  })
})
