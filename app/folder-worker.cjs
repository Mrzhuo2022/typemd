const { workerData, parentPort } = require('node:worker_threads')
const { search } = require('./library.cjs')
const { dir, query, options } = workerData
search(dir, query, new AbortController().signal, options)
  .then((result) => parentPort.postMessage({ result }))
  .catch((error) => parentPort.postMessage({ error: error.message }))
