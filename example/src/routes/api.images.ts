import { createFileRoute } from '@tanstack/react-router'
import { generateMedia, serveMedia } from '../server/media'

export const Route = createFileRoute('/api/images')({
  server: {
    handlers: {
      GET: ({ request }) => serveMedia(request),
      POST: ({ request }) => generateMedia(request),
    },
  },
})
