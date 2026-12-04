import { todayInSP } from '../utils/dates.js'

export const PRODUCTS_STORAGE_KEY = 'salgados_produtos_v1'
export const SALES_STORAGE_KEY = 'salgados_vendas_v1'

const PAYMENT_METHODS = ['DINHEIRO', 'PIX', 'CARTAO']
const PAYMENT_STATUSES = ['PAGO', 'PENDENTE']

function createApiError(status, message) {
  const error = new Error(message)
  error.status = status
  error.data = { message }
  return error
}

function readList(key) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeList(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list))
  } catch {
    throw createApiError(
      507,
      'Não foi possível salvar os dados neste aparelho (armazenamento cheio ou bloqueado).'
    )
  }
}

function nextId(list) {
  let max = 0
  for (const item of list) {
    const num = Number(item?.id)
    if (Number.isFinite(num) && num > max) {
      max = num
    }
  }
  return max + 1
}

function parseBody(body) {
  if (body === undefined || body === null) {
    return {}
  }
  if (typeof body === 'string') {
    try {
      return JSON.parse(body)
    } catch {
      return {}
    }
  }
  return body
}

function formatProductResponse(product) {
  return {
    id: product.id,
    name: product.name,
    priceCents: product.priceCents,
    active: Boolean(product.active),
    createdAt: product.createdAt,
  }
}

function formatSaleItemResponse(item) {
  const unitPriceCents = Number.isInteger(item.unitPriceCents)
    ? item.unitPriceCents
    : Number.parseInt(String(item.unitPriceCents ?? 0), 10) || 0
  const quantity = Number.isInteger(item.quantity)
    ? item.quantity
    : Number.parseInt(String(item.quantity ?? 0), 10) || 0
  const subtotalCents = Number.isInteger(item.subtotalCents)
    ? item.subtotalCents
    : unitPriceCents * quantity

  return {
    productId: item.productId ?? null,
    name: String(item.name ?? ''),
    unitPriceCents,
    quantity,
    subtotalCents,
  }
}

function formatSaleResponse(sale) {
  return {
    id: sale.id,
    soldAt: sale.soldAt,
    paidAt: sale.paidAt ?? null,
    totalCents: sale.totalCents,
    paymentMethod: sale.paymentMethod,
    paymentStatus: sale.paymentStatus,
    customerName: sale.customerName ?? null,
    notes: sale.notes ?? null,
    items: Array.isArray(sale.items) ? sale.items.map(formatSaleItemResponse) : [],
  }
}

function handleListProducts(searchParams) {
  const activeParam = searchParams.get('active')
  let products = readList(PRODUCTS_STORAGE_KEY)

  if (activeParam === 'true' || activeParam === 'false') {
    const expected = activeParam === 'true'
    products = products.filter((item) => Boolean(item.active) === expected)
  }

  return products
    .slice()
    .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'pt-BR', { sensitivity: 'base' }))
    .map(formatProductResponse)
}

function handleCreateProduct(rawBody) {
  const body = parseBody(rawBody)
  const name = String(body.name ?? '').trim()
  if (!name) {
    throw createApiError(400, 'O nome é obrigatório.')
  }
  if (name.length > 100) {
    throw createApiError(400, 'O nome deve ter no máximo 100 caracteres.')
  }

  const priceCents = Number(body.priceCents)
  if (!Number.isInteger(priceCents) || priceCents < 0) {
    throw createApiError(400, 'Preço inválido.')
  }

  const products = readList(PRODUCTS_STORAGE_KEY)
  const product = {
    id: nextId(products),
    name,
    priceCents,
    active: body.active !== undefined ? Boolean(body.active) : true,
    createdAt: new Date().toISOString(),
  }

  products.push(product)
  writeList(PRODUCTS_STORAGE_KEY, products)
  return formatProductResponse(product)
}

