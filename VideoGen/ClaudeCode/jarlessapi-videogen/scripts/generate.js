#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const readline = require('node:readline')

const defaultBaseUrl = 'https://jarlessapi.com'
const requestTimeoutMs = 300_000
const videoTaskTimeoutMs = 1_800_000
const pollIntervalMs = 10_000
const downloadTimeoutMs = 300_000
const maxReferenceMaterials = 12
const maxReferenceImages = 9
const maxReferenceVideos = 3
const maxReferenceAudios = 3

const seedanceModels = {
  'doubao-seedance-2-0-260128': {
    provider: 'seedance',
    resolutions: ['480p', '720p', '1080p', '4k'],
    ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    actions: ['text_to_video', 'image_to_video', 'first_last_frame_to_video', 'reference_to_video'],
    minDuration: 4,
    maxDuration: 15,
    defaultDuration: 5,
    defaultResolution: '720p',
    defaultRatio: '16:9',
  },
  'doubao-seedance-2-0-fast-260128': {
    provider: 'seedance',
    resolutions: ['480p', '720p'],
    ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    actions: ['text_to_video', 'image_to_video', 'first_last_frame_to_video', 'reference_to_video'],
    minDuration: 4,
    maxDuration: 15,
    defaultDuration: 5,
    defaultResolution: '720p',
    defaultRatio: '16:9',
  },
  'doubao-seedance-2-0-mini-260615': {
    provider: 'seedance',
    resolutions: ['480p', '720p'],
    ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    actions: ['text_to_video', 'image_to_video', 'first_last_frame_to_video', 'reference_to_video'],
    minDuration: 4,
    maxDuration: 15,
    defaultDuration: 5,
    defaultResolution: '720p',
    defaultRatio: '16:9',
  },
}

const grokModels = {
  'grok-imagine-video': {
    provider: 'grok',
    resolutions: ['480p', '720p'],
    ratios: ['16:9'],
    actions: ['text_to_video'],
    minDuration: 1,
    maxDuration: 15,
    defaultDuration: 8,
    defaultResolution: '720p',
    defaultRatio: '16:9',
  },
  'grok-imagine-video-1.5': {
    provider: 'grok',
    resolutions: ['480p', '720p', '1080p'],
    ratios: ['16:9'],
    actions: ['text_to_video', 'image_to_video'],
    minDuration: 1,
    maxDuration: 15,
    defaultDuration: 8,
    defaultResolution: '720p',
    defaultRatio: '16:9',
  },
}

const supportedModels = { ...seedanceModels, ...grokModels }

const usage = () => {
  console.error([
    'Usage:',
    '  node scripts/generate.js init',
    '  node scripts/generate.js --prompt "..." [--model doubao-seedance-2-0-fast-260128]',
    '',
    'Config:',
    '  ~/.jarlessapi/config.json with video_api_key / grok_api_key',
    '  or JARLESSAPI_VIDEO_API_KEY / JARLESSAPI_GROK_API_KEY',
  ].join('\n'))
}

const configPath = () => path.join(os.homedir(), '.jarlessapi', 'config.json')

const isGrokModel = (model) => Boolean(grokModels[model])

