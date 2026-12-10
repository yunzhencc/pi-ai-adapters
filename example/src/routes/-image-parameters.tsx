import type { JSX, ReactNode } from 'react'
import type { ImageCapabilities, ImageSettings } from '../image-settings'
import { Button, Popover } from '@mantine/core'

const fields = [
  { key: 'size', label: '分辨率' },
  { key: 'aspectRatio', label: '比例' },
  { key: 'count', label: '生成数量' },
] as const

function optionLabel(value: string | number): string {
  if (typeof value === 'number')
    return `${value} 张`
  return value === 'auto'
    ? '自动'
    : value
}

function RatioIcon({ ratio }: { ratio: string }): JSX.Element {
  if (ratio === 'auto' || ratio === 'adaptive')
    return <span className="image-ratio-icon" data-auto aria-hidden="true" />
  const [width, height] = ratio.split(':').map(Number)
  const max = Math.max(width, height)
  return (
    <span
      className="image-ratio-icon"
      style={{
        width: Math.max(6, 19 * width / max),
        height: Math.max(6, 19 * height / max),
      }}
      aria-hidden="true"
    />
  )
}

export function ParameterChoices<Value extends string | number>({ label, values, selected, disabled, ratio = false, format, onChange }: {
  label: string
  values: readonly Value[]
  selected: Value | undefined
  disabled: boolean
  ratio?: boolean
  format: (value: Value) => string
  onChange: (value: Value) => void
}): JSX.Element {
  return (
    <section aria-label={label}>
      <div className="image-parameter-label">{label}</div>
      <div className="image-parameter-options" data-ratio={ratio || undefined}>
        {values.map(value => (
          <Button
            key={value}
            type="button"
            variant="default"
            classNames={{ root: 'image-parameter-option', label: 'image-parameter-option-label' }}
            aria-pressed={value === selected}
            disabled={disabled || values.length === 1}
            onClick={() => onChange(value)}
          >
            {ratio && <RatioIcon ratio={String(value)} />}
            <span>{format(value)}</span>
          </Button>
        ))}
      </div>
    </section>
  )
}

export function ParameterPopover({ label, summary, ratio, disabled, children }: {
  label: string
  summary: string
  ratio: string
  disabled: boolean
  children: ReactNode
}): JSX.Element {
  return (
    <Popover position="top-start" width="min(352px, calc(100vw - 24px))" offset={10} trapFocus shadow="md" radius="lg" withinPortal>
      <Popover.Target>
        <Button type="button" variant="default" size="compact-md" className="mode image-parameter-trigger" disabled={disabled} aria-label={`${label} ${summary}`}>
          <RatioIcon ratio={ratio} />
          <span>{summary}</span>
          <span className="image-parameter-chevron" aria-hidden="true" />
        </Button>
      </Popover.Target>
      <Popover.Dropdown className="image-parameter-panel" aria-label={label}>
        <div className="image-parameter-groups">{children}</div>
      </Popover.Dropdown>
    </Popover>
  )
}

export function ImageParameters({ capabilities, settings, disabled, onChange }: {
  capabilities: ImageCapabilities
  settings: ImageSettings
  disabled: boolean
  onChange: (settings: ImageSettings) => void
}): JSX.Element {
  const summary = [settings.aspectRatio, settings.size, settings.count].map(optionLabel).join(' · ')
  return (
    <ParameterPopover label="生图参数" summary={summary} ratio={settings.aspectRatio} disabled={disabled}>
      {fields.map(({ key, label }) => (
        <ParameterChoices
          key={key}
          label={label}
          values={capabilities[key].values}
          selected={settings[key]}
          disabled={disabled}
          ratio={key === 'aspectRatio'}
          format={optionLabel}
          onChange={value => onChange({ ...settings, [key]: value })}
        />
      ))}
    </ParameterPopover>
  )
}
