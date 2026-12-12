import { createFileRoute } from '@tanstack/react-router'
import { getModelSettingsCatalog } from '@/server/media'
import { modelSettingsRequest } from '@/server/model-settings'

export const Route = createFileRoute('/api/model-settings')({
  server: {
    handlers: {
      GET: ({ request }) => modelSettingsRequest(request, getModelSettingsCatalog()),
      PUT: ({ request }) => modelSettingsRequest(request, getModelSettingsCatalog()),
    },
  },
})
