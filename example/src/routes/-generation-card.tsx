import type { CSSProperties, JSX } from 'react'
import type { ArtifactPreview, GenerationArtifact, GenerationDetails } from '../generation-record'
import { ActionIcon, Group, Tooltip } from '@mantine/core'
import { useEffect, useId, useRef, useState } from 'react'
import { artifactUrl, generationSummary } from '../generation-record'

const paths = {
  model: 'M4 8v9m5-13v16m6-13v9m5-11v14',
  edit: 'M4 16.4 15.9 4.5a1.8 1.8 0 0 1 2.6 0l1 1a1.8 1.8 0 0 1 0 2.6L7.6 20H4v-3.6ZM14.5 5.9l3.6 3.6M11 20h8.5',
  retry: 'M19.5 4.5v5h-5m5-.2a7.7 7.7 0 0 0-13-3.1M4.5 19.5v-5h5m-5 .2a7.7 7.7 0 0 0 13 3.1',
  quote: 'M16 12c0-2-1.6-3.5-3.5-3.5A3.5 3.5 0 1 0 16 12v1.4a2 2 0 0 0 4 0V12a8 8 0 1 0-3.4 6.6',
  download: 'M12 3v12m-4-4 4 4 4-4M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4',
}

export function RecordIcon({ name, size = 17 }: { name: keyof typeof paths, size?: number }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}

function GenerationHeading({ prompt, model, summary, parameterTitle }: {
  prompt: string
  model?: string
  summary: string
  parameterTitle?: string
}): JSX.Element {
  const id = useId()
  const measureRef = useRef<HTMLSpanElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    const probe = measureRef.current
    if (!probe)
      return
    const measure = (): void => setOverflow(probe.scrollHeight - probe.clientHeight > 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(probe)
    return () => observer.disconnect()
  }, [prompt])

  const metadata = (
    <span className="generation-meta">
      <span className="generation-model">
        {model && <RecordIcon name="model" size={12} />}
        <span title={model}>{model ?? '模型未记录'}</span>
      </span>
      <span className="generation-settings" title={parameterTitle}>{summary}</span>
    </span>
  )
  return (
    <header className="generation-card-header">
      <span ref={measureRef} className="generation-prompt generation-prompt-clamp generation-prompt-measure" aria-hidden="true">{prompt}</span>
      <span
        id={id}
        className={`generation-prompt${overflow && !expanded
          ? ' generation-prompt-clamp'
          : ''}`}
      >
        {prompt}
      </span>
      {overflow
        ? (
            <div className="generation-heading-footer">
              {metadata}
              <button type="button" className="generation-prompt-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>
                {expanded ? '收起' : '展开'}
              </button>
            </div>
          )
        : metadata}
    </header>
  )
}

const defaultImageRatio = 16 / 9

function imageRatioStyle(ratio: number): CSSProperties {
  return { 'aspectRatio': ratio, '--artifact-ratio': ratio } as CSSProperties
}

function requestedRatio(value?: string): number | undefined {
  const [width, height] = value?.split(':').map(Number) ?? []
  if (width > 0 && height > 0 && Number.isFinite(width / height))
    return width / height
}

