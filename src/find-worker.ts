import { execute } from '../app/matcher.cjs'
self.onmessage = ({ data }) => {
  try {
    const result = execute(data)
    self.postMessage(result, {
      transfer: result.ranges ? [result.ranges.buffer] : [],
    })
  } catch (error) {
    self.postMessage({ error: String((error as Error).message) })
  }
}
