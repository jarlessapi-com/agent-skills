#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const readline = require('node:readline')

const supportedModels = new Set([
  'gpt-image-2',
  'gemini-2.5-flash-image',
  'gemini-3.0-flash-image',
  'gemini-3.1-flash-image',
])
const defaultBaseUrl = 'https://jarlessapi.com'
const maxImages = 16
const requestHeaderTimeoutMs = 300_000
const streamTotalTimeoutMs = 900_000
const streamIdleTimeoutMs = 300_000

const usage = () => {
  console.error([
    'Usage:',
    '  node scripts/generate.js init',
    '  node scripts/generate.js --prompt "..." [--model gpt-image-2] [--image path-or-url]',
    '',
    'Config:',
    '  ~/.jarlessapi/config.json with {"openai_api_key":"...","gemini_api_key":"..."}',
    '  or JARLESSAPI_OPENAI_API_KEY / JARLESSAPI_GEMINI_API_KEY env vars',
  ].join('\n'))
}

const configPath = () => path.join(os.homedir(), '.jarlessapi', 'config.json')

const parseArgs = (argv) => {
  const args = {
    model: 'gpt-image-2',
    size: undefined,
    quality: 'high',
    resolution: '2K',
    images: [],
    outputDir: 'generated-images',
  }

  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index]
    const value = argv[index + 1]
    if (!key.startsWith('--')) throw new Error(`未知参数：${key}`)
    if (key === '--image') {
      if (!value) throw new Error('--image 需要值')
      args.images.push(value)
      index += 1
      continue
    }
    if (!value) throw new Error(`${key} 需要值`)
    if (key === '--prompt') args.prompt = value
    else if (key === '--model') args.model = value
    else if (key === '--size') args.size = value
    else if (key === '--quality') args.quality = value
    else if (key === '--resolution') args.resolution = value.toUpperCase()
    else if (key === '--output-dir') args.outputDir = value
    else throw new Error(`未知参数：${key}`)
    index += 1
  }

  if (!args.prompt) throw new Error('缺少 --prompt')
  if (!supportedModels.has(args.model)) throw new Error(`不支持的模型：${args.model}`)
  if (args.images.length > maxImages) throw new Error(`参考图最多 ${maxImages} 张`)
  if (args.images.length && args.model !== 'gpt-image-2') {
    console.error('当前 Gemini 图片模型不处理参考图，已自动切换到 gpt-image-2')
    args.model = 'gpt-image-2'
  }
  if (!args.size) args.size = args.model === 'gpt-image-2' ? '1024x1024' : 'auto'
  return args
}

const readConfig = () => {
  const filePath = configPath()
  if (!fs.existsSync(filePath)) return {}
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

const getAuth = (args) => {
  const config = readConfig()
  const isOpenaiImages = args.model === 'gpt-image-2'
  const apiKey = isOpenaiImages
    ? process.env.JARLESSAPI_OPENAI_API_KEY || config.openai_api_key || process.env.JARLESSAPI_API_KEY || config.api_key
    : process.env.JARLESSAPI_GEMINI_API_KEY || config.gemini_api_key || process.env.JARLESSAPI_API_KEY || config.api_key
  if (!apiKey) {
    const keyName = isOpenaiImages ? 'openai_api_key 或 JARLESSAPI_OPENAI_API_KEY' : 'gemini_api_key 或 JARLESSAPI_GEMINI_API_KEY'
    throw new Error(`缺少 ${keyName}，请先运行：node ${__filename} init`)
  }
  return { apiKey, baseUrl: defaultBaseUrl }
}

const prompt = (label, options = {}) => new Promise((resolve) => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr,
    terminal: true,
  })

  if (options.hidden) {
    rl.stdoutMuted = false
    rl._writeToOutput = (value) => {
      if (!rl.stdoutMuted) process.stderr.write(value)
    }
  }

  rl.question(label, (answer) => {
    rl.close()
    if (options.hidden) process.stderr.write('\n')
    const value = answer.trim()
    resolve(value || options.defaultValue || '')
  })

  if (options.hidden) rl.stdoutMuted = true
})

