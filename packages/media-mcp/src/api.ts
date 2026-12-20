import { randomUUID } from 'node:crypto'
import pathUtil from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { inputFiles, outputFile, PublicError, save, type Output } from './files.js'

const production = 'https://api.jarlessapi.com'
const base = new URL(process.env.JARLESS_API_BASE || production)
if (
  base.origin !== production &&
  !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
) {
  throw new Error('Expected JarlessAPI or a local development server.')
}

type Task = {
  task_id?: string
  id?: string
  status: string
  progress?: number
  data?: { url?: string; b64_json?: string }[]
}
export type Scope = 'per-call' | 'per-second'
type Kind = 'image' | 'video' | 'audio'
export type Options = Output & { wait?: boolean; billing_scope?: Scope }
export type Video = Options & {
  prompt: string
  model: string
  duration: number
  size: string
  aspect_ratio: string
  image_path?: string
  first_frame_path?: string
  last_frame_path?: string
  reference_paths?: string[]
  allowed_roots?: string[]
  idempotency_key?: string
  generate_audio?: boolean
  watermark?: boolean
}

const apiKeyNames: Record<Kind, string> = {
  image: 'JARLESS_IMAGE_API_KEY',
  video: 'JARLESS_VIDEO_API_KEY',
  audio: 'JARLESS_AUDIO_API_KEY',
}

function apiKey(kind: Kind) {
  const key = process.env[apiKeyNames[kind]]?.trim() || process.env.JARLESS_API_KEY?.trim()
  if (!key) throw new PublicError(`Configure ${apiKeyNames[kind]} or JARLESS_API_KEY in the MCP client.`)
  return key
}

const idPattern = /^[A-Za-z0-9_-]{1,160}$/
const scope = (options: Options) => options.billing_scope || 'per-second'
const prefix = (kind: Kind, options: Options) =>
  kind === 'audio' ? '/v1/audio/generations' : kind === 'video' ? '/v1/videos/' + scope(options) + '/tasks' : '/v1/images/tasks'

async function request(kind: Kind, path: string, signal: AbortSignal, payload?: object, idempotency?: string) {
  const key = apiKey(kind)
  const url = new URL(path, base.origin)
  if (url.origin !== base.origin) throw new PublicError('Invalid API address.')
  const headers = new Headers({ Authorization: 'Bearer ' + key })
  if (idempotency) headers.set('Idempotency-Key', idempotency)
  if (payload && !(payload instanceof FormData)) headers.set('Content-Type', 'application/json')
  const response = await fetch(url, {
    method: payload ? 'POST' : 'GET',
    headers,
    body: payload instanceof FormData ? payload : JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new PublicError(
      'JarlessAPI HTTP ' + response.status + '. Check your API key, access and request parameters.',
    )
  }
  return response
}

async function download(kind: Kind, path: string, task: Task, signal: AbortSignal) {
  const item = task.data?.[0]
  if (kind === 'image' && item?.b64_json) {
    return { extension: '', stream: Readable.from([
      Buffer.from(item.b64_json.replace(/^data:image\/[^;]+;base64,/, ''), 'base64'),
    ]) }
  }
  const url = new URL(kind !== 'image' ? path + '/content' : item?.url || '/', base.origin)
  if (kind === 'image' && !item?.url) throw new PublicError('Image result unavailable.')
  // Credentials are only sent to JarlessAPI. Never follow a redirect with the key.
  let response: Response
  if (url.origin === base.origin) {
    response = await request(kind, url.href, signal)
  } else {
    if (url.protocol !== 'https:') throw new PublicError('Unsafe download URL.')
    response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
    })
  }
  const type = response.headers.get('content-type')?.split(';')[0]
  const audioExtensions: Record<string, string> = {
    'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav',
    'audio/x-wav': '.wav', 'audio/mp4': '.m4a', 'video/mp4': '.mp4',
  }
  const extension = kind === 'audio' && type ? audioExtensions[type] : ''
  if (
    !response.ok ||
    !response.body ||
    (kind === 'audio' ? !extension : !(type?.startsWith(kind + '/') || type === 'application/octet-stream'))
  ) {
    await response.body?.cancel()
    throw new PublicError('Invalid media response.')
  }
  return { extension, stream: Readable.fromWeb(response.body) }
}

export async function status(
  kind: Kind,
  id: string,
  options: Options,
  signal: AbortSignal,
  destination?: string,
) {
  if (!idPattern.test(id)) throw new PublicError('Invalid task ID.')
  const path = prefix(kind, options) + '/' + id
  const deadline = Date.now() + 35000
  const info = { task_id: id, kind, billing_scope: kind === 'video' ? scope(options) : undefined }
  try {
    while (true) {
      const task = (await (await request(kind, path, signal)).json()) as Task
      const result = { ...info, status: task.status, progress: task.progress }
      if ((task.status === 'succeeded' || (kind === 'audio' && task.status === 'completed')) && destination) {
        const { extension, stream } = await download(kind, path, task, signal)
        let file = destination
        if (extension && pathUtil.extname(file).toLowerCase() !== extension) {
          try {
            file = await outputFile(kind, {
              ...options,
              output_path: file.slice(0, -pathUtil.extname(file).length) + extension,
              overwrite: false,
            })
          } catch (error) {
            stream.destroy()
            throw error
          }
        }
        return { ...result, ...(await save(file, stream, file === destination && options.overwrite)) }
      }
      if (
        !['reserved', 'submitted', 'queued', 'running', 'pending', 'processing', 'in_progress'].includes(
          task.status,
        )
      )
        return result
      if (!options.wait || Date.now() >= deadline) {
        return {
          ...result,
          output_path: destination,
          next: 'Call task_status with the same task, scope and output_path. Do not resubmit.',
        }
      }
      await delay(3000, undefined, { signal })
    }
  } catch (error) {
    const message = error instanceof PublicError ? error.message : 'Could not query or save the result.'
    throw new PublicError(message + ' Use task_status for ' + id + ' instead of resubmitting.')
  }
}

