import React, { useState, useEffect } from 'react'
import { useAuth } from '../hooks/useAuth'
import { supabase, DayEndReport } from '../lib/supabase'
import { FileText, Filter, Download, Eye, Calendar, User } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { formatDate } from '../utils/formatters'
import { exportDayEndReportToPDF } from '../lib/dayEndReportPDFExport'

export const DayEndReports: React.FC = () => {
  const { user } = useAuth()
  const navigate = useNavigate()
  
  const [reports, setReports] = useState<DayEndReport[]>([])
  const [loading, setLoading] = useState(true)
  
  // Filter state
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selectedSalesRep, setSelectedSalesRep] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'submitted'>('all')
  
  // Sales reps list for filter
  const [salesReps, setSalesReps] = useState<Array<{ id: string; username: string; first_name: string; last_name: string }>>([])

  useEffect(() => {
    fetchSalesReps()
    fetchReports()
  }, [])

  useEffect(() => {
    fetchReports()
  }, [dateFrom, dateTo, selectedSalesRep, statusFilter])

  const fetchSalesReps = async () => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id, username, first_name, last_name')
        .eq('role', 'Sales Rep')
        .order('first_name')

      if (error) throw error
      setSalesReps(data || [])
    } catch (error) {
      console.error('Error fetching sales reps:', error)
    }
  }

  const fetchReports = async () => {
    setLoading(true)
    try {
      let query = supabase
        .from('day_end_reports')
        .select(`
          *,
          sales_rep:users!sales_rep_id (username, first_name, last_name),
          day_end_report_items (*)
        `)
        .order('report_date', { ascending: false })

      // Apply filters
      if (dateFrom) {
        query = query.gte('report_date', dateFrom)
      }
      if (dateTo) {
        query = query.lte('report_date', dateTo)
      }
      if (selectedSalesRep) {
        query = query.eq('sales_rep_id', selectedSalesRep)
      }
      if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter)
      }

      const { data, error } = await query

      if (error) throw error
      setReports(data || [])
    } catch (error) {
      console.error('Error fetching reports:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleViewReport = (reportId: string) => {
    navigate(`/day-end-report/${reportId}`)
  }

  const handleExportPDF = async (reportId: string) => {
    try {
      await exportDayEndReportToPDF(reportId)
    } catch (error) {
      console.error('Error exporting PDF:', error)
      alert('Failed to export PDF')
    }
  }

  // Calculate summary statistics
  const totalReports = reports.length
  const totalSalesKg = reports.reduce((sum, report) => {
    return sum + (report.day_end_report_items?.reduce((itemSum: number, item: any) => itemSum + item.sales_kg, 0) || 0)
  }, 0)
  const totalCash = reports.reduce((sum, report) => {
    return sum + (report.day_end_report_items?.reduce((itemSum: number, item: any) => itemSum + item.cash_amount, 0) || 0)
  }, 0)
  const totalCheque = reports.reduce((sum, report) => {
    return sum + (report.day_end_report_items?.reduce((itemSum: number, item: any) => itemSum + item.cheque_amount, 0) || 0)
  }, 0)
  const totalCredit = reports.reduce((sum, report) => {
    return sum + (report.day_end_report_items?.reduce((itemSum: number, item: any) => itemSum + item.credit_amount, 0) || 0)
  }, 0)

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <FileText className="w-6 h-6" />
          Day End Reports
        </h1>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-white p-4 rounded-lg shadow">
          <p className="text-sm text-gray-600">Total Reports</p>
          <p className="text-2xl font-bold text-gray-900">{totalReports}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow">
          <p className="text-sm text-gray-600">Total Sales (Kg)</p>
          <p className="text-2xl font-bold text-gray-900">{totalSalesKg.toFixed(2)}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow">
          <p className="text-sm text-gray-600">Total Cash</p>
          <p className="text-2xl font-bold text-green-600">{totalCash.toFixed(2)}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow">
          <p className="text-sm text-gray-600">Total Cheque + Credit</p>
          <p className="text-2xl font-bold text-blue-600">{(totalCheque + totalCredit).toFixed(2)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-lg shadow p-4 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Filter className="w-5 h-5 text-gray-600" />
          <h2 className="text-lg font-semibold">Filters</h2>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Date From
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Date To
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Sales Rep
            </label>
            <select
              value={selectedSalesRep}
              onChange={(e) => setSelectedSalesRep(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            >
              <option value="">All Sales Reps</option>
              {salesReps.map(rep => (
                <option key={rep.id} value={rep.id}>
                  {rep.first_name} {rep.last_name}
                </option>
              ))}
            </select>
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Status
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'draft' | 'submitted')}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            >
              <option value="all">All</option>
              <option value="draft">Draft</option>
              <option value="submitted">Submitted</option>
            </select>
          </div>
        </div>
      </div>

      {/* Reports Table */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        {loading ? (
          <div className="p-8 text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600 mx-auto"></div>
          </div>
        ) : reports.length === 0 ? (
          <div className="p-8 text-center text-gray-500">
            No reports found matching the selected filters
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Date
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Sales Rep
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Area
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Total Sales (Kg)
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Cash
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Cheque
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Credit
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {reports.map((report: any) => {
                  const reportTotalKg = report.day_end_report_items?.reduce((sum: number, item: any) => sum + item.sales_kg, 0) || 0
                  const reportTotalCash = report.day_end_report_items?.reduce((sum: number, item: any) => sum + item.cash_amount, 0) || 0
                  const reportTotalCheque = report.day_end_report_items?.reduce((sum: number, item: any) => sum + item.cheque_amount, 0) || 0
                  const reportTotalCredit = report.day_end_report_items?.reduce((sum: number, item: any) => sum + item.credit_amount, 0) || 0

                  return (
                    <tr key={report.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {formatDate(report.report_date)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {report.sales_rep?.first_name} {report.sales_rep?.last_name}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {report.area || '-'}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 text-right">
                        {reportTotalKg.toFixed(2)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 text-right">
                        {reportTotalCash.toFixed(2)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 text-right">
                        {reportTotalCheque.toFixed(2)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 text-right">
                        {reportTotalCredit.toFixed(2)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <span className={`px-2 py-1 text-xs font-semibold rounded-full ${
                          report.status === 'submitted'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-yellow-100 text-yellow-800'
                        }`}>
                          {report.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            onClick={() => handleViewReport(report.id)}
                            className="text-blue-600 hover:text-blue-700"
                            title="View Details"
                          >
                            <Eye className="w-5 h-5" />
                          </button>
                          <button
                            onClick={() => handleExportPDF(report.id)}
                            className="text-green-600 hover:text-green-700"
                            title="Export PDF"
                          >
                            <Download className="w-5 h-5" />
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
    </div>
  )
}