const runInit = async () => {
  if (!process.stdin.isTTY) throw new Error('init 需要在交互式终端中运行')

  const current = readConfig()
  const filePath = configPath()
  const platformName = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux'

  console.error(`检测到系统：${platformName}`)
  console.error(`配置文件：${filePath}`)
  console.error('只需要提供两个 Key；留空会保留已有值。')

  const openaiApiKey = await prompt(
    current.openai_api_key ? 'gpt-image-2 Key（已存在，回车保留）：' : 'gpt-image-2 Key：',
    { hidden: true, defaultValue: current.openai_api_key || '' },
  )
  const geminiApiKey = await prompt(
    current.gemini_api_key ? 'Gemini 图片 Key（已存在，回车保留）：' : 'Gemini 图片 Key：',
    { hidden: true, defaultValue: current.gemini_api_key || '' },
  )

  if (!openaiApiKey && !geminiApiKey) throw new Error('至少需要提供一个图片生成 Key')

  const nextConfig = {
    ...current,
    openai_api_key: openaiApiKey,
    gemini_api_key: geminiApiKey,
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(nextConfig, null, 2)}\n`, { mode: 0o600 })
  try {
    fs.chmodSync(filePath, 0o600)
  } catch {
    // Windows 等平台可能不支持 POSIX 权限，忽略即可。
  }

  console.error('配置已保存。')
  console.log(filePath)
}

const request = async (url, options, timeoutMs = requestHeaderTimeoutMs) => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    if (!response.ok) throw new Error(await readError(response))
    return response
  } finally {
    clearTimeout(timeout)
  }
}

const readError = async (response) => {
  const text = await response.text().catch(() => '')
  if (!text) return `HTTP ${response.status}`
  try {
    const payload = JSON.parse(text)
    const message = payload.error?.message || payload.error || payload.msg || payload.message
    return message ? `HTTP ${response.status}: ${message}` : `HTTP ${response.status}: ${text}`
  } catch {
    return `HTTP ${response.status}: ${text}`
  }
}

const generateOpenai = async (args, auth) => {
  if (args.images.length) return editOpenai(args, auth)
  return generateOpenaiFetchStream(args, auth)
}

const openaiGenerationBody = (args, stream) => ({
  model: args.model,
  prompt: args.prompt,
  n: 1,
  size: args.size,
  quality: args.quality,
  response_format: 'b64_json',
  ...(stream ? { stream: true, partial_images: 1 } : {}),
})

const generateOpenaiFetchStream = async (args, auth) => {
  console.error(`提交 OpenAI Images 流式文生图：${args.model}`)
  const response = await request(`${auth.baseUrl}/v1/images/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(openaiGenerationBody(args, true)),
  })

  return readOpenaiStream(response)
}

const editOpenai = async (args, auth) => {
  console.error(`提交 OpenAI Images 图生图：${args.images.length} 张参考图`)
  const form = new FormData()
  form.append('model', args.model)
  form.append('prompt', args.prompt)
  form.append('n', '1')
  form.append('size', args.size)
  form.append('quality', args.quality)
  form.append('response_format', 'b64_json')

  const files = await Promise.all(args.images.map((item) => imageToBlob(item)))
  files.forEach((item, index) => {
    form.append(files.length === 1 ? 'image' : `image[${index}]`, item.blob, item.name)
  })

  const response = await request(`${auth.baseUrl}/v1/images/edits`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.apiKey}` },
    body: form,
  })
  const payload = await response.json()
  return normalizeImageItems(payload.data)
}

const generateGemini = async (args, auth) => {
  console.error(`提交 Gemini 图片流式生成：${args.model}`)
  const response = await request(`${auth.baseUrl}/v1beta/models/${encodeURIComponent(args.model)}:streamGenerateContent?alt=sse`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: args.prompt }] }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: {
          aspectRatio: args.size,
          imageSize: args.resolution,
        },
      },
    }),
  })
  return readGeminiStream(response)
}

const readOpenaiStream = async (response) => {
  const completed = []
  let partialCount = 0

  await readSse(response, (event, data) => {
    const result = readOpenaiPayload(event, data)
    if (result.completed?.length) completed.push(...result.completed)
    if (result.partial) {
      partialCount += 1
      console.error(`收到 OpenAI Images 预览图 #${partialCount}，继续等待最终完成事件...`)
    }
  })

  if (!completed.length) {
    throw new Error('OpenAI Images 流式任务未完成：未收到 image_generation.completed')
  }
  return normalizeImageItems(completed)
}

const readOpenaiPayload = (event, data) => {
  const payload = JSON.parse(data)
  if (payload.error) throw new Error(typeof payload.error === 'string' ? payload.error : payload.error.message)
  const responseError = payload.response?.error?.message
  if (responseError) throw new Error(responseError)
  if (Array.isArray(payload.data)) return { completed: payload.data.filter(Boolean) }
  if (event === 'image_generation.partial_image' || event === 'image_edit.partial_image') return { partial: payload }
  if (payload.type === 'image_generation.partial_image' || payload.type === 'image_edit.partial_image') return { partial: payload }
  if (event === 'image_generation.completed' || event === 'image_edit.completed') return { completed: [payload] }
  if (payload.type === 'image_generation.completed' || payload.type === 'image_edit.completed') return { completed: [payload] }
  if (!payload.type && (payload.b64_json || payload.url)) return { completed: [payload] }
  return {}
}

const readGeminiStream = async (response) => {
  const items = []
  await readSse(response, (_event, data) => {
    const payload = JSON.parse(data)
    if (payload.error) throw new Error(payload.error.message || JSON.stringify(payload.error))
    const parts = payload.candidates?.flatMap((candidate) => candidate.content?.parts || []) || []
    parts.forEach((part) => {
      if (part.inlineData?.data) {
        items.push({
          b64_json: part.inlineData.data,
          output_format: part.inlineData.mimeType || 'image/png',
        })
      }
    })
  })
  return normalizeImageItems(items)
}

