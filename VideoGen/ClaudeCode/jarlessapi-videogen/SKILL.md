---
name: jarlessapi-videogen
description: 使用 JarlessAPI/sub2api 统一视频任务接口生成视频。适用于 Claude Code 中用户要求生视频、文生视频、图生视频、Seedance、Grok 视频、排查 /v1/videos 报价或任务接口的场景。
---

# JarlessAPI VideoGen for Claude Code

## 概览

这个 skill 让 Claude Code 通过 JarlessAPI/sub2api 统一视频接口生成视频。它内置一个 Node.js 脚本，负责交互式配置 Key、区分 Seedance 视频 Key / Grok 媒体 Key、先报价再创建任务、轮询任务结果，并把 mp4 保存到本地。

Base URL 固定为 `https://jarlessapi.com`，不允许通过参数、环境变量或配置文件覆盖。

图片请改用 `jarlessapi-imagegen`。新客户端走 `/v1/videos/quotes` 和 `/v1/videos/tasks`，不要用旧的 `/api/v3/contents/generations/tasks`。

## 触发场景

当用户提出以下需求时使用：

- 生视频、做一段视频、文生视频、图生视频、首尾帧视频
- Seedance、doubao-seedance、Grok 视频、grok-imagine-video
- 调试 `/v1/videos/quotes`、`/v1/videos/tasks`、`/v1/videos/tasks/{id}`、`/v1/videos/tasks/{id}/content`

## 首次配置

首次使用时由 Claude Code 代理完成检查和配置，不要让用户手写 JSON 或自己判断目录。

1. 运行 `node -v` 检查 Node.js。失败时让用户安装 Node.js 18 或更高版本。
2. 检测操作系统和配置路径。
3. 检查 `~/.jarlessapi/config.json` 或 Windows 的 `%USERPROFILE%\.jarlessapi\config.json`。该文件与 ImageGen 共用。
4. 缺 Key 时，按用户要用的模型索要：`Seedance 视频 Key`、`Grok 媒体 Key`。只测其中一个模型时可以只提供对应 Key。Grok 图片和 Grok 视频共用同一把 Grok 媒体 Key。
5. 由代理运行 `node "<skill-dir>/scripts/generate.js" init`，在交互提示中填入用户提供的 Key。
6. 配置完成后直接继续执行用户的生视频请求。

配置文件字段：

```json
{
  "video_api_key": "Seedance 视频 Key",
  "grok_api_key": "Grok 媒体 Key"
}
```

脚本会合并进现有 `~/.jarlessapi/config.json`，不会覆盖 ImageGen 已保存的 gpt-image-2 / Gemini Key。

Key 选择规则：

- `doubao-seedance-2-0-260128`、`doubao-seedance-2-0-fast-260128`、`doubao-seedance-2-0-mini-260615` 使用 `video_api_key` 或 `JARLESSAPI_VIDEO_API_KEY`。
- `grok-imagine-video`、`grok-imagine-video-1.5` 使用 `grok_api_key` 或 `JARLESSAPI_GROK_API_KEY`。
- 兼容旧配置：如果只配置了 `api_key` 或 `JARLESSAPI_API_KEY`，所有模型都会使用这一个 Key。

## 生成视频

运行脚本：

```bash
node "<skill-dir>/scripts/generate.js" \
  --prompt "用户的提示词" \
  --model "doubao-seedance-2-0-fast-260128" \
  --resolution "720p" \
  --ratio "16:9" \
  --duration 5
```

脚本会：报价 `POST /v1/videos/quotes` → 携带 `quote_token` 创建 `POST /v1/videos/tasks` → 轮询 `GET /v1/videos/tasks/{task_id}` → 下载 `GET /v1/videos/tasks/{task_id}/content`。结果文件路径输出到 stdout，进度和状态输出到 stderr。

## 参数

| 参数 | 默认值 | 说明 |
|---|---|---|
| `--prompt` | 必填 | 视频提示词 |
| `--model` | `doubao-seedance-2-0-fast-260128` | 见下方模型表 |
| `--resolution` | `720p` | Seedance 2.0 支持 `480p`/`720p`/`1080p`/`4k`；Fast/Mini 仅 `480p`/`720p`；Grok 见模型表 |
| `--ratio` / `--aspect-ratio` | `16:9` | Seedance：`16:9`、`9:16`、`1:1`、`4:3`、`3:4`、`21:9`；Grok 仅 `16:9` |
| `--duration` | Seedance `5`，Grok `8` | Seedance 4–15 秒；Grok 1–15 秒 |
| `--action` | 按素材推断 | `text_to_video`、`image_to_video`、`first_last_frame_to_video`、`reference_to_video` |
| `--first-frame` / `--image` | 无 | 首帧图，本地文件或 HTTPS URL |
| `--last-frame` | 无 | 尾帧图 |
| `--reference-image` | 无 | 参考图，可重复 |
| `--reference-video` | 无 | 参考视频 |
| `--reference-audio` | 无 | 参考音频 |
| `--output-dir` | `generated-videos` | 视频保存目录 |

参考生视频最多使用 12 个素材，其中图片最多 9 张、视频最多 3 个、音频最多 3 个；音频不能单独使用，至少同时提供一张图片或一个视频。远程素材必须使用 HTTPS URL。

模型：

| 模型 ID | Key | 分辨率 | 动作 |
|---|---|---|---|
| `doubao-seedance-2-0-fast-260128` | Seedance 视频 Key | 480p / 720p | 文生、图生、首尾帧、参考生 |
| `doubao-seedance-2-0-260128` | Seedance 视频 Key | 480p–4k | 同上 |
| `doubao-seedance-2-0-mini-260615` | Seedance 视频 Key | 480p / 720p | 同上 |
| `grok-imagine-video` | Grok 媒体 Key | 480p / 720p | 仅文生视频 |
| `grok-imagine-video-1.5` | Grok 媒体 Key | 480p / 720p / 1080p | 文生、首帧图生 |

## 参数选择

- 用户没指定模型：用 `doubao-seedance-2-0-fast-260128`、`720p`、`16:9`、5 秒
- 用户说高质量、4K：用 `doubao-seedance-2-0-260128` 和 `--resolution 4k`
- 用户说竖屏、手机：Seedance `--ratio 9:16`
- 用户点名 Grok 视频：优先 `grok-imagine-video-1.5`；只有文生且没指定版本时可用 `grok-imagine-video`
- 用户给一张图：`--first-frame`，动作自动变成 `image_to_video`
- 用户给首尾帧：`--first-frame` 和 `--last-frame`
- 用户给参考图/视频/音频：`--reference-image` 等，动作自动变成 `reference_to_video`
- Grok 1.0 不能传参考图；Grok 1.5 最多一张首帧

## 图生视频

```bash
node "<skill-dir>/scripts/generate.js" \
  --prompt "让画面中的人物缓慢转头" \
  --first-frame "/absolute/path/frame.png" \
  --model "doubao-seedance-2-0-fast-260128"
```

本地文件会先 `POST /v1/uploads`，再用返回的 HTTPS URL 创建任务。不要传 Base64 或 `data:` URL。

## 安全要求

- 不输出完整 API Key。
- 不把生成视频、参考素材、API Key 写入 Git 跟踪文件，除非用户明确要求保存某个产物。
- API Key 只能放在本机 `~/.jarlessapi/config.json` 或环境变量中。
- 真实接口响应头超时至少 300 秒；视频任务轮询最多 1800 秒。