async function submit(
  kind: Kind,
  options: Options,
  body: object,
  file: string,
  signal: AbortSignal,
  token?: string,
) {
  const path = kind !== 'image' ? prefix(kind, options) : '/v1/images/generations'
  const task = (await (await request(kind, path, signal, body, token)).json()) as Task
  const id = task.task_id || task.id
  if (!id || !idPattern.test(id))
    throw new PublicError('Missing task ID. Check task history before retrying.')
  if (options.wait === false)
    return {
      task_id: id,
      kind,
      status: task.status,
      billing_scope: options.billing_scope,
      output_path: file,
    }
  return status(kind, id, { ...options, wait: true }, signal, file)
}

export async function audio(
  args: Options & { model: string; prompt: string; reference_paths?: string[]; allowed_roots?: string[]; idempotency_key?: string },
  signal: AbortSignal,
) {
  const paths = args.reference_paths ?? []
  const markers = new Set(args.prompt.match(/@[0-9]+/g))
  if (markers.size !== paths.length || paths.some((_, i) => !markers.has('@' + (i + 1))))
    throw new PublicError('Refer to every supplied file in the prompt by position, using @1, @2, etc.')
  if (args.idempotency_key?.startsWith('gen_') || Buffer.byteLength(args.idempotency_key ?? '') > 64)
    throw new PublicError('Use an audio idempotency key of up to 64 bytes without the gen_ prefix.')
  const files = await inputFiles(args.allowed_roots, paths.map((file) => ['reference', file]))
  const types = files.map((file) => file.mime.split('/')[0])
  if ((types.includes('image') && files.length !== 1) ||
      types.filter((t) => t === 'video').length > 1 || types.filter((t) => t === 'audio').length > 6)
    throw new PublicError('Use one image alone, or up to one video and six audio files.')
  const file = await outputFile('audio', args)
  const references = []
  for (const [i, source] of files.entries()) {
    const form = new FormData()
    form.set('file', source.blob, source.name)
    const { url } = (await (await request('audio', '/v1/uploads', signal, form)).json()) as { url?: string }
    if (typeof url !== 'string' || !url) throw new PublicError('Missing upload URL.')
    references.push({ type: types[i], role: 'reference', url: new URL(url, base.origin).href })
  }
  return submit('audio', args, {
    model: args.model, prompt: args.prompt, references, out_task_id: args.idempotency_key || randomUUID(),
  }, file, signal)
}

export async function video(args: Video, signal: AbortSignal) {
  const { image_path, first_frame_path, last_frame_path, reference_paths = [] } = args
  if (
    Number(!!image_path) +
      Number(!!(first_frame_path || last_frame_path)) +
      Number(!!reference_paths.length) >
      1 ||
    !!last_frame_path !== !!first_frame_path
  ) {
    throw new PublicError('Choose one input mode: image_path, a pair of frames, or reference_paths.')
  }
  const files: [string, string][] = []
  if (image_path) files.push(['image', image_path])
  if (first_frame_path && last_frame_path)
    files.push(['first_frame', first_frame_path], ['last_frame', last_frame_path])
  for (const name of reference_paths) files.push(['reference', name])
  const sources = await inputFiles(args.allowed_roots, files)
  const output = await outputFile('video', args)
  const inputs: object[] = [{ role: 'prompt', type: 'text', content: args.prompt }]
  for (const source of sources) {
    const form = new FormData()
    form.set('file', source.blob, source.name)
    const { url } = (await (await request('video', '/v1/uploads', signal, form)).json()) as { url?: string }
    if (typeof url !== 'string' || !url) throw new PublicError('Missing upload URL.')
    inputs.push({
      role: source.role,
      type: 'url',
      url: new URL(url, base.origin).href,
      mime_type: source.mime,
    })
  }
  return submit(
    'video',
    args,
    {
      model: args.model,
      inputs,
      action: image_path
        ? 'image_to_video'
        : first_frame_path
          ? 'first_last_frame_to_video'
          : reference_paths.length
            ? 'reference_to_video'
            : 'text_to_video',
      output: { duration: args.duration, aspect_ratio: args.aspect_ratio, size: args.size },
      params: { generate_audio: args.generate_audio, watermark: args.watermark },
    },
    output,
    signal,
    args.idempotency_key || randomUUID(),
  )
}

export async function image(
  args: Options & {
    model: string
    prompt: string
    output_format?: string
    size?: string
    background?: string
    quality?: string
  },
  signal: AbortSignal,
) {
  const file = await outputFile('image', args, args.output_format)
  const { model, prompt, size, quality, background, output_format } = args
  return submit(
    'image',
    args,
    {
      model,
      prompt,
      size,
      quality,
      background,
      output_format,
      n: 1,
      sub2api_async: true,
      response_format: 'url',
    },
    file,
    signal,
  )
}
