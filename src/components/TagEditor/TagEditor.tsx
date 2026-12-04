import { useState } from 'react'
import { X } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { addTag, listTags, MAX_TAG_LENGTH, MAX_TAGS, removeTag, type TagMap } from '../../lib/studio/tags'

/** Add or remove tags on the staged tracks. Changes apply immediately. */
export default function TagEditorModal({
  trackIds,
  tags,
  onChange,
  onClose,
}: {
  trackIds: string[]
  tags: TagMap
  onChange: (next: TagMap) => void
  onClose: () => void
}) {
  const t = useT()
  const [name, setName] = useState('')
  const all = listTags(tags)
  const onSelection = new Map(listTags(Object.fromEntries(trackIds.map((id) => [id, tags[id] ?? []]))).map((x) => [x.name.toLowerCase(), x.count]))
  const full = all.length >= MAX_TAGS && !all.some((x) => x.name.toLowerCase() === name.trim().toLowerCase())

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="tag-editor-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="tag-editor-title">
            {t('tagSelected')} ({trackIds.length})
          </h2>
          <button className="modal-close" onClick={onClose} aria-label={t('done')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <form
            className="tag-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim() || full) return
              onChange(addTag(tags, trackIds, name))
              setName('')
            }}
          >
            <input
              className="source-input"
              aria-label={t('tagName')}
              placeholder={t('tagName')}
              value={name}
              maxLength={MAX_TAG_LENGTH}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            <button className="button button-accent" type="submit" disabled={!name.trim() || full}>
              {t('addTag')}
            </button>
          </form>
          {full && name.trim() && <p role="alert">{t('tagLimit')}</p>}

          {all.length > 0 && (
            <ul className="compare-list">
              {all.map((tag) => {
                const count = onSelection.get(tag.name.toLowerCase()) ?? 0
                return (
                  <li key={tag.name} className="tag-row">
                    <span>
                      {tag.name} <small>{count}/{trackIds.length}</small>
                    </span>
                    <button
                      className="button button-light"
                      disabled={count === trackIds.length}
                      aria-label={`${t('addTag')}: ${tag.name}`}
                      onClick={() => onChange(addTag(tags, trackIds, tag.name))}
                    >
                      +
                    </button>
                    <button
                      className="button button-light"
                      disabled={!count}
                      aria-label={`${t('removeTag')}: ${tag.name}`}
                      onClick={() => onChange(removeTag(tags, trackIds, tag.name))}
                    >
                      −
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <div className="modal-footer">
          <button className="button button-light" onClick={onClose}>
            {t('done')}
          </button>
        </div>
      </div>
    </div>
  )
}
