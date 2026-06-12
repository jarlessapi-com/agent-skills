---
name: jarlessapi-imagegen
description: 使用 JarlessAPI/sub2api 异步图片任务接口生成或编辑图片。适用于 Claude Code 中用户要求生图、画图、GPT-Image、Gemini 图片、图生图、参考图改图、排查图片任务接口或同步图片 API 文档的场景。
---

# JarlessAPI ImageGen for Claude Code

## 概览

这个 skill 让 Claude Code 通过 JarlessAPI/sub2api 图片接口生成或编辑图片。它内置一个 Node.js 脚本，负责交互式配置 Key、区分 OpenAI Images 兼容模型和 Gemini 图片 Key、创建异步图片任务、轮询任务结果，并把图片保存到本地。

Base URL 固定为 `https://jarlessapi.com`，不允许通过参数、环境变量或配置文件覆盖。

## 触发场景

当用户提出以下需求时使用：

- 生图、画图、生成图片、帮我画、做一张图
- GPT-Image、gpt-image-2、Gemini 图片、JarlessAPI 图片
- 图生图、参考这张图、把这张图改成、编辑图片、换风格
- 调试 `/v1/images/generations`、`/v1/images/edits`、`/v1/images/tasks/*`、`/v1beta/models/*:generateContent?sub2api_async=true`、`/v1beta/images/tasks/*`

## 首次配置

首次使用时由 Claude Code 代理完成检查和配置，不要让用户手写 JSON 或自己判断目录。

1. 运行 `node -v` 检查 Node.js。失败时让用户安装 Node.js 18 或更高版本。
2. 检测操作系统和配置路径。
3. 检查 `~/.jarlessapi/config.json` 或 Windows 的 `%USERPROFILE%\.jarlessapi\config.json`。
4. 缺 Key 时，只向用户索要两项敏感信息：`gpt-image-2 Key` 和 `Gemini 图片 Key`。如果用户只想测其中一个模型，可以只提供对应 Key。
5. 由代理运行 `node "<skill-dir>/scripts/generate.js" init`，在交互提示中填入用户提供的 Key。
6. 配置完成后直接继续执行用户的生图请求。

配置文件格式由脚本生成，只保存两个 Key：

```json
{
  "openai_api_key": "gpt-image-2 Key",
  "gemini_api_key": "Gemini 图片 Key"
}
```

Key 选择规则：

- `gpt-image-2` 使用 `openai_api_key` 或 `JARLESSAPI_OPENAI_API_KEY`。
- `gemini-2.5-flash-image`、`gemini-3.0-pro-image`、`gemini-3.1-flash-image` 使用 `gemini_api_key` 或 `JARLESSAPI_GEMINI_API_KEY`。
- 兼容旧配置：如果只配置了 `api_key` 或 `JARLESSAPI_API_KEY`，所有模型都会使用这一个 Key。

## 生成图片

运行脚本：

```bash
node "<skill-dir>/scripts/generate.js" \
  --prompt "用户的提示词" \
  --model "gpt-image-2" \
  --size "1024x1024" \
  --quality "high"
```

脚本会读取配置、创建 sub2api 本地异步图片任务、轮询任务结果，并把图片保存到当前目录的 `generated-images/`。OpenAI Images 文生图/图生图使用 `sub2api_async=true` 创建任务后轮询 `/v1/images/tasks/{task_id}`；Gemini 使用 `generateContent?sub2api_async=true` 创建任务后轮询 `/v1beta/images/tasks/{task_id}`。结果文件路径输出到 stdout，进度和状态输出到 stderr。

## 参数

| 参数 | 默认值 | 说明 |
|---|---|---|
| `--prompt` | 必填 | 图片提示词 |
| `--model` | `gpt-image-2` | 支持线上前端公开的 4 个模型：`gpt-image-2`、`gemini-2.5-flash-image`、`gemini-3.0-pro-image`、`gemini-3.1-flash-image` |
| `--size` | OpenAI `1024x1024`，Gemini `auto` | OpenAI Images 使用尺寸，如 `1024x1024`、`1536x1024`；Gemini 使用比例，如 `auto`、`1:1`、`16:9`、`9:16` |
| `--quality` | `high` | OpenAI Images 质量：`auto`、`high`、`medium`、`low` |
| `--resolution` | `2K` | Gemini 图片尺寸：`1K`、`2K`、`4K` |
| `--image` | 无 | 参考图，可重复传入。支持本地文件、HTTP/HTTPS URL、`data:image/*;base64,...` |
| `--output-dir` | `generated-images` | 图片保存目录 |

## 参数选择

- 用户要普通方图：`gpt-image-2`、`--size 1024x1024`
- 用户要横图、封面、桌面壁纸：`gpt-image-2` 用 `1536x1024`，Gemini 用 `16:9`
- 用户要竖图、手机壁纸、海报：`gpt-image-2` 用 `1024x1536`，Gemini 用 `9:16`
- 用户说高清、质量高：OpenAI 用 `--quality high`，Gemini 用 `--resolution 4K`
- 用户说快速、省钱、草稿：OpenAI 用 `--quality low`，Gemini 用 `--resolution 1K`
- 用户没指定：优先 `gpt-image-2`，使用默认高质量参数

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

- 多张参考图可重复传 `--image`，最多 16 张。
- OpenAI Images 兼容模型支持图生图，走 `/v1/images/edits` 并创建异步任务。
- Gemini 图片模型支持参考图，脚本会把参考图转成 Gemini `inlineData` 后创建异步任务。
- 本地文件只在本机读取并随请求发送，不写入项目仓库。

## 安全要求

- 不输出完整 API Key。
- 不把生成图片、参考图、API Key 写入 Git 跟踪文件，除非用户明确要求保存某个产物。
- API Key 只能放在本机 `~/.jarlessapi/config.json` 或环境变量中。
- 真实接口响应头超时至少 300 秒；OpenAI/Gemini 图片任务轮询最多 900 秒。
