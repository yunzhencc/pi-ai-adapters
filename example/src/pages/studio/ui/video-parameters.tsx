import type { JSX } from 'react'
import type { VideoMode, VideoModelId, VideoSettings } from '@/shared/model'
import { Menu, Tooltip } from '@mantine/core'
import { videoCapabilities, videoModeLabels } from '@/shared/model'
import { ComposerModeButton, ParameterChevron } from './composer-mode-button'
import { ComposerModeDropdown } from './composer-mode-dropdown'
import { ParameterChoices, ParameterPopover } from './image-parameters'

export function VideoModeMenu({ disabled, activeMode, modes, onChange }: {
  disabled: boolean
  activeMode?: VideoMode
  modes: { mode: VideoMode, reason?: string }[]
  onChange: (mode: VideoMode) => void
}): JSX.Element {
  const label = activeMode ? videoModeLabels[activeMode] : '选择视频模式'
  return (
    <Menu position="top-start" width={180} offset={8}>
      <Menu.Target>
        <ComposerModeButton className="min-w-0! px-2!" classNames={{ label: 'gap-2' }} disabled={disabled} aria-label={`视频生成模式：${label}`}>
          {label}
          <ParameterChevron />
        </ComposerModeButton>
      </Menu.Target>
      <ComposerModeDropdown label="视频生成模式">
        <Menu.RadioGroup value={activeMode ?? ''}>
          {modes.map(({ mode, reason }) => (
            <Tooltip key={mode} label={reason} disabled={!reason} position="right">
              <Menu.RadioItem
                value={mode}
                data-disabled={!!reason || undefined}
                aria-disabled={!!reason}
                onClick={(event) => {
                  if (reason)
                    event.preventDefault()
                  else
                    onChange(mode)
                }}
              >
                {videoModeLabels[mode]}
              </Menu.RadioItem>
            </Tooltip>
          ))}
        </Menu.RadioGroup>
      </ComposerModeDropdown>
    </Menu>
  )
}

function ratioLabel(ratio: string): string {
  return ratio === 'adaptive'
    ? '自适应'
    : ratio
}

export function VideoParameters({ model, settings, disabled, onChange, mode }: {
  model: VideoModelId
  mode?: VideoMode
  settings: VideoSettings
  disabled: boolean
  onChange: (settings: VideoSettings) => void
}): JSX.Element {
  const capabilities = videoCapabilities(model)
  const editsVideo = mode === 'edit'
  const usesRatio = !editsVideo && mode !== 'image' && mode !== 'start-end'
  const summary = [
    usesRatio
      ? ratioLabel(settings.aspectRatio)
      : undefined,
    settings.resolution,
    editsVideo
      ? undefined
      : `${settings.duration}s`,
    `${settings.count} 个`,
    settings.audio === undefined
      ? undefined
      : settings.audio ? '有声' : '无声',
  ].filter(Boolean).join(' · ')

  return (
    <ParameterPopover label="视频参数" summary={summary} ratio={settings.aspectRatio} disabled={disabled}>
      {usesRatio && <ParameterChoices label="比例" values={capabilities.ratios} selected={settings.aspectRatio} disabled={disabled} ratio format={ratioLabel} onChange={aspectRatio => onChange({ ...settings, aspectRatio })} />}
      {capabilities.resolutions.length > 0 && (
        <ParameterChoices label="清晰度" values={capabilities.resolutions} selected={settings.resolution} disabled={disabled} format={value => value} onChange={resolution => onChange({ ...settings, resolution })} />
      )}
      {!editsVideo && (capabilities.durations.length > 2
        ? (
            <label className="grid grid-cols-[1fr_auto] items-baseline gap-x-2">
              <span className="mb-2 px-1 py-[3px] text-[13px]/5 font-medium">视频时长</span>
              <output className="text-[12px] text-[#bbb]">
                {settings.duration}
                s
              </output>
              <input
                type="range"
                className="col-span-full m-0 w-full cursor-pointer accent-[#e7e7e7]"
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
        : <ParameterChoices label="视频时长" values={capabilities.durations} selected={settings.duration} disabled={disabled} format={value => `${value}s`} onChange={duration => onChange({ ...settings, duration })} />)}
      {capabilities.audio && (
        <ParameterChoices label="生成音频" values={['开启', '关闭']} selected={settings.audio ? '开启' : '关闭'} disabled={disabled} format={value => value} onChange={value => onChange({ ...settings, audio: value === '开启' })} />
      )}
      <ParameterChoices label="生成数量" values={capabilities.counts} selected={settings.count} disabled={disabled} format={value => `${value} 个`} onChange={count => onChange({ ...settings, count })} />
    </ParameterPopover>
  )
}
