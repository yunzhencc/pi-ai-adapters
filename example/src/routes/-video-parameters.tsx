import type { JSX } from 'react'
import type { VideoModelId, VideoSettings } from '../video-settings'
import { Button, Menu } from '@mantine/core'
import { videoCapabilities } from '../video-settings'
import { ParameterChoices, ParameterPopover } from './-image-parameters'

const modes = ['文生视频', '全能参考', '首尾帧', '视频编辑', '视频续写'] as const

export function VideoModeMenu({ disabled, referenceMode, onTextMode }: { disabled: boolean, referenceMode: boolean, onTextMode: () => void }): JSX.Element {
  const activeMode = referenceMode ? modes[1] : modes[0]
  return (
    <Menu position="top-start" width={166} offset={8}>
      <Menu.Target>
        <Button type="button" variant="default" size="compact-md" className="mode video-mode-trigger" disabled={disabled} aria-label={`视频生成模式：${activeMode}`}>
          {activeMode}
          <span className="image-parameter-chevron" aria-hidden="true" />
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="mode-dropdown" aria-label="视频生成模式">
        <Menu.Label>视频生成模式</Menu.Label>
        <Menu.RadioGroup value={activeMode}>
          {modes.map(mode => (
            <Menu.RadioItem
              key={mode}
              value={mode}
              disabled={mode !== modes[0] && mode !== activeMode}
              onClick={mode === modes[0] && referenceMode
                ? onTextMode
                : undefined}
            >
              {mode}
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Dropdown>
    </Menu>
  )
}

function ratioLabel(ratio: string): string {
  return ratio === 'adaptive'
    ? '自适应'
    : ratio
}

export function VideoParameters({ model, settings, disabled, onChange }: {
  model: VideoModelId
  settings: VideoSettings
  disabled: boolean
  onChange: (settings: VideoSettings) => void
}): JSX.Element {
  const capabilities = videoCapabilities(model)
  const summary = [
    ratioLabel(settings.aspectRatio),
    settings.resolution,
    `${settings.duration}s`,
    `${settings.count} 个`,
    settings.audio === undefined
      ? undefined
      : settings.audio ? '有声' : '无声',
  ].filter(Boolean).join(' · ')

  return (
    <ParameterPopover label="视频参数" summary={summary} ratio={settings.aspectRatio} disabled={disabled}>
      <ParameterChoices label="比例" values={capabilities.ratios} selected={settings.aspectRatio} disabled={disabled} ratio format={ratioLabel} onChange={aspectRatio => onChange({ ...settings, aspectRatio })} />
      {capabilities.resolutions.length > 0 && (
        <ParameterChoices label="清晰度" values={capabilities.resolutions} selected={settings.resolution} disabled={disabled} format={value => value} onChange={resolution => onChange({ ...settings, resolution })} />
      )}
      {capabilities.durations.length > 2
        ? (
            <label className="video-duration">
              <span className="image-parameter-label">视频时长</span>
              <output>
                {settings.duration}
                s
              </output>
              <input
                type="range"
                min={capabilities.durations[0]}
                max={capabilities.durations.at(-1)}
                value={settings.duration}
                disabled={disabled}
                aria-label="视频时长"
                aria-valuetext={`${settings.duration} 秒`}
                onChange={event => onChange({
                  ...settings,
                  duration: Number(event.currentTarget.value),
                })}
              />
            </label>
          )
        : <ParameterChoices label="视频时长" values={capabilities.durations} selected={settings.duration} disabled={disabled} format={value => `${value}s`} onChange={duration => onChange({ ...settings, duration })} />}
      {capabilities.audio && (
        <ParameterChoices label="生成音频" values={['开启', '关闭']} selected={settings.audio ? '开启' : '关闭'} disabled={disabled} format={value => value} onChange={value => onChange({ ...settings, audio: value === '开启' })} />
      )}
      <ParameterChoices label="生成数量" values={capabilities.counts} selected={settings.count} disabled={disabled} format={value => `${value} 个`} onChange={count => onChange({ ...settings, count })} />
    </ParameterPopover>
  )
}
