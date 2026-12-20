import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

test('stdio local media workflow', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'jarless media-'))
  const input = join(dir, '素材')
  const output = join(dir, 'out')
  await mkdir(input)
  await mkdir(output)
  await writeFile(join(input, 'pic.png'), 'image fixture')
  await writeFile(join(dir, 'private.png'), 'private')
  t.after(() => rm(dir, { recursive: true, force: true }))
  const calls = []
  const api = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks).toString()
    calls.push({
      url: req.url,
      auth: req.headers.authorization,
      body,
      token: req.headers['idempotency-key'],
    })
    const json = (data) => res.end(JSON.stringify(data))
    switch (req.url) {
      case '/v1/uploads':
        return json({ url: '/v1/uploads/test/content?signature=fake' })
      case '/v1/videos/per-second/tasks':
        return json({ task_id: 'gen_123', status: 'queued' })
      case '/v1/videos/per-second/tasks/gen_123':
        return json({ status: 'succeeded' })
      case '/v1/videos/per-second/tasks/gen_123/content':
        res.setHeader('Content-Type', 'video/mp4')
        return res.end('video fixture')
      case '/v1/audio/generations':
        return json({ id: 'gen_audio', status: 'queued' })
      case '/v1/audio/generations/gen_audio':
        return json({ status: 'completed' })
      case '/v1/audio/generations/gen_audio/content':
        res.setHeader('Content-Type', 'audio/wav')
        return res.end('audio fixture')
      case '/v1/images/generations':
        return json({ id: 'img_123', status: 'queued' })
      case '/v1/images/tasks/img_123':
        return json({
          status: 'succeeded',
          data: [{ b64_json: Buffer.from('drawing').toString('base64') }],
        })
      default:
        res.statusCode = 403
        return res.end('private upstream error')
    }
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  t.after(() => api.close())
  const client = new Client({ name: 'fixture', version: '1' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../dist/index.js', import.meta.url))],
    env: {
      JARLESS_API_KEY: 'fixture-key',
      JARLESS_IMAGE_API_KEY: 'image-key',
      JARLESS_VIDEO_API_KEY: 'video-key',
      JARLESS_AUDIO_API_KEY: 'audio-key',
      JARLESS_API_BASE: 'http://127.0.0.1:' + api.address().port,
      JARLESS_ALLOWED_ROOTS: input,
      JARLESS_OUTPUT_DIR: output,
    },
  })
  await client.connect(transport)
  t.after(() => client.close())
  const call = (name, args) => client.callTool({ name, arguments: args })
  const tools = (await client.listTools()).tools
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'generate_audio',
    'generate_image',
    'generate_video',
    'task_status',
  ])
  const args = {
    model: 'seedance-2.5',
    prompt: 'test',
    confirm: true,
    image_path: 'pic.png',
    allowed_roots: [input],
    output_dir: output,
    output_path: 'product.mp4',
  }

  await t.test('rejects unconfirmed requests and directory overrides before uploads', async () => {
    for (const bad of [
      { confirm: false },
      { model: '' },
      { allowed_roots: [dir], image_path: 'private.png' },
      { output_dir: dir },
      { output_path: '../oops.mp4' },
      { output_path: 'not-media.js' },
      { last_frame_path: 'pic.png' },
    ]) {
      assert.equal((await call('generate_video', { ...args, ...bad })).isError, true)
    }
    await symlink(dir, join(output, 'escape'), 'junction')
    assert.equal(
      (await call('generate_video', { ...args, output_path: 'escape/oops.mp4' })).isError,
      true,
    )
    assert.equal(calls.length, 0)
  })
  await t.test('uploads and saves without disclosing key or signed URL', async () => {
    const result = await call('generate_video', args)
    assert.equal(result.isError, undefined, JSON.stringify(result))
    assert.doesNotMatch(JSON.stringify(result), /fixture-key|signature=/)
    assert.equal(calls[0].auth, 'Bearer video-key')
    assert.equal(calls[1].auth, 'Bearer video-key')
    assert.match(calls[0].body, /image fixture/)
    const body = JSON.parse(calls[1].body)
    assert.ok(calls[1].token)
    assert.equal(body.action, 'image_to_video')
    assert.equal(body.model, args.model)
    assert.equal(body.inputs[1].type, 'url')
    assert.equal(await readFile(join(output, 'product.mp4'), 'utf8'), 'video fixture')
    assert.equal((await call('generate_video', args)).isError, true)
    assert.equal(calls.length, 4)
  })
  await t.test('audio uses its media key and saves the returned format', async () => {
    const audio = {
      model: 'seed-audio-1.5', prompt: 'Music inspired by @1',
      reference_paths: ['pic.png'], allowed_roots: [input],
      output_dir: output, output_path: 'song.mp3', confirm: true, wait: false,
    }
    const before = calls.length
    assert.equal((await call('generate_audio', { ...audio, confirm: false })).isError, true)
    assert.equal((await call('generate_audio', { ...audio, idempotency_key: 'gen_reserved' })).isError, true)
    assert.equal((await call('generate_audio', { ...audio, prompt: 'Missing reference' })).isError, true)
    assert.equal((await call('generate_audio', { ...audio, prompt: '@1 and @2', reference_paths: ['pic.png', 'pic.png'] })).isError, true)
    assert.equal(calls.length, before)
    const start = await call('generate_audio', audio)
    assert.equal(start.isError, undefined, JSON.stringify(start))
    const data = JSON.parse(start.content[0].text)
    assert.equal(data.kind, 'audio')
    assert.equal(data.task_id, 'gen_audio')
    assert.doesNotMatch(JSON.stringify(data), /signature=|fixture-key/)
    const payload = JSON.parse(calls.at(-1).body)
    assert.equal(calls.at(-1).auth, 'Bearer audio-key')
    assert.equal(payload.references[0].type, 'image')
    assert.equal(payload.references[0].role, 'reference')
    assert.ok(payload.out_task_id)
    const done = await call('task_status', data)
    assert.equal(done.isError, undefined, JSON.stringify(done))
    const file = JSON.parse(done.content[0].text).output_path
    assert.equal(file, join(output, 'song.wav'))
    assert.equal(await readFile(file, 'utf8'), 'audio fixture')
    assert.equal((await call('task_status', data)).isError, true)
  })
  await t.test('image uses its media key, deferred download and safe errors', async () => {
    const start = await call('generate_image', {
      model: 'gpt-image-2',
      prompt: 'test',
      confirm: true,
      wait: false,
      output_dir: output,
    })
    const data = JSON.parse(start.content[0].text)
    assert.equal(data.task_id, 'img_123')
    assert.equal(JSON.parse(calls.at(-1).body).sub2api_async, true)
    const done = await call('task_status', {
      task_id: data.task_id,
      kind: 'image',
      output_path: data.output_path,
    })
    assert.equal(done.isError, undefined, JSON.stringify(done))
    assert.equal(await readFile(data.output_path, 'utf8'), 'drawing')
    const failed = await call('task_status', { task_id: 'gen_unknown' })
    assert.equal(failed.isError, true)
    assert.doesNotMatch(failed.content[0].text, /private upstream error|fixture-key/)
    assert.ok(calls.filter((call) => call.url?.startsWith('/v1/images/')).every((call) => call.auth === 'Bearer image-key'))
  })
})
