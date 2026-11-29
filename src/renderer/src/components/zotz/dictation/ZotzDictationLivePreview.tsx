import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAppStore } from '@/store'
import { pluginFontFamilyWhenLoaded } from '@/store/plugins/appearance/plugin-fonts'
import { buildFontFamily } from '../../../../../shared/monospace-font-family'
import { appendDictationText } from '../../../../../shared/speech/dictation/dictation-transcript-spacing'
import {
  readZotzDictationPreviewBox,
  zotzDictationPreviewField,
  zotzDictationPreviewTextField,
  type ZotzDictationPreviewBox
} from './zotz-dictation-preview-geometry'
import { useZotzDictationPreviewTarget } from './zotz-dictation-preview-target'

const DICTATING_ATTRIBUTE = 'data-zotz-dictating'
// Tiptap's placeholder is a ::before on the empty paragraph; text fields use ::placeholder.
const HIDE_FIELD_PLACEHOLDER_CSS = `[${DICTATING_ATTRIBUTE}] p.is-editor-empty::before,[${DICTATING_ATTRIBUTE}][data-placeholder]::before{visibility:hidden}[${DICTATING_ATTRIBUTE}]::placeholder,[${DICTATING_ATTRIBUTE}] textarea::placeholder{color:transparent}`

/**
 * Draws the words being dictated at the caret of the field they will land in, wrapping like typed
 * text, until they are inserted for real. Nothing is written into the field before then, so undo and
 * typing alongside keep working.
 */
export function ZotzDictationLivePreview(): React.JSX.Element | null {
  const current = useZotzDictationPreviewTarget((s) => s.current)
  const liveText = useAppStore((s) => s.liveText)
  const dictating = useAppStore(
    (s) => s.dictationState === 'listening' || s.dictationState === 'stopping'
  )
  const tentative = liveText.tentative.trim()
  const text = current?.holding ? appendDictationText(liveText.committed, tentative) : tentative
  const visible = dictating && current !== null && text !== ''
  const terminalFontFamily = useAppStore((s) => s.settings?.terminalFontFamily)
  const terminalFontSize = useAppStore((s) => s.settings?.terminalFontSize ?? 13)
  const terminalFontWeight = useAppStore((s) => s.settings?.terminalFontWeight ?? 400)
  const [box, setBox] = useState<ZotzDictationPreviewBox | null>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const textField = visible && current ? zotzDictationPreviewTextField(current.target) : null
  const fieldPadding = useRef<{ field: HTMLElement; base: number } | null>(null)

  useLayoutEffect(() => {
    if (!visible || !current) {
      setBox(null)
      return
    }
    const terminalFont = {
      fontFamily: buildFontFamily(pluginFontFamilyWhenLoaded(terminalFontFamily ?? '')),
      fontSize: terminalFontSize,
      fontWeight: terminalFontWeight
    }
    const measure = (): void => setBox(readZotzDictationPreviewBox(current.target, terminalFont))
    measure()
    // The field growing for the preview moves its caret without a window resize.
    const resized = new ResizeObserver(measure)
    if (textField) {
      resized.observe(textField)
    }
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      resized.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [visible, current, text, textField, terminalFontFamily, terminalFontSize, terminalFontWeight])

  // Room for the preview's wrapped lines: bottom padding grows the field up to its max height, then scrolls it.
  // Not a textarea: its rows set its height, so padding would only make it taller.
  const growingField = textField instanceof HTMLTextAreaElement ? null : textField
  useLayoutEffect(() => {
    if (!growingField) {
      return
    }
    const inline = growingField.style.paddingBottom
    fieldPadding.current = {
      field: growingField,
      base: Number.parseFloat(getComputedStyle(growingField).paddingBottom) || 0
    }
    return () => {
      growingField.style.paddingBottom = inline
      fieldPadding.current = null
    }
  }, [growingField])

  useLayoutEffect(() => {
    const padding = fieldPadding.current
    const preview = previewRef.current
    if (!padding || !preview || !box) {
      return
    }
    const height = preview.offsetHeight
    // The first line shares the caret's line, which the field already has.
    const firstLine = Number.parseFloat(getComputedStyle(preview).lineHeight) || height
    const reserved = `${padding.base + Math.max(0, height - firstLine)}px`
    if (padding.field.style.paddingBottom !== reserved) {
      padding.field.style.paddingBottom = reserved
    }
    // Keep the newest words in view, as typing keeps the caret in view.
    const overflow = box.top - box.clip.top + height - padding.field.clientHeight
    if (overflow > 0.5) {
      padding.field.scrollTop += overflow
    }
  }, [box])

  // An empty field's placeholder sits where the preview is drawn; hide it (keeping its layout) meanwhile.
  useLayoutEffect(() => {
    const field = visible && current ? zotzDictationPreviewField(current.target) : null
    field?.setAttribute(DICTATING_ATTRIBUTE, '')
    return () => field?.removeAttribute(DICTATING_ATTRIBUTE)
  }, [visible, current])

  if (!visible || !box) {
    return null
  }
  return createPortal(
    <>
      <style>{HIDE_FIELD_PLACEHOLDER_CSS}</style>
      <div
        aria-hidden
        className="pointer-events-none fixed z-50 overflow-hidden"
        style={{
          left: box.clip.left,
          top: box.clip.top,
          width: box.clip.width,
          height: box.clip.height
        }}
      >
        <div
          ref={previewRef}
          data-zotz-dictation-preview=""
          className="absolute whitespace-pre-wrap break-words text-muted-foreground"
          style={{
            left: box.left - box.clip.left,
            top: box.top - box.clip.top,
            width: box.width,
            textIndent: box.indent,
            fontFamily: box.fontFamily,
            fontSize: box.fontSize,
            fontWeight: box.fontWeight,
            lineHeight: box.lineHeight,
            letterSpacing: box.letterSpacing
          }}
        >
          {box.needsSpace ? ` ${text}` : text}
        </div>
      </div>
    </>,
    document.body
  )
}
