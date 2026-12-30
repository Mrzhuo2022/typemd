# 贡献指南

感谢你关注 TypeMD。这是一个以中文用户为主的本地 Markdown 编辑器，任何形式的贡献都欢迎：报告问题、改进文档、修正细节、提交代码。

## 报告问题

请先搜索已有的 [Issues](https://github.com/Mrzhuo2022/typemd/issues)，确认没有人报告过同样的问题。新问题请使用模板，并提供：

- 操作系统和 TypeMD 版本（「帮助 → 关于 TypeMD」里可以看到）。
- 能复现问题的最短步骤；可以的话附一份最小的 Markdown 片段。
- 预期结果与实际结果。
- 崩溃或错误可以在「帮助 → 打开日志文件夹」找到当天的日志。日志不包含文档内容，但请发出前仍然看一眼。

涉及文件损坏或数据丢失的问题请务必说明：保存路径、文件编码、是否开启了自动保存或本地历史。

## 搭建开发环境

需要 Node.js 24 和 npm。首次安装会下载 Electron，需要联网。

```sh
git clone https://github.com/Mrzhuo2022/typemd.git
cd typemd
npm ci
npm start
```

`npm start` 会先打包渲染层再启动应用。修改 `src/` 或 `app/` 下的文件后重新运行即可。

## 目录结构

| 路径 | 内容 |
| --- | --- |
| `app/` | Electron 主进程：窗口、对话框、磁盘读写、Pandoc 调用、日志 |
| `src/` | 渲染层 TypeScript 源码、样式和页面模板 |
| `tests/` | 桌面回归测试（`*.test.cjs`）与测试辅助脚本 |
| `tests/bench/` | 性能基准与对比脚本，不属于常规测试 |
| `tests/fixtures/` | 测试用的音视频等素材 |
| `scripts/` | 打包辅助脚本、文档截图、第三方许可生成 |
| `build/` | 应用图标 |
| `docs/` | 与 Typora 的功能对照、验证记录 |
| `docs/images/` | 文档中的截图 |
| `docs/samples/` | 可直接在 TypeMD 中打开的练习文档 |
| `docs/benchmarks/` | 历次版本的性能抽样数据 |

## 测试

```sh
npm run check      # TypeScript 类型检查
npm run format:check
npm test           # 构建并运行全部桌面测试，需要几分钟
```

桌面测试通过 Playwright 驱动真实的 Electron 窗口，使用临时的用户目录和文档，不会碰你的文件。Linux 上需要图形会话，无界面环境可以用 `xvfb-run -a npm test`。

- 设置 `TYPEMD_PANDOC` 为 Pandoc 3 或更高版本可执行文件的路径，才会运行依赖 Pandoc 的 3 个用例，否则跳过。
- 设置 `TYPEMD_PORTABLE_DIR` 为解压后的 Windows 便携版文件夹，才会运行针对真实便携版程序的用例，否则跳过；`npm run dist:portable` 可以生成这个压缩包。
- 设置 `TEST_EXECUTABLE` 为已打包程序的绝对路径，可以用同一套测试复测发行包。

只跑一部分：`node --test --test-concurrency=1 tests/html.test.cjs`（先执行 `npm run build`）。

## 代码风格

代码使用 [Prettier](https://prettier.io) 统一格式，配置在 `.prettierrc`（无分号、单引号、80 列），缩进等基础约定在 `.editorconfig`。提交前运行 `npm run format`，CI 会检查格式与类型。

- 渲染层和主进程的注释、界面文字使用中文，标识符使用英文。
- 修改行为时同步更新 `README.md` 与 `docs/typora-comparison.md`，并为新功能补一条回归测试。
- 安全相关的改动请特别留意：渲染层的 HTML 必须经过 DOMPurify，页面内容安全策略由主进程以响应头下发，交给 Pandoc 的参数只能来自用户保存的命令，文档内容只走标准输入。

## 提交与合并请求

- 提交信息使用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/) 规范，标题可以用中文，例如 `feat: 公式块编号`、`fix: 保存后立即再保存丢失修改`、`docs: 更新对照表`。一次提交只做一件事。
- 一个合并请求对应一个主题，描述里说明动机、改了什么、如何验证。新增功能请附测试。
- 请确保 `npm run check`、`npm run format:check` 与 `npm test` 在你的平台上通过；GitHub 会在三个操作系统上再跑一遍。
- 依赖了新的运行时库时运行 `npm run notices` 重新生成 `THIRD-PARTY-NOTICES.md`，一并提交。
- `package.json` 里的 `overrides` 是对 `npm audit` 报告的传递依赖的版本固定，不是多余配置；升级依赖时请保留，并确认 `npm audit` 仍然干净。

## 与 Typora 的关系

TypeMD 是独立实现，与 Typora 没有关联。对照 Typora 的功能是本项目的参考方式，但请不要提交从 Typora 复制的代码、样式或资源。

## 行为准则

参与本项目即表示你同意遵守[行为准则](CODE_OF_CONDUCT.md)。