const parseArgs = (argv) => {
  const args = {
    model: 'doubao-seedance-2-0-fast-260128',
    resolution: undefined,
    ratio: undefined,
    duration: undefined,
    action: undefined,
    firstFrame: undefined,
    lastFrame: undefined,
    referenceImages: [],
    referenceVideo: undefined,
    referenceAudio: undefined,
    outputDir: 'generated-videos',
  }

  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index]
    const value = argv[index + 1]
    if (!key.startsWith('--')) throw new Error(`未知参数：${key}`)
    if (key === '--reference-image') {
      if (!value) throw new Error('--reference-image 需要值')
      args.referenceImages.push(value)
      index += 1
      continue
    }
    if (!value) throw new Error(`${key} 需要值`)
    if (key === '--prompt') args.prompt = value
    else if (key === '--model') args.model = value
    else if (key === '--resolution') args.resolution = value.toLowerCase()
    else if (key === '--ratio' || key === '--aspect-ratio') args.ratio = value
    else if (key === '--duration') args.duration = Number(value)
    else if (key === '--action') args.action = value
    else if (key === '--first-frame' || key === '--image') args.firstFrame = value
    else if (key === '--last-frame') args.lastFrame = value
    else if (key === '--reference-video') args.referenceVideo = value
    else if (key === '--reference-audio') args.referenceAudio = value
    else if (key === '--output-dir') args.outputDir = value
    else throw new Error(`未知参数：${key}`)
    index += 1
  }

  if (!args.prompt) throw new Error('缺少 --prompt')
  const spec = supportedModels[args.model]
  if (!spec) throw new Error(`不支持的模型：${args.model}`)
  if (!args.resolution) args.resolution = spec.defaultResolution
  if (!args.ratio) args.ratio = spec.defaultRatio
  if (args.duration === undefined) args.duration = spec.defaultDuration
  if (!Number.isInteger(args.duration) || args.duration < spec.minDuration || args.duration > spec.maxDuration) {
    throw new Error(`模型 ${args.model} 的时长必须是 ${spec.minDuration}-${spec.maxDuration} 秒内的整数`)
  }
  if (!spec.resolutions.includes(args.resolution)) {
    throw new Error(`模型 ${args.model} 不支持分辨率：${args.resolution}`)
  }
  if (!spec.ratios.includes(args.ratio)) {
    throw new Error(`模型 ${args.model} 不支持比例：${args.ratio}`)
  }

  const materials = collectMaterials(args)
  args.action = args.action || inferAction(materials)
  if (!spec.actions.includes(args.action)) {
    throw new Error(`模型 ${args.model} 不支持动作：${args.action}`)
  }
  validateActionMaterials(args.action, materials)
  args.materials = materials
  return args
}

const collectMaterials = (args) => {
  const materials = []
  if (args.firstFrame) materials.push({ role: 'first_frame', source: args.firstFrame })
  if (args.lastFrame) materials.push({ role: 'last_frame', source: args.lastFrame })
  args.referenceImages.forEach((source) => materials.push({ role: 'reference_image', source }))
  if (args.referenceVideo) materials.push({ role: 'reference_video', source: args.referenceVideo })
  if (args.referenceAudio) materials.push({ role: 'reference_audio', source: args.referenceAudio })
  return materials
}

const inferAction = (materials) => {
  const roles = new Set(materials.map((item) => item.role))
  if (roles.has('last_frame')) return 'first_last_frame_to_video'
  if (roles.has('reference_image') || roles.has('reference_video') || roles.has('reference_audio')) {
    return 'reference_to_video'
  }
  if (roles.has('first_frame')) return 'image_to_video'
  return 'text_to_video'
}

