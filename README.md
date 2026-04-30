# JarlessAPI Agent Skills

这是 JarlessAPI/sub2api 的 Agent skill 合集，用于把图片、视频、音频等能力封装成可被 Codex、Claude Code 等编码代理直接调用的工具。

当前包含：

- `codex/jarlessapi-imagegen`：Codex 版图片生成 skill
- `ClaudeCode/jarlessapi-imagegen`：Claude Code 版图片生成 skill

## 安装 Codex 版

```bash
mkdir -p ~/.codex/skills
cp -R codex/jarlessapi-imagegen ~/.codex/skills/
```

重启 Codex 后使用：

```text
$jarlessapi-imagegen 用 gpt-image-2 生成一张赛博朋克长安城夜景
```

## 安装 Claude Code 版

```bash
mkdir -p ~/.claude/skills
cp -R ClaudeCode/jarlessapi-imagegen ~/.claude/skills/
```

如果使用支持远程安装的 Claude Code，也可以从 GitHub 仓库安装对应目录。

## 首次配置

两个版本共用本机配置：

```bash
node ~/.codex/skills/jarlessapi-imagegen/scripts/generate.js init
```

或 Claude Code 版：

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

