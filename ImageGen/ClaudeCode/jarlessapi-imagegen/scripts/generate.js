#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const readline = require('node:readline')

const supportedModels = new Set([
  'gpt-image-2',
  'gpt-image-2.5-flare',
  'gpt-image-2.5-sunburst',
  'gemini-2.5-flash-image',
  'gemini-3.0-pro-image',
  'gemini-3.1-flash-image',
  'grok-imagine-image-2.0',
  'grok-imagine-image',
  'grok-imagine-image-quality',
])
const defaultBaseUrl = 'https://jarlessapi.com'
const maxGptImages = 16
const maxGrokImages = 3
const requestTimeoutMs = 300_000
const imageTaskTimeoutMs = 900_000
const pollIntervalMs = 2_500

const usage = () => {
  console.error([
    'Usage:',
    '  node scripts/generate.js init',
    '  node scripts/generate.js --prompt "..." [--model gpt-image-2] [--image path-or-url]',
    '',
    'Config:',
    '  ~/.jarlessapi/config.json with openai_api_key / gemini_api_key / grok_api_key',
    '  or JARLESSAPI_OPENAI_API_KEY / JARLESSAPI_GEMINI_API_KEY / JARLESSAPI_GROK_API_KEY',
  ].join('\n'))
}

const configPath = () => path.join(os.homedir(), '.jarlessapi', 'config.json')

const isGeminiModel = (model) => model.startsWith('gemini-')
const isGrokModel = (model) => model.startsWith('grok-')

const parseArgs = (argv) => {
  const args = {
    model: 'gpt-image-2',
    size: undefined,
    quality: undefined,
    resolution: '2K',
    aspectRatio: undefined,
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
    else if (key === '--aspect-ratio') args.aspectRatio = value
    else if (key === '--output-dir') args.outputDir = value
    else throw new Error(`未知参数：${key}`)
    index += 1
  }

  if (!args.prompt) throw new Error('缺少 --prompt')
  if (!supportedModels.has(args.model)) throw new Error(`不支持的模型：${args.model}`)
  const maxImages = isGrokModel(args.model) ? maxGrokImages : maxGptImages
  if (args.images.length > maxImages) throw new Error(`参考图最多 ${maxImages} 张`)
  if (!args.size) {
    if (isGeminiModel(args.model)) args.size = 'auto'
    else if (isGrokModel(args.model)) args.size = '1K'
    else args.size = '1024x1024'
  }
  if (args.quality === undefined) {
    if (args.model === 'grok-imagine-image-2.0') args.quality = 'medium'
    else if (!isGrokModel(args.model) && !isGeminiModel(args.model)) args.quality = 'high'
  }
  return args
}

