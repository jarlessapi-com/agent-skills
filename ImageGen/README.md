# ImageGen Skills

图片生成相关 Agent skills。支持 gpt-image-2、gpt-image-2.5-flare、gpt-image-2.5-sunburst、Gemini 图片和 Grok 图片。没有裸名 `gpt-image-2.5`。默认模型仍是 `gpt-image-2`。

视频请改用 `VideoGen/` 下的 `jarlessapi-videogen`。

## 目录

```text
ImageGen/
├── codex/
│   └── jarlessapi-imagegen/
└── ClaudeCode/
    └── jarlessapi-imagegen/
```

## Codex

安装：

```bash
mkdir -p ~/.codex/skills
cp -R ImageGen/codex/jarlessapi-imagegen ~/.codex/skills/
```

使用：

```text
$jarlessapi-imagegen 用 gpt-image-2 生成一张赛博朋克长安城夜景
```

## Claude Code

安装：

```bash
mkdir -p ~/.claude/skills
cp -R ImageGen/ClaudeCode/jarlessapi-imagegen ~/.claude/skills/
```

使用：

```text
使用 jarlessapi-imagegen 生成一张赛博朋克长安城夜景
```

## 配置

两个平台版本共用：

```text
~/.jarlessapi/config.json
```

运行对应平台安装目录里的脚本初始化：

```bash
node <installed-skill-dir>/scripts/generate.js init
```

按需提供 `gpt-image-2 Key`、`Gemini 图片 Key`、`Grok 媒体 Key`。gpt-image-2 与 2.5 flare/sunburst 复用同一把 gpt-image-2 Key。
