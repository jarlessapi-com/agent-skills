# JarlessAPI Agent Skills

这是 JarlessAPI/sub2api 的 Agent skill 合集仓库。仓库按能力分组，每个能力下面再区分不同 Agent 平台，方便后续继续添加图片、视频、音频、文档同步、后台排查等专用 skill。

## 目录结构

```text
jarlessapi-agent-skills/
├── ImageGen/
│   ├── README.md
│   ├── codex/
│   │   └── jarlessapi-imagegen/
│   └── ClaudeCode/
│       └── jarlessapi-imagegen/
└── README.md
```

后续可以继续扩展：

```text
VideoGen/
AudioGen/
DocSync/
AdminDebug/
```

## 当前能力

- `ImageGen/codex/jarlessapi-imagegen`：Codex 版图片生成 skill
- `ImageGen/ClaudeCode/jarlessapi-imagegen`：Claude Code 版图片生成 skill

## 安装 Codex 图片生成 skill

```bash
mkdir -p ~/.codex/skills
cp -R ImageGen/codex/jarlessapi-imagegen ~/.codex/skills/
```

重启 Codex 后使用：

```text
$jarlessapi-imagegen 用 gpt-image-2 生成一张赛博朋克长安城夜景
```

## 安装 Claude Code 图片生成 skill

```bash
mkdir -p ~/.claude/skills
cp -R ImageGen/ClaudeCode/jarlessapi-imagegen ~/.claude/skills/
```

## 首次配置

两个平台版本共用本机配置。

Codex 版：

```bash
node ~/.codex/skills/jarlessapi-imagegen/scripts/generate.js init
```

Claude Code 版：

```bash
node ~/.claude/skills/jarlessapi-imagegen/scripts/generate.js init
```

脚本只会询问：

- `gpt-image-2 Key`
- `Gemini 图片 Key`

配置保存到：

- Windows：`%USERPROFILE%\.jarlessapi\config.json`
- macOS / Linux：`~/.jarlessapi/config.json`

Base URL 固定为 `https://jarlessapi.com`，不允许由用户配置覆盖。

## 安全约束

- 不提交 API Key。
- 不提交 `~/.jarlessapi/config.json`。
- 不提交生成图片目录 `generated-images/`。
- 不在日志中输出完整 Authorization。

