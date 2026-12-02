# Jan on Dopame OS

Star Hunter 参赛项目：把 [janhq/jan](https://github.com/janhq/jan)（Apache-2.0）迁移到 Dopame OS。

状态：进行中。

## 核心功能（清单）
- 看到随包的模型并加载
- 发消息，回复流式出现
- 新建、重命名、删除会话
- 调整温度等参数后生效

## 方案（草案）
- 界面：复用 Jan 的 `web-app`，把依赖 Tauri 的调用换成 Dopame 的适配层。
- 推理：优先使用 WebAssembly 版 llama.cpp，随包附带小体积 GGUF 模型，不依赖外部服务。
- 数据：会话和设置保存在应用私有目录。

最终版本会补全：上游版本和许可证、改动内容及原因、随包服务及通信方式、逐条功能验证步骤、使用的 AI 工具。
