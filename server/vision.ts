import type { Plugin } from 'vite'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { keyValid, visionReply, vision, visionBody, labelBody, textEstimateBody, supportedModel, flagship, freeModel, validCorrections, validTextFood } from '../src/visionConfig'

async function readLocal(file: string) {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw error
  }
}

// Only local same-origin requests can update the development credential.
// The browser may select an approved model but cannot supply the endpoint or headers.
type VisionInput = {key?:unknown; image?:unknown; model?:unknown; paid?:unknown; hint?:unknown; corrections?:unknown; name?:unknown; grams?:unknown;unit?:unknown}
export async function handleVision(root: string, path: string, data: VisionInput, signal: AbortSignal, config = vision) {
  const file = join(root, '.env.local')
  const env = await readLocal(file)
  const key = parseEnv(env).ZHIPU_API_KEY
  if (path === '/status') return {ready:keyValid(key)}
  if (path === '/key') {
    if (data.key !== '' && !keyValid(data.key)) return {error:'format'}
    const other = env.split(/\r?\n/).filter(line => !/^\s*(?:export\s+)?ZHIPU_API_KEY\s*=/.test(line))
    const contents = other.join('\n').trimEnd()
    await writeFile(file, [contents, data.key ? 'ZHIPU_API_KEY=' + data.key : ''].filter(Boolean).join('\n') + '\n', {mode:0o600})
    return {ready:!!data.key}
  }
  if (path === '/estimate') {
    if (!keyValid(key)) return {error:'missing'}
    const food = {name:data.name, grams:data.grams,unit:data.unit}
    if (!validTextFood(food)) return {error:'invalid'}
    const response = await fetch(config.endpoint, {
      method:'POST', redirect:'error', signal,
      headers: {Authorization: 'Bearer ' + key, 'Content-Type':'application/json'},
      body: JSON.stringify(textEstimateBody(food)),
    })
    return visionReply(response.status, await response.json().catch(() => null))
  }
  const label=path==='/label'
  if (!label && path !== '/recognize') return {error:'invalid'}
  if (!keyValid(key)) return {error:'missing'}
  // Old browser sessions never implicitly upgrade to a billed request.
  const model = data.model ?? freeModel
  const hint = data.hint ?? ''
  const {corrections} = data
  if (corrections !== undefined && !validCorrections(corrections)) return {error:'invalid'}
  if (!supportedModel(model) || (model === flagship && data.paid !== true) ||
    typeof hint !== 'string' || hint.length > 500) return {error:'invalid'}
  const image = data.image
  if (label && (!image || corrections || hint)) return {error:'invalid'}
  if (image === '' && !hint.trim() && !corrections) return {error:'invalid'}
  if (image !== '' && (typeof image !== 'string' || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(image))) return {error:'image'}
  const response = await fetch(config.endpoint, {
    method:'POST', redirect:'error', signal,
    headers: {Authorization: 'Bearer ' + key, 'Content-Type':'application/json'},
    body: JSON.stringify(label ? labelBody(image,{...config,model}) : visionBody(image, {...config, model}, hint, corrections)),
  })
  return visionReply(response.status, await response.json().catch(() => null))
}

export function visionGateway(config = vision): Plugin {
  return {
    name:'local-meal-vision',
    configureServer(server) {
      server.middlewares.use('/api/vision', async (req,res) => {
        res.setHeader('Cache-Control','no-store')
        res.setHeader('Content-Type','application/json; charset=utf-8')
        const host = req.headers.host
        if (!host || !/^127\.0\.0\.1:\d+$/.test(host) || req.headers.origin !== 'http://' + host ||
          req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
          res.statusCode = 403
          res.end('{}')
          return
        }
        const abort = new AbortController()
        const timer = setTimeout(() => abort.abort(), config.timeout)
        res.on('close', () => abort.abort())
        try {
          let raw = ''
          req.setEncoding('utf8')
          for await (const chunk of req) {
            raw += chunk
            if (raw.length > 4_000_000) { res.end('{"error":"image"}'); return }
          }
          const result = await handleVision(server.config.root, req.url ?? '', JSON.parse(raw), abort.signal, config)
          res.end(JSON.stringify(result))
        } catch {
          res.end(JSON.stringify({error:abort.signal.aborted ? 'timeout' : 'network'}))
        } finally {
          clearTimeout(timer)
        }
      })
    },
  }
}
