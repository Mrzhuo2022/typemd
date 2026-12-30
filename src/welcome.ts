export const guide = `# 欢迎使用 TypeMD

这是一份可以直接编辑的 **Markdown** 文档。试着改写这段文字，或按 \`Ctrl + N\` 新建一页。

> 把光标移到加粗的文字上，就能看到它的标记。移开光标，文字会恢复排版。

## 让文字有层次

在行首输入 \`##\` 和空格就能写二级标题。选中文字后，可以按 **Ctrl + B** 加粗，用 *斜体* 标出书名，或用 ==高亮== 留下修改提示。

### 今天的写作清单

- [x] 写好开头，确定文章的标题
- [ ] 整理散落在笔记里的灵感
- [ ] 读一遍初稿，删去多余的句子

## 记录一段代码

\`\`\`javascript
const notes = ["日记", "随笔", "旅行手记"]
const today = notes.map(name => \`# \${name}\`)
console.log(today.join("\\n"))
\`\`\`

## 用表格安排时间

| 时间 | 主题 | 字数目标 |
| :--- | :--- | ---: |
| 周一 | 清晨的街道 | 800 |
| 周三 | 雨后的公园 | 1,200 |
| 周五 | 旧书店 | 600 |

点击表格中的单元格即可修改，也可以按 \`Ctrl + /\` 切换到源代码模式。

## 公式与图表

行内公式可以写成 $E=mc^2$。单独成行的公式会居中显示。

$$
\\int_0^1 x^2\\,dx=\\frac{1}{3}
$$

\`\`\`mermaid
flowchart LR
  A[灵感] --> B[初稿] --> C[修订] --> D[定稿]
\`\`\`

## 直接写 HTML

需要更多排版时可以直接写 HTML，例如一段可以折叠的说明：

<details>
<summary>查看提示</summary>

行内标签也有效果：<b>加粗</b>、<mark>高亮</mark> 和 <span style="color:#c00">彩色文字</span>。

</details>

脚本和样式表会保留为源码，不会运行。

## 专注写作

按 \`F8\` 聚焦当前段落，按 \`F9\` 让光标停留在屏幕中间。完成后，可以从「文件」菜单导出 PDF 或 HTML。

更多语法示例见 [Markdown 指南](https://www.markdownguide.org/)。
`.replaceAll('Ctrl', navigator.platform.includes('Mac') ? '⌘' : 'Ctrl')
