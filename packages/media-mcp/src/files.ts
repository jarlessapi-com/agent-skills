import { randomUUID } from 'node:crypto'
import { openAsBlob, createWriteStream } from 'node:fs'
import { lstat, mkdir, realpath, stat, unlink, link, rename } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

const mimeTypes: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
}

export class PublicError extends Error {}

function absolute(value: string, base = process.cwd()) {
  if (/^~[\\/]/.test(value)) value = path.join(homedir(), value.slice(2))
  if (
    /^[a-z]+:\/\//i.test(value) ||
    /^[/\\]{2}/.test(value) ||
    (process.platform === 'win32' && value.replace(/^[A-Za-z]:/, '').includes(':'))
  ) {
    throw new PublicError('Use a local file path.')
  }
  return path.resolve(base, value)
}

function check(file: string, roots: string[]) {
  if (
    roots.some((root) => {
      const relative = path.relative(root, file)
      return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)
    })
  )
    return
  throw new PublicError('Path outside permitted directories.')
}

async function limits(value?: string) {
  if (!value) return []
  const roots = value.split(path.delimiter).filter(Boolean)
  if (!roots.length) throw new PublicError('Invalid local directory settings.')
  return Promise.all(roots.map((dir) => realpath(absolute(dir))))
}

export async function inputFiles(roots: string[] | undefined, files: [string, string][]) {
  if (!files.length) return []
  const fixed = await limits(process.env.JARLESS_ALLOWED_ROOTS)
  const allowed = roots?.length
    ? await Promise.all(roots.map((dir) => realpath(absolute(dir))))
    : fixed.length
      ? fixed
      : [await realpath(process.cwd())]
  return Promise.all(
    files.map(async ([role, name]) => {
      const file = await realpath(absolute(name, allowed[0]))
      check(file, allowed)
      if (fixed.length) check(file, fixed)
      const mime = mimeTypes[path.extname(file).toLowerCase()]
      const info = await stat(file)
      if (
        !mime ||
        !info.isFile() ||
        !info.size ||
        info.size > 512 * 1024 ** 2 ||
        (role !== 'reference' && !mime.startsWith('image/'))
      ) {
        throw new PublicError('Expected a supported local media file up to 512 MiB.')
      }
      return {
        role: role === 'reference' ? 'reference_' + mime.split('/')[0] : role,
        mime,
        blob: await openAsBlob(file, { type: mime }),
        name: path.basename(file),
      }
    }),
  )
}

async function canonical(directory: string) {
  // Check each existing ancestor before creating any missing directories.
  let parent = directory
  const missing: string[] = []
  while (true) {
    try {
      await lstat(parent)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path.dirname(parent))
        throw error
      missing.unshift(path.basename(parent))
      parent = path.dirname(parent)
    }
  }
  return path.join(await realpath(parent), ...missing)
}

export type Output = { output_dir?: string; output_path?: string; overwrite?: boolean }

export async function outputFile(kind: string, options: Output, format = 'png') {
  const fixed = await limits(process.env.JARLESS_OUTPUT_DIR || process.env.JARLESS_ALLOWED_ROOTS)
  const root = options.output_dir ? absolute(options.output_dir) : fixed[0] || process.cwd()
  const name =
    options.output_path || 'jarless-' + randomUUID() + '.' + (kind === 'video' ? 'mp4' : kind === 'audio' ? 'mp3' : format)
  const file = absolute(name, root)
  const ext = path.extname(file).toLowerCase()
  if (kind === 'audio') {
    if (!['.mp3', '.wav', '.m4a', '.mp4'].includes(ext))
      throw new PublicError('Use .mp3, .wav, .m4a or .mp4 for audio tasks.')
  } else if (kind === 'video' ? ext !== '.mp4' : !['.jpeg', '.jpg', '.png', '.webp'].includes(ext)) {
    throw new PublicError('Use .mp4 for videos or .png, .jpg, .jpeg, .webp for images.')
  }
  if (options.output_dir || (!fixed.length && !path.isAbsolute(name) && !/^~[\\/]/.test(name)))
    check(file, [root])
  const dir = await canonical(path.dirname(file))
  if (fixed.length) check(dir, fixed)
  if (options.output_dir || (!path.isAbsolute(name) && !/^~[\\/]/.test(name))) {
    check(dir, [await canonical(root)])
  }
  await mkdir(dir, { recursive: true })
  const destination = path.join(dir, path.basename(file))
  const existing = await lstat(destination).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (existing && (!options.overwrite || !existing.isFile())) {
    throw new PublicError('Output already exists. Choose another file or explicitly allow replacement.')
  }
  return destination
}

export async function save(file: string, source: AsyncIterable<Uint8Array>, overwrite?: boolean) {
  const temp = path.join(path.dirname(file), '.' + randomUUID() + '.part')
  let bytes = 0
  try {
    async function* limited() {
      for await (const chunk of source) {
        bytes += chunk.length
        if (bytes > 1024 ** 3) throw new PublicError('Result exceeds 1 GiB.')
        yield chunk
      }
      if (!bytes) throw new PublicError('Empty result.')
    }
    await pipeline(limited(), createWriteStream(temp, { flags: 'wx', mode: 0o600 }))
    if (overwrite) await rename(temp, file)
    else await link(temp, file)
    return { output_path: file, bytes }
  } finally {
    await unlink(temp).catch(() => {})
  }
}
