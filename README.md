# 会话新标签页

[English](README.en.md)

在 DeepSeek Harness（DSH）原生会话行的三点菜单或右键菜单中，选择「在新标签页中打开」，在另一个浏览器标签页打开同一条会话，不复制或派生会话。

- 包名：`@zerger/dsh-session-new-tab`
- 版本：`1.0.0`
- 许可证：MIT，Copyright (c) 2026 zerger324
- 平台：仅支持 Web 版，不支持 Desktop 版和安卓版。

## 使用

1. 通过 DSH 插件管理器安装并启用插件。
2. 等待会话列表加载完成。
3. 在目标会话行的三点菜单或右键菜单中选择「在新标签页中打开」，不是工作区分组菜单。
4. 如果浏览器拦截，请允许当前 DSH 站点弹出窗口后重试。

## 安装

发布后，通过 DSH 插件管理器安装固定版本：

```text
@zerger/dsh-session-new-tab@1.0.0
```

发布前，可执行 `npm run package` 从源码打包，通过 DSH 的本地包安装入口安装生成的 `.tgz`。安装时不需要运行构建脚本，不要手动编辑生成的 Profile。

## 兼容性

- 原插件在 DSH `0.3.0-rc.2` 的升级中通过了 19/19 项测试，官方服务的 peer 依赖为 `^0.3.0-rc.1`。
- 构建脚本需要 Node.js `>=24.9.0`；运行 DSH 时，以 DSH 自身要求的 Node.js 版本为准。
- 构建、检查、测试和打包不需要安装依赖，运行时服务和原生图标由 DSH 提供。
- 插件不添加独立后端服务、自定义 CSS 或遥测。

## 行为与限制

- 打开的是被操作行的会话，不是当前选中的会话。目标必须存在、就绪且未归档，点击时会再次检查。
- 不新建或派生会话，不发送消息、复制草稿、取消归档或更改权限。
- 不切换原标签页的会话或搬运草稿。但同源标签页共享 DSH 原生的最后选择记录，不保证刷新后各标签页仍保持独立选择。
- 新标签页最多等待 10 秒。目标无效、已归档或未就绪时会提示，不会改为打开其他会话或新建会话。
- 打开完成或终止后会清理目标 URL 参数。客户端热重载不会延长等待期限，也不会重复打开已处理的目标。
- 使用前提是站点认证有效、浏览器允许弹出窗口，以及 DSH 原生服务可用。

## 开发

在仓库根目录执行，无需 `npm install`：

```sh
npm run build
npm run check
npm test
npm run package
```

可指定输出目录，目录必须已存在且不能是符号链接：

```sh
npm run package -- --pack-destination /absolute/existing/directory
```

- `build`：使用 Node.js 内置模块生成空操作 Host 入口和客户端 bundle。
- `check`：检查语法、构建产物是否与源码一致、本地化和发布元数据。
- `test`：构建后运行客户端行为测试，以及实际 npm 安装包的文件范围和确定性测试。
- `package`：构建并执行 `npm pack --ignore-scripts`，检查安装包文件清单，将完整 SHA-256 命名的归档保存在 `.artifacts/`，不删除或覆盖已有归档。

GitHub 源码包含 `src/`、`scripts/`、`tests/`、本地化文件和项目文档。npm 包仅包含 `package.json`、两份 README、`LICENSE`、`cordis.patch.yml`、两个 `lib/` 入口和两个本地化 JSON 文件。构建产物、缓存、临时归档、凭据和本地配置不上传 GitHub。

CI 在推送和拉取请求时执行构建、检查、测试和打包，并上传安装包产物；不会自动发布 npm 或创建 Release。

## 问题反馈

仓库公开后，可在 [Issues](https://github.com/zerger324/dsh-session-new-tab/issues) 提交问题，附上 DSH 版本、浏览器版本和复现步骤。不要附带凭据、会话内容或私有 URL。插件由个人维护，不保证响应时间和后续版本兼容性。

## 许可证

MIT，见 [LICENSE](LICENSE)。