function handleUpdateProduct(idParam, rawBody) {
  const body = parseBody(rawBody)
  const products = readList(PRODUCTS_STORAGE_KEY)
  const index = products.findIndex((item) => String(item.id) === String(idParam))

  if (index === -1) {
    throw createApiError(404, 'Produto não encontrado.')
  }

  const name = String(body.name ?? '').trim()
  if (!name) {
    throw createApiError(400, 'O nome é obrigatório.')
  }
  if (name.length > 100) {
    throw createApiError(400, 'O nome deve ter no máximo 100 caracteres.')
  }

  const priceCents = Number(body.priceCents)
  if (!Number.isInteger(priceCents) || priceCents < 0) {
    throw createApiError(400, 'Preço inválido.')
  }

  const existing = products[index]
  const updated = {
    ...existing,
    name,
    priceCents,
    active: body.active !== undefined ? Boolean(body.active) : Boolean(existing.active),
  }

  products[index] = updated
  writeList(PRODUCTS_STORAGE_KEY, products)
  return formatProductResponse(updated)
}

function handleCreateSale(rawBody) {
  const body = parseBody(rawBody)
  const hasItems = Array.isArray(body.items) && body.items.length > 0
  const hasTotalCents = body.totalCents !== undefined && body.totalCents !== null

  if (hasItems && hasTotalCents) {
    throw createApiError(400, 'Informe apenas items ou totalCents, nunca ambos.')
  }
  if (!hasItems && !hasTotalCents) {
    throw createApiError(400, 'Informe items ou totalCents.')
  }

  if (!PAYMENT_METHODS.includes(body.paymentMethod)) {
    throw createApiError(400, 'Forma de pagamento inválida.')
  }

  const paymentStatus = body.paymentStatus || 'PAGO'
  if (!PAYMENT_STATUSES.includes(paymentStatus)) {
    throw createApiError(400, 'Status de pagamento inválido.')
  }

  let calculatedTotalCents = 0
  const saleItems = []

  if (hasItems) {
    const products = readList(PRODUCTS_STORAGE_KEY)
    for (const itemReq of body.items) {
      const product = products.find(
        (p) => String(p.id) === String(itemReq.productId) && Boolean(p.active)
      )
      if (!product) {
        throw createApiError(404, `Produto não encontrado ou inativo: ${itemReq.productId}`)
      }
      const quantity = Number(itemReq.quantity)
      if (!Number.isInteger(quantity) || quantity <= 0) {
        throw createApiError(400, 'Quantidade inválida.')
      }
      const subtotalCents = product.priceCents * quantity
      calculatedTotalCents += subtotalCents
      saleItems.push({
        productId: product.id,
        name: product.name,
        unitPriceCents: product.priceCents,
        quantity,
        subtotalCents,
      })
    }
  } else {
    const totalCents = Number(body.totalCents)
    if (!Number.isInteger(totalCents) || totalCents <= 0) {
      throw createApiError(400, 'O valor deve ser maior que zero.')
    }
    calculatedTotalCents = totalCents
  }

  const sales = readList(SALES_STORAGE_KEY)
  const nowIso = new Date().toISOString()
  const soldAt = body.soldAt || nowIso
  const customerName =
    body.customerName !== undefined && body.customerName !== null && String(body.customerName).trim()
      ? String(body.customerName).trim()
      : null

  const sale = {
    id: nextId(sales),
    soldAt,
    paidAt: paymentStatus === 'PAGO' ? soldAt : null,
    totalCents: calculatedTotalCents,
    paymentMethod: body.paymentMethod,
    paymentStatus,
    customerName,
    notes: body.notes ?? null,
    deletedAt: null,
    items: saleItems,
  }

  sales.push(sale)
  writeList(SALES_STORAGE_KEY, sales)
  return formatSaleResponse(sale)
}

function activeSales() {
  return readList(SALES_STORAGE_KEY).filter((sale) => !sale?.deletedAt)
}

