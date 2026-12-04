import { beforeEach, describe, expect, it } from 'vitest'
import {
  PRODUCTS_STORAGE_KEY,
  SALES_STORAGE_KEY,
  exportBackupData,
  importBackupData,
  request,
} from './client.js'

function createMemoryStorage() {
  const store = new Map()
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem(key, value) {
      store.set(key, String(value))
    },
    removeItem(key) {
      store.delete(key)
    },
    clear() {
      store.clear()
    },
  }
}

describe('local offline api client', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage()
  })

  it('creates, lists, filters, and updates products in localStorage', async () => {
    const coxinha = await request('/products', {
      method: 'POST',
      body: { name: 'Coxinha', priceCents: 600, active: true },
    })
    const quibe = await request('/products', {
      method: 'POST',
      body: { name: 'Quibe', priceCents: 650, active: false },
    })

    expect(coxinha.id).toBe(1)
    expect(quibe.id).toBe(2)

    const all = await request('/products')
    expect(all.map((p) => p.name)).toEqual(['Coxinha', 'Quibe'])

    const onlyActive = await request('/products?active=true')
    expect(onlyActive.map((p) => p.name)).toEqual(['Coxinha'])

    const updated = await request(`/products/${coxinha.id}`, {
      method: 'PUT',
      body: { name: 'Coxinha de Frango', priceCents: 700, active: true },
    })
    expect(updated.priceCents).toBe(700)
    expect(JSON.parse(localStorage.getItem(PRODUCTS_STORAGE_KEY))).toHaveLength(2)
  })

  it('creates sales (items & avulso), pays pending fiado, deletes, and computes day/month summaries', async () => {
    const prod = await request('/products', {
      method: 'POST',
      body: { name: 'Empada', priceCents: 500, active: true },
    })

    const paidSale = await request('/sales', {
      method: 'POST',
      body: {
        items: [{ productId: prod.id, quantity: 3 }],
        paymentMethod: 'PIX',
        paymentStatus: 'PAGO',
        customerName: 'Maria',
      },
    })
    expect(paidSale.totalCents).toBe(1500)
    expect(paidSale.paymentStatus).toBe('PAGO')
    expect(paidSale.items).toHaveLength(1)
    expect(paidSale.items[0].name).toBe('Empada')

    const fiado = await request('/sales', {
      method: 'POST',
      body: {
        totalCents: 1000,
        paymentMethod: 'DINHEIRO',
        paymentStatus: 'PENDENTE',
        customerName: 'João',
      },
    })
    expect(fiado.paidAt).toBeNull()

    const pendingList = await request('/sales?paymentStatus=PENDENTE')
    expect(pendingList).toHaveLength(1)
    expect(pendingList[0].customerName).toBe('João')

    const dayBeforePay = await request('/summary/day')
    expect(dayBeforePay.totalCents).toBe(1500)
    expect(dayBeforePay.salesCount).toBe(1)
    expect(dayBeforePay.pendingCents).toBe(1000)

    const paidFiado = await request(`/sales/${fiado.id}/pay`, {
      method: 'PATCH',
      body: { paymentMethod: 'CARTAO' },
    })
    expect(paidFiado.paymentStatus).toBe('PAGO')
    expect(paidFiado.paymentMethod).toBe('CARTAO')
    expect(paidFiado.paidAt).toBeTruthy()

    await expect(
      request(`/sales/${fiado.id}/pay`, {
        method: 'PATCH',
        body: { paymentMethod: 'PIX' },
      })
    ).rejects.toMatchObject({ status: 409 })

    const monthSummary = await request('/summary/month')
    expect(monthSummary.totalCents).toBe(2500)
    expect(monthSummary.salesCount).toBe(2)
    expect(monthSummary.topProducts).toEqual([
      { productId: prod.id, name: 'Empada', quantity: 3, totalCents: 1500 },
    ])

    await request(`/sales/${fiado.id}`, { method: 'DELETE' })
    const remaining = await request('/sales')
    expect(remaining).toHaveLength(1)
    expect(JSON.parse(localStorage.getItem(SALES_STORAGE_KEY))).toHaveLength(1)
  })

  it('exports and imports JSON backup preserving products and sales', async () => {
    const prod = await request('/products', {
      method: 'POST',
      body: { name: 'Risoles', priceCents: 550, active: true },
    })
    await request('/sales', {
      method: 'POST',
      body: {
        items: [{ productId: prod.id, quantity: 2 }],
        paymentMethod: 'DINHEIRO',
        paymentStatus: 'PAGO',
      },
    })

    const backupJson = JSON.stringify(exportBackupData())

    localStorage.clear()
    expect(await request('/products')).toEqual([])
    expect(await request('/sales')).toEqual([])

    const result = importBackupData(backupJson)
    expect(result).toEqual({ productsCount: 1, salesCount: 1 })
    expect(await request('/products')).toHaveLength(1)
    expect(await request('/sales')).toHaveLength(1)
  })
})
