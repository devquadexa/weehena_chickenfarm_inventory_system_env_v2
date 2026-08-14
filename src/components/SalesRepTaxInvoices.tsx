import React, { useState, useEffect } from 'react'
import { Eye, Printer, FileText, Search, Calendar, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { supabase} from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { formatCurrency, formatDate } from '../utils/formatters'
// (remove the getOrCreateTaxInvoiceNo import — line 6 deleted)
import { generateBillPDF, downloadBillForMprint } from '../lib/mprintService'
import { getOrCreateTaxInvoiceNo } from '../lib/taxInvoiceNumber'
import { isMobileOrTablet } from '../utils/deviceDetection'

// Chicken category codes - same as SalesOrders
const CHICKEN_CATEGORY_CODES = ['BT', 'LD', 'OC', 'PS', 'WT']

const isChickenProduct = (item: any): boolean => {
  const categoryCode = item.products?.categories?.category_code
  const categoryName = item.products?.categories?.category_name
  if (categoryCode && CHICKEN_CATEGORY_CODES.includes(categoryCode.toUpperCase())) return true
  if (categoryName && categoryName.toLowerCase().includes('chicken')) return true
  return false
}

const numberToWords = (num: number): string => {
  if (num === 0) return 'Zero Rupees Only'
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const convertHundreds = (n: number): string => {
    if (n >= 100) return ones[Math.floor(n / 100)] + ' Hundred ' + convertHundreds(n % 100)
    if (n >= 20) return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ones[n % 10] : '')
    return ones[n]
  }
  const intPart = Math.floor(num)
  const decPart = Math.round((num - intPart) * 100)
  let result = ''
  if (intPart >= 100000) {
    result += convertHundreds(Math.floor(intPart / 100000)) + ' Lakh '
    const rem = intPart % 100000
    if (rem >= 1000) result += convertHundreds(Math.floor(rem / 1000)) + ' Thousand '
    result += convertHundreds(rem % 1000)
  } else if (intPart >= 1000) {
    result += convertHundreds(Math.floor(intPart / 1000)) + ' Thousand '
    result += convertHundreds(intPart % 1000)
  } else {
    result += convertHundreds(intPart)
  }
  result = result.trim() + ' Rupees'
  if (decPart > 0) result += ' and ' + convertHundreds(decPart) + ' Cents'
  return result + ' Only'
}

