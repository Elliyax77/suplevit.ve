import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import os from 'os'
import path from 'path'

const localCmsMiddleware = () => ({
  name: 'suplevit-local-cms-api',
  configureServer(server) {
    const dbPath = path.resolve(process.cwd(), '.cms-local-db.json')
    server.middlewares.use('/api/cms', (req, res, next) => {
      if (req.url && req.url !== '/' && !req.url.startsWith('/?')) return next()
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Cache-Control', 'no-store')

      if (req.method === 'GET') {
        const data = fs.existsSync(dbPath) ? JSON.parse(fs.readFileSync(dbPath, 'utf8')) : null
        res.statusCode = 200
        res.end(JSON.stringify({ configured: true, backend: 'local-dev-file', data }))
        return
      }

      if (req.headers['x-admin-password'] !== (process.env.ADMIN_PASSWORD || 'suplevit2026')) {
        res.statusCode = 401
        res.end(JSON.stringify({ error: 'UNAUTHORIZED' }))
        return
      }

      if (req.method === 'DELETE') {
        if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath)
        res.statusCode = 200
        res.end(JSON.stringify({ ok: true }))
        return
      }

      if (req.method === 'POST') {
        let raw = ''
        req.on('data', chunk => { raw += chunk })
        req.on('end', () => {
          try {
            const parsed = JSON.parse(raw || '{}')
            const payload = {
              restaurant: parsed.restaurant || {},
              theme: parsed.theme || {},
              categories: parsed.categories || [],
              updatedAt: new Date().toISOString()
            }
            fs.writeFileSync(dbPath, JSON.stringify(payload, null, 2), 'utf8')
            res.statusCode = 200
            res.end(JSON.stringify({ ok: true, backend: 'local-dev-file', updatedAt: payload.updatedAt }))
          } catch (err) {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'INVALID_PAYLOAD', message: err.message }))
          }
        })
        return
      }

      res.statusCode = 405
      res.end(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }))
    })
  }
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localCmsMiddleware()],
  cacheDir: path.join(os.tmpdir(), 'vite-cache-suplevit'),
  build: {
    emptyOutDir: false
  }
})

