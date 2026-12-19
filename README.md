# JarlessAPI Agent Skills & MCP

这是 JarlessAPI/sub2api 的 Agent skill 合集仓库。仓库按能力分组，每个能力下面再区分不同 Agent 平台，方便后续继续添加音频、文档同步、后台排查等专用 skill。

## 目录结构

```text
jarlessapi-agent-skills/
├── packages/media-mcp/    # 跨平台本地 MCP 服务
├── ImageGen/
│   ├── README.md
│   ├── codex/
│   │   └── jarlessapi-imagegen/
│   └── ClaudeCode/
│       └── jarlessapi-imagegen/
├── VideoGen/
│   ├── README.md
│   ├── codex/
│   │   └── jarlessapi-videogen/
│   └── ClaudeCode/
│       └── jarlessapi-videogen/
└── README.md
```

后续可以继续扩展：

```text
AudioGen/
DocSync/
AdminDebug/
```

## 当前能力

- [Media MCP](packages/media-mcp/README.md) 提供图片和视频生成、任务查询和本地素材上传，支持能启动 stdio 的 MCP 客户端。

- `ImageGen/codex/jarlessapi-imagegen`：Codex 版图片生成 skill（gpt-image-2 / 2.5 / Gemini / Grok 图）
- `ImageGen/ClaudeCode/jarlessapi-imagegen`：Claude Code 版图片生成 skill
- `VideoGen/codex/jarlessapi-videogen`：Codex 版视频生成 skill（Seedance / Grok 视频）
- `VideoGen/ClaudeCode/jarlessapi-videogen`：Claude Code 版视频生成 skill

## 安装 Codex skills

```bash
mkdir -p ~/.codex/skills
cp -R ImageGen/codex/jarlessapi-imagegen ~/.codex/skills/
cp -R VideoGen/codex/jarlessapi-videogen ~/.codex/skills/
```

重启 Codex 后使用：

```text
$jarlessapi-imagegen 用 gpt-image-2 生成一张赛博朋克长安城夜景
$jarlessapi-videogen 用 Seedance Fast 生成一段 5 秒城市夜景视频
```

## 安装 Claude Code skills

```bash
mkdir -p ~/.claude/skills
cp -R ImageGen/ClaudeCode/jarlessapi-imagegen ~/.claude/skills/
cp -R VideoGen/ClaudeCode/jarlessapi-videogen ~/.claude/skills/
```

## 首次配置

两个平台版本共用本机配置 `~/.jarlessapi/config.json`。

图片：

```bash
node ~/.codex/skills/jarlessapi-imagegen/scripts/generate.js init
# 或
node ~/.claude/skills/jarlessapi-imagegen/scripts/generate.js init
```

视频：

```bash
node ~/.codex/skills/jarlessapi-videogen/scripts/generate.js init
# 或
node ~/.claude/skills/jarlessapi-videogen/scripts/generate.js init
```

脚本会按需询问：

- `gpt-image-2 Key`
- `Gemini 图片 Key`
- `Grok 媒体 Key`
- `Seedance 视频 Key`

配置保存到：

- Windows：`%USERPROFILE%\.jarlessapi\config.json`
- macOS / Linux：`~/.jarlessapi/config.json`

Base URL 固定为 `https://jarlessapi.com`，不允许由用户配置覆盖。

## 安全约束

- 不提交 API Key。
- 不提交 `~/.jarlessapi/config.json`。
- 不提交生成图片目录 `generated-images/` 或生成视频目录 `generated-videos/`。
- 不在日志中输出完整 Authorization。