export function GenerationCard({ prompt, details, artifacts, pending, error, disabled, onEdit, onRetry, onPreview, onQuote, quoteUnavailable }: {
  prompt: string
  details?: GenerationDetails
  artifacts: readonly GenerationArtifact[]
  pending?: boolean
  error?: string
  disabled?: boolean
  onEdit?: () => void
  onRetry?: () => void
  onPreview?: (preview: ArtifactPreview, trigger: HTMLButtonElement) => void
  onQuote?: (file: string) => void
  quoteUnavailable?: string
}): JSX.Element {
  const [imageRatios, setImageRatios] = useState<ReadonlyMap<string, number>>(() => new Map())
  const [legacyMedia, setLegacyMedia] = useState<{ width: number, height: number, duration?: number }>()
  const mode = details?.input.mode ?? artifacts[0]?.mode
  const kind = mode === 'video'
    ? '视频'
    : '图片'
  const expected = details?.input.settings.count ?? artifacts.length
  const missing = Math.max(0, expected - artifacts.length)
  const ratio = details?.input.settings.aspectRatio?.replace(':', ' / ')
  const imageLayout = mode === 'image'
  const explicitImageRatio = imageLayout
    ? requestedRatio(details?.input.settings.aspectRatio)
    : undefined
  const placeholders = pending
    ? expected
    : imageLayout && !error
      ? 0
      : missing
  const resultCount = artifacts.length + placeholders
  const summary = details
    ? generationSummary(details.input)
    : [
        legacyMedia && `${legacyMedia.width}×${legacyMedia.height}`,
        legacyMedia?.duration && `${Number(legacyMedia.duration.toFixed(1))}s`,
        `${artifacts.length}×`,
      ].filter(Boolean).join(' · ')

  return (
    <article className="generation-card" aria-label={`${kind}生成记录`}>
      <GenerationHeading
        key={prompt}
        prompt={prompt}
        model={details?.modelName}
        summary={summary}
        parameterTitle={!details && legacyMedia
          ? '首个产物的实际尺寸和时长'
          : undefined}
      />
      <div className="generation-artifacts" data-multiple={resultCount > 1 || undefined} data-image-layout={imageLayout || undefined} data-single={resultCount === 1 || undefined}>
        {artifacts.map((artifact, index) => {
          const url = artifactUrl(artifact)
          const readLegacyMedia = !details && index === 0
          const picture = artifact.mode === 'image'
          const displayRatio = explicitImageRatio ?? imageRatios.get(artifact.file) ?? defaultImageRatio
          const title = `预览生成${artifact.mode === 'image'
            ? '图片'
            : '视频'} ${index + 1}`
          return (
            <div
              className="generation-artifact"
              key={artifact.file}
              style={picture
                ? imageRatioStyle(displayRatio)
                : undefined}
              data-fixed-ratio={(picture && explicitImageRatio !== undefined) || undefined}
            >
              <button className="generation-preview" type="button" onClick={event => onPreview?.({ prompt, details, artifacts, index }, event.currentTarget)} aria-label={title}>
                {artifact.mode === 'image'
                  ? (
                      <img
                        src={url}
                        alt="生成的图片"
                        loading="lazy"
                        onLoad={({ currentTarget }) => {
                          const { naturalWidth: width, naturalHeight: height } = currentTarget
                          if (!explicitImageRatio && width > 0 && height > 0)
                            setImageRatios(previous => new Map(previous).set(artifact.file, width / height))
                          if (readLegacyMedia)
                            setLegacyMedia({ width, height })
                        }}
                      />
                    )
                  : (
                      <video
                        src={`${url}#t=0.001`}
                        muted
                        loop
                        playsInline
                        preload="metadata"
                        aria-label="生成的视频"
                        onLoadedMetadata={readLegacyMedia
                          ? ({ currentTarget }) => {
                              const { videoWidth, videoHeight, duration } = currentTarget
                              if (videoWidth > 0 && videoHeight > 0) {
                                setLegacyMedia({
                                  width: videoWidth,
                                  height: videoHeight,
                                  duration: Number.isFinite(duration)
                                    ? duration
                                    : undefined,
                                })
                              }
                            }
                          : undefined}
                        onMouseEnter={event => void event.currentTarget.play().catch(() => {})}
                        onMouseLeave={event => event.currentTarget.pause()}
                      />
                    )}
              </button>
              <span className="generation-ai-label">AI 生成</span>
              <div className="generation-artifact-actions">
                <Tooltip
                  label={artifact.mode === 'video'
                    ? '暂不支持引用本地视频'
                    : quoteUnavailable ?? '引用到对话'}
                >
                  <ActionIcon
                    type="button"
                    className="artifact-action"
                    size={32}
                    aria-label={`引用${artifact.mode === 'image'
                      ? '图片'
                      : '视频'} ${index + 1} 到对话`}
                    aria-disabled={artifact.mode === 'video' || !onQuote || !!quoteUnavailable}
                    onClick={() => {
                      if (artifact.mode === 'image' && !quoteUnavailable)
                        onQuote?.(artifact.file)
                    }}
                  >
                    <RecordIcon name="quote" />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label="下载">
                  <ActionIcon component="a" className="artifact-action" size={32} href={url} download={artifact.file} aria-label={`下载${kind} ${index + 1}`}>
                    <RecordIcon name="download" />
                  </ActionIcon>
                </Tooltip>
              </div>
            </div>
          )
        })}
        {Array.from({ length: placeholders }, (_item, index) => (
          <div
            className="generation-placeholder"
            data-image-pending={(pending && imageLayout) || undefined}
            key={index}
            style={imageLayout
              ? imageRatioStyle(explicitImageRatio ?? defaultImageRatio)
              : {
                  aspectRatio: ratio?.includes('/')
                    ? ratio
                    : '16 / 9',
                }}
          >
            {pending && imageLayout
              ? (
                  <span
                    className="generation-placeholder-label"
                    role={index === 0
                      ? 'status'
                      : undefined}
                    aria-hidden={index > 0 || undefined}
                  >
                    生成中
                  </span>
                )
              : pending
                ? '生成中…'
                : '生成失败'}
          </div>
        ))}
      </div>
      {pending && !imageLayout && (
        <p className="generation-status" role="status">
          正在生成
          {kind}
          …
        </p>
      )}
      {error && <p className="generation-status" role="alert">{error}</p>}
      {!pending && !error && missing > 0 && (
        <p className="generation-status" role="status">
          已生成
          {artifacts.length}
          /
          {expected}
          {' '}
          项
        </p>
      )}
      {!pending && (onEdit || onRetry) && (
        <Group className="generation-actions" gap={2} aria-label="生成记录操作">
          {onEdit && (
            <Tooltip label="编辑">
              <ActionIcon type="button" className="generation-history-action" variant="subtle" color="gray" aria-label="编辑" disabled={disabled} onClick={onEdit}><RecordIcon name="edit" size={14} /></ActionIcon>
            </Tooltip>
          )}
          {onRetry && (
            <Tooltip label="重新生成">
              <ActionIcon type="button" className="generation-history-action" variant="subtle" color="gray" aria-label="重新生成" disabled={disabled} onClick={onRetry}><RecordIcon name="retry" size={14} /></ActionIcon>
            </Tooltip>
          )}
        </Group>
      )}

    </article>
  )
}
