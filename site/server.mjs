import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.PORT) || 4180

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.exe': 'application/octet-stream',
  '.msi': 'application/octet-stream',
  '.zip': 'application/zip',
}

function send(res, status, headers, body) {
  res.writeHead(status, headers)
  if (body) res.end(body)
  else res.end()
}

const server = http.createServer((req, res) => {
  let urlPath
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  } catch {
    return send(res, 400, { 'Content-Type': 'text/plain' }, 'Bad request')
  }

  let filePath = path.join(root, urlPath)
  if (!filePath.startsWith(root)) return send(res, 403, { 'Content-Type': 'text/plain' }, 'Forbidden')

  fs.stat(filePath, (err, stat) => {
    if (err) return send(res, 404, { 'Content-Type': 'text/plain' }, 'Not found')

    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html')
      fs.stat(filePath, (err2, stat2) => {
        if (err2) return send(res, 404, { 'Content-Type': 'text/plain' }, 'Not found')
        serveFile(filePath, stat2, req, res)
      })
      return
    }
    serveFile(filePath, stat, req, res)
  })
})

function serveFile(filePath, stat, req, res) {
  const ext = path.extname(filePath).toLowerCase()
  const type = MIME[ext] || 'application/octet-stream'
  const isHtml = ext === '.html'
  const etag = `W/"${stat.size}-${stat.mtimeMs}"`

  const headers = {
    'Content-Type': type,
    'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=3600',
    ETag: etag,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  }

  if (req.headers['if-none-match'] === etag) {
    return send(res, 304, headers)
  }

  const range = req.headers.range
  if (range && /^bytes=\d*-\d*$/.test(range)) {
    const [startRaw, endRaw] = range.replace('bytes=', '').split('-')
    let start = startRaw ? Number(startRaw) : 0
    let end = endRaw ? Number(endRaw) : stat.size - 1
    if (!startRaw && endRaw) {
      start = Math.max(0, stat.size - Number(endRaw))
      end = stat.size - 1
    }
    if (start >= stat.size || start > end) {
      return send(res, 416, { 'Content-Range': `bytes */${stat.size}` })
    }
    end = Math.min(end, stat.size - 1)
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Content-Length': end - start + 1,
    })
    fs.createReadStream(filePath, { start, end }).pipe(res)
    return
  }

  res.writeHead(200, { ...headers, 'Content-Length': stat.size })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  fs.createReadStream(filePath).pipe(res)
}

server.listen(port, '127.0.0.1', () => {
  console.log(`Nebula site running at http://127.0.0.1:${port}/`)
})
