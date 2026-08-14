import React, { useState, useEffect } from 'react'
import { Eye, Download, FileText, Search, Calendar, AlertCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatCurrency, formatDate } from '../utils/formatters'
import { TaxInvoiceModal } from './TaxInvoiceModal'
import { exportTaxInvoiceToPDF } from '../lib/taxInvoicePDFExport'
import { getOrCreateTaxInvoiceNo } from '../lib/taxInvoiceNumber'

export const TaxInvoiceReports: React.FC = () => {
  const [orders, setOrders] = useState<any[]>([])
  const [filtered, setFiltered] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [selectedOrder, setSelectedOrder] = useState<any>(null)
  const [showModal, setShowModal] = useState(false)
  const [taxInvoiceNos, setTaxInvoiceNos] = useState<Record<string, string>>({})
  const [invoiceNosLoaded, setInvoiceNosLoaded] = useState(false)

  const fetchVatOrders = async () => {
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
          payment_status,
          created_at,
          receipt_no,
          assigned_to,
          customers(name, address, phone_number, email, vat_status, tin_number, place_of_supply),
          assigned_user:users!assigned_to(username),
          order_items(
            id, quantity, price, item_id, loaded_quantity, final_delivery_weight_kg,
            products(id, name, unit_type, weight_per_pack_kg, categories(category_code, category_name))
          )
        `)
        .eq('is_vat_applicable', true)
        .in('status', ['Delivered', 'Delivered - Payment Partially Collected', 'Delivered - Payment Not Collected'])
        .order('created_at', { ascending: false })

      if (dateFrom) query = query.gte('delivery_date', dateFrom)
      if (dateTo) query = query.lte('delivery_date', dateTo)

      const { data, error } = await query
      if (error) throw error

      setOrders(data || [])
      setFiltered(data || [])
    } catch (err: any) {
      console.error('Error fetching VAT orders:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchVatOrders()
  }, [])

  useEffect(() => {
    if (orders.length === 0) {
      setInvoiceNosLoaded(true)
      return
    }
    const fetchAndGenerateInvoiceNos = async () => {
      // Step 1: Filter out any falsy IDs and build a clean array
      const orderIds = orders.map(o => o.id).filter(id => id != null && id !== '')
      
      // Step 2: Chunk the order IDs into batches of 50
      const chunkSize = 50
      const chunks: string[][] = []
      for (let i = 0; i < orderIds.length; i += chunkSize) {
        chunks.push(orderIds.slice(i, i + chunkSize))
      }
      
      const results: Record<string, string> = {}
      
      // Step 3: Process each chunk separately
      for (const chunk of chunks) {
        const { data, error } = await supabase
          .from('tax_invoices')
          .select('order_id, tax_invoice_no')
          .in('order_id', chunk)
        
        if (error) {
          console.error('Failed to fetch tax invoice numbers:', error)
          continue // Continue with other chunks even if one fails
        }
        
        // Merge results from this chunk
        for (const row of (data || [])) {
          if (row.tax_invoice_no) results[row.order_id] = row.tax_invoice_no
        }
      }
      
      // Step 4: For orders with no invoice number, generate one now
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
      fetchVatOrders()
      return
    }
    let result = [...orders]
    if (customerSearch.trim()) {
      result = result.filter(o =>
        ((o.customers as any)?.name || '').toLowerCase().includes(customerSearch.toLowerCase())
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

  const totalVat = filtered.reduce((sum, o) => sum + (o.vat_amount || 0), 0)
  const totalAmount = filtered.reduce((sum, o) => sum + (o.total_amount || 0), 0)

  const getStatusBadge = (status: string) => {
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

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-100 rounded-lg">
            <FileText className="w-6 h-6 text-blue-700" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900">Tax Invoices</h2>
            <p className="text-sm text-gray-500">All sales orders with VAT applied</p>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <p className="text-sm text-gray-500 mb-1">Total Invoices</p>
          <p className="text-2xl font-bold text-gray-900">{filtered.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <p className="text-sm text-gray-500 mb-1">Total Sales (Inc. VAT)</p>
          <p className="text-2xl font-bold text-gray-900">{formatCurrency(totalAmount)}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <p className="text-sm text-gray-500 mb-1">Total VAT Collected</p>
          <p className="text-2xl font-bold text-blue-700">{formatCurrency(totalVat)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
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
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Customer Name</label>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={customerSearch}
                onChange={e => setCustomerSearch(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                placeholder="Search customer..."
                className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleSearch}
              className="flex-1 flex items-center justify-center gap-1 px-3 py-2 bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition-colors text-sm font-medium"
              disabled={loading}
            >
              <Search className="w-4 h-4" />
              Search
            </button>
            <button
              onClick={handleReset}
              className="px-3 py-2 border border-gray-300 text-gray-600 rounded-lg hover:bg-gray-50 transition-colors text-sm"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="text-center">
              <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm text-gray-500">Loading tax invoices...</p>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-gray-400">
            <AlertCircle className="w-12 h-12 mb-3 opacity-40" />
            <p className="text-lg font-medium">No VAT orders found</p>
            <p className="text-sm mt-1">No sales orders with VAT applied match your filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Tax Invoice No.
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Sales Order No.
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Customer
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Delivery Date
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Total Amount
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    VAT Amount
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Status
                  </th>
                  <th className="px-4 py-3 text-center text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((order, idx) => {
                  const customer = (order.customers as any) || {}
                  return (
                    <tr
                      key={order.id}
                      className={idx % 2 === 0 ? 'bg-white hover:bg-gray-50' : 'bg-gray-50/50 hover:bg-gray-100/50'}
                    >
                      <td className="px-4 py-3 text-sm font-semibold text-blue-700">
                        {!invoiceNosLoaded ? (
                          <span className="text-gray-400 text-xs animate-pulse">Generating...</span>
                        ) : (
                          taxInvoiceNos[order.id] || <span className="text-red-400 text-xs">Failed</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-700">
                        {order.order_display_id}
                       </td>
                      <td className="px-4 py-3 text-sm text-gray-900 font-medium">
                        {customer.name || '-'}
                       </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {order.delivery_date
                          ? formatDate(order.delivery_date)
                          : '-'}
                       </td>
                      <td className="px-4 py-3 text-sm text-gray-900 text-right font-medium">
                        {formatCurrency(order.total_amount || 0)}
                       </td>
                      <td className="px-4 py-3 text-sm text-blue-700 text-right font-medium">
                        {formatCurrency(order.vat_amount || 0)}
                       </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getStatusBadge(order.status)}`}
                        >
                          {order.status}
                        </span>
                       </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            onClick={() => {
                              setSelectedOrder({ ...order, taxInvoiceNo: taxInvoiceNos[order.id] })
                              setShowModal(true)
                            }}
                            className="p-1.5 text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors"
                            title="View Tax Invoice"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => exportTaxInvoiceToPDF({ ...order, taxInvoiceNo: taxInvoiceNos[order.id] })}
                            className="p-1.5 text-red-600 bg-red-50 rounded-lg hover:bg-red-100 transition-colors"
                            title="Export PDF"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                        </div>
                       </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Tax Invoice Preview Modal */}
      {showModal && selectedOrder && (
        <TaxInvoiceModal
          order={selectedOrder}
          onClose={() => {
            setShowModal(false)
            setSelectedOrder(null)
          }}
        />
      )}

    </div>
  )
}