function handleListSales(searchParams) {
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const paymentMethod = searchParams.get('paymentMethod')
  const paymentStatus = searchParams.get('paymentStatus')

  return activeSales()
    .filter((sale) => {
      if (from || to) {
        const saleDay = todayInSP(sale.soldAt)
        if (from && saleDay < from) {
          return false
        }
        if (to && saleDay > to) {
          return false
        }
      }
      if (paymentMethod && sale.paymentMethod !== paymentMethod) {
        return false
      }
      if (paymentStatus && sale.paymentStatus !== paymentStatus) {
        return false
      }
      return true
    })
    .sort((a, b) => new Date(b.soldAt).getTime() - new Date(a.soldAt).getTime())
    .map(formatSaleResponse)
}

function handleGetSale(idParam) {
  const sale = activeSales().find((item) => String(item.id) === String(idParam))
  if (!sale) {
    throw createApiError(404, 'Venda não encontrada.')
  }
  return formatSaleResponse(sale)
}

function handleDeleteSale(idParam) {
  const sales = readList(SALES_STORAGE_KEY)
  const index = sales.findIndex((item) => String(item.id) === String(idParam) && !item?.deletedAt)
  if (index === -1) {
    throw createApiError(404, 'Venda não encontrada.')
  }
  sales.splice(index, 1)
  writeList(SALES_STORAGE_KEY, sales)
  return null
}

function handlePaySale(idParam, rawBody) {
  const body = parseBody(rawBody)
  if (!PAYMENT_METHODS.includes(body.paymentMethod)) {
    throw createApiError(400, 'Forma de pagamento inválida.')
  }

  const sales = readList(SALES_STORAGE_KEY)
  const index = sales.findIndex((item) => String(item.id) === String(idParam) && !item?.deletedAt)
  if (index === -1) {
    throw createApiError(404, 'Venda não encontrada.')
  }

  const existing = sales[index]
  if (existing.paymentStatus === 'PAGO') {
    throw createApiError(409, 'Esta venda já foi recebida.')
  }

  const updated = {
    ...existing,
    paymentStatus: 'PAGO',
    paymentMethod: body.paymentMethod,
    paidAt: new Date().toISOString(),
  }

  sales[index] = updated
  writeList(SALES_STORAGE_KEY, sales)
  return formatSaleResponse(updated)
}

function computeTotals(salesList, matchesPaidDay, matchesSoldDay) {
  let totalCents = 0
  let salesCount = 0
  let pendingCents = 0
  let pendingCount = 0

  const methodTotals = {
    DINHEIRO: { paymentMethod: 'DINHEIRO', totalCents: 0, count: 0 },
    PIX: { paymentMethod: 'PIX', totalCents: 0, count: 0 },
    CARTAO: { paymentMethod: 'CARTAO', totalCents: 0, count: 0 },
  }

  for (const sale of salesList) {
    const cents = Number.isInteger(sale.totalCents) ? sale.totalCents : 0
    if (sale.paymentStatus === 'PAGO') {
      const paidDay = todayInSP(sale.paidAt || sale.soldAt)
      if (matchesPaidDay(paidDay)) {
        totalCents += cents
        salesCount += 1
        if (methodTotals[sale.paymentMethod]) {
          methodTotals[sale.paymentMethod].totalCents += cents
          methodTotals[sale.paymentMethod].count += 1
        }
      }
    } else if (sale.paymentStatus === 'PENDENTE') {
      const soldDay = todayInSP(sale.soldAt)
      if (matchesSoldDay(soldDay)) {
        pendingCents += cents
        pendingCount += 1
      }
    }
  }

  return {
    totalCents,
    salesCount,
    pendingCents,
    pendingCount,
    byPaymentMethod: PAYMENT_METHODS.map((method) => methodTotals[method]),
  }
}

function handleDaySummary(searchParams) {
  const targetDate = searchParams.get('date') || todayInSP()
  const sales = activeSales()
  const totals = computeTotals(
    sales,
    (day) => day === targetDate,
    (day) => day === targetDate
  )

  return {
    date: targetDate,
    ...totals,
  }
}

