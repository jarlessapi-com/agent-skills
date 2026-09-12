---
name: jarlessapi-imagegen
description: 使用 JarlessAPI/sub2api 异步图片任务接口生成或编辑图片。适用于用户要求生图、画图、GPT-Image、Gemini 图片、Grok 图片、图生图、参考图改图、排查图片任务接口或同步图片 API 文档的场景。
---

# JarlessAPI ImageGen

## 概览

这个 skill 让 Codex 通过 JarlessAPI/sub2api 图片接口生成或编辑图片。它内置一个 Node.js 脚本，负责交互式配置 Key、区分 gpt-image-2 / Gemini / Grok 媒体 Key、创建异步图片任务、轮询任务结果，并把图片保存到本地。

Base URL 固定为 `https://jarlessapi.com`，不允许通过参数、环境变量或配置文件覆盖。

视频请改用 `jarlessapi-videogen`（Seedance / Grok 视频）。

## 触发场景

当用户提出以下需求时使用：

- 生图、画图、生成图片、帮我画、做一张图
- GPT-Image、gpt-image-2、gpt-image-2.5-flare、gpt-image-2.5-sunburst、Gemini 图片、Grok 图片、JarlessAPI 图片
- 图生图、参考这张图、把这张图改成、编辑图片、换风格
- 调试 `/v1/images/generations`、`/v1/images/edits`、`/v1/images/tasks/*`、`/v1beta/models/*:generateContent?sub2api_async=true`、`/v1beta/images/tasks/*`

## 首次配置

首次使用时由代理完成检查和配置，不要让用户手写 JSON 或自己判断目录。

1. 运行 `node -v` 检查 Node.js。失败时只需要告诉用户安装 Node.js 18 或更高版本。
2. 检测操作系统和配置路径。
3. 检查配置文件是否已有对应 Key。
4. 缺 Key 时，按用户要用的模型索要：`gpt-image-2 Key`、`Gemini 图片 Key`、`Grok 媒体 Key`。只测其中一个模型时可以只提供对应 Key。
5. 由代理运行 `node "<skill-dir>/scripts/generate.js" init`，在交互提示中填入用户提供的 Key。
6. 配置完成后直接继续执行用户的生图请求。

配置路径：

| 系统 | 配置文件 |
|---|---|
| Windows | `%USERPROFILE%\.jarlessapi\config.json` |
| macOS | `~/.jarlessapi/config.json` |
| Linux | `~/.jarlessapi/config.json` |

配置文件格式由脚本生成：

```json
{
  "openai_api_key": "gpt-image-2 Key",
  "gemini_api_key": "Gemini 图片 Key",
  "grok_api_key": "Grok 媒体 Key"
}
```

Key 选择规则：

- `gpt-image-2`、`gpt-image-2.5-flare`、`gpt-image-2.5-sunburst` 使用 `openai_api_key` 或 `JARLESSAPI_OPENAI_API_KEY`（复用同一把 gpt-image-2 Key）。
- `gemini-2.5-flash-image`、`gemini-3.0-pro-image`、`gemini-3.1-flash-image` 使用 `gemini_api_key` 或 `JARLESSAPI_GEMINI_API_KEY`。
- `grok-imagine-image-2.0`、`grok-imagine-image`、`grok-imagine-image-quality` 使用 `grok_api_key` 或 `JARLESSAPI_GROK_API_KEY`。
- 兼容旧配置：如果只配置了 `api_key` 或 `JARLESSAPI_API_KEY`，所有模型都会使用这一个 Key。

只有交互式终端不可用时，才给用户兜底命令：

Windows PowerShell：

```powershell
mkdir -Force "$env:USERPROFILE\.jarlessapi" | Out-Null
'{"openai_api_key":"PASTE_GPT_IMAGE_KEY_HERE","gemini_api_key":"PASTE_GEMINI_KEY_HERE","grok_api_key":"PASTE_GROK_KEY_HERE"}' | Set-Content "$env:USERPROFILE\.jarlessapi\config.json"
```

macOS / Linux：

```bash
mkdir -p ~/.jarlessapi
printf '{"openai_api_key":"PASTE_GPT_IMAGE_KEY_HERE","gemini_api_key":"PASTE_GEMINI_KEY_HERE","grok_api_key":"PASTE_GROK_KEY_HERE"}\n' > ~/.jarlessapi/config.json
chmod 600 ~/.jarlessapi/config.json
```

## 生成图片

运行脚本：

```bash
node "<skill-dir>/scripts/generate.js" \
  --prompt "用户的提示词" \
  --model "gpt-image-2" \
  --size "1024x1024" \
  --quality "high"
```

