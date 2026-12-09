import { describe, expect, it, vi } from 'vitest'
import { createQiniuVideoClient } from '../src/index.js'

const host = 'https://api.qnaigc.com/queue/fal-ai/kling-video'
const requestId = 'qvideo-test'
const job = `${host}/requests/${requestId}`
const videoUrl = 'https://aitoken-video.qnaigc.com/clip.mp4?token=signed'

describe('modelink Kling 2.5 Turbo', () => {
  it.each(['text', 'image'] as const)('submits and retrieves %s-to-video', async (type) => {
    const input = type === 'text'
      ? { type, prompt: 'A sailboat', aspectRatio: '16:9' } as const
      : {
          type,
          prompt: 'A sailboat',
          mode: 'standard',
          imageUrl: 'https://example.com/start.jpg',
          tailImageUrl: 'https://example.com/end.jpg',
        } as const
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ request_id: requestId }))
      .mockResolvedValueOnce(Response.json({
        status: 'IN_PROGRESS',
        detail: { msg: 'Processing' },
      }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({ status: 'COMPLETED', detail: null }))
      .mockResolvedValueOnce(Response.json({
        video: { url: videoUrl },
      }))
    const client = createQiniuVideoClient({ apiKey: 'qiniu-test', fetch })
    const ticket = await client.submit({ ...input, duration: 5 })
    expect(ticket).toEqual({ requestId, statusUrl: `${job}/status`, resultUrl: job })
    expect(await client.getStatus(ticket)).toBe('running')
    expect(await client.waitForResult(ticket)).toEqual({ url: videoUrl })
    expect(fetch.mock.calls.map(([url, request]) => [
      String(url),
      request?.method,
      new Headers(request?.headers).get('authorization'),
    ])).toEqual([
      [`${host}/v2.5-turbo/${type === 'text'
        ? 'pro'
        : 'standard'}/${type}-to-video`, 'POST', 'Key qiniu-test'],
      [`${job}/status`, 'GET', 'Key qiniu-test'],
      [`${job}/status`, 'GET', 'Key qiniu-test'],
      [job, 'GET', 'Key qiniu-test'],
    ])
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      prompt: 'A sailboat',
      duration: '5',
      ...(input.type === 'text'
        ? { aspect_ratio: input.aspectRatio }
        : { image_url: input.imageUrl, tail_image_url: input.tailImageUrl }),
    })
  })

  it('treats a completed task with error detail as failed', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({
      status: 'COMPLETED',
      detail: { msg: 'Generation failed' },
    }))
    const client = createQiniuVideoClient({ apiKey: 'qiniu-test', fetch })
    const ticket = { requestId, statusUrl: `${job}/status`, resultUrl: job }
    expect(await client.getStatus(ticket)).toBe('failed')
    await expect(client.waitForResult(ticket)).rejects.toThrow('Video queue task failed')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