function handleMonthSummary(searchParams) {
  const targetMonth = searchParams.get('month') || todayInSP().slice(0, 7)
  const [yearStr, monthStr] = targetMonth.split('-')
  const year = Number.parseInt(yearStr, 10)
  const month = Number.parseInt(monthStr, 10)
  const daysInMonth =
    Number.isInteger(year) && Number.isInteger(month)
      ? new Date(Date.UTC(year, month, 0)).getUTCDate()
      : 30

  const sales = activeSales()
  const totals = computeTotals(
    sales,
    (day) => day.startsWith(targetMonth),
    (day) => day.startsWith(targetMonth)
  )

  const dailyMap = new Map()
  const topMap = new Map()

  for (const sale of sales) {
    if (sale.paymentStatus !== 'PAGO') {
      continue
    }
    const paidDay = todayInSP(sale.paidAt || sale.soldAt)
    if (!paidDay.startsWith(targetMonth)) {
      continue
    }

    const cents = Number.isInteger(sale.totalCents) ? sale.totalCents : 0
    const prevDay = dailyMap.get(paidDay) || { totalCents: 0, count: 0 }
    prevDay.totalCents += cents
    prevDay.count += 1
    dailyMap.set(paidDay, prevDay)

    if (Array.isArray(sale.items)) {
      for (const item of sale.items) {
        const key = `${item.productId ?? 'null'}::${item.name}`
        const qty = Number.isInteger(item.quantity) ? item.quantity : 0
        const itemTotal = Number.isInteger(item.subtotalCents)
          ? item.subtotalCents
          : (Number.isInteger(item.unitPriceCents) ? item.unitPriceCents : 0) * qty

        const prevProduct = topMap.get(key) || {
          productId: item.productId ?? null,
          name: item.name,
          quantity: 0,
          totalCents: 0,
        }
        prevProduct.quantity += qty
        prevProduct.totalCents += itemTotal
        topMap.set(key, prevProduct)
      }
    }
  }

  const byDay = []
  for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
    const date = `${targetMonth}-${String(dayNum).padStart(2, '0')}`
    const row = dailyMap.get(date)
    byDay.push({
      date,
      totalCents: row ? row.totalCents : 0,
      count: row ? row.count : 0,
    })
  }

  const topProducts = Array.from(topMap.values())
    .sort(
      (a, b) =>
        b.quantity - a.quantity ||
        b.totalCents - a.totalCents ||
        String(a.name ?? '').localeCompare(String(b.name ?? ''), 'pt-BR')
    )
    .slice(0, 5)

  return {
    month: targetMonth,
    ...totals,
    byDay,
    topProducts,
  }
}

export async function request(path, options = {}) {
  const { method = 'GET', body } = options
  const upperMethod = String(method).toUpperCase()
  const cleanPath = String(path ?? '').startsWith('/') ? String(path) : `/${path}`
  const url = new URL(cleanPath, 'http://local.invalid')
  const { pathname, searchParams } = url

  if (upperMethod === 'POST' && pathname === '/auth/login') {
    return {
      accessToken: 'local-offline-token',
      expiresIn: 315360000,
    }
  }

  if (pathname === '/products') {
    if (upperMethod === 'GET') {
      return handleListProducts(searchParams)
    }
    if (upperMethod === 'POST') {
      return handleCreateProduct(body)
    }
  }

  const productMatch = pathname.match(/^\/products\/([^/]+)$/)
  if (productMatch && upperMethod === 'PUT') {
    return handleUpdateProduct(decodeURIComponent(productMatch[1]), body)
  }

  if (pathname === '/sales') {
    if (upperMethod === 'GET') {
      return handleListSales(searchParams)
    }
    if (upperMethod === 'POST') {
      return handleCreateSale(body)
    }
  }

  const paySaleMatch = pathname.match(/^\/sales\/([^/]+)\/pay$/)
  if (paySaleMatch && upperMethod === 'PATCH') {
    return handlePaySale(decodeURIComponent(paySaleMatch[1]), body)
  }

  const saleMatch = pathname.match(/^\/sales\/([^/]+)$/)
  if (saleMatch) {
    const saleId = decodeURIComponent(saleMatch[1])
    if (upperMethod === 'GET') {
      return handleGetSale(saleId)
    }
    if (upperMethod === 'DELETE') {
      return handleDeleteSale(saleId)
    }
  }

  if (upperMethod === 'GET' && pathname === '/summary/day') {
    return handleDaySummary(searchParams)
  }

  if (upperMethod === 'GET' && pathname === '/summary/month') {
    return handleMonthSummary(searchParams)
  }

  throw createApiError(404, `Rota local não encontrada: ${upperMethod} ${pathname}`)
}

