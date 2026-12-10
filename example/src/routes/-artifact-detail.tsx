import type { JSX, KeyboardEvent } from 'react'
import type { ArtifactPreview } from '../generation-record'
import { ActionIcon, Button, CopyButton, Tooltip } from '@mantine/core'
import { useEffect, useRef } from 'react'
import { artifactUrl, generationSummary } from '../generation-record'
import { RecordIcon } from './-generation-card'

function fitDetailImage(image: HTMLImageElement | null): (() => void) | undefined {
  const container = image?.parentElement
  if (!image || !container)
    return

  const fit = (): void => {
    const { naturalWidth, naturalHeight } = image
    if (!naturalWidth || !naturalHeight)
      return
    const { width, height } = container.getBoundingClientRect()
    const fitScale = Math.min(width / naturalWidth, height / naturalHeight)
    const shortSideScale = 0.8 * Math.min(width, height) / Math.min(naturalWidth, naturalHeight)
    const scale = fitScale >= 1
      ? 1
      : Math.min(fitScale, shortSideScale)
    image.style.width = `${naturalWidth * scale}px`
  }

  fit()
  image.addEventListener('load', fit)
  const observer = new ResizeObserver(fit)
  observer.observe(container)
  return () => {
    observer.disconnect()
    image.removeEventListener('load', fit)
  }
}

export function ArtifactDetail({ preview, onSelect, onClose }: {
  preview: ArtifactPreview
  onSelect: (index: number) => void
  onClose: () => void
}): JSX.Element {
  const { artifacts, index, details, prompt } = preview
  const artifact = artifacts[index]
  const picture = artifact.mode === 'image'
  const kind = picture ? '图片' : '视频'
  const closeRef = useRef<HTMLButtonElement>(null)
  const tags = details
    ? generationSummary(details.input).split(' · ')
    : []
  const references = details?.input.references ?? []
  const url = artifactUrl(artifact)

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  function select(next: number): void {
    if (next >= 0 && next < artifacts.length)
      onSelect(next)
  }

  function keyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.target instanceof HTMLMediaElement)
      return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      select(index + (event.key === 'ArrowLeft'
        ? -1
        : 1))
    }
  }

  return (
    <section className="artifact-detail" aria-label="作品详情" onKeyDownCapture={keyDown}>
      <div className="artifact-detail-stage">
        {artifacts.length > 1 && (
          <div className="artifact-detail-navigation" aria-label="切换同批产物">
            <ActionIcon type="button" variant="subtle" color="gray" aria-label="上一个产物" disabled={index === 0} onClick={() => select(index - 1)}>‹</ActionIcon>
            <span aria-live="polite">
              {index + 1}
              {' '}
              /
              {' '}
              {artifacts.length}
            </span>
            <ActionIcon type="button" variant="subtle" color="gray" aria-label="下一个产物" disabled={index === artifacts.length - 1} onClick={() => select(index + 1)}>›</ActionIcon>
          </div>
        )}
        <div className="artifact-detail-media">
          {picture
            ? <img key={artifact.file} ref={fitDetailImage} src={url} alt={`生成的图片 ${index + 1}`} />
            : <video key={artifact.file} src={url} controls playsInline autoPlay aria-label={`生成的视频 ${index + 1}`} />}
        </div>
      </div>
      <aside className="artifact-detail-info" aria-label="产物信息">
        <header>
          <h2>
            {kind}
            详情
          </h2>
          <Tooltip label="关闭">
            <ActionIcon ref={closeRef} type="button" size={32} radius="xl" variant="subtle" color="gray" aria-label="关闭作品详情" onClick={onClose}>×</ActionIcon>
          </Tooltip>
        </header>
        <div className="artifact-detail-info-body">
          <div className="artifact-detail-info-label">
            <span>生成信息</span>
            {prompt && (
              <CopyButton value={prompt}>
                {({ copied, copy }) => (
                  <Tooltip label={copied ? '已复制' : '复制'}>
                    <ActionIcon type="button" size={24} variant="subtle" color="gray" aria-label={copied ? '已复制' : '复制'} onClick={copy}>
                      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                        <rect x="8" y="8" width="12" height="12" rx="2" />
                        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
                      </svg>
                    </ActionIcon>
                  </Tooltip>
                )}
              </CopyButton>
            )}
          </div>
          {prompt && <p className="artifact-detail-prompt">{prompt}</p>}
          {details && (
            <div className="artifact-detail-tags" aria-label="模型与生成参数">
              <span>
                <RecordIcon name="model" size={16} />
                {details.modelName}
              </span>
              {tags.map((tag, tagIndex) => <span key={`${tag}:${tagIndex}`}>{tag}</span>)}
            </div>
          )}
          {references.length > 0 && (
            <div className="artifact-detail-references" aria-label="参考图片">
              {references.map((file, referenceIndex) => (
                <img key={file} src={artifactUrl({ file, mode: 'image' })} alt={`参考图 ${referenceIndex + 1}`} loading="lazy" />
              ))}
            </div>
          )}
        </div>
        <footer>
          <Button
            component="a"
            href={url}
            download={artifact.file}
            fullWidth
            color="gray.1"
            c="dark.9"
            radius={10}
            aria-label={`下载${kind}`}
            leftSection={<RecordIcon name="download" size={18} />}
          >
            下载
          </Button>
        </footer>
      </aside>
    </section>
  )
}
