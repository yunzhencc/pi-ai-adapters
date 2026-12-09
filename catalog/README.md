# 模型目录

在 [providers](./providers) 下维护每个供应商的默认模型。七牛图片队列和七牛 Modelink 在同一个七牛配置文件里按 API 分组。

七牛聊天模型目前仅供目录查阅。[DeepSeek-V4.1-Flash-1017](https://modelink.ai/zh-CN/model-v2/deepseek/deepseek-v4.1-flash-1017?q=deepseek) 使用 Chat Completions。

Responses 组包括 [GPT-6.2-Sol](https://modelink.ai/zh-CN/model-v2/openai/gpt-6.2-sol) · [GPT-6.2-Astra](https://modelink.ai/zh-CN/model-v2/openai/gpt-6.2-astra?provider=openai) · [GPT-6.1-Sol](https://modelink.ai/zh-CN/model-v2/openai/gpt-6.1-sol?provider=openai) · [GPT-6.1-Terra](https://modelink.ai/zh-CN/model-v2/openai/gpt-6.1-terra?provider=openai)

GPT-6 Luna 的 Responses 路径见 Modelink 文档。Astra 和 Sol 暂按同一路径录入，待验证。[GPT-6-Astra](https://modelink.ai/zh-CN/model-v2/openai/gpt-6-astra?provider=openai) · [GPT-6-Luna](https://modelink.ai/zh-CN/model-v2/openai/gpt-6-luna?provider=openai) · [GPT-6-Sol](https://modelink.ai/zh-CN/model-v2/openai/gpt-6-sol?provider=openai)

运行 `pnpm run generate-models` 更新 `src/providers/data/<provider>.json` 和 `src/models.generated.ts`。适配器通过 `src/providers/<provider>.models.ts` 读取类型化模型数据。构建和类型检查会先生成目录。