export function exportBackupData() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    products: readList(PRODUCTS_STORAGE_KEY).map(formatProductResponse),
    sales: activeSales().map(formatSaleResponse),
  }
}

export function importBackupData(rawInput) {
  let parsed = rawInput
  if (typeof rawInput === 'string') {
    try {
      parsed = JSON.parse(rawInput)
    } catch {
      throw new Error('O arquivo selecionado não é um JSON válido.')
    }
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.products) || !Array.isArray(parsed.sales)) {
    throw new Error('Formato de backup inválido. Selecione um arquivo exportado por este app.')
  }

  const sanitizedProducts = []
  let nextProductId = 1
  for (const raw of parsed.products) {
    if (!raw || typeof raw !== 'object') {
      continue
    }
    const name = String(raw.name ?? '').trim()
    if (!name) {
      continue
    }
    const parsedId = Number(raw.id)
    const id = Number.isInteger(parsedId) && parsedId > 0 ? parsedId : nextProductId
    nextProductId = Math.max(nextProductId, id) + 1
    const priceCents = Number.isInteger(raw.priceCents) && raw.priceCents >= 0 ? raw.priceCents : 0

    sanitizedProducts.push({
      id,
      name: name.slice(0, 100),
      priceCents,
      active: raw.active !== undefined ? Boolean(raw.active) : true,
      createdAt: raw.createdAt || new Date().toISOString(),
    })
  }

  const sanitizedSales = []
  let nextSaleId = 1
  for (const raw of parsed.sales) {
    if (!raw || typeof raw !== 'object' || raw.deletedAt) {
      continue
    }
    const parsedId = Number(raw.id)
    const id = Number.isInteger(parsedId) && parsedId > 0 ? parsedId : nextSaleId
    nextSaleId = Math.max(nextSaleId, id) + 1

    const paymentMethod = PAYMENT_METHODS.includes(raw.paymentMethod) ? raw.paymentMethod : 'DINHEIRO'
    const paymentStatus = PAYMENT_STATUSES.includes(raw.paymentStatus) ? raw.paymentStatus : 'PAGO'
    const soldAt = raw.soldAt || new Date().toISOString()
    const paidAt = paymentStatus === 'PAGO' ? raw.paidAt || soldAt : null
    const totalCents = Number.isInteger(raw.totalCents) && raw.totalCents >= 0 ? raw.totalCents : 0
    const items = Array.isArray(raw.items) ? raw.items.map(formatSaleItemResponse) : []

    sanitizedSales.push({
      id,
      soldAt,
      paidAt,
      totalCents,
      paymentMethod,
      paymentStatus,
      customerName: raw.customerName ? String(raw.customerName).trim().slice(0, 100) : null,
      notes: raw.notes ?? null,
      deletedAt: null,
      items,
    })
  }

  writeList(PRODUCTS_STORAGE_KEY, sanitizedProducts)
  writeList(SALES_STORAGE_KEY, sanitizedSales)

  return {
    productsCount: sanitizedProducts.length,
    salesCount: sanitizedSales.length,
  }
}
