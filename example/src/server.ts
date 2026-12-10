import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { handleAgent } from './server/agent'

export default createServerEntry({
  fetch(request, options) {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/copilotkit' || pathname.startsWith('/api/copilotkit/'))
      return handleAgent(request)
    return handler.fetch(request, options)
  },
})
