#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { audio, image, status, video } from './api.js'
import { outputFile, PublicError } from './files.js'

const server = new McpServer({ name: 'jarless-media', version: '0.2.0' })
const text = z.string().trim().min(1)
const scope = z.enum(['per-second', 'per-call']).default('per-second')
const task_id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/)
const output = {
  output_dir: text.optional().describe('User-selected destination folder.'),
  output_path: text.optional().describe('Absolute output file or filename within output_dir.'),
  overwrite: z.boolean().default(false).describe('Only if the user explicitly requested replacement.'),
}
const create = {
  ...output,
  model: text,
  prompt: text,
  wait: z
    .boolean()
    .default(true)
    .describe('Wait briefly for completion. Resume pending jobs with task_status.'),
  confirm: z.literal(true).describe('Only after user approves uploads and generation charges.'),
}

async function result(action: () => Promise<unknown>) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await action()) }] }
  } catch (error) {
    const message =
      error instanceof PublicError
        ? error.message
        : 'Check local paths, permissions and network. Check task history before retrying generation.'
    return { content: [{ type: 'text' as const, text: message }], isError: true }
  }
}

server.registerTool(
  'generate_video',
  {
    description:
      'Generate an MP4 using the requested JarlessAPI model. Upload only local media explicitly authorized by the user.',
    inputSchema: {
      ...create,
      billing_scope: scope,
      duration: z.number().int().positive().default(5),
      aspect_ratio: text.default('16:9'),
      size: text.default('720p'),
      image_path: text.optional(),
      first_frame_path: text.optional(),
      last_frame_path: text.optional(),
      reference_paths: z.array(text).max(32).optional(),
      allowed_roots: z
        .array(text)
        .min(1)
        .optional()
        .describe('Read directories specified by the user. Relative inputs use the first directory.'),
      generate_audio: z.boolean().optional(),
      watermark: z.boolean().optional(),
      idempotency_key: text.max(128).optional(),
    },
  },
  (args, { signal }) => result(() => video(args, signal)),
)

server.registerTool(
  'generate_image',
  {
    description: 'Generate an image with a JarlessAPI Images model and save it locally.',
    inputSchema: {
      ...create,
      size: text.optional(),
      quality: text.optional(),
      background: text.optional(),
      output_format: z.enum(['png', 'jpeg', 'webp']).optional(),
    },
  },
  (args, { signal }) => result(() => image(args, signal)),
)

server.registerTool(
  'generate_audio',
  {
    description: 'Generate audio with a JarlessAPI Audio model. Use @1, @2 in the prompt to refer to optional local files in order.',
    inputSchema: {
      ...create,
      reference_paths: z.array(text).max(7).optional(),
      allowed_roots: z.array(text).optional(),
      idempotency_key: text.max(64).optional(),
    },
  },
  (args, { signal }) => result(() => audio(args, signal)),
)

server.registerTool(
  'task_status',
  {
    description:
      'Resume a pending job without charging again. Pass the original output_path to save the result when ready.',
    inputSchema: {
      ...output,
      task_id,
      kind: z.enum(['image', 'video', 'audio']).default('video'),
      billing_scope: scope,
      wait: z.boolean().default(false),
    },
  },
  (args, { signal }) =>
    result(async () => {
      const file = args.output_path || args.output_dir ? await outputFile(args.kind, args) : undefined
      return status(args.kind, args.task_id, args, signal, file)
    }),
)


await server.connect(new StdioServerTransport())
