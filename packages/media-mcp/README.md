# JarlessAPI Media MCP

通过本地 stdio 连接支持启动外部命令的 MCP 客户端。需要 Node.js 22.17 或更新版本和 npm。常规用户先执行一次 `npm install --global @jarlessapi/media-mcp@0.2.2`，再把下面的环境变量交给 AI，让它写入客户端的 MCP 配置并重启客户端。GitHub 仓库用于源码、手动安装和问题反馈，客户端运行时使用已安装的 npm 包。

## 开发与验证

在 packages/media-mcp 下运行以下命令。测试使用本机模拟服务和临时文件，无需真实密钥。

```sh
npm ci
npm test
npm pack
node smoke-pack.mjs
```

发布前，可用本机生成的压缩包测试。请将示例路径换成实际路径，并仅在自己的客户端中填写密钥。公开版 0.2.2 支持图片、视频和音频，未提供取消工具。

```json
{
  "mcpServers": {
    "jarless-media": {
      "command": "jarless-media-mcp",
      "args": [],
      "env": {
        "JARLESS_IMAGE_API_KEY": "IMAGE_GROUP_KEY",
        "JARLESS_VIDEO_API_KEY": "VIDEO_GROUP_KEY",
        "JARLESS_AUDIO_API_KEY": "AUDIO_GROUP_KEY"
      }
    }
  }
}
```

Windows 上若客户端只能执行原生程序，可使用 `cmd.exe`，将 args 设为 `["/d", "/c", "jarless-media-mcp"]`。开发时将 `JARLESS_API_BASE` 指向本机模拟服务的 HTTP 地址。省略此项会调用 https://api.jarlessapi.com，提交生成可能产生费用。

## 使用

> 允许读取 ~/Pictures，用 seedance-2.5 把 product.png 做成 5 秒视频。镜头缓慢推进，保存到 ~/Videos/product.mp4。

- `generate_video` 支持纯文本、单图、首尾帧或多素材参考。默认按秒入口，按次模型传 billing_scope 为 per-call。
- `generate_image` 通过 Images 接口异步文生图。
- `generate_audio` 支持文字生成音频，也可用 `reference_paths` 传入单张图片，或最多 1 个视频和 6 段音频。提示词应按顺序用 `@1`、`@2` 等引用每个素材。结果扩展名按返回格式确定。
- `task_status` 查询任务。长任务请用原 task_id、kind、billing_scope、output_path 接续查询，完成后自动下载。省略输出位置时只查询状态。

图片、视频和音频可以分别使用不同分组的 Key。工具按媒体类型选择 `JARLESS_IMAGE_API_KEY`、`JARLESS_VIDEO_API_KEY` 或 `JARLESS_AUDIO_API_KEY`。只配置 `JARLESS_API_KEY` 时，三个工具继续共用这一把 Key。模型可用性取决于对应分组的权限、模型配置和额度。

> 用 seed-audio-1.5 为 @1 中的视频生成轻松的配乐，参考文件为 ~/Videos/product.mp4，保存到 ~/Music。

## 本地访问

客户端应启用工具调用审批。核对文件、模型、费用并授权后再运行。confirm 是调用参数，不能代替用户审批。素材会上传到 JarlessAPI，结果默认不覆盖已有文件。请勿把含密钥的配置提交到仓库或粘贴进聊天。

默认从当前工作目录读取，也可以在调用中指定 allowed_roots 和输出文件。要强制限制 AI 的访问范围，在客户端 env 设置 JARLESS_ALLOWED_ROOTS 和 JARLESS_OUTPUT_DIR 为已有的素材和结果目录。多个目录在 Windows 用分号分隔，在 macOS 和 Linux 用冒号分隔。工具参数无法扩大这些限制。未设置输出限制时沿用已配置的输入限制。请将密钥和其他敏感文件放在授权范围之外。
