import { createFileRoute } from '@tanstack/react-router'
import { generateMedia, serveMedia } from '../server/media'

export const Route = createFileRoute('/api/videos')({
  server: {
    handlers: {
      GET: ({ request }) => serveMedia(request, 'video'),
      POST: ({ request }) => generateMedia(request, 'video'),
    },
  },
})