const validateActionMaterials = (action, materials) => {
  const roles = materials.map((item) => item.role)
  if (action === 'text_to_video' && materials.length) {
    throw new Error('文生视频不要传参考素材')
  }
  if (action === 'image_to_video') {
    if (!roles.includes('first_frame') || materials.length !== 1) {
      throw new Error('图生视频只需要一张 --first-frame')
    }
  }
  if (action === 'first_last_frame_to_video') {
    if (materials.length !== 2 || !roles.includes('first_frame') || !roles.includes('last_frame')) {
      throw new Error('首尾帧视频只需要 --first-frame 和 --last-frame')
    }
  }
  if (action === 'reference_to_video') {
    if (!materials.length || roles.some((role) => !role.startsWith('reference_'))) {
      throw new Error('参考生视频只接受 --reference-image、--reference-video 或 --reference-audio')
    }
    const imageCount = roles.filter((role) => role === 'reference_image').length
    const videoCount = roles.filter((role) => role === 'reference_video').length
    const audioCount = roles.filter((role) => role === 'reference_audio').length
    if (materials.length > maxReferenceMaterials) throw new Error(`参考素材最多 ${maxReferenceMaterials} 个`)
    if (imageCount > maxReferenceImages) throw new Error(`参考图片最多 ${maxReferenceImages} 张`)
    if (videoCount > maxReferenceVideos) throw new Error(`参考视频最多 ${maxReferenceVideos} 个`)
    if (audioCount > maxReferenceAudios) throw new Error(`参考音频最多 ${maxReferenceAudios} 个`)
    if (audioCount && imageCount + videoCount === 0) {
      throw new Error('使用参考音频时，至少还要提供一张参考图片或一个参考视频')
    }
  }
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
  if (isGrokModel(args.model)) {
    apiKey = process.env.JARLESSAPI_GROK_API_KEY || config.grok_api_key || fallback
    keyName = 'grok_api_key 或 JARLESSAPI_GROK_API_KEY'
  } else {
    apiKey = process.env.JARLESSAPI_VIDEO_API_KEY
      || config.video_api_key
      || config.seedance_api_key
      || fallback
    keyName = 'video_api_key 或 JARLESSAPI_VIDEO_API_KEY'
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
  console.error('按需提供 Seedance 视频 Key / Grok 媒体 Key；留空会保留已有值。')

  const videoApiKey = await prompt(
    current.video_api_key || current.seedance_api_key
      ? 'Seedance 视频 Key（已存在，回车保留）：'
      : 'Seedance 视频 Key：',
    { hidden: true, defaultValue: current.video_api_key || current.seedance_api_key || '' },
  )
  const grokApiKey = await prompt(
    current.grok_api_key ? 'Grok 媒体 Key（已存在，回车保留）：' : 'Grok 媒体 Key：',
    { hidden: true, defaultValue: current.grok_api_key || '' },
  )

  if (!videoApiKey && !grokApiKey) throw new Error('至少需要提供一个视频生成 Key')

  const nextConfig = {
    ...current,
    video_api_key: videoApiKey,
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

const videoOutput = (args) => ({
  format: 'mp4',
  duration: args.duration,
  aspect_ratio: args.ratio,
  size: args.resolution,
  quantity: 1,
})

const resolveMaterials = async (materials, auth) => {
  const resolved = []
  for (const material of materials) {
    const prepared = await prepareMaterial(material, auth)
    resolved.push(prepared)
  }
  return resolved
}

const prepareMaterial = async (material, auth) => {
  if (/^https:\/\//i.test(material.source)) {
    return {
      role: material.role,
      type: 'url',
      url: material.source,
      mime_type: mimeFromExt(material.source),
    }
  }
  if (/^http:\/\//i.test(material.source)) {
    throw new Error('远程参考素材必须使用 HTTPS URL')
  }
  if (/^data:/i.test(material.source)) {
    throw new Error('视频接口不接受 data: URL，请改用本地文件或 HTTPS 地址')
  }
  const uploaded = await uploadMaterial(material.source, auth)
  return {
    role: material.role,
    type: 'url',
    url: uploaded.url,
    mime_type: uploaded.mime_type || mimeFromExt(material.source),
  }
}

const uploadMaterial = async (filePath, auth) => {
  const buffer = fs.readFileSync(filePath)
  const mimeType = mimeFromExt(filePath)
  const form = new FormData()
  form.append('file', new Blob([buffer], { type: mimeType }), path.basename(filePath))
  console.error(`上传参考素材：${path.basename(filePath)}`)
  const response = await request(`${auth.baseUrl}/v1/uploads`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.apiKey}` },
    body: form,
  })
  const payload = await response.json()
  if (payload.status && payload.status !== 'ready') throw new Error('视频服务未能准备参考素材')
  if (!payload.url) throw new Error('上传接口未返回素材地址')
  return payload
}

const quoteVideo = async (args, auth, materials) => {
  console.error(`报价视频任务：${args.model} ${args.action}`)
  const response = await request(`${auth.baseUrl}/v1/videos/quotes`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      kind: 'video',
      action: args.action,
      model: args.model,
      input_declarations: [
        { role: 'prompt', type: 'text' },
        ...materials.map((item) => ({
          role: item.role,
          type: 'url',
          mime_type: item.mime_type,
        })),
      ],
      output: videoOutput(args),
    }),
  })
  const quote = await response.json()
  if (!quote.quote_token) throw new Error('报价接口未返回 quote_token')
  console.error(`报价 ${quote.amount} ${quote.currency}`)
  return quote.quote_token
}

const createVideoTask = async (args, auth, materials, quoteToken) => {
  console.error(`提交视频任务：${args.model}`)
  const response = await request(`${auth.baseUrl}/v1/videos/tasks`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      kind: 'video',
      action: args.action,
      model: args.model,
      inputs: [
        { role: 'prompt', type: 'text', content: args.prompt },
        ...materials,
      ],
      output: videoOutput(args),
      quote_token: quoteToken,
      callback_mode: 'poll',
    }),
  })
  return ensureVideoTask(await response.json())
}

const ensureVideoTask = (payload) => {
  const taskId = payload?.task_id || payload?.id
  if (taskId && payload?.status) {
    return { ...payload, task_id: taskId }
  }
  throw new Error('接口未返回视频任务')
}

const pollVideoTask = async (auth, task) => {
  const startedAt = Date.now()
  let current = task
  let lastLogKey = ''

  while (Date.now() - startedAt < videoTaskTimeoutMs) {
    const logKey = `${current.status}:${current.progress ?? ''}`
    if (logKey !== lastLogKey) {
      const progress = current.progress === undefined ? '' : ` ${current.progress}%`
      console.error(`视频任务 ${current.task_id}：${current.status}${progress}`)
      lastLogKey = logKey
    }

    if (current.status === 'succeeded') return current
    if (['failed', 'canceled', 'cancelled'].includes(current.status)) {
      throw new Error(current.error?.message || `视频任务${current.status === 'failed' ? '失败' : '已取消'}`)
    }
    if (current.status === 'expired') {
      throw new Error(current.error?.message || '视频任务结果已过期')
    }

    await wait(pollIntervalMs)
    current = await getVideoTask(auth, current.task_id)
  }

  throw new Error(`视频任务轮询超过 ${Math.round(videoTaskTimeoutMs / 1000)} 秒仍未完成`)
}

const getVideoTask = async (auth, taskId) => {
  const response = await request(`${auth.baseUrl}/v1/videos/tasks/${encodeURIComponent(taskId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${auth.apiKey}` },
  })
  return ensureVideoTask(await response.json())
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const saveVideo = async (auth, taskId, outputDir) => {
  fs.mkdirSync(outputDir, { recursive: true })
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const filePath = path.join(outputDir, `${timestamp}.mp4`)
  const response = await request(`${auth.baseUrl}/v1/videos/tasks/${encodeURIComponent(taskId)}/content`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${auth.apiKey}` },
  }, downloadTimeoutMs)
  fs.writeFileSync(filePath, Buffer.from(await response.arrayBuffer()))
  return path.resolve(filePath)
}

const mimeFromExt = (filePath) => {
  const ext = path.extname(new URL(filePath, 'file://dummy').pathname).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.mp4') return 'video/mp4'
  if (ext === '.mov') return 'video/quicktime'
  if (ext === '.webm') return 'video/webm'
  if (ext === '.mp3') return 'audio/mpeg'
  if (ext === '.wav') return 'audio/wav'
  if (ext === '.m4a') return 'audio/mp4'
  return 'application/octet-stream'
}

const main = async () => {
  if (process.argv[2] === 'init') {
    await runInit()
    return
  }

  const args = parseArgs(process.argv.slice(2))
  const auth = getAuth(args)
  const materials = await resolveMaterials(args.materials, auth)
  const quoteToken = await quoteVideo(args, auth, materials)
  const task = await createVideoTask(args, auth, materials, quoteToken)
  const finished = await pollVideoTask(auth, task)
  const file = await saveVideo(auth, finished.task_id, args.outputDir)
  console.log(file)
}

main().catch((error) => {
  usage()
  console.error(`\n错误：${error.message}`)
  process.exit(1)
})
