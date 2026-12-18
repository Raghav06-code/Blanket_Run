import { useEffect, useRef } from 'react'

export default function Sheet({ open, title, onClose, children }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  if (!open) return null

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby="sheet-title"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="sheet__handle" aria-hidden="true" />
      <div className="sheet__heading">
        <h2 id="sheet-title">{title}</h2>
        <button type="button" className="button button--quiet" onClick={() => dialogRef.current?.close()}>Close</button>
      </div>
      {children}
    </dialog>
  )
}
