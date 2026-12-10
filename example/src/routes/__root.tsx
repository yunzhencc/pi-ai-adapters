import type { JSX, ReactNode } from 'react'
import { ColorSchemeScript, createTheme, mantineHtmlProps, MantineProvider, Tooltip } from '@mantine/core'
import mantineStyles from '@mantine/core/styles.css?url'
import { createRootRoute, HeadContent, Scripts } from '@tanstack/react-router'
import styles from '../styles.css?url'

const theme = createTheme({
  components: {
    Tooltip: Tooltip.extend({
      classNames: { tooltip: 'app-tooltip' },
      defaultProps: {
        position: 'top',
        withArrow: false,
        events: { hover: true, focus: true, touch: false },
      },
    }),
  },
})

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Pi Agent' },
    ],
    links: [
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      { rel: 'stylesheet', href: mantineStyles },
      { rel: 'stylesheet', href: styles },
    ],
  }),
  shellComponent: Document,
})

function Document({ children }: { children: ReactNode }): JSX.Element {
  return (
    <html lang="zh-CN" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript forceColorScheme="dark" />
        <HeadContent />
      </head>
      <body>
        <MantineProvider theme={theme} forceColorScheme="dark">{children}</MantineProvider>
        <Scripts />
      </body>
    </html>
  )
}
