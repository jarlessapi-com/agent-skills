import { randomUUID } from 'node:crypto'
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
type Kind = 'image' | 'video'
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

const idPattern = /^[A-Za-z0-9_-]{1,160}$/
const scope = (options: Options) => options.billing_scope || 'per-second'
const prefix = (kind: Kind, options: Options) =>
  kind === 'video' ? '/v1/videos/' + scope(options) + '/tasks' : '/v1/images/tasks'

async function request(path: string, signal: AbortSignal, payload?: object, idempotency?: string) {
  const key = process.env.JARLESS_API_KEY?.trim()
  if (!key) throw new PublicError('Configure JARLESS_API_KEY in the MCP client.')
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
    return Readable.from([
      Buffer.from(item.b64_json.replace(/^data:image\/[^;]+;base64,/, ''), 'base64'),
    ])
  }
  const url = new URL(kind === 'video' ? path + '/content' : item?.url || '/', base.origin)
  if (kind === 'image' && !item?.url) throw new PublicError('Image result unavailable.')
  // Credentials are only sent to JarlessAPI. Never follow a redirect with the key.
  let response: Response
  if (url.origin === base.origin) {
    response = await request(url.href, signal)
  } else {
    if (url.protocol !== 'https:') throw new PublicError('Unsafe download URL.')
    response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
    })
  }
  const type = response.headers.get('content-type')?.split(';')[0]
  if (
    !response.ok ||
    !response.body ||
    !(type?.startsWith(kind + '/') || type === 'application/octet-stream')
  ) {
    await response.body?.cancel()
    throw new PublicError('Invalid media response.')
  }
  return Readable.fromWeb(response.body)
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
      const task = (await (await request(path, signal)).json()) as Task
      const result = { ...info, status: task.status, progress: task.progress }
      if (task.status === 'succeeded' && destination) {
        const stream = await download(kind, path, task, signal)
        return { ...result, ...(await save(destination, stream, options.overwrite)) }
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
  const path = kind === 'video' ? prefix(kind, options) : '/v1/images/generations'
  const task = (await (await request(path, signal, body, token)).json()) as Task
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
    const { url } = (await (await request('/v1/uploads', signal, form)).json()) as { url?: string }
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

export async function cancel(id: string, options: Options, signal: AbortSignal) {
  if (!idPattern.test(id)) throw new PublicError('Invalid task ID.')
  const result = await request(prefix('video', options) + '/' + id + '/cancel', signal, {})
  return {
    task_id: id,
    status: result.status === 204 ? 'cancel_requested' : ((await result.json()) as Task).status,
  }
}