const readSse = async (response, onEvent, options = {}) => {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const totalTimeoutMs = options.totalTimeoutMs ?? streamTotalTimeoutMs
  const idleTimeoutMs = options.idleTimeoutMs ?? streamIdleTimeoutMs
  const startedAt = Date.now()
  let lastReadAt = startedAt

  try {
    while (true) {
      const { value, done } = await readStreamChunk(reader, startedAt, lastReadAt, totalTimeoutMs, idleTimeoutMs)
      if (done) break
      if (value?.length) lastReadAt = Date.now()
      buffer += decoder.decode(value, { stream: true })
      const chunks = buffer.split(/\r?\n\r?\n/)
      buffer = chunks.pop() || ''
      chunks.forEach((chunk) => parseSseChunk(chunk, onEvent))
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  } finally {
    reader.releaseLock()
  }
  if (buffer.trim()) parseSseChunk(buffer, onEvent)
}

const readStreamChunk = async (reader, startedAt, lastReadAt, totalTimeoutMs, idleTimeoutMs) => {
  const now = Date.now()
  const totalRemaining = totalTimeoutMs > 0 ? totalTimeoutMs - (now - startedAt) : Number.POSITIVE_INFINITY
  const idleRemaining = idleTimeoutMs > 0 ? idleTimeoutMs - (now - lastReadAt) : Number.POSITIVE_INFINITY
  if (totalRemaining <= 0) throw new Error(`流式响应超过 ${Math.round(totalTimeoutMs / 1000)} 秒仍未完成`)
  if (idleRemaining <= 0) throw new Error(`流式响应超过 ${Math.round(idleTimeoutMs / 1000)} 秒没有新数据`)

  const timeoutMs = Math.min(totalRemaining, idleRemaining)
  if (!Number.isFinite(timeoutMs)) return reader.read()
  const reason = idleRemaining <= totalRemaining
    ? `流式响应超过 ${Math.round(idleTimeoutMs / 1000)} 秒没有新数据`
    : `流式响应超过 ${Math.round(totalTimeoutMs / 1000)} 秒仍未完成`

  let timeout
  try {
    return await Promise.race([
      reader.read(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error(reason)), timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

const parseSseChunk = (chunk, onEvent) => {
  let event = ''
  const dataLines = []
  chunk.split(/\r?\n/).forEach((line) => {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
  })
  if (!dataLines.length) return
  const data = dataLines.join('\n')
  if (data === '[DONE]') return
  onEvent(event, data)
}

const normalizeImageItems = (items) => {
  const normalized = (items || []).map((item) => ({
    b64: item.b64_json,
    url: item.url,
    mime: mimeFromFormat(item.output_format),
  })).filter((item) => item.b64 || item.url)
  if (!normalized.length) throw new Error('接口没有返回图片数据')
  return normalized
}

const mimeFromFormat = (format) => {
  if (!format) return 'image/png'
  if (format.startsWith('image/')) return format
  if (format === 'jpg' || format === 'jpeg') return 'image/jpeg'
  if (format === 'webp') return 'image/webp'
  return 'image/png'
}

const imageToBlob = async (source) => {
  if (/^https?:\/\//i.test(source)) {
    const response = await request(source, { method: 'GET' })
    const blob = await response.blob()
    return { blob, name: path.basename(new URL(source).pathname) || 'reference.png' }
  }
  if (/^data:image\//i.test(source)) {
    const [header, data] = source.split(',', 2)
    const mime = header.match(/^data:([^;]+)/)?.[1] || 'image/png'
    return { blob: new Blob([Buffer.from(data, 'base64')], { type: mime }), name: `reference.${mime.split('/')[1] || 'png'}` }
  }
  const buffer = fs.readFileSync(source)
  return { blob: new Blob([buffer], { type: mimeFromExt(source) }), name: path.basename(source) }
}

const mimeFromExt = (filePath) => {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  return 'image/png'
}

const saveImages = async (items, outputDir) => {
  fs.mkdirSync(outputDir, { recursive: true })
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const files = []
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    const ext = item.mime.includes('jpeg') ? 'jpg' : item.mime.split('/')[1] || 'png'
    const filePath = path.join(outputDir, `${timestamp}-${index + 1}.${ext}`)
    const buffer = item.b64 ? Buffer.from(stripDataPrefix(item.b64), 'base64') : Buffer.from(await (await request(item.url, { method: 'GET' })).arrayBuffer())
    fs.writeFileSync(filePath, buffer)
    files.push(path.resolve(filePath))
  }
  return files
}

const stripDataPrefix = (value) => value.replace(/^data:image\/[^;]+;base64,/, '')

const main = async () => {
  if (process.argv[2] === 'init') {
    await runInit()
    return
  }

  const args = parseArgs(process.argv.slice(2))
  const auth = getAuth(args)
  const items = args.model === 'gpt-image-2' ? await generateOpenai(args, auth) : await generateGemini(args, auth)
  const files = await saveImages(items, args.outputDir)
  files.forEach((file) => console.log(file))
}

main().catch((error) => {
  usage()
  console.error(`\n错误：${error.message}`)
  process.exit(1)
})
