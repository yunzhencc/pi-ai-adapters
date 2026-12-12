import type { JSX } from 'react'
import type { CreationMode } from '../model/creation-mode'
import type { ComposerState } from '../model/studio-state'
import { ActionIcon, Button, Group, Menu, Popover, ScrollArea, Text, TextInput, ThemeIcon } from '@mantine/core'
import { useRef, useState } from 'react'
import { maxGenerationReferences } from '@/shared/api'
import { videoCapabilities } from '@/shared/model'
import { documentFileAccept } from '../lib/upload-references'
import { creationModes, generationModes, modeKeys } from '../model/creation-mode'
import { ComposerIcon } from './composer-icon'
import { ComposerModeButton } from './composer-mode-button'
import { ComposerModeDropdown } from './composer-mode-dropdown'
import { ImageParameters } from './image-parameters'
import { InlineReferencePreview } from './inline-reference-preview'
import { VideoModeMenu, VideoParameters } from './video-parameters'

const commonImages = 'image/png,image/jpeg,image/webp'
const filePickerAccept = {
  agent: `${commonImages},${documentFileAccept}`,
  image: `${commonImages},image/gif,image/avif`,
  video: commonImages,
}
const uploadLabels = { agent: '上传附件', image: '上传参考图', video: '上传参考图' }

