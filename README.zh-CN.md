<div align="center">

# Jan（Dopame OS 版）

**本地、离线的 ChatGPT 式助手：随包模型在页面里运行，会话保存在你自己的电脑上，不需要任何网络。**

[验收速查](#验收速查) • [自评分](#自评分) • [核心功能](#核心功能以及如何逐项验证) • [新功能](#相对上游的新功能) • [总管](#总管assistant支持) • [测试](#测试) • [已知问题](#已知问题与和上游的不同) • [English](README.md)

[![Check and build](https://github.com/0x00-Migration/app-jan-TJUEZ/actions/workflows/check.yml/badge.svg)](https://github.com/0x00-Migration/app-jan-TJUEZ/actions/workflows/check.yml)
[![End-to-end tests](https://github.com/0x00-Migration/app-jan-TJUEZ/actions/workflows/e2e.yml/badge.svg)](https://github.com/0x00-Migration/app-jan-TJUEZ/actions/workflows/e2e.yml)
![Tests](https://img.shields.io/badge/tests-37%20unit%20%2B%2018%20end--to--end-1b7f3b)
![Licence](https://img.shields.io/badge/licence-Apache--2.0-blue)

<img src="docs/assistant-demo.gif" alt="通过声明的动作驱动 Jan" width="860">

</div>

[Star Hunter](https://0x00.community/zh-CN/events/star-hunter/) 参赛作品：把 [janhq/jan](https://github.com/janhq/jan) 移植到 Dopame OS。

- **上游：** janhq/jan，`web-app` 0.7.6（提交 `49a84bd`，2026-11-18），Apache-2.0。上游声明保留在 `LICENSE`，其他随包作品列在 `THIRD_PARTY_NOTICES.md`。
- **随包模型：** Qwen2.5 0.5B Instruct，Q4_0 GGUF（428.7 MB），Apache-2.0，来自 <https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF>。
- **推理引擎：** 编译成 WebAssembly 的 llama.cpp，通过 [wllama](https://github.com/ngxson/wllama) 4.0.0（MIT）使用，放在 `src/vendor/wllama/`。
- **平台：** Dopame OS，Linux x86_64；用 acdev `1.2.3-ces.2` 构建和测试；主办方的 `1.2.3-ces.7` 下 CI 也通过。

## 验收速查

不需要安装或配置任何东西；模型就在包里。

| # | 核心功能 | 这样做 | 应当看到 |
|---|---|---|---|
| 1 | 看到随包模型并加载 | 右侧“模型”面板：**“加载模型”** | 几秒内显示“模型状态：已加载（Qwen2.5 0.5B Instruct），可以开始对话。”，按钮消失 |
| 2 | 发送消息，看回复流式出现 | 在 **“消息”** 框里输入 → **“发送”** | 回复一个词一个词出现，期间显示“停止生成”；结束后状态行显示“回复完成：N 个 token，X token/秒” |
| 3 | 新建、重命名、删除会话 | **“新建会话”**；铅笔按钮“重命名会话：…” → 改标题 → **“保存”**；叉号按钮“删除会话：…” → **“删除”** | 列表随之更新；关闭窗口再打开应用，会话仍在 |
| 4 | 修改温度等参数，并且生效 | 在“参数”里把 **“温度”** 设为 `0` → 同一条消息发两次 | 两条回复逐字相同，每条回复下方显示它用到的数值（温度 0） |

每项核心功能也都是一个动作，例如 `acdev action jan send_message '{"text":"Say hi in three words.","newThread":true}'`。

## 自评分

按 [Star Hunter 活动页](https://0x00.community/zh-CN/events/star-hunter/)的规则自评。**达成** 表示已检查，证据在最后一列。

### 一、迁移成功（三条都要）

| 条件 | 状态 | 证据 |
|---|:-:|---|
| 完整打包 | 达成 | 页面、Bun 后端、llama.cpp 的 WebAssembly 引擎和模型（五块各 90 MB）都在包里；没有原生程序、没有数据库、不用网络。`acdev build` 和 `acdev check --platform linux` 每次推送都在 CI 里运行。 |
| 在干净的 Dopame OS 上独立运行 | 达成 | 从一份全新的 `git clone` 构建，推进最新发布镜像（`20261205T020004Z`，acdev `1.2.3-ces.2`，Linux x86_64）上的新虚拟机并使用：模型约 2 秒加载完，回复流式出现，会话被保存（关闭再打开后 4 个会话都还在）。 |
| 核心功能每项都能用 | 达成 | 下面四项核心功能，每项都有步骤；真实的总管至少做过一遍，18 个端到端测试也覆盖。 |

### 二、质量“优秀”（四条都要）

| 条件 | 状态 | 证据 |
|---|:-:|---|
| 一次装好 | 达成 | 不需要安装或配置任何东西；包打开就能用。 |
| 数据不丢 | 达成 | 会话、设置、模板和测速记录在关闭再打开应用后都在。2026-12-05 在虚拟机里实测：新建一个会话，关闭应用再打开：仍然在。*（这次检查发现了一个 bug，已在提交 `4ce3ef9` 修复：虚拟机里应用数据目录是内存盘，会话以前会丢；现在后端把数据放在应用的私有文件夹，见已知问题。）* |
| 跑得稳 | 达成 | 在虚拟机里通过声明的动作把核心功能连续跑了两遍（12 次调用，无错误）；CI 里 18 个端到端测试；模型加载并回答时约占 1 GiB 上限中的 650 MB；真实的总管做完了每项核心功能（见下）。 |
| README 说实话 | 达成 | 用法、和上游的不同、已知问题都在本文件里。 |

### 三、得分

| 项目 | 可得 | 自评 | 依据 |
|---|:-:|:-:|---|
| 难度档位（A 档） | 30 | **30** | 档位由主办方确定；项目为“优秀”才计分。 |
| 总管能操作 | +10 | **+10** | 原生、带名字的控件和状态行；**真实的总管**根据英文日常请求加载了模型、发送了消息、新建/重命名/删除了会话并修改了参数（截图见下）。 |
| 总管能调用 | +15 | **+15** | 声明了 19 个动作，覆盖每项核心功能；在虚拟机里通过系统代理调用过，**真实的总管**也根据英文日常请求用过它们，包括破坏性动作的确认。 |
| 新功能（每个 +5，最多 +20） | +20 | **+20** | 相对上游的六个功能（见下），已对照上游提交 `49a84bd` 检查；其中五个是全新的，第六个扩展了标题搜索，所以即使有一个不被计入，封顶所需的四个仍然成立。 |
| **合计** | **75** | **75** | |

## 一览

| 核心功能 | | 相对上游的新功能 | |
|---|---|---|---|
| 1 | 看到随包模型并加载 | A | 把会话导出为 Markdown/JSON，并能再导入 |
| 2 | 发送消息，看回复流式出现 | B | 带填空字段的提示词模板 |
| 3 | 新建、重命名、删除会话 | C | 选择多个会话，一起删除或导出 |
| 4 | 修改温度等参数 | D | 并排对比两组参数（相同随机种子） |
| | | E | 带历史记录的速度测试 |
| | | F | 在消息正文里搜索 |

## 改了什么，为什么这样改

Jan 是 Tauri 应用：一个 Rust 进程管理模型、运行 llama.cpp 服务并保存会话，React 页面通过 Tauri IPC 与它通信。这个移植保持 Jan 的结构，把每一部分搬到 Dopame OS 在干净机器上能运行的地方：

| Jan（Tauri） | 本移植 |
| --- | --- |
| Rust 核心：模型管理、会话存储、设置 | `server.ts`，一个 Bun 后端。页面用同源的 `fetch('/api/...')` 调用它。数据保存在应用数据目录（`ACDE_APP_DATA`）；该目录在内存里时改用应用的私有文件夹（见已知问题）。 |
| llama.cpp 服务进程（原生二进制） | llama.cpp 以 WebAssembly 形式运行在页面内（`src/engine.js`）。不随包带原生二进制，所以不依赖 CPU 架构，也不依赖额外程序。 |
| 从 Hugging Face 下载模型 | 把一个小模型打进包里，存成 90 MB 一块的字节块（`models/*.part0…4`，因为 GitHub 拒收超过 100 MB 的文件；这些块列在 `backend.files` 里，随后端一起发布）。后端按字节范围提供拼好的文件（`GET /api/models/:id/bytes`），llama.cpp 加载模型时页面按 4 MiB 一片读取（`src/engine.js`）；文件大小会与目录（`src/catalog.js`，里面也记录了原文件的 SHA-256）核对。 |
| 带 Tauri 插件的 React `web-app` | 一个小页面（`index.html`、`src/`），布局与 Jan 相同：会话列表、聊天、模型和参数面板。只使用标准 Web API 和 `acde:fs`。 |

对第三方代码的改动都在 `src/vendor/wllama/index.js`（见 `PATCH.md`）：Dopame OS 运行时不能把编译好的 `WebAssembly.Module` `postMessage` 给 Worker，所以改成发送 wasm 字节、在 Worker 里编译；Worker 读取模型时每片 8 MiB，而不是 32 MiB。

**内存。** 在当前的 Dopame OS 镜像上，每个应用都在 1 GiB 的内存上限里运行（超过就被杀掉；`heapMb` 改不了这个上限）。llama.cpp 加载模型需要约 430 MB，WebAssembly 运行时再要 200 MB 左右；而运行时发放静态资源时是一整块给出（不支持 `Range` 请求），暂时要占用约两倍的大小。早期版本把 90 MB 的块当网页资源读取，结果还在加载时应用就被杀了。现在模型改为从后端按小范围读取，模型加载后以及回答时应用稳定在约 650 MB。模型放在内存里读取，因为运行时的 Worker 没有 OPFS。每次读取的片总是固定网格上的 4 MiB 块，一次只发一个请求，带超时和重试：在 Linux 主机上的 acdev 1.2.3 里，其他大小的请求（llama.cpp 一次要 1 到 3 MB）时不时永远得不到回应，使加载卡死。

其他适配：运行时里 `confirm()`/`prompt()` 不能用，所以删除、重命名等询问都改用页面内对话框。

## 服务与它们如何通信

不需要安装任何东西，也不需要网络。

- **后端**（Bun，由 `acdev build` 打包）：`/api/*` 上的 REST（模型、设置、会话、消息、模板、测速记录），JSON 文件存储。
- **推理**：在页面的 Web Worker 里运行（wllama）。后端不与它通信。

## 核心功能，以及如何逐项验证

1. **看到随包模型并加载。** 右侧面板显示 *Qwen2.5 0.5B Instruct，Q4_0 · 429 MB · Apache-2.0，随应用打包*，以及一行 *模型状态：未加载。* 按 **加载模型**。这一行依次变成 *模型状态：正在加载，第 n/5 部分*、*模型状态：已加载（Qwen2.5 0.5B Instruct），可以开始对话。*，按钮随之消失。
2. **发送消息，看着回复逐字流出。** 在 **消息** 框里输入，按 **发送**（或回车）。回复一点点出现，生成期间会有 **停止生成** 按钮。结束后状态行显示 *回复完成：N 个 token，X token/秒*，回复下方也显示它用到的参数。如果模型还没加载，会先加载。回复正在生成时可以切到别的会话，它会继续，并保存到正确的会话里。模型最多读 2048 个 token：会话很长时，最早的消息不再交给模型（仍保留在会话里）；单条消息超过这个长度时，只保留开头和结尾，并在状态行里说明。
3. **新建、重命名、删除会话。**
   - **新建会话** 创建一个（在第一条消息给它命名之前叫 *新会话 N*）。
   - 铅笔按钮 *重命名会话：…*（或聊天上方的 **重命名**）打开对话框；改好标题后按 **保存**。
   - 叉号按钮 *删除会话：…* 会先要求确认；按 **删除** 才会永久删除。
   - 关闭再打开应用，会话仍在。
4. **修改温度等参数，并且会生效。** 在 **参数** 里设置 **温度**（数字框或滑块）、**Top P**、**最大生成长度** 或 **系统提示词**。状态行会确认（*温度已设为 0，下一条消息起生效。*），下一条回复就按它生成；每条回复都显示它用到的数值。刚输入完、还没离开输入框就按发送，这个值也会用在这条消息上。验证方法：温度为 0 时，同一个提示词两次得到相同的文字；温度为 2 时，结果各不相同。

## 相对上游的新功能

已与上游 `janhq/jan` 提交 `49a84bd` 对照：功能 1–5 在上游都不存在（功能 6 是对已有标题搜索的扩展）；搜过 `web-app/src`、各扩展、`src-tauri`、文档和语言文件。每项功能都有自己的试用步骤。

### 1. 导出会话，并能再导入

- **用途：** 把会话保存在应用之外、做备份、搬到另一台电脑，或以后继续。上游没有聊天导出（用户在 [#6195](https://github.com/janhq/jan/issues/6195) 提过，已按“不计划做”关闭），也没有聊天导入。
- **导出：** **导出为 Markdown** 写出 `文稿/Jan/<标题>-<id>.md`（便于阅读）和 `文稿/Jan/<标题>-<id>.json`（保留每条回复的统计数据）。路径会显示在状态行和标题下的 *最近导出：…* 中。
- **导入：** **导入会话** 把 `文稿/Jan` 里的文件列成按钮 *导入文件：<文件名>*；**选择文件…** 可选任意其他 `.md` 或 `.json` 文件。文件会变成一个新会话并打开，状态行显示 *已导入“<标题>”：N 条消息。* Markdown 文件只需要 `## You` / `## Assistant` 标题（也认 `User`、`Jan`、`你`、`助手`），所以手写的或其他工具导出的会话也能带进来。读不了的文件会在对话框里给出错误。
- **试一试：** 发一条消息，按 **导出为 Markdown**，再 **导入会话** → *导入文件：…json*。会出现第二个消息相同的会话。

### 2. 带填空字段的提示词模板

- **用途：** 把常用的提示词存起来，每次只填变化的部分。上游有持久的助手指令和 agent 技能，但普通聊天里没有带填空字段的可复用用户提示词（[#7019](https://github.com/janhq/jan/issues/7019) 仍未解决）。
- **使用：** **模板**（在 **发送** 旁边）列出模板，带有 *使用模板：…*、*编辑模板：…*、*删除模板：…* 和 **新建模板**。内置三个（Translate、Summarize、Explain simply）。模板里需要填写的地方写成 `{字段}`。*使用模板* 会逐个询问字段，实时预览，然后可以放进输入框（**放入输入框**）或直接发送（**发送**）。
- **试一试：** **模板** → *使用模板：Translate*，输入 `French` 和 `Good morning`，按 **发送**：填好的消息发出，回复流出。用 **新建模板** 创建一个，重新打开应用，它还在。

### 3. 选择多个会话，一起删除或导出

- **用途：** 一次清理或备份很多会话。上游只能逐个删除或全部删除（多选的需求 [#7314](https://github.com/janhq/jan/issues/7314) 已按“不计划做”关闭）。
- **使用：** **选择会话** 给每个会话加上复选框 *选择会话：…*；**全选** 选中当前列出的会话（所以能配合搜索框：搜一个词、全选、导出）；**删除所选（N）** 会要求确认；**导出所选（N）** 把每个会话写到 `文稿/Jan`。**完成选择** 退出该模式。
- **试一试：** 建三个会话，**选择会话**，勾两个，**删除所选（2）** → **删除**：*已删除 2 个会话。* 只剩一个。

### 4. 并排对比两组参数

- **用途：** 看清温度或 Top P 到底改变了什么。同一个提示词用 **同一个随机种子** 回答两次，每次一组参数，所以唯一的差别就是参数。上游只能把回复重新生成成隐藏的备选，没有并排视图。
- **使用：** **对比参数**（在聊天上方）。输入 **提示词**，设置 **参数组 A** 和 **参数组 B**（默认温度 0.2 和 1.2），按 **开始对比**。两个区域 *回复 A（温度 0.2，Top P 0.9）* 和 *回复 B …* 依次填满，并给出 token 数和速度。**保留回复 A** / **保留回复 B** 把提示词和那条回复加入当前会话（没有则新建一个）。
- **试一试：** 运行一次；再把两组参数设成相同的值、用同一个种子再运行：两条回复完全一样，说明种子起了作用。

### 5. 速度测试

- **用途：** 在这台具体的电脑上，用固定的提示词和固定的设置（温度 0，96 个 token）测量模型有多快，使不同次的结果可以比较。上游没有这样的报告（[#1371](https://github.com/janhq/jan/issues/1371)，已按“不计划做”关闭）。
- **使用：** **速度测试**（模型面板）→ **开始测试**。表格里增加一行：时间、首个 token 延迟（毫秒）、生成速度（token/秒）、token 数和 CPU 核数。一行汇总给出最快、典型速度，以及在这台电脑上生成 500 个 token 大约要多久。记录由后端保存；**清空记录** 可清空。
- **试一试：** 按两次 **开始测试**，出现两行，重新打开应用后仍在。

### 6. 在消息正文里搜索

搜索会找出 *消息内容* 含有该文字的会话（上游的搜索只看标题），显示匹配数量（*找到 N 个匹配“…”的会话*），并在每个结果下显示匹配到的文字。试一试：搜一个只出现在某条回复里的词。

## 总管（Assistant）支持

### 总管可以操作这个应用

每个控件都是带名字的原生元素：按钮（图标按钮带 `aria-label`，如 *删除会话：<标题>*）、每个参数一个带标签的文本框加一个带标签的滑块、复选框、带表头的表格、带名字的列表和区域。消息也有名字（*助手，第 4 条消息*）。没有标题的会话叫 *新会话 N*，所以每个都不同。对话框使用 `role="dialog"`，对话框打开时背后的一切都设为 inert，只有对话框可以操作。加载、生成、已保存的设置、导出和错误都以文字写在 `role="status"` 行里，其中包括一行持续显示的 *模型状态：…*。输入到参数框里的值会在发送消息之前生效。

<details>
<summary><b>证据：真实总管的运行（截图）</b></summary>

**用真实的总管试过。** 在 Dopame OS x86_64 虚拟机（2026-11-22 镜像，QEMU/KVM）里，给总管配置了模型服务（通过 OpenAI 兼容设置接入 GLM-4.7-Flash），我用英文直接说：*load Jan's model, send "hello" and tell me the reply*。总管打开了 Jan，按名字找到消息框和发送按钮，发出消息，等流式回答结束后报告了结果，包括从 *模型状态* 和状态行读到的 token 统计。这一步没有为它改动应用任何东西，靠的就是上面这些语义信息。

| 总管操作后的 Jan | 总管的报告 |
| --- | --- |
| ![Jan 里新增的消息和它流出的回复](docs/assistant-real-jan.png) | ![总管的回答](docs/assistant-real-reply.png) |

第二次覆盖了会话和参数功能：总管新建了一个会话，打开重命名对话框并输入标题，保存为 “Trip plan”，把温度框设为 0.2（状态行显示“温度已设为 0.2，下一条消息起生效”），并报告了列表里的两个会话。这次也没有改动 Jan。模型服务是免费档，经过一条不稳定的网络，所以有些次以总管自己的“推理器正在忙”结束；截图里是完成了的那些步骤。

| 改名为 “Trip plan”，温度 0.2 | 总管的报告 |
| --- | --- |
| ![改名和改温度之后的 Jan](docs/assistant-real-rename-temp.png) | ![总管的报告](docs/assistant-real-report2.png) |

第三次把总管的模型换成 MiniMax-M4（同样走 OpenAI 兼容设置，没有免费档那种“推理器正在忙”的中断），覆盖剩下两项：总管点中消息框，输入 “Say hi”，按发送并等待；回复流出后，它报告了文字和 token 统计（“16 个 token，16.3 token/秒，使用 Qwen2.5 0.5B Instruct”）。随后它用删除叉号删掉了会话 “Say hi in three words”，核对名字，并报告只剩 “Trip plan”（状态行显示“已删除“Say hi in three words”。”）。

| 发送消息 | 删除会话 |
| --- | --- |
| ![总管发出 Say hi 之后的 Jan](docs/assistant-real-send.png) | ![总管删除会话之后的 Jan](docs/assistant-real-delete.png) |

到此，每项核心功能都至少由真实的总管做过一次：加载模型、发送消息（流式回复）、新建／重命名／删除会话、修改参数。

</details>

### 总管可以调用这个应用

`acde.config.jsonc` 声明了 19 个动作（由 `bun scripts/gen-actions.js` 从 `src/action-defs.js` 生成）；`src/actions.js` 用与按钮相同的函数来响应它们，所以总管做的一切在窗口里都看得见。参数在执行任何操作之前先校验，错误以 `{error: {code, message}}` 返回。

| 核心功能 | 动作 |
| --- | --- |
| 随包模型、加载 | `get_status`、`list_models`、`load_model` |
| 发送消息、流式回复 | `send_message`（可选 `threadId`、`newThread`、`temperature`、`top_p`、`max_tokens`；调用被取消时会停止） |
| 新建、重命名、删除会话 | `list_conversations`、`get_conversation`、`create_conversation`、`rename_conversation`、`delete_conversation`、`delete_conversations` |
| 修改参数 | `get_parameters`、`set_parameters` |
| 新功能 | `export_conversation`、`import_conversation`、`list_templates`、`use_template`、`save_template`、`compare_parameters`、`run_speed_benchmark` |

数值参数既可以是数字，也可以是数字文本（`"0.3"`）：较小的模型常把数字当文本传，而系统会在应用看到之前就拒绝与声明的模式不符的调用。页面先把文本转成数字再校验（`src/actions.js` 里的 `coerce`）；不是数字的文本（`"hot"`、`""`）仍以 `bad_args` 拒绝。

<details>
<summary><b>证据：虚拟机里的动作调用，以及总管调用它们（截图）</b></summary>

**在真实系统上试过。** 我最早的 Dopame OS 镜像（2026-11-22）还没有应用动作的管理端。2026-12-03 的镜像（`dopameos-20261203T130147Z`，x86_64，QEMU/KVM）有了，我按系统调用它们的方式，通过系统代理（`acdev action jan <name> --session vm`）运行了这些动作：

| 步骤 | 结果 |
| --- | --- |
| `get_status`、`load_model` | 模型已加载，第二次调用时 `alreadyLoaded: true` |
| `send_message {"text":"Say hi in three words.","newThread":true}` | 回复 `Hi there!`，3 个 token，15.85 token/秒，出现在窗口里的新会话中 |
| `create_conversation`、`rename_conversation` | 会话 `Scratch` 变成 `Trip plan` |
| `set_parameters {"temperature":0.2}`、`get_parameters` | 窗口显示“温度已设为 0.2，下一条消息起生效” |
| `delete_conversation` | 系统先要求批准（它被声明为 `destructive`，见下面第二张图）；点 *允许* 后：`deleted: 1` |

![系统里 jan 应用的工具列表](docs/system-tools.png)

系统把应用列为 `jan`，它的动作成为工具（`jan.get_status`、`jan.send_message` 等），描述来自声明。下图是系统对 `delete_conversation` 弹出的批准：应用、动作和风险类型。

![delete_conversation 的批准](docs/action-approval.png)

然后我让总管自己来，用英文直说、不提怎么做：*Use the Jan app to send the message: Say hi in five words. Then tell me the reply and which conversations Jan has.*（总管模型为 MiniMax-M4）。它在 Jan 当前打开的会话里发出了消息，报告了回复（*Hello there!*），并列出两个会话及其消息数，与窗口一致。

![总管的回答](docs/assistant-real-actions.png)

**用自然语言完成重命名、改参数、发送和删除。** 在同一个镜像上又跑了一次，仍是 MiniMax-M4，完全不提示动作名：*In Jan: create a conversation called Trip plan, rename it to Holiday, set the temperature to 0.3, then tell me the conversation list and the temperature you read back.* 接着是 *In Jan, send the message Say hi in three words. to the Holiday conversation and tell me the reply. Then delete the Holiday conversation and confirm with the conversation list.* 系统日志显示总管依次调用了 `create_conversation`、`rename_conversation`、`set_parameters`、`get_parameters`、`list_conversations`、`send_message` 和 `delete_conversation`；删除先等我批准（见下图），之后列表为空。总管报告了它读回的温度（0.3）和 Jan 的回复（*Hello!*）。

这次运行发现了一个真实的问题，已经修好：第一次尝试改温度时失败了两次，因为总管把数字当文本传了（`"temperature":"0.3"`），而系统在调用到应用之前就拒绝了与声明模式不符的参数。现在每个数值参数的模式都接受数字或数字文本，页面在校验前把文本转成数字，由单元测试和端到端测试覆盖。

| 删除之前系统先询问 | 总管的报告 |
| --- | --- |
| ![为总管发起的 delete_conversation 批准](docs/natural-delete-approval.png) | ![总管的报告：回复、删除、空列表](docs/natural-final-reply.png) |

</details>

用 acdev 1.2.3-ces.2 自己试（加 `--headless` 可以隐藏窗口）：

```sh
acdev dev
acdev action jan load_model
acdev action jan send_message '{"text":"Give me one short tip for learning Python.","newThread":true}'
acdev action jan set_parameters '{"temperature":0}'
acdev action jan use_template '{"name":"Translate","values":{"language":"French","text":"Good morning"},"send":true}'
acdev action jan export_conversation '{"threadId":"<list_conversations 返回的 id>"}'
```

下面的录屏就是这样做的：每一步是一次 `acdev action` 调用，调用执行时窗口随之变化。（它由 `acdev action` 驱动，也就是用总管调用应用的方式调用；它不是 Dopame OS 总管本身的录屏。）

![通过声明的动作驱动应用](docs/assistant-demo.gif)

## 测试

<details>
<summary><b>测试细节</b></summary>

两种，都在项目文件夹里运行。

- `bun test`（CI 里也跑）：纯函数（导出与导入格式、模板、动作参数、两种语言的文字）和后端（会话、设置、模板、测速记录、模型文件的字节范围），共 37 个测试，几秒钟。
- `acdev test`（`e2e/jan.e2e.ts`）：18 个端到端测试，在 acdev 运行时里启动真实的应用，每个测试一个全新的应用（存储为空），像人或总管那样去操作。4 核机器上约 100 秒，模型加载约 2 秒。它们检查：
  - 窗口：首屏状态、窄窗口（360 px）和深色模式、系统语言为中文时显示中文；
  - 核心功能：随包模型显示并能加载；消息得到回复，回复在写的过程中不断变长（用 MutationObserver 观察），并带统计数据；会话被命名，重新加载后仍在；新建、重命名（从标题栏和从列表，含取消）和删除（含取消）；手输或由总管设置的参数被限制范围、保存、重载后再次显示并生效（数值可以是文本；温度 0 时两次回复相同，最大生成长度限制回复长度，下一条回复显示所用的温度）；停止能结束回复，模型还在加载时也行；Shift+回车加一行；
  - 新功能：在消息正文里搜索、选择多个会话导出或删除、导出与导入（已导出文件的列表、手动挑选的文件、被拒绝的文件）、模板（示例模板、编写、带实时预览的填写、放入输入框、编辑、删除）、对比（相同参数组加相同种子得到相同回复、保留其一）、速度测试（记录、清空）；
  - 总管：19 个声明的动作全部被调用，在一个测试里完成，`src/action-defs.js` 里有动作被漏掉时测试就失败，并且每个动作之后窗口显示相同的状态；错误的调用（未知或缺少的参数、类型错误、不存在的会话或模板、不是会话的文件）得到明确的错误码，并且不改变任何东西；`acde.config.jsonc` 里的动作就是 `src/action-defs.js` 里的那些。

  `End-to-end tests` 工作流在 CI 里也会运行它们（它安装运行时链接的库和软件 Vulkan 驱动，因为跑机没有 GPU；失败的测试会再运行一次，现场作为附件保留）。可以用 `acdev test -t "templates"` 只跑一部分，或用 `--headed` 观看。两个破坏性动作（`delete_conversation`、`delete_conversations`）在 Dopame OS 上会向用户请求批准；开发机上没有系统总管可问（回答里是 `approved: false`），所以测试直接调用它们，并检查它们被声明为 `destructive`。批准在 Dopame OS 上的样子见上面的“在真实系统上试过”。

</details>

## 独立审查

四位审查员各自在代码的只读副本上工作，检查清单取自开源的审查 skill：[zrack/security-audit-skill](https://github.com/zrack/security-audit-skill)（先有证据，每条问题标严重度和把握，写明哪些没查）、[tmthang86/testing-skills](https://github.com/tmthang86/testing-skills)（“假绿”：测试通过了但什么也没证明）和 [saizul/testing-qa-skills](https://github.com/saizul/testing-qa-skills)（覆盖缺口、故意改坏代码的变异检查）。两位查安全和稳健性，两位查测试是否太弱。每一条问题都先在代码里读到（能便宜地复现时就用小脚本复现）再修。（这些 skill 本身没有安装，只借用了它们的方法。）页面里没有 `innerHTML`、`eval` 或 Markdown 渲染器，仓库里也没有密钥或令牌，审查员专门查过这两项。

| 发现 | 修复 |
|---|---|
| 读不出来的存储文件会在下次保存时被空文件覆盖，所有对话都丢了 | 原文件保留为 `jan-store.damaged-*.json`，日志里有一行说明 |
| 存储里有一个没有 `messages` 的对话，整个列表就报错 | 用不了的对话被略过（原文件保留），其余照常加载 |
| 消息的 `meta` 照单全收，大小和形状都不限 | 只保留页面写入的那些数字和开关 |
| 每个对象都有的名字（`constructor`、`__proto__`）能绕过严格的参数检查，`?lang=constructor` 会报错 | 只认对象自己的名字 |
| 导出 Markdown 再导入时，标题或消息里的一行 `## You` 可能变成多出来的、伪造的消息 | 标题只占一行，消息里这样的行导出时转义、导入时还原 |
| 测速记录里的 `null` 或空文本被存成 0 | 只存真正的数字 |
| 修改或删除一个不存在的模板，会让存储里多出英文示例模板 | 不存在的 id 什么都不改 |

**测试是用“改坏代码”的办法检查的。** 一次一个地放进 21 个故意的错误（过滤条件反了、上限写错、少了一个检查……）：旧测试只发现了 **5** 个。补上 18 个测试后（共 37 个；每个测试都在空文件夹上启动自己的后端，互不依赖），再试其中 15 个，全部被发现。还有一个测试在函数缺失时会跳过自己的断言，现在改成会失败。

**看到了但没有改：** 本地 API 没有检查 *Origin*（别的网页能不能访问到后端取决于运行时，这次审查看不到）；选很大的文件导入时会整个读进来；*对比*里的提示词不像聊天消息那样被缩短；对话数量没有上限；模型的 SHA-256 有记录，但加载时只检查大小。这次审查没有运行模型，也没有读运行时和内置的 WebAssembly 引擎。

## 已知问题与和上游的不同

- **只有一个小模型。** 应用随包带的是 Qwen2.5 0.5B Instruct（Q4_0）。它的回答较短，常常比较简单；选它是为了让整个包在 1 GiB 内离线运行。上游可以下载并运行很多模型，本移植不能添加模型。
- **速度。** llama.cpp 以单线程 WebAssembly 在页面里运行：在测试过的机器上约 10–16 个 token/秒。“速度测试”会给出你这台电脑的数字。
- **上下文。** 模型最多读 2048 个 token；会话很长时，最早的消息仍留在会话里，但不会交给模型（状态行会说明）。
- **没有云端服务商、智能体和工具。** 上游的远程服务商、MCP 服务器和智能体功能不在本移植里。
- **数据放在哪里。** 在这里测试的 Dopame OS 虚拟机里，运行时称为应用数据目录的文件夹（`ACDE_APP_DATA`）在应用沙箱里是内存盘，所以后端（`src/datadir.ts`）读取 `/proc/self/mountinfo`，发现数据目录在内存里时改用应用的私有文件夹（`~/.local/share/acde/files/jan`）。`acdev dev` 下行为不变。更早的版本存在内存盘文件夹里的会话已经丢失，没有需要迁移的。
- **总管测试用的是外部模型服务。** 上面真实总管的运行用的是通过 OpenAI 兼容设置接入的 GLM-4.7-Flash 和 MiniMax-M4；免费档有时繁忙，所以有些运行里能看到总管自己的“inference busy”提示。
- **内存。** 模型加载后约 650 MB；页面里最大的缓冲区放两份就放不下，所以模型是从后端按小范围读取的。

## 开发

需要 acdev 1.2.3-ces.2（Star Hunter 指南指定的版本；<https://dl.0x00.community/ces/acdev/ces-2/install.sh>）。

```sh
bun install
acdev dev                      # 带热更新运行
acdev check && acdev build
bun test                       # 纯函数（格式、模板、动作参数）和后端
acdev test                     # 端到端：真实的应用、窗口和总管动作
bun scripts/gen-actions.js     # 修改 src/action-defs.js 之后运行
```

## 使用过的 AI 工具

Claude（Anthropic）协助了这个移植的调研、编码和测试。GLM-4.7-Flash（智谱 AI）和 MiniMax-M4（MiniMax）是上述测试里 Dopame OS 总管背后的模型。