const readConfig = () => {
  const filePath = configPath()
  if (!fs.existsSync(filePath)) return {}
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

const getAuth = (args) => {
  const config = readConfig()
  const fallback = process.env.JARLESSAPI_API_KEY || config.api_key
  let apiKey
  let keyName
  if (isGeminiModel(args.model)) {
    apiKey = process.env.JARLESSAPI_GEMINI_API_KEY || config.gemini_api_key || fallback
    keyName = 'gemini_api_key 或 JARLESSAPI_GEMINI_API_KEY'
  } else if (isGrokModel(args.model)) {
    apiKey = process.env.JARLESSAPI_GROK_API_KEY || config.grok_api_key || fallback
    keyName = 'grok_api_key 或 JARLESSAPI_GROK_API_KEY'
  } else {
    apiKey = process.env.JARLESSAPI_OPENAI_API_KEY || config.openai_api_key || fallback
    keyName = 'openai_api_key 或 JARLESSAPI_OPENAI_API_KEY'
  }
  if (!apiKey) throw new Error(`缺少 ${keyName}，请先运行：node ${__filename} init`)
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
  console.error('按需提供 gpt-image-2 / Gemini / Grok 媒体 Key；留空会保留已有值。')

  const openaiApiKey = await prompt(
    current.openai_api_key ? 'gpt-image-2 Key（已存在，回车保留）：' : 'gpt-image-2 Key：',
    { hidden: true, defaultValue: current.openai_api_key || '' },
  )
  const geminiApiKey = await prompt(
    current.gemini_api_key ? 'Gemini 图片 Key（已存在，回车保留）：' : 'Gemini 图片 Key：',
    { hidden: true, defaultValue: current.gemini_api_key || '' },
  )
  const grokApiKey = await prompt(
    current.grok_api_key ? 'Grok 媒体 Key（已存在，回车保留）：' : 'Grok 媒体 Key：',
    { hidden: true, defaultValue: current.grok_api_key || '' },
  )

  if (!openaiApiKey && !geminiApiKey && !grokApiKey) throw new Error('至少需要提供一个图片生成 Key')

  const nextConfig = {
    ...current,
    openai_api_key: openaiApiKey,
    gemini_api_key: geminiApiKey,
    grok_api_key: grokApiKey,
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

const request = async (url, options, timeoutMs = requestTimeoutMs) => {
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
  const task = args.images.length ? await createOpenaiEditTask(args, auth) : await createOpenaiGenerationTask(args, auth)
  return pollImageTask(auth, 'openai-images', task)
}

const generateGrok = async (args, auth) => {
  const task = args.images.length ? await createGrokEditTask(args, auth) : await createGrokGenerationTask(args, auth)
  return pollImageTask(auth, 'openai-images', task)
}

const grokImageBody = (args) => {
  const body = {
    model: args.model,
    prompt: args.prompt,
    response_format: 'url',
    stream: false,
    sub2api_async: true,
  }
  if (args.size && args.size !== 'auto') body.resolution = String(args.size).toLowerCase()
  if (args.aspectRatio && args.aspectRatio !== 'auto') body.aspect_ratio = args.aspectRatio
  if (args.quality) body.quality = args.quality
  return body
}

const createGrokGenerationTask = async (args, auth) => {
  console.error(`提交 Grok Images 异步文生图任务：${args.model}`)
  const response = await request(`${auth.baseUrl}/v1/images/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(grokImageBody(args)),
  })
  return ensureImageTask(await response.json())
}

const createGrokEditTask = async (args, auth) => {
  console.error(`提交 Grok Images 异步图生图任务：${args.images.length} 张参考图`)
  const form = new FormData()
  const body = grokImageBody(args)
  Object.entries(body).forEach(([key, value]) => form.append(key, String(value)))
  const files = await Promise.all(args.images.map((item) => imageToBlob(item)))
  files.forEach((item, index) => {
    form.append(files.length === 1 ? 'image' : `image[${index}]`, item.blob, item.name)
  })
  const response = await request(`${auth.baseUrl}/v1/images/edits`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.apiKey}` },
    body: form,
  })
  return ensureImageTask(await response.json())
}

const createOpenaiGenerationTask = async (args, auth) => {
  console.error(`提交 OpenAI Images 异步文生图任务：${args.model}`)
  const response = await request(`${auth.baseUrl}/v1/images/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: args.model,
      prompt: args.prompt,
      n: 1,
      size: args.size,
      quality: args.quality,
      response_format: 'url',
      stream: false,
      sub2api_async: true,
    }),
  })
  return ensureImageTask(await response.json())
}

const createOpenaiEditTask = async (args, auth) => {
  console.error(`提交 OpenAI Images 异步图生图任务：${args.images.length} 张参考图`)
  const form = new FormData()
  form.append('model', args.model)
  form.append('prompt', args.prompt)
  form.append('n', '1')
  form.append('size', args.size)
  form.append('quality', args.quality)
  form.append('response_format', 'url')
  form.append('stream', 'false')
  form.append('sub2api_async', 'true')

  const files = await Promise.all(args.images.map((item) => imageToBlob(item)))
  files.forEach((item, index) => {
    form.append(files.length === 1 ? 'image' : `image[${index}]`, item.blob, item.name)
  })

  const response = await request(`${auth.baseUrl}/v1/images/edits`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.apiKey}` },
    body: form,
  })
  return ensureImageTask(await response.json())
}

const generateGemini = async (args, auth) => {
  console.error(`提交 Gemini v1beta 异步图片任务：${args.model}`)
  const response = await request(`${auth.baseUrl}/v1beta/models/${encodeURIComponent(args.model)}:generateContent?sub2api_async=true`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: await buildGeminiParts(args),
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: {
          aspectRatio: args.size,
          imageSize: args.resolution,
        },
      },
      sub2api_async: true,
    }),
  })
  return pollImageTask(auth, 'gemini-v1beta', ensureImageTask(await response.json()))
}

const buildGeminiParts = async (args) => {
  const imageParts = await Promise.all(args.images.map(async (source) => {
    const item = await imageToBlob(source)
    return {
      inlineData: {
        mimeType: item.blob.type || 'image/png',
        data: await blobToBase64(item.blob),
      },
    }
  }))
  return [{ text: args.prompt }, ...imageParts]
}

const ensureImageTask = (payload) => {
  if (payload?.object === 'image.task' || (payload?.id && payload?.status)) return payload
  throw new Error('接口未返回异步图片任务')
}

