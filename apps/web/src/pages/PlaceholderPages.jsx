import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { exportBackupData, importBackupData } from '../api/client.js'
import { todayInSP } from '../utils/dates.js'

export function VenderPage() {
  return (
    <main className="page-container">
      <h1 className="page-title">Vender</h1>
      <p className="page-description">Registre uma nova venda rapidamente.</p>
    </main>
  )
}

export function VendasPage() {
  return (
    <main className="page-container">
      <h1 className="page-title">Vendas</h1>
      <p className="page-description">Histórico de vendas realizadas.</p>
    </main>
  )
}

export function ResumoPage() {
  return (
    <main className="page-container">
      <h1 className="page-title">Resumo</h1>
      <p className="page-description">Acompanhe o fechamento do dia e do mês.</p>
    </main>
  )
}

export function MaisPage() {
  const fileInputRef = useRef(null)
  const noticeTimerRef = useRef(null)

  const [statusNotice, setStatusNotice] = useState('')
  const [error, setError] = useState('')
  const [pendingBackup, setPendingBackup] = useState(null)

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current)
      }
    }
  }, [])

  function showNotice(message) {
    setError('')
    setStatusNotice(message)
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current)
    }
    noticeTimerRef.current = setTimeout(() => {
      setStatusNotice('')
    }, 5000)
  }

  function handleExportBackup() {
    try {
      const backup = exportBackupData()
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `salgados-backup-${todayInSP()}.json`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      showNotice(
        `Backup exportado · ${backup.products.length} produtos e ${backup.sales.length} vendas`
      )
    } catch {
      setError('Não foi possível exportar o backup.')
    }
  }

  function handleChooseImportFile() {
    setError('')
    fileInputRef.current?.click()
  }

  async function handleFileSelected(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }

    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.sales)) {
        setError('Arquivo de backup inválido. Selecione um JSON exportado por este app.')
        return
      }
      setError('')
      setPendingBackup({
        raw: parsed,
        productsCount: parsed.products.length,
        salesCount: parsed.sales.length,
      })
    } catch {
      setError('Não foi possível ler o arquivo. Verifique se é um backup JSON válido.')
    }
  }

  function handleConfirmImport() {
    if (!pendingBackup) {
      return
    }
    try {
      const result = importBackupData(pendingBackup.raw)
      setPendingBackup(null)
      showNotice(
        `Backup importado · ${result.productsCount} produtos e ${result.salesCount} vendas`
      )
    } catch (err) {
      setPendingBackup(null)
      setError(err?.message || 'Não foi possível importar o backup.')
    }
  }

  return (
    <main className="page-container">
      <h1 className="page-title">Mais</h1>
      <p className="page-description">Opções e dados salvos neste aparelho.</p>

      {statusNotice && (
        <div role="status" className="sale-status-banner">
          {statusNotice}
        </div>
      )}

      {error && (
        <p role="alert" className="form-alert">
          {error}
        </p>
      )}

      <div className="options-list">
        <Link to="/produtos" className="option-item">
          <span className="option-item-label">Produtos</span>
          <span className="option-item-chevron" aria-hidden="true">
            ›
          </span>
        </Link>

        <button
          type="button"
          className="option-item option-item-btn"
          onClick={handleExportBackup}
        >
          <span className="option-item-label">Exportar backup (JSON)</span>
          <span className="option-item-chevron" aria-hidden="true">
            ↓
          </span>
        </button>

        <button
          type="button"
          className="option-item option-item-btn"
          onClick={handleChooseImportFile}
        >
          <span className="option-item-label">Importar backup (JSON)</span>
          <span className="option-item-chevron" aria-hidden="true">
            ↑
          </span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          onChange={handleFileSelected}
        />
      </div>

      {pendingBackup && (
        <div className="sheet-backdrop">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-backup-title"
            className="sheet-dialog"
          >
            <h2 id="import-backup-title" className="sheet-title">
              Substituir dados atuais?
            </h2>
            <p className="sheet-subtitle">
              Este backup contém {pendingBackup.productsCount}{' '}
              {pendingBackup.productsCount === 1 ? 'produto' : 'produtos'} e{' '}
              {pendingBackup.salesCount}{' '}
              {pendingBackup.salesCount === 1 ? 'venda' : 'vendas'}. Os dados atuais deste aparelho
              serão substituídos.
            </p>

            <div className="sheet-actions">
              <button type="button" className="btn-primary" onClick={handleConfirmImport}>
                Importar backup
              </button>
              <button
                type="button"
                className="btn-secondary btn-full"
                onClick={() => setPendingBackup(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
