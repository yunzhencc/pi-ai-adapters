# pi-ai-adapters

面向 Pi AI 的供应商适配器。提供 Fal 风格的通用图片队列协议以及七牛和 fal.ai 图片生成适配器，兼容 Node.js 22.19+ 和 Pi AI 1.8.x。

## 七牛图片生成

安装 `pi-ai-adapters` 和 `@earendil-works/pi-ai` 后，设置环境变量 `QINIU_API_KEY`，然后通过 Pi AI 的模型集合注册适配器。也可以在调用 `generateImages()` 时传入 `apiKey`。

```ts
import { createModels } from '@earendil-works/pi-ai'
import { createQiniuImageProvider } from 'pi-ai-adapters/qiniu'

const models = createModels()
models.setProvider(createQiniuImageProvider())

const model = models.getModelOfType('image', 'qiniu-queue', 'google/nano-banana-2.1')
if (!model)
  throw new Error('未找到图片模型')

const result = await models.generateImages(model, {
  input: [
    { type: 'text', text: '白色背景上的红色圆形' }
  ],
}, { size: '2K', aspectRatio: '1:1' })

if (result.stopReason === 'stop')
  console.log(result.output)
```

内置 `google/nano-banana-2.1` 和 `fal-ai/gemini-3-pro-image-preview`。两者都支持文生图和参考图编辑。参考图使用 Pi AI 的 `{ type: 'image', data, mimeType }` 格式，其中 `data` 是 Base64。队列请求支持 `1K`、`2K` 和 `4K`。生成结果的 `responseId` 是七牛任务 ID。适配器目前不估算供应商费用。

## fal.ai 图片生成

设置环境变量 `FAL_KEY`，或在调用 `generateImages()` 时传入 `apiKey`。内置 `fal-ai/flux-2`，传入参考图时会使用其编辑端点。可用 `1K` 或 `2K` 指定最长边，并用 `aspectRatio` 指定宽高比。宽高都必须在 512 至 2048 像素之间。

```ts
import { createModels } from '@earendil-works/pi-ai'
import { createFalImageProvider } from 'pi-ai-adapters/fal'

const models = createModels()
models.setProvider(createFalImageProvider())

const model = models.getModelOfType('image', 'fal-queue', 'fal-ai/flux-2')
if (!model)
  throw new Error('未找到图片模型')

const result = await models.generateImages(model, {
  input: [
    { type: 'text', text: '白色背景上的红色圆形' }
  ],
}, { size: '1K', aspectRatio: '1:1' })
```

