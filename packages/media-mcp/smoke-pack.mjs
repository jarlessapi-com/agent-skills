import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))
const pkg = process.argv[2] || resolve('jarlessapi-media-mcp-' + version + '.tgz')
const cwd = await mkdtemp(join(tmpdir(), 'jarless-mcp-'))
const client = new Client({ name: 'smoke', version: '1' })
try {
  await client.connect(new StdioClientTransport({
    cwd, command: 'npx', args: process.argv[2] ? ['-y', pkg] : ['-y', '--package', pkg, 'jarless-media-mcp'],
    env: { JARLESS_API_KEY: 'fixture', JARLESS_API_BASE: 'http://127.0.0.1:1' }
  }))
  const names = (await client.listTools()).tools.map(tool => tool.name).sort()
  assert.deepEqual(names, ['cancel_task','generate_image','generate_video','task_status'])
  console.log(process.platform, process.version, names)
} finally {
  await client.close()
  await rm(cwd, { recursive:true, force:true })
}