function CreationModeMenu({ mode, savedMode, disabled, onChange }: {
  mode: CreationMode
  savedMode: CreationMode | null
  disabled: boolean
  onChange: (mode: CreationMode) => void
}): JSX.Element {
  const selected = creationModes[mode]
  if (savedMode === 'agent') {
    return (
      <Group component="span" gap={4} wrap="nowrap" className="px-2 text-[13px]" aria-label="创作模式：Agent">
        <ComposerIcon name="agent" size={18} />
        Agent
      </Group>
    )
  }

  const options = savedMode === null
    ? modeKeys
    : generationModes
  return (
    <Menu position="top-start" width={200} radius={12} shadow="md" offset={8} alignItemsLabels="none">
      <Menu.Target>
        <ComposerModeButton
          className="min-w-[90px]! px-2!"
          aria-label={`创作模式：${selected}`}
          disabled={disabled}
          leftSection={<ComposerIcon name={mode} size={18} />}
          rightSection={<ComposerIcon name="chevron" size={12} />}
        >
          {selected}
        </ComposerModeButton>
      </Menu.Target>
      <ComposerModeDropdown label="创作模式">
        <Menu.RadioGroup value={mode}>
          {options.map(value => (
            <Menu.RadioItem
              key={value}
              value={value}
              closeMenuOnClick
              styles={{
                itemIndicator: { display: 'none' },
              }}
              rightSection={value === mode && <ComposerIcon name="check" size={16} />}
              onChange={() => onChange(value)}
            >
              <Group gap={8} wrap="nowrap">
                <ComposerIcon name={value} />
                {creationModes[value]}
              </Group>
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </ComposerModeDropdown>
    </Menu>
  )
}

export function StudioComposer({
  editor,
  mode,
  savedMode,
  restored,
  busy,
  hasText,
  inert,
  error,
  referenceCount,
  modelCatalog,
  model,
  image,
  video,
  changeMode,
  selectModel,
  addLocalFiles,
  send,
}: ComposerState): JSX.Element {
  const filePicker = useRef<HTMLInputElement>(null)
  const [videoUrl, setVideoUrl] = useState('')
  const supportsVideoEdit = mode === 'video' && videoCapabilities(video.model).modes.includes('edit')
  return (
    <div className="mx-auto w-[min(calc(100%_-_2*var(--gutter)),var(--column))] composer-wrap pb-[max(12px,env(safe-area-inset-bottom))]" inert={inert}>
      {error && <p className="m-0 mb-2 text-[#ffb4ae]" role="alert">{error}</p>}
      <form
        className="composer flex flex-col rounded-[20px] border border-solid border-white/12 bg-[linear-gradient(#242424cc,#1f1f1fcc)] px-2.5 pt-3 pb-2.5 shadow-[0_8px_16px_-4px_rgb(0_0_0/4%),0_2px_4px_rgb(0_0_0/4%)] backdrop-blur-[6px] [--control-size:32px]"
        onSubmit={(event) => {
          event.preventDefault()
          void send()
        }}
      >
        <ScrollArea.Autosize mah="30dvh" type="auto" scrollbarSize={6} scrollbars="y" classNames={{ content: 'block! min-w-0!' }}>
          <InlineReferencePreview editor={editor} />
        </ScrollArea.Autosize>
        {mode === 'video' && video.mode === 'start-end' && (
          <Text size="xs" c="dimmed" mx="xs">图片1为首帧，图片2为尾帧</Text>
        )}
        <div
          className="composer-tools mt-auto flex min-h-(--control-size) items-center gap-2 [@media(max-width:640px)]:data-[video]:flex-wrap [@media(max-width:360px)]:data-[image]:flex-wrap"
          data-video={mode === 'video' || undefined}
          data-image={mode === 'image' || undefined}
        >
          {restored && (mode !== 'video' || videoCapabilities(video.model).modes.includes('reference')) && (
            <>
              <input
                type="file"
                ref={filePicker}
                hidden
                multiple
                accept={supportsVideoEdit
                  ? `${filePickerAccept.video},video/mp4,video/quicktime,.mp4,.mov`
                  : filePickerAccept[mode]}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  event.target.value = ''
                  void addLocalFiles(files)
                }}
              />
              <ActionIcon
                type="button"
                variant="subtle"
                color="gray"
                radius={10}
                className="[--ai-size:var(--control-size)]! [@media(hover:hover)]:enabled:hover:bg-[#ffffff12]!"
                aria-label={supportsVideoEdit ? '上传参考图或源视频' : uploadLabels[mode]}
                title={supportsVideoEdit ? '上传参考图或源视频' : uploadLabels[mode]}
                disabled={busy || (mode !== 'agent' && referenceCount >= maxGenerationReferences && (!supportsVideoEdit || !!video.sourceVideo))}
                onMouseDown={event => event.preventDefault()}
                onClick={() => filePicker.current?.click()}
              >
                <ComposerIcon name="plus" size={18} />
              </ActionIcon>
            </>
          )}
          {restored && <CreationModeMenu mode={mode} savedMode={savedMode} disabled={busy} onChange={nextMode => void changeMode(nextMode)} />}
          {restored && (modelCatalog && model
            ? (
                <Menu
                  position="top-start"
                  width="min(400px, calc(100vw - 24px))"
                  radius={12}
                  shadow="md"
                  offset={8}
                  middlewares={{
                    size: { padding: 8 },
                    shift: { padding: 8 },
                    flip: { padding: 8 },
                  }}
                >
                  <Menu.Target>
                    <ComposerModeButton
                      className="model-trigger min-w-0! px-2! [@media(max-width:640px)]:[.composer-tools[data-video]_&]:max-w-[45%]"
                      classNames={{ label: 'min-w-0 text-ellipsis' }}
                      disabled={busy}
                      aria-label={`${creationModes[mode]} 模型：${model.id}`}
                      title={model.name}
                      leftSection={<ComposerIcon name="model" size={18} />}
                      rightSection={<ComposerIcon name="chevron" size={12} />}
                    >
                      {model.name}
                    </ComposerModeButton>
                  </Menu.Target>
                  <Menu.Dropdown
                    className="flex flex-col border-[#38393b]! bg-[#242526]! py-[5px]! ps-[5px]! pe-0!"
                    aria-label={`选择 ${creationModes[mode]} 模型`}
                  >
                    <Text component="div" className="shrink-0" size="sm" fw={600} c="inherit" px="sm" pt={12} pb={8}>
                      选择
                      {creationModes[mode]}
                      模型
                    </Text>
                    <Menu.Label className="shrink-0">{modelCatalog.provider}</Menu.Label>
                    <ScrollArea.Autosize className="min-h-0 max-h-[min(45dvh,360px)]" type="auto" scrollbarSize={6} scrollbars="y" offsetScrollbars="y">
                      <Menu.RadioGroup value={model.id} onChange={selectModel}>
                        {modelCatalog.models.map(item => (
                          <Menu.RadioItem
                            key={item.id}
                            value={item.id}
                            closeMenuOnClick
                            classNames={{
                              item: 'min-h-[34px] rounded-[7px]! px-2! text-[#eeede8]!',
                              itemIndicator: 'hidden!',
                              itemLabel: 'min-w-0',
                            }}
                            rightSection={item.id === model.id && <ComposerIcon name="check" size={16} />}
                          >
                            <div className="flex items-center gap-3">
                              <ThemeIcon size={36} radius={12} bg="rgb(255 255 255 / 8%)" c="inherit" className="shrink-0">
                                <ComposerIcon name="model" size={18} />
                              </ThemeIcon>
                              <Text size="sm" truncate title={item.id} className="min-w-0">{item.name}</Text>
                            </div>
                          </Menu.RadioItem>
                        ))}
                      </Menu.RadioGroup>
                    </ScrollArea.Autosize>
                  </Menu.Dropdown>
                </Menu>
              )
            : <Text size="xs" c="dimmed">本地演示</Text>)}
          {mode === 'image' && image && (
            <ImageParameters
              capabilities={image.capabilities}
              settings={image.settings}
              disabled={busy}
              onChange={image.onChange}
            />
          )}
          {mode === 'video' && (
            <>
              <VideoModeMenu disabled={busy} activeMode={video.mode} modes={video.modes} onChange={video.selectMode} />
              <VideoParameters model={video.model} settings={video.settings} mode={video.mode} disabled={busy} onChange={video.onChange} />
              {supportsVideoEdit && !video.sourceVideo && (
                <Popover position="top" shadow="md">
                  <Popover.Target>
                    <ComposerModeButton disabled={busy}>视频链接</ComposerModeButton>
                  </Popover.Target>
                  <Popover.Dropdown>
                    <TextInput label="源视频链接" placeholder="https://…" value={videoUrl} onChange={event => setVideoUrl(event.currentTarget.value)} />
                    <Button
                      type="button"
                      mt="xs"
                      disabled={!videoUrl.trim()}
                      onClick={() => {
                        video.addSourceVideo(videoUrl.trim())
                        setVideoUrl('')
                      }}
                    >
                      添加源视频
                    </Button>
                  </Popover.Dropdown>
                </Popover>
              )}
            </>
          )}
          <span className="flex-1" />
          <ActionIcon
            type="submit"
            size="md"
            radius="lg"
            className="size-(--control-size)! min-w-(--control-size)! min-h-(--control-size)! rounded-xl! border-0! bg-white! text-black! transition-[background-color,color] duration-[120ms] ease-[ease] enabled:hover:bg-[#ebebec]! disabled:bg-white/7! disabled:text-white/30!"
            aria-label="发送"
            title="发送（⌘/Ctrl + Enter）"
            disabled={!restored || !hasText || busy || (mode === 'video' && !video.mode)}
          >
            <ComposerIcon name="send" size={18} />
          </ActionIcon>
        </div>
      </form>
    </div>
  )
}
