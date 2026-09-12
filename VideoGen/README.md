# VideoGen Skills

视频生成相关 Agent skills。支持 Seedance 2.0 / Fast / Mini 和 Grok Imagine Video / 1.5。默认模型是 `doubao-seedance-2-0-fast-260128`。新客户端走 `/v1/videos/quotes` 与 `/v1/videos/tasks`，不要用旧的 `/api/v3/contents/generations/tasks`。

图片请改用 `ImageGen/` 下的 `jarlessapi-imagegen`。

## 目录

```text
VideoGen/
├── codex/
│   └── jarlessapi-videogen/
└── ClaudeCode/
    └── jarlessapi-videogen/
```

## Codex

安装：

```bash
mkdir -p ~/.codex/skills
cp -R VideoGen/codex/jarlessapi-videogen ~/.codex/skills/
```

使用：

```text
$jarlessapi-videogen 用 Seedance Fast 生成一段 5 秒城市夜景视频
```

## Claude Code

安装：

```bash
mkdir -p ~/.claude/skills
cp -R VideoGen/ClaudeCode/jarlessapi-videogen ~/.claude/skills/
```

使用：

```text
使用 jarlessapi-videogen 生成一段 5 秒城市夜景视频
```

## 配置

两个平台版本与 ImageGen 共用：

```text
~/.jarlessapi/config.json
```

运行对应平台安装目录里的脚本初始化：

```bash
node <installed-skill-dir>/scripts/generate.js init
```

按需提供 `Seedance 视频 Key`、`Grok 媒体 Key`。Grok 图片和 Grok 视频共用同一把 Grok 媒体 Key。