const pollImageTask = async (auth, protocol, task) => {
  const startedAt = Date.now()
  let current = task
  let lastLogKey = ''

  while (Date.now() - startedAt < imageTaskTimeoutMs) {
    const logKey = `${current.status}:${current.progress ?? ''}`
    if (logKey !== lastLogKey) {
      const progress = current.progress === undefined ? '' : ` ${current.progress}%`
      console.error(`图片任务 ${current.id}：${current.status}${progress}`)
      lastLogKey = logKey
    }

    if (current.status === 'succeeded') return normalizeImageItems(current.data)
    if (current.status === 'failed' || current.status === 'canceled') {
      throw new Error(current.error?.message || `图片任务${current.status === 'failed' ? '失败' : '已取消'}`)
    }

    await wait(pollIntervalMs)
    current = await getImageTask(auth, protocol, current.id)
  }

  throw new Error(`图片任务轮询超过 ${Math.round(imageTaskTimeoutMs / 1000)} 秒仍未完成`)
}

const getImageTask = async (auth, protocol, taskId) => {
  const response = await request(`${auth.baseUrl}${taskEndpoint(protocol, taskId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${auth.apiKey}` },
  })
  return ensureImageTask(await response.json())
}

const taskEndpoint = (protocol, taskId) => {
  const encodedTaskId = encodeURIComponent(taskId)
  return protocol === 'gemini-v1beta' ? `/v1beta/images/tasks/${encodedTaskId}` : `/v1/images/tasks/${encodedTaskId}`
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const normalizeImageItems = (items) => {
  const normalized = (items || []).map((item) => ({
    b64: item.b64_json,
    url: item.url,
    mime: mimeFromFormat(item.output_format),
  })).filter((item) => item.b64 || item.url)
  if (!normalized.length) throw new Error('图片任务成功但未返回图片数据')
  return normalized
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

const saveImages = async (items, outputDir, auth) => {
  fs.mkdirSync(outputDir, { recursive: true })
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const files = []
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    const image = await imageBuffer(item, auth)
    const ext = extFromMime(image.mime)
    const filePath = path.join(outputDir, `${timestamp}-${index + 1}.${ext}`)
    fs.writeFileSync(filePath, image.buffer)
    files.push(path.resolve(filePath))
  }
  return files
}

const imageBuffer = async (item, auth) => {
  if (item.b64) {
    return {
      buffer: Buffer.from(stripDataPrefix(item.b64), 'base64'),
      mime: item.mime || 'image/png',
    }
  }

  const url = absoluteUrl(item.url, auth.baseUrl)
  const headers = sameOrigin(url, auth.baseUrl) ? { Authorization: `Bearer ${auth.apiKey}` } : {}
  const response = await request(url, { method: 'GET', headers })
  const contentType = response.headers.get('content-type') || ''
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    mime: contentType.startsWith('image/') ? contentType.split(';')[0] : item.mime || 'image/png',
  }
}

const absoluteUrl = (value, baseUrl) => new URL(value, baseUrl).toString()

const sameOrigin = (url, baseUrl) => {
  try {
    return new URL(url).origin === new URL(baseUrl).origin
  } catch {
    return false
  }
}

const blobToBase64 = async (blob) => Buffer.from(await blob.arrayBuffer()).toString('base64')

const stripDataPrefix = (value) => value.replace(/^data:image\/[^;]+;base64,/, '')

const mimeFromFormat = (format) => {
  if (!format) return 'image/png'
  if (format.startsWith('image/')) return format
  if (format === 'jpg' || format === 'jpeg') return 'image/jpeg'
  if (format === 'webp') return 'image/webp'
  return 'image/png'
}

const mimeFromExt = (filePath) => {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  return 'image/png'
}

const extFromMime = (mime) => {
  if (mime.includes('jpeg')) return 'jpg'
  if (mime.includes('webp')) return 'webp'
  return 'png'
}

const main = async () => {
  if (process.argv[2] === 'init') {
    await runInit()
    return
  }

  const args = parseArgs(process.argv.slice(2))
  const auth = getAuth(args)
  const items = isGeminiModel(args.model)
    ? await generateGemini(args, auth)
    : isGrokModel(args.model)
      ? await generateGrok(args, auth)
      : await generateOpenai(args, auth)
  const files = await saveImages(items, args.outputDir, auth)
  files.forEach((file) => console.log(file))
}

main().catch((error) => {
  usage()
  console.error(`\n错误：${error.message}`)
  process.exit(1)
})
