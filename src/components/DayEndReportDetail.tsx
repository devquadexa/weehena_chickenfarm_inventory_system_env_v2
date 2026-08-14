import React, { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { ArrowLeft, Download, FileText, Loader2 } from 'lucide-react'
import { exportDayEndReportToPDF } from '../lib/dayEndReportPDFExport'
import { formatDate } from '../utils/formatters'

interface DayEndReportData {
  id: string
  report_date: string
  area: string
  sales_rep_id: string
  vehicle_no: string
  driver_name: string
  helper_name: string
  delivery_start_time: string
  delivery_end_time: string
  status: string
  document_no: string
  sales_rep?: {
    first_name: string
    last_name: string
    username: string
  }
  day_end_report_items?: Array<{
    id: string
    customer_name: string
    product_code: string
    bill_no: string
    sales_kg: number
    cash_amount: number
    cheque_amount: number
    credit_amount: number
  }>
  day_end_report_cash_breakdown?: {
    rs_5000: number
    rs_1000: number
    rs_500: number
    rs_100: number
    rs_50: number
    rs_20: number
    rs_10: number
    coins: number
  }
  day_end_report_expenses?: {
    fuel: number
    toll: number
    allowance: number
    other: number
  }
  day_end_report_inventory?: {
    stock_in_hand_kg: number
    empty_crates: number
    damage_qty_kg: number
  }
  day_end_report_returns?: Array<{
    id: string
    customer_name: string
    product_code: string
    return_qty_kg: number
    reason: string
  }>
  day_end_report_cheques?: Array<{
    id: string
    cheque_no: string
    bank_name: string
    amount: number
    customer_name: string
  }>
}

export const DayEndReportDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [report, setReport] = useState<DayEndReportData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    if (id) {
      fetchReport()
    }
  }, [id])

  const fetchReport = async () => {
    setLoading(true)
    setError(null)
    try {
      const { data, error } = await supabase
        .from('day_end_reports')
        .select(`
          *,
          sales_rep:users!sales_rep_id (first_name, last_name, username),
          day_end_report_items (*),
          day_end_report_cash_breakdown (*),
          day_end_report_expenses (*),
          day_end_report_inventory (*),
          day_end_report_returns (*),
          day_end_report_cheques (*)
        `)
        .eq('id', id)
        .single()

      if (error) throw error
      if (!data) throw new Error('Report not found')
      
      setReport(data)
    } catch (err: any) {
      console.error('Error fetching report:', err)
      setError(err.message || 'Failed to load report')
    } finally {
      setLoading(false)
    }
  }

  const handleExportPDF = async () => {
    if (!id) return
    setExporting(true)
    try {
      await exportDayEndReportToPDF(id)
    } catch (error) {
      console.error('Error exporting PDF:', error)
      alert('Failed to export PDF')
    } finally {
      setExporting(false)
    }
  }

  const handleBack = () => {
    navigate('/reports?tab=dayEndReports')
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-red-600 mx-auto mb-4" />
          <p className="text-gray-600">Loading report...</p>
        </div>
      </div>
    )
  }

  if (error || !report) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <FileText className="w-16 h-16 text-gray-400 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Report Not Found</h2>
          <p className="text-gray-600 mb-4">{error || 'The requested report could not be found'}</p>
          <button
            onClick={handleBack}
            className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
          >
            Back to Reports
          </button>
        </div>
      </div>
    )
  }

  // Calculate totals
  const items = report.day_end_report_items || []
  const totalSalesKg = items.reduce((sum, item) => sum + (item.sales_kg ?? 0), 0)
  const totalCash = items.reduce((sum, item) => sum + (item.cash_amount ?? 0), 0)
  const totalCheque = items.reduce((sum, item) => sum + (item.cheque_amount ?? 0), 0)
  const totalCredit = items.reduce((sum, item) => sum + (item.credit_amount ?? 0), 0)
  const grandTotal = totalCash + totalCheque + totalCredit

  const cashBreakdown = report.day_end_report_cash_breakdown
  const totalCashBreakdown = cashBreakdown 
    ? ((cashBreakdown.rs_5000 ?? 0) * 5000 + 
       (cashBreakdown.rs_1000 ?? 0) * 1000 + 
       (cashBreakdown.rs_500 ?? 0) * 500 + 
       (cashBreakdown.rs_100 ?? 0) * 100 + 
       (cashBreakdown.rs_50 ?? 0) * 50 + 
       (cashBreakdown.rs_20 ?? 0) * 20 + 
       (cashBreakdown.rs_10 ?? 0) * 10 + 
       (cashBreakdown.coins ?? 0))
    : 0

  const expenses = report.day_end_report_expenses
  const totalExpenses = expenses 
    ? ((expenses.fuel ?? 0) + (expenses.toll ?? 0) + (expenses.allowance ?? 0) + (expenses.other ?? 0))
    : 0

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={handleBack}
                className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
                title="Back to Reports"
              >
                <ArrowLeft className="w-6 h-6 text-gray-600" />
              </button>
              <div>
                <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                  <FileText className="w-6 h-6" />
                  Day End Report
                </h1>
                <p className="text-sm text-gray-600 mt-1">
                  Document No: {report.document_no || 'N/A'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className={`px-3 py-1 text-sm font-semibold rounded-full ${
                report.status === 'submitted'
                  ? 'bg-green-100 text-green-800'
                  : 'bg-yellow-100 text-yellow-800'
              }`}>
                {report.status}
              </span>
              <button
                onClick={handleExportPDF}
                disabled={exporting}
                className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {exporting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Exporting...
                  </>
                ) : (
                  <>
                    <Download className="w-5 h-5" />
                    Export PDF
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Report Details */}
        <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Report Details</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-gray-600">Date</p>
              <p className="text-base font-medium text-gray-900">
                {formatDate(report.report_date)}
              </p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Sales Representative</p>
              <p className="text-base font-medium text-gray-900">
                {report.sales_rep?.first_name} {report.sales_rep?.last_name}
              </p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Area</p>
              <p className="text-base font-medium text-gray-900">{report.area || '-'}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Vehicle No</p>
              <p className="text-base font-medium text-gray-900">{report.vehicle_no || '-'}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Driver Name</p>
              <p className="text-base font-medium text-gray-900">{report.driver_name || '-'}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Helper Name</p>
              <p className="text-base font-medium text-gray-900">{report.helper_name || '-'}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Delivery Start Time</p>
              <p className="text-base font-medium text-gray-900">{report.delivery_start_time || '-'}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Delivery End Time</p>
              <p className="text-base font-medium text-gray-900">{report.delivery_end_time || '-'}</p>
            </div>
          </div>
        </div>

        {/* Orders Table */}
        <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Orders</h2>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">No</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Code</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Bill No</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Qty (Kg)</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Cash</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Cheque</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Credit</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                      No orders found
                    </td>
                  </tr>
                ) : (
                  items.map((item, index) => (
                    <tr key={item.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-sm text-gray-900">{index + 1}</td>
                      <td className="px-4 py-3 text-sm text-gray-900">{item.customer_name}</td>
                      <td className="px-4 py-3 text-sm text-gray-900">{item.product_code}</td>
                      <td className="px-4 py-3 text-sm text-gray-900">{item.bill_no}</td>
                      <td className="px-4 py-3 text-sm text-gray-900 text-right">{(item.sales_kg ?? 0).toFixed(2)}</td>
                      <td className="px-4 py-3 text-sm text-gray-900 text-right">{(item.cash_amount ?? 0).toFixed(2)}</td>
                      <td className="px-4 py-3 text-sm text-gray-900 text-right">{(item.cheque_amount ?? 0).toFixed(2)}</td>
                      <td className="px-4 py-3 text-sm text-gray-900 text-right">{(item.credit_amount ?? 0).toFixed(2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="bg-gray-50 font-semibold">
                <tr>
                  <td colSpan={4} className="px-4 py-3 text-sm text-gray-900 text-right">Total:</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{totalSalesKg.toFixed(2)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{totalCash.toFixed(2)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{totalCheque.toFixed(2)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{totalCredit.toFixed(2)}</td>
                </tr>
                <tr>
                  <td colSpan={7} className="px-4 py-3 text-sm text-gray-900 text-right">Grand Total:</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{grandTotal.toFixed(2)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Financial Summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          {/* Cash Breakdown */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Cash Breakdown</h2>
            {cashBreakdown ? (
              <div className="space-y-2">
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Rs. 5000 × {cashBreakdown.rs_5000 ?? 0}</span>
                  <span className="text-sm font-medium text-gray-900">{((cashBreakdown.rs_5000 ?? 0) * 5000).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Rs. 1000 × {cashBreakdown.rs_1000 ?? 0}</span>
                  <span className="text-sm font-medium text-gray-900">{((cashBreakdown.rs_1000 ?? 0) * 1000).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Rs. 500 × {cashBreakdown.rs_500 ?? 0}</span>
                  <span className="text-sm font-medium text-gray-900">{((cashBreakdown.rs_500 ?? 0) * 500).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Rs. 100 × {cashBreakdown.rs_100 ?? 0}</span>
                  <span className="text-sm font-medium text-gray-900">{((cashBreakdown.rs_100 ?? 0) * 100).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Rs. 50 × {cashBreakdown.rs_50 ?? 0}</span>
                  <span className="text-sm font-medium text-gray-900">{((cashBreakdown.rs_50 ?? 0) * 50).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Rs. 20 × {cashBreakdown.rs_20 ?? 0}</span>
                  <span className="text-sm font-medium text-gray-900">{((cashBreakdown.rs_20 ?? 0) * 20).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Rs. 10 × {cashBreakdown.rs_10 ?? 0}</span>
                  <span className="text-sm font-medium text-gray-900">{((cashBreakdown.rs_10 ?? 0) * 10).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Coins</span>
                  <span className="text-sm font-medium text-gray-900">{(cashBreakdown.coins ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-3 bg-gray-50 px-2 rounded font-semibold">
                  <span className="text-sm text-gray-900">Total Cash</span>
                  <span className="text-sm text-gray-900">{totalCashBreakdown.toFixed(2)}</span>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-500">No cash breakdown data</p>
            )}
          </div>

          {/* Expenses */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Expenses</h2>
            {expenses ? (
              <div className="space-y-2">
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Fuel</span>
                  <span className="text-sm font-medium text-gray-900">{(expenses.fuel ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Toll</span>
                  <span className="text-sm font-medium text-gray-900">{(expenses.toll ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Allowance</span>
                  <span className="text-sm font-medium text-gray-900">{(expenses.allowance ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-2 border-b">
                  <span className="text-sm text-gray-600">Other</span>
                  <span className="text-sm font-medium text-gray-900">{(expenses.other ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-3 bg-gray-50 px-2 rounded font-semibold">
                  <span className="text-sm text-gray-900">Total Expenses</span>
                  <span className="text-sm text-gray-900">{totalExpenses.toFixed(2)}</span>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-500">No expense data</p>
            )}
          </div>
        </div>

        {/* Inventory */}
        {report.day_end_report_inventory && (
          <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Inventory (Quantity in Kg)</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <p className="text-sm text-gray-600">ISSUED</p>
                <p className="text-xs text-gray-400 mb-1">Loaded Quantities + On Demand Assignments</p>
                <p className="text-2xl font-bold text-gray-900">
                  {(report.day_end_report_inventory.issue_qty_kg ?? 0).toFixed(2)}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-600">Bag Weight</p>
                <p className="text-2xl font-bold text-gray-900">
                  {(report.day_end_report_inventory.bag_weight_kg ?? 0).toFixed(2)}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-600">SOLD</p>
                <p className="text-xs text-gray-400 mb-1">Final Delivery Weight + On Demand Order Weights</p>
                <p className="text-2xl font-bold text-gray-900">
                  {(report.day_end_report_inventory.sale_qty_kg ?? 0).toFixed(2)}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-600">RETURNED</p>
                <p className="text-2xl font-bold text-gray-900">
                  {(report.day_end_report_inventory.return_qty_kg ?? 0).toFixed(2)}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-600">Balance</p>
                <p className="text-xs text-gray-400 mb-1">ICE WEIGHT + FRESH WATER WEIGHT</p>
                <p className="text-2xl font-bold text-gray-900">
                  {(report.day_end_report_inventory.balance_qty_kg ?? 0).toFixed(2)}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Returns */}
        {report.day_end_report_returns && report.day_end_report_returns.length > 0 && (
          <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Return Items</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Product Code</th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Qty (Kg)</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Reason</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {report.day_end_report_returns.map((returnItem) => (
                    <tr key={returnItem.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-sm text-gray-900">{returnItem.customer_name}</td>
                      <td className="px-4 py-3 text-sm text-gray-900">{returnItem.product_code}</td>
                      <td className="px-4 py-3 text-sm text-gray-900 text-right">{(returnItem.return_qty_kg ?? 0).toFixed(2)}</td>
                      <td className="px-4 py-3 text-sm text-gray-900">{returnItem.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Cheques */}
        {report.day_end_report_cheques && report.day_end_report_cheques.length > 0 && (
          <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Cheques</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Cheque No</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Bank</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Amount</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {report.day_end_report_cheques.map((cheque) => (
                    <tr key={cheque.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-sm text-gray-900">{cheque.cheque_no}</td>
                      <td className="px-4 py-3 text-sm text-gray-900">{cheque.bank_name}</td>
                      <td className="px-4 py-3 text-sm text-gray-900">{cheque.customer_name}</td>
                      <td className="px-4 py-3 text-sm text-gray-900 text-right">{(cheque.amount ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}