// Generates the 80mm-wide HTML for mobile print
const generateTaxInvoicePrintHTML = (order: any, invoiceNo: string): string => {
  const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const customer = order.customers || {}
  const invoiceDate = formatDate(order.created_at)
  const deliveryDate = order.delivery_date ? formatDate(order.delivery_date) : formatDate(order.created_at)
  const totalExVat = (order.total_amount || 0) - (order.vat_amount || 0)
  const vatAmount = order.vat_amount || 0
  const totalIncVat = order.total_amount || 0
  const placeOfSupply = customer.place_of_supply || customer.address || ''

  const itemRowsHtml = (order.order_items || []).map((item: any, i: number) => {
    const product = item.products || {}
    const weightPerPackKg = product.weight_per_pack_kg || 0
    const unitType = product.unit_type || ''
    const price = item.price || 0
    const isChicken = isChickenProduct(item)
    let billingQuantity: number
    if (isChicken && item.final_delivery_weight_kg && item.final_delivery_weight_kg > 0) {
      billingQuantity = item.final_delivery_weight_kg
    } else if (item.loaded_quantity && item.loaded_quantity > 0) {
      billingQuantity = item.loaded_quantity
    } else {
      billingQuantity = item.quantity || 0
    }
    let displayQty = ''
    let calcQty = billingQuantity
    if (unitType === 'Packs' && weightPerPackKg > 0) {
      const packs = Math.round(billingQuantity / weightPerPackKg)
      displayQty = `${packs} Pks`
      calcQty = packs
    } else {
      displayQty = `${billingQuantity} Kg`
    }
    const amount = calcQty * price
    return `
      <div style="margin-bottom:8px;padding-bottom:6px;border-bottom:1px dashed #000;">
        <p style="margin:0 0 2px 0;font-size:13px;font-weight:900;color:#000;">${product.name || ''}</p>
        <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;color:#000;">
          <span>${displayQty} x ${fmt(price)}</span>
          <span>Rs.${fmt(amount)}</span>
        </div>
      </div>`
  }).join('')

  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body style="font-family:Arial,Helvetica,sans-serif;margin:0;padding:10px;background:white;color:#000;width:80mm;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
  <div style="width:80mm;margin:0;padding:0;">

    <!-- Header -->
    <div style="text-align:center;margin-bottom:10px;border-bottom:3px solid #000;padding-bottom:8px;">
      <h1 style="font-size:20px;font-weight:900;margin:0 0 2px 0;letter-spacing:2px;color:#000;">WEEHENA FARMS</h1>
      <p style="margin:0;font-size:10px;font-weight:700;color:#000;">A Taste with Quality</p>
      <div style="background:#000;padding:5px 0;margin:8px 0;">
        <p style="font-size:14px;font-weight:900;margin:0;letter-spacing:2px;color:#fff;">TAX INVOICE</p>
      </div>
    </div>

    <!-- Invoice Meta -->
    <div style="margin-bottom:8px;font-size:11px;font-weight:700;color:#000;line-height:1.8;">
      <div style="display:flex;justify-content:space-between;">
        <span>Invoice No:</span><span style="font-weight:900;">${invoiceNo}</span>
      </div>
      <div style="display:flex;justify-content:space-between;">
        <span>Sales Order:</span><span style="font-weight:900;">${order.order_display_id}</span>
      </div>
      <div style="display:flex;justify-content:space-between;">
        <span>Date:</span><span style="font-weight:900;">${invoiceDate}</span>
      </div>
    </div>

    <!-- Supplier -->
    <div style="margin-bottom:8px;font-size:11px;border-top:2px solid #000;border-bottom:2px solid #000;padding:6px 0;">
      <p style="margin:0 0 2px 0;font-size:12px;font-weight:900;color:#000;">SUPPLIER</p>
      <div style="font-weight:700;line-height:1.7;color:#000;">
        <div>TIN: 101052222 7000</div>
        <div>Weehena Farms</div>
        <div>193 Ihala Mahawewa, Mahawewa</div>
        <div>Tel: 032-2254209</div>
      </div>
    </div>

    <!-- Purchaser -->
    <div style="margin-bottom:8px;font-size:11px;border-bottom:2px solid #000;padding-bottom:6px;">
      <p style="margin:0 0 2px 0;font-size:12px;font-weight:900;color:#000;">PURCHASER</p>
      <div style="font-weight:700;line-height:1.7;color:#000;">
        <div>TIN: ${customer.tin_number || '-'}</div>
        <div style="font-weight:900;">${customer.name || ''}</div>
        <div>${customer.address || ''}</div>
        <div>Tel: ${customer.phone_number || ''}</div>
      </div>
    </div>

    <!-- Delivery & Place of Supply -->
    <div style="margin-bottom:8px;font-size:11px;font-weight:700;color:#000;line-height:1.8;border-bottom:2px solid #000;padding-bottom:6px;">
      <div style="display:flex;justify-content:space-between;">
        <span>Date of Delivery:</span><span style="font-weight:900;">${deliveryDate}</span>
      </div>
      <div>Place of Supply: <span style="font-weight:900;">${placeOfSupply}</span></div>
    </div>

    <!-- Items -->
    <div style="margin-bottom:8px;">
      <p style="font-size:13px;font-weight:900;margin:0 0 8px 0;border-bottom:3px solid #000;padding-bottom:4px;color:#000;letter-spacing:1px;">ITEMS</p>
      ${itemRowsHtml}
    </div>

    <!-- Totals -->
    <div style="margin-bottom:8px;border-top:3px solid #000;padding-top:8px;">
      <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:4px;color:#000;">
        <span>Total Value of Supply:</span><span>Rs.${fmt(totalExVat)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:4px;color:#000;">
        <span>VAT @18%:</span><span>Rs.${fmt(vatAmount)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:900;padding:6px 0;border-top:3px solid #000;border-bottom:3px solid #000;color:#000;letter-spacing:0.5px;">
        <span>TOTAL (Inc. VAT):</span><span>Rs.${fmt(totalIncVat)}</span>
      </div>
    </div>

    <!-- Amount in words -->
    <div style="margin-bottom:8px;font-size:10px;font-weight:700;color:#000;line-height:1.6;">
      <span style="font-weight:900;">In Words:</span> ${numberToWords(totalIncVat)}
    </div>

    <!-- Mode of Payment -->
    <div style="margin-bottom:8px;font-size:11px;font-weight:700;color:#000;">
      <span style="font-weight:900;">Mode of Payment:</span>
      CREDIT
    </div>

    <!-- Footer -->
    <div style="text-align:center;font-size:10px;color:#000;padding-top:10px;border-top:3px solid #000;font-weight:700;line-height:1.8;">
      <p style="margin:3px 0;">Weehena Farms | 032-2254209</p>
      <p style="margin:3px 0;">This is a Computer Generated Document</p>
      <p style="margin:3px 0;font-size:9px;">No Signature is required</p>
      <p style="margin:5px 0 0 0;font-size:9px;">Printed: ${formatDate(new Date())} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
    </div>
  </div>
</body>
</html>`
}

// ------ Main Component ------

export const SalesRepTaxInvoices: React.FC = () => {
  const { user } = useAuth()
  const [orders, setOrders] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [filtered, setFiltered] = useState<any[]>([])
  const [taxInvoiceNos, setTaxInvoiceNos] = useState<Record<string, string>>({})
  const [invoiceNosLoaded, setInvoiceNosLoaded] = useState(false)
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null)
  const [printing, setPrinting] = useState<string | null>(null)

  const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const fetchMyTaxInvoices = async () => {
    if (!user?.id) return
    setLoading(true)
    setInvoiceNosLoaded(false)
    try {
      let query = supabase
        .from('orders')
        .select(`
          id,
          customer_id,
          status,
          order_display_id,
          delivery_date,
          total_amount,
          vat_amount,
          is_vat_applicable,
          payment_method,
          created_at,
          assigned_to,
          customers(name, address, phone_number, email, vat_status, tin_number, place_of_supply),
          assigned_user:users!assigned_to(username),
          order_items(
            id, quantity, price, item_id, loaded_quantity, final_delivery_weight_kg,
            products(id, name, unit_type, weight_per_pack_kg, categories(category_code, category_name))
          )
        `)
        .eq('is_vat_applicable', true)
        .eq('assigned_to', user.id)
        .in('status', ['Delivered', 'Delivered - Payment Partially Collected', 'Delivered - Payment Not Collected'])
        .order('created_at', { ascending: false })

      if (dateFrom) query = query.gte('delivery_date', dateFrom)
      if (dateTo) query = query.lte('delivery_date', dateTo)

      const { data, error } = await query
      if (error) throw error
      setOrders(data || [])
      setFiltered(data || [])
    } catch (err: any) {
      console.error('Error fetching sales rep tax invoices:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchMyTaxInvoices()
  }, [user?.id])

  useEffect(() => {
    if (orders.length === 0) {
      setInvoiceNosLoaded(true)
      return
    }
    const fetchAndGenerateInvoiceNos = async () => {
      const orderIds = orders.map(o => o.id)
      // Step 1: Fetch existing invoice numbers from DB
      const { data, error } = await supabase
        .from('tax_invoices')
        .select('order_id, tax_invoice_no')
        .in('order_id', orderIds)
      if (error) {
        console.error('Failed to fetch tax invoice numbers:', error)
        setInvoiceNosLoaded(true)
        return
      }
      const results: Record<string, string> = {}
      for (const row of (data || [])) {
        if (row.tax_invoice_no) results[row.order_id] = row.tax_invoice_no
      }
      // Step 2: For orders with no invoice number, generate one now
      const ordersWithoutInvoice = orders.filter(o => !results[o.id])
      for (const order of ordersWithoutInvoice) {
        const generated = await getOrCreateTaxInvoiceNo(order)
        if (generated) results[order.id] = generated
      }
      setTaxInvoiceNos(results)
      setInvoiceNosLoaded(true)
    }
    fetchAndGenerateInvoiceNos()
  }, [orders])

  const handleSearch = () => {
    if (dateFrom || dateTo) {
      fetchMyTaxInvoices()
      return
    }
    let result = [...orders]
    if (customerSearch.trim()) {
      result = result.filter(o =>
        (o.customers?.name || '').toLowerCase().includes(customerSearch.toLowerCase())
      )
    }
    setFiltered(result)
  }

  const handleReset = () => {
    setDateFrom('')
    setDateTo('')
    setCustomerSearch('')
    setFiltered(orders)
  }

  const handlePrint = async (order: any) => {
    const invoiceNo = !invoiceNosLoaded
      ? 'Generating...'
      : (taxInvoiceNos[order.id] || 'Failed')
    setPrinting(order.id)
    try {
      const html = generateTaxInvoicePrintHTML(order, invoiceNo)
      const isMobile = isMobileOrTablet()

      if (isMobile) {
        const pdfBlob = await generateBillPDF(html, `TaxInvoice_${invoiceNo}`)
        await downloadBillForMprint(pdfBlob, `TaxInvoice_${invoiceNo}`)
        alert('Tax Invoice PDF is ready. Opening mPrint app to print...')
      } else {
        // Desktop fallback: browser print dialog
        const printWindow = window.open('', '_blank', 'width=400,height=600')
        if (printWindow) {
          printWindow.document.write(html)
          printWindow.document.close()
          printWindow.focus()
          setTimeout(() => {
            printWindow.print()
            printWindow.close()
          }, 500)
        }
      }
    } catch (err: any) {
      console.error('Print error:', err)
      alert(`Failed to print: ${err.message || 'Unknown error'}`)
    } finally {
      setPrinting(null)
    }
  }

  const getStatusBadgeClass = (status: string) => {
    const map: Record<string, string> = {
      'Completed': 'bg-green-100 text-green-800',
      'Delivered': 'bg-blue-100 text-blue-800',
      'Cancelled': 'bg-red-100 text-red-800',
      'Pending': 'bg-yellow-100 text-yellow-800',
      'Delivered - Payment Partially Collected': 'bg-orange-100 text-orange-800',
      'Delivered - Payment Not Collected': 'bg-red-100 text-red-700',
    }
    return map[status] || 'bg-gray-100 text-gray-700'
  }

  const totalVat = filtered.reduce((s, o) => s + (o.vat_amount || 0), 0)
  const totalAmount = filtered.reduce((s, o) => s + (o.total_amount || 0), 0)

  return (
    <div className="space-y-5 p-4">

      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-blue-100 rounded-lg">
          <FileText className="w-6 h-6 text-blue-700" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-gray-900">My Tax Invoices</h2>
          <p className="text-sm text-gray-500">VAT orders assigned to you</p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <p className="text-xs text-gray-500 mb-1">Total Invoices</p>
          <p className="text-2xl font-bold text-gray-900">{filtered.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <p className="text-xs text-gray-500 mb-1">Total (Inc. VAT)</p>
          <p className="text-lg font-bold text-gray-900">{formatCurrency(totalAmount)}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <p className="text-xs text-gray-500 mb-1">Total VAT</p>
          <p className="text-lg font-bold text-blue-700">{formatCurrency(totalVat)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Date From</label>
            <div className="relative">
              <Calendar className="absolute left-2.5 top-2.5 w-4 h-4 text-gray-400" />
              <input
                type="date"
                value={dateFrom}
                onChange={e => setDateFrom(e.target.value)}
                className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Date To</label>
            <div className="relative">
              <Calendar className="absolute left-2.5 top-2.5 w-4 h-4 text-gray-400" />
              <input
                type="date"
                value={dateTo}
                onChange={e => setDateTo(e.target.value)}
                className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={customerSearch}
            onChange={e => setCustomerSearch(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSearch()}
            placeholder="Search by customer name..."
            className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleSearch}
            className="flex-1 flex items-center justify-center gap-2 py-2 px-3 bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition-colors text-sm font-medium"
          >
            <Search className="w-4 h-4" />
            Search
          </button>
          <button
            onClick={handleReset}
            className="px-4 py-2 border border-gray-300 text-gray-600 rounded-lg hover:bg-gray-50 transition-colors text-sm"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Invoice List */}
      <div className="space-y-3">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="text-center">
              <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm text-gray-500">Loading your tax invoices...</p>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 bg-white rounded-xl border border-gray-200 text-gray-400">
            <AlertCircle className="w-12 h-12 mb-3 opacity-40" />
            <p className="text-lg font-medium">No tax invoices found</p>
            <p className="text-sm mt-1">You have no VAT orders matching your filters.</p>
          </div>
        ) : (
          filtered.map((order) => {
            const customer = order.customers || {}
            const invoiceNo = !invoiceNosLoaded
              ? 'Generating...'
              : (taxInvoiceNos[order.id] || 'Failed')
            const isExpanded = expandedOrderId === order.id
            const totalExVat = (order.total_amount || 0) - (order.vat_amount || 0)

            return (
              <div key={order.id} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                {/* Card Header - always visible */}
                <div className="p-4">
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="text-sm font-bold text-blue-700">{invoiceNo}</span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getStatusBadgeClass(order.status)}`}>
                          {order.status}
                        </span>
                      </div>
                      <p className="text-base font-semibold text-gray-900 truncate">{customer.name || '-'}</p>
                      <p className="text-xs text-gray-500">
                        {order.order_display_id} &bull; {order.delivery_date
                          ? formatDate(order.delivery_date)
                          : '-'}
                      </p>
                    </div>
                    <div className="ml-3 text-right flex-shrink-0">
                      <p className="text-base font-bold text-gray-900">{formatCurrency(order.total_amount || 0)}</p>
                      <p className="text-xs text-blue-600">VAT: {formatCurrency(order.vat_amount || 0)}</p>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                      className="flex-1 flex items-center justify-center gap-2 py-2 px-3 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors text-sm font-medium"
                    >
                      <Eye className="w-4 h-4" />
                      {isExpanded ? 'Hide' : 'View'}
                      {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => handlePrint(order)}
                      disabled={printing === order.id || !invoiceNosLoaded || !taxInvoiceNos[order.id]}
                      className="flex-1 flex items-center justify-center gap-2 py-2 px-3 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm font-medium disabled:opacity-50"
                    >
                      <Printer className="w-4 h-4" />
                      {printing === order.id ? 'Printing...' : 'Print'}
                    </button>
                  </div>
                </div>

                {/* Expanded Invoice Detail */}
                {isExpanded && (
                  <div className="border-t border-gray-200 p-4 bg-gray-50">
                    <div className="border border-gray-300 font-sans text-sm bg-white" style={{ color: '#1a4e8c' }}>

                      {/* Title */}
                      <div className="flex justify-center py-3 border-b border-gray-300">
                        <div className="border-2 px-8 py-1" style={{ borderColor: '#1a4e8c' }}>
                          <span className="font-bold text-base tracking-wide" style={{ color: '#1a4e8c' }}>Tax Invoice</span>
                        </div>
                      </div>

                      {/* Row 1: Date, Invoice No, Sales Order No */}
                      <div className="grid grid-cols-1 gap-0">
                        <div className="border-b border-gray-300 p-2 text-xs">
                          <span className="font-semibold">Date of Invoice:</span>{' '}
                          {formatDate(order.created_at)}
                        </div>
                        <div className="border-b border-gray-300 p-2 text-xs">
                          <span className="font-semibold">Tax Invoice No.:</span> {invoiceNo}
                        </div>
                        <div className="border-b border-gray-300 p-2 text-xs">
                          <span className="font-semibold">Delivered No.:</span> {order.order_display_id}
                        </div>
                      </div>

                      {/* Supplier / Purchaser */}
                      <div className="grid grid-cols-2 border-b border-gray-300">
                        <div className="border-r border-gray-300 p-2 space-y-0.5 text-xs">
                          <div className="font-bold text-xs mb-1">SUPPLIER</div>
                          <div><span className="font-semibold">TIN:</span> 101052222 7000</div>
                          <div><span className="font-semibold">Name:</span> Weehena Farms</div>
                          <div><span className="font-semibold">Addr:</span> 193 Ihala Mahawewa, Mahawewa</div>
                          <div><span className="font-semibold">Tel:</span> 032-2254209</div>
                        </div>
                        <div className="p-2 space-y-0.5 text-xs">
                          <div className="font-bold text-xs mb-1">PURCHASER</div>
                          <div><span className="font-semibold">TIN:</span> {customer.tin_number || '-'}</div>
                          <div><span className="font-semibold">Name:</span> {customer.name}</div>
                          <div><span className="font-semibold">Addr:</span> {customer.address}</div>
                          <div><span className="font-semibold">Tel:</span> {customer.phone_number}</div>
                        </div>
                      </div>

                      {/* Delivery Date & Place of Supply */}
                      <div className="grid grid-cols-2 border-b border-gray-300">
                        <div className="border-r border-gray-300 p-2 text-xs">
                          <span className="font-semibold">Date of Delivery:</span>{' '}
                          {order.delivery_date
                            ? formatDate(order.delivery_date)
                            : '-'}
                        </div>
                        <div className="p-2 text-xs">
                          <span className="font-semibold">Place of Supply:</span>{' '}
                          {customer.place_of_supply || customer.address || ''}
                        </div>
                      </div>

                      {/* Items Table */}
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr style={{ backgroundColor: '#e8f0fb' }}>
                            <th className="border border-gray-300 p-1.5 text-left font-bold w-6">#</th>
                            <th className="border border-gray-300 p-1.5 text-left font-bold">Description</th>
                            <th className="border border-gray-300 p-1.5 text-center font-bold w-16">Qty</th>
                            <th className="border border-gray-300 p-1.5 text-right font-bold w-20">Unit Price</th>
                            <th className="border border-gray-300 p-1.5 text-right font-bold w-20">Amount</th>
                           </tr>
                        </thead>
                        <tbody>
                          {(order.order_items || []).map((item: any, i: number) => {
                            const product = item.products || {}
                            const weightPerPackKg = product.weight_per_pack_kg || 0
                            const unitType = product.unit_type || ''
                            const price = item.price || 0
                            const isChicken = isChickenProduct(item)
                            let billingQty: number
                            if (isChicken && item.final_delivery_weight_kg && item.final_delivery_weight_kg > 0) {
                              billingQty = item.final_delivery_weight_kg
                            } else if (item.loaded_quantity && item.loaded_quantity > 0) {
                              billingQty = item.loaded_quantity
                            } else {
                              billingQty = item.quantity || 0
                            }
                            let displayQty = ''
                            let calcQty = billingQty
                            if (unitType === 'Packs' && weightPerPackKg > 0) {
                              const packs = Math.round(billingQty / weightPerPackKg)
                              displayQty = `${packs} Pks`
                              calcQty = packs
                            } else {
                              displayQty = `${billingQty} Kg`
                            }
                            const amount = calcQty * price
                            return (
                              <tr key={item.id || i}>
                                <td className="border border-gray-300 p-1.5">{i + 1}</td>
                                <td className="border border-gray-300 p-1.5">{product.name || ''}</td>
                                <td className="border border-gray-300 p-1.5 text-center">{displayQty}</td>
                                <td className="border border-gray-300 p-1.5 text-right">{fmt(price)}</td>
                                <td className="border border-gray-300 p-1.5 text-right">{fmt(amount)}</td>
                               </tr>
                            )
                          })}
                        </tbody>
                      </table>

                      {/* Totals */}
                      <div className="grid grid-cols-[1fr_auto]">
                        <div className="border-t border-l border-b border-gray-300 p-2 font-semibold text-xs">Total Value of Supply</div>
                        <div className="border border-gray-300 p-2 text-right text-xs min-w-[100px]">{fmt(totalExVat)}</div>
                      </div>
                      <div className="grid grid-cols-[1fr_auto]">
                        <div className="border-l border-b border-gray-300 p-2 font-semibold text-xs">VAT @18%</div>
                        <div className="border-r border-b border-gray-300 p-2 text-right text-xs min-w-[100px]">{fmt(order.vat_amount || 0)}</div>
                      </div>
                      <div className="grid grid-cols-[1fr_auto]">
                        <div className="border-l border-b border-gray-300 p-2 font-semibold text-xs">Total Including VAT</div>
                        <div className="border-r border-b border-gray-300 p-2 text-right text-xs min-w-[100px] font-bold">{fmt(order.total_amount || 0)}</div>
                      </div>

                      {/* Words */}
                      <div className="border-l border-r border-b border-gray-300 p-2 text-xs">
                        <span className="font-semibold">In Words:</span> {numberToWords(order.total_amount || 0)}
                      </div>

                      {/* Mode of Payment */}
                      <div className="border-l border-r border-b border-gray-300 p-2 text-xs">
                        <span className="font-semibold">Mode of Payment:</span>{' '}
                        CREDIT
                      </div>

                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}