脚本会读取配置、创建 sub2api 本地异步图片任务、轮询任务结果，并把图片保存到当前目录的 `generated-images/`。GPT / Grok 文生图/图生图使用 `sub2api_async=true` 创建任务后轮询 `/v1/images/tasks/{task_id}`；Gemini 使用 `generateContent?sub2api_async=true` 创建任务后轮询 `/v1beta/images/tasks/{task_id}`。结果文件路径输出到 stdout，进度和状态输出到 stderr。

## 参数

| 参数 | 默认值 | 说明 |
|---|---|---|
| `--prompt` | 必填 | 图片提示词 |
| `--model` | `gpt-image-2` | 见下方模型表。没有裸名 `gpt-image-2.5` |
| `--size` | GPT `1024x1024`，Gemini `auto`，Grok `1K` | GPT 用像素尺寸如 `1024x1024`、`1536x1024`、`3840x2160`；Gemini 用比例；Grok 用 `1K` / `2K` / `auto` |
| `--quality` | GPT `high`；Grok 2.0 `medium`；其余 Grok / Gemini 不传 | GPT：`auto`、`high`、`medium`、`low`，2.5 还可传 `xhigh`、`max` |
| `--resolution` | `2K` | 仅 Gemini：`1K`、`2K`、`4K` |
| `--aspect-ratio` | 无 | 仅 Grok：如 `1:1`、`16:9`、`9:16` |
| `--image` | 无 | 参考图，可重复传入。支持本地文件、HTTP/HTTPS URL、`data:image/*;base64,...` |
| `--output-dir` | `generated-images` | 图片保存目录 |

模型：

| 模型 ID | Key | 说明 |
|---|---|---|
| `gpt-image-2` | gpt-image-2 Key | 默认 |
| `gpt-image-2.5-flare` | gpt-image-2 Key | 必须写完整 ID |
| `gpt-image-2.5-sunburst` | gpt-image-2 Key | 必须写完整 ID |
| `gemini-2.5-flash-image` | Gemini 图片 Key | |
| `gemini-3.0-pro-image` | Gemini 图片 Key | |
| `gemini-3.1-flash-image` | Gemini 图片 Key | |
| `grok-imagine-image-2.0` | Grok 媒体 Key | 固定 `medium` 质量 |
| `grok-imagine-image` | Grok 媒体 Key | 不发送 quality |
| `grok-imagine-image-quality` | Grok 媒体 Key | 不发送 quality |

## 参数选择

- 用户要普通方图：`gpt-image-2`、`--size 1024x1024`
- 用户要横图、封面、桌面壁纸：`gpt-image-2` 用 `1536x1024`，Gemini 用 `16:9`，Grok 用 `--aspect-ratio 16:9`
- 用户要竖图、手机壁纸、海报：`gpt-image-2` 用 `1024x1536`，Gemini 用 `9:16`，Grok 用 `--aspect-ratio 9:16`
- 用户说高清、质量高：OpenAI 用 `--quality high`，Gemini 用 `--resolution 4K`，Grok 用 `--size 2K`
- 用户说快速、省钱、草稿：OpenAI 用 `--quality low`，Gemini 用 `--resolution 1K`
- 用户没指定：优先 `gpt-image-2`，使用默认高质量参数
- 用户点名 2.5：必须写完整 ID `gpt-image-2.5-flare` 或 `gpt-image-2.5-sunburst`，不要传 `gpt-image-2.5`
- 用户点名 Grok 图：优先 `grok-imagine-image-2.0`

## 图生图

用户提供参考图并要求编辑、转风格、重绘时，传入 `--image`：

```bash
node "<skill-dir>/scripts/generate.js" \
  --prompt "把这张图改成水彩风格" \
  --image "/absolute/path/photo.png" \
  --size "1024x1024" \
  --quality "high"
```

规则：

- GPT 参考图最多 16 张；Grok 最多 3 张且不支持 mask。
- OpenAI Images / Grok 走 `/v1/images/edits` 并创建异步任务。Grok 发送 `resolution` / `aspect_ratio`，不发送像素 `size`。
- Gemini 图片模型支持参考图，脚本会把参考图转成 Gemini `inlineData` 后创建异步任务。
- 本地文件只在本机读取并随请求发送，不写入项目仓库。

## 安全要求

- 不输出完整 API Key；日志中只允许显示尾号或不显示。
- 不把生成图片、参考图、API Key 写入 Git 跟踪文件，除非用户明确要求保存某个产物。
- API Key 只能放在本机 `~/.jarlessapi/config.json` 或环境变量中。
- 真实接口响应头超时至少 300 秒；图片任务轮询最多 900 秒。