[fal.ai 队列文档](https://fal.ai/docs/documentation/model-apis/inference/queue) · [FLUX.2 文生图](https://fal.ai/models/fal-ai/flux-2/api) · [FLUX.2 图像编辑](https://fal.ai/models/fal-ai/flux-2/edit/api)

## 火山格式同步图片

火山方舟和七牛 Modelink 共用 `pi-ai-adapters/image-volcengine` 的同步协议。它使用一次 Bearer 鉴权的 JSON 请求，直接返回图片和元数据。

通过 `pi-ai-adapters/volcengine` 导入 `createVolcengineLayerClient()`，对一张 PNG 或 JPEG 执行 Seedream 5.5 图层拆分。方舟直连使用 `target: 'ark'` 和火山方舟 API Key；通过七牛使用 `target: 'modelink'` 和 Modelink API Key。

```ts
import { createVolcengineLayerClient } from 'pi-ai-adapters/volcengine'

const client = createVolcengineLayerClient({
  target: 'ark',
  apiKey: process.env.ARK_API_KEY!,
})
const { base, layers } = await client.decomposeImage({
  image: 'https://example.com/input.png',
  maxImages: 8,
  textRecognition: true,
})
```

`image` 支持公网图片 URL 和 PNG/JPEG Data URI。`maxImages` 是包含底图在内的上限。结果保留 `z_index`、`bounding_box` 和 `text_recognition`，其中底图的 `z_index` 为 0。默认返回临时 URL，可用 `responseFormat: 'b64_json'` 获取内联数据。

普通生图和参考图生成可以用 `createVolcengineImageProvider()` 注册到 Pi AI 后调用 `generateImages()`。方舟 Provider 读取 `ARK_API_KEY` 或 `VOLCENGINE_API_KEY`；Modelink Provider 读取 `MODELINK_API_KEY` 或 `QINIU_API_KEY`。

[火山方舟图片 API](https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-api) · [Modelink 火山格式接口](https://docs.modelink.ai/api/image-volcengine)

## 直接传入图片 URL 或 Base64

`createQiniuImageClient()`、`createFalImageClient()` 和 `createVolcengineImageClient()` 都提供独立的 `generateImages()`。每张参考图可分别使用 URL 或 Base64。URL 原样传给供应商，需能被供应商访问。Base64 参考图使用 `{ data, mimeType }`，由适配器转换为 Data URI。

```ts
import { createFalImageClient } from 'pi-ai-adapters/fal'

const client = createFalImageClient({ apiKey: process.env.FAL_KEY! })
const result = await client.generateImages({
  prompt: '将参考图的背景改为白色',
  references: [
    { url: 'https://example.com/reference.png' }
  ],
  size: '1K',
  aspectRatio: '1:1',
})
```

未指定 `model` 时使用相应客户端的默认模型。Pi AI 的 `models.generateImages()` 与这些客户端共用同一套供应商请求逻辑。需要图层顺序、坐标和 OCR 时，使用 `decomposeImage()`。

## 通用图片队列

从 `pi-ai-adapters/image-queue` 导入 `createImageQueueClient()`。传入队列根地址、鉴权头和可选的媒体来源。供应商适配器可以共用以下方法：

- `submit(route, payload)` 提交 JSON，返回包含任务 ID、状态地址和结果地址的可序列化凭证。
- `result(ticket, options)` 轮询并返回原始 JSON。可以在另一进程载入保存的凭证后继续轮询。
- `downloadImage(url, signal)` 下载允许来源的图片并转换为 Pi AI 的 Base64 图片块。下载请求不携带队列鉴权头。

队列只接受配置地址下的状态和结果端点，禁止重定向。提交只发送一次，查询遇到 HTTP 429 或 5xx 时会在等待期限内重试。取消信号停止本地等待，已提交任务仍由供应商执行。

[七牛队列结果接口文档](https://apidocs.qnaigc.com/413134656e0)

## 开发

```sh
pnpm install --frozen-lockfile
pnpm run ci
```

Vitest 使用本地 HTTP 服务和模拟响应验证协议与 Pi AI 集成，测试不使用供应商 API Key 或付费请求。

## 视频队列

`createFalVideoClient` 首期接入 fal.ai 的 Wan 2.1 文生视频（`fal-ai/wan-t2v`）。
`submit` 返回可序列化的任务凭证，应用可以保存它并在重启后继续查询。
`getStatus` 查询一次，任务完成后可用 `getResult` 获取视频 URL。
也可以直接调用 `waitForResult` 轮询并拿到结果。

```ts
import { createFalVideoClient } from 'pi-ai-adapters/fal'

const client = createFalVideoClient({ apiKey: process.env.FAL_KEY! })
const ticket = await client.submit({
  prompt: '一艘帆船驶过平静的海面',
  resolution: '480p',
})
const { url } = await client.waitForResult(ticket, { timeoutMs: 300_000 })
```

其他供应商可以实现 `pi-ai-adapters/video-queue` 导出的 `VideoQueueClient` 契约。

### Modelink Kling 2.5 Turbo

通过 `pi-ai-adapters/qiniu` 的 `createQiniuVideoClient()` 接入 Modelink 的 Fal 格式视频队列。
文生视频用 `type: 'text'`（Pro）。图生视频用 `type: 'image'`（Standard 或 Pro，默认 Pro），并传入首帧 `imageUrl` 和可选尾帧 `tailImageUrl`。
两种模式都可以指定 5 或 10 秒，也可以省略时长使用供应商默认值。

```ts
import { createQiniuVideoClient } from 'pi-ai-adapters/qiniu'

const client = createQiniuVideoClient({
  apiKey: (process.env.MODELINK_API_KEY ?? process.env.QINIU_API_KEY)!,
})
const ticket = await client.submit({
  type: 'text',
  prompt: '一艘帆船驶过平静的海面，镜头缓慢拉远',
  duration: 5,
})
const { url } = await client.waitForResult(ticket, { timeoutMs: 300_000 })
```

[Modelink 视频 API](https://docs.modelink.ai/openapi/video)
