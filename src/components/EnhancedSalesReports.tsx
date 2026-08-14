import React, { useState, useEffect, useMemo } from 'react'
import { 
  Download, Filter, X, Calendar, TrendingUp, 
  Package, Users, DollarSign, ShoppingCart, 
  BarChart3, User, RefreshCw 
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { formatCurrency, formatDate } from '../utils/formatters'
import { WEIGHT_UNIT } from '../utils/units'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
} from 'chart.js'
import { Bar, Line, Pie } from 'react-chartjs-2'
import type {
  EnhancedSalesReportFilter,
  SalesOrderData,
  SalesRepPerformance,
  ProductPerformance,
  CustomerPurchaseData,
  DailySalesData,
  User as UserType,
  Product,
  Customer
} from '../lib/supabase'

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
)

export const EnhancedSalesReports: React.FC = () => {
  const { user, isOnline } = useAuth()
  
  const [filters, setFilters] = useState<EnhancedSalesReportFilter>({
    salesRepIds: [],
    productIds: [],
    customerIds: [],
    dateRange: {
      start: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      end: new Date().toISOString().split('T')[0]
    },
    orderType: 'both',
    quickDateFilter: 'this_month'
  })
  
  const [rawSalesData, setRawSalesData] = useState<SalesOrderData[]>([])
  const [salesRepPerformance, setSalesRepPerformance] = useState<SalesRepPerformance[]>([])
  const [productPerformance, setProductPerformance] = useState<ProductPerformance[]>([])
  const [customerData, setCustomerData] = useState<CustomerPurchaseData[]>([])
  const [dailySalesData, setDailySalesData] = useState<DailySalesData[]>([])
  
  const [availableSalesReps, setAvailableSalesReps] = useState<UserType[]>([])
  const [availableProducts, setAvailableProducts] = useState<Product[]>([])
  const [availableCustomers, setAvailableCustomers] = useState<Customer[]>([])
  
  const [loading, setLoading] = useState(false)
  const [showFilters, setShowFilters] = useState(true)
  const [activeChartTab, setActiveChartTab] = useState<'salesRep' | 'product' | 'trend' | 'orderType'>('salesRep')
  const [isDataFromCache, setIsDataFromCache] = useState(false)
  
  const [salesRepSearch, setSalesRepSearch] = useState('')
  const [productSearch, setProductSearch] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')

  const fetchFilterOptions = async () => {
    try {
      const { data: salesReps } = await supabase
        .from('users')
        .select('id, username, first_name, last_name, role')
        .eq('role', 'Sales Rep')
        .order('username')
      
      const { data: products } = await supabase
        .from('products')
        .select('id, product_id, name, unit_type, category')
        .order('name')
      
      const { data: customers } = await supabase
        .from('customers')
        .select('id, name, customer_display_id, phone_number')
        .order('name')
      
      if (salesReps) setAvailableSalesReps(salesReps)
      if (products) setAvailableProducts(products)
      if (customers) setAvailableCustomers(customers)
    } catch (error) {
      console.error('Error fetching filter options:', error)
    }
  }

  const fetchSalesOrdersData = async (): Promise<SalesOrderData[]> => {
    // First, get orders
    const { data: orders, error: ordersError } = await supabase
      .from('orders')
      .select('*')
      .in('status', ['Completed', 'Delivered'])
      .gte('created_at', filters.dateRange.start + 'T00:00:00.000Z')
      .lte('created_at', filters.dateRange.end + 'T23:59:59.999Z')
    
    if (ordersError) throw ordersError
    if (!orders || orders.length === 0) return []
    
    // Get order IDs
    const orderIds = orders.map(o => o.id)
    
    // Get related data in parallel
    const [
      { data: orderItems, error: itemsError },
      { data: customers, error: customersError },
      { data: users, error: usersError }
    ] = await Promise.all([
      supabase
        .from('order_items')
        .select(`
          id,
          item_id,
          quantity,
          price,
          order_id,
          products (
            id,
            product_id,
            name,
            unit_type
          )
        `)
        .in('order_id', orderIds),
      supabase
        .from('customers')
        .select('id, name, customer_display_id')
        .in('id', orders.map(o => o.customer_id).filter(Boolean)),
      supabase
        .from('users')
        .select('id, username, first_name, last_name')
        .in('id', orders.map(o => o.assigned_to).filter(Boolean))
    ])
    
    if (itemsError) throw itemsError
    if (customersError) throw customersError
    if (usersError) throw usersError
    
    // Create maps for faster lookups
    const customersMap = new Map(customers?.map(c => [c.id, c]) || [])
    const usersMap = new Map(users?.map(u => [u.id, u]) || [])
    const itemsByOrderId = new Map()
    
    orderItems?.forEach(item => {
      if (!itemsByOrderId.has(item.order_id)) {
        itemsByOrderId.set(item.order_id, [])
      }
      itemsByOrderId.get(item.order_id).push(item)
    })
    
    // Manually join the data
    const salesOrderData: SalesOrderData[] = []
    
    orders.forEach(order => {
      const customer = customersMap.get(order.customer_id)
      const assignedUser = usersMap.get(order.assigned_to)
      const items = itemsByOrderId.get(order.id) || []
      
      items.forEach((item: any) => {
        salesOrderData.push({
          order_id: order.id,
          order_display_id: order.order_display_id,
          order_type: 'sales_order',
          customer_id: customer?.id || '',
          customer_name: customer?.name || 'Unknown',
          customer_code: customer?.customer_display_id || '',
          sales_rep_id: assignedUser?.id || '',
          sales_rep_name: assignedUser ? 
            `${assignedUser.first_name || ''} ${assignedUser.last_name || ''}`.trim() || 
            assignedUser.username || 'Unassigned' : 'Unassigned',
          product_id: item.products?.id || '',
          product_name: item.products?.name || 'Unknown',
          quantity: item.quantity || 0,
          unit_type: item.products?.unit_type || 'Kg',
          price: item.price || 0,
          total_amount: (item.quantity || 0) * (item.price || 0),
          order_date: order.created_at,
          payment_method: order.payment_method,
          payment_status: order.payment_status
        })
      })
    })
    
    return salesOrderData
  }

  const fetchOnDemandOrdersData = async (): Promise<SalesOrderData[]> => {
    // First, get on-demand orders
    const { data: onDemandOrders, error: ordersError } = await supabase
      .from('on_demand_orders')
      .select('*')
      .gte('sale_date', filters.dateRange.start + 'T00:00:00.000Z')
      .lte('sale_date', filters.dateRange.end + 'T23:59:59.999Z')
    
    if (ordersError) throw ordersError
    if (!onDemandOrders || onDemandOrders.length === 0) return []
    
    // Get assignment item IDs and related IDs
    const assignmentItemIds = onDemandOrders
      .map(o => o.on_demand_assignment_item_id)
      .filter(Boolean)
    
    const customerIds = onDemandOrders
      .map(o => o.existing_customer_id)
      .filter(Boolean)
    
    const salesRepIds = onDemandOrders
      .map(o => o.sales_rep_id)
      .filter(Boolean)
    
    // Get related data in parallel
    const [
      { data: assignmentItems, error: itemsError },
      { data: customers, error: customersError },
      { data: users, error: usersError }
    ] = await Promise.all([
      supabase
        .from('on_demand_assignment_items')
        .select(`
          id,
          product_id,
          products (
            id,
            product_id,
            name,
            unit_type
          )
        `)
        .in('id', assignmentItemIds),
      supabase
        .from('customers')
        .select('id, name, customer_display_id')
        .in('id', customerIds),
      supabase
        .from('users')
        .select('id, username, first_name, last_name')
        .in('id', salesRepIds)
    ])
    
    if (itemsError) throw itemsError
    if (customersError) throw customersError
    if (usersError) throw usersError
    
    // Create maps for faster lookups
    const assignmentItemsMap = new Map(assignmentItems?.map(item => [item.id, item]) || [])
    const customersMap = new Map(customers?.map(c => [c.id, c]) || [])
    const usersMap = new Map(users?.map(u => [u.id, u]) || [])
    
    const onDemandSalesData: SalesOrderData[] = []
    
    onDemandOrders.forEach(order => {
      const assignmentItem = assignmentItemsMap.get(order.on_demand_assignment_item_id)
      const product = assignmentItem?.products
      const customer = customersMap.get(order.existing_customer_id)
      const salesRep = usersMap.get(order.sales_rep_id)
      
      onDemandSalesData.push({
        order_id: order.id,
        order_display_id: order.on_demand_order_display_id,
        order_type: 'on_demand_order',
        customer_id: customer?.id || order.existing_customer_id || '',
        customer_name: customer?.name || order.customer_name || 'Walk-in Customer',
        customer_code: customer?.customer_display_id || '',
        sales_rep_id: salesRep?.id || '',
        sales_rep_name: salesRep ? 
          `${salesRep.first_name || ''} ${salesRep.last_name || ''}`.trim() || 
          salesRep.username || 'Unknown' : 'Unknown',
        product_id: product?.id || '',
        product_name: product?.name || 'Unknown',
        quantity: order.quantity_sold || 0,
        unit_type: product?.unit_type || 'Kg',
        price: order.selling_price || 0,
        total_amount: order.total_amount || 0,
        order_date: order.sale_date,
        payment_method: order.payment_method,
        payment_status: order.payment_status
      })
    })
    
    return onDemandSalesData
  }

  const fetchAllSalesData = async () => {
    setLoading(true)
    setIsDataFromCache(false)
    
    const cacheKey = `enhanced_sales_report_${JSON.stringify(filters)}`
    
    if (!isOnline) {
      const cachedData = localStorage.getItem(cacheKey)
      if (cachedData) {
        const parsed = JSON.parse(cachedData)
        setRawSalesData(parsed)
        setIsDataFromCache(true)
        setLoading(false)
        return
      }
    }
    
    try {
      let allSalesData: SalesOrderData[] = []
      
      if (filters.orderType === 'both' || filters.orderType === 'sales_orders') {
        const salesOrders = await fetchSalesOrdersData()
        allSalesData = [...allSalesData, ...salesOrders]
      }
      
      if (filters.orderType === 'both' || filters.orderType === 'on_demand_orders') {
        const onDemandOrders = await fetchOnDemandOrdersData()
        allSalesData = [...allSalesData, ...onDemandOrders]
      }
      
      let filteredData = allSalesData
      
      if (filters.salesRepIds.length > 0) {
        filteredData = filteredData.filter(item => 
          filters.salesRepIds.includes(item.sales_rep_id)
        )
      }
      
      if (filters.productIds.length > 0) {
        filteredData = filteredData.filter(item => 
          filters.productIds.includes(item.product_id)
        )
      }
      
      if (filters.customerIds.length > 0) {
        filteredData = filteredData.filter(item => 
          filters.customerIds.includes(item.customer_id)
        )
      }
      
      setRawSalesData(filteredData)
      
      localStorage.setItem(cacheKey, JSON.stringify(filteredData))
    } catch (error) {
      console.error('Error fetching sales data:', error)
      if (error && typeof error === 'object' && 'message' in error) {
        console.error('Error message:', (error as any).message)
      }
      if (error && typeof error === 'object' && 'details' in error) {
        console.error('Error details:', (error as any).details)
      }
      if (error && typeof error === 'object' && 'hint' in error) {
        console.error('Error hint:', (error as any).hint)
      }
      
      const cachedData = localStorage.getItem(cacheKey)
      if (cachedData) {
        setRawSalesData(JSON.parse(cachedData))
        setIsDataFromCache(true)
      }
    } finally {
      setLoading(false)
    }
  }

  const aggregatedSalesRepData = useMemo((): SalesRepPerformance[] => {
    const repMap = new Map<string, SalesRepPerformance & { 
      salesOrderIds: Set<string>
      onDemandOrderIds: Set<string>
    }>()
    
    rawSalesData.forEach(item => {
      const existing = repMap.get(item.sales_rep_id) || {
        sales_rep_id: item.sales_rep_id,
        sales_rep_name: item.sales_rep_name,
        total_orders: 0,
        total_revenue: 0,
        total_quantity_sold: 0,
        average_order_value: 0,
        sales_orders_count: 0,
        on_demand_orders_count: 0,
        salesOrderIds: new Set<string>(),
        onDemandOrderIds: new Set<string>()
      }
      
      existing.total_revenue += item.total_amount
      existing.total_quantity_sold += item.quantity
      
      // Track unique orders by type
      if (item.order_type === 'sales_order') {
        existing.salesOrderIds.add(item.order_id)
      } else {
        existing.onDemandOrderIds.add(item.order_id)
      }
      
      repMap.set(item.sales_rep_id, existing)
    })
    
    // Calculate final counts and convert to array
    const result: SalesRepPerformance[] = []
    repMap.forEach(rep => {
      const sales_orders_count = rep.salesOrderIds.size
      const on_demand_orders_count = rep.onDemandOrderIds.size
      const total_orders = sales_orders_count + on_demand_orders_count
      
      result.push({
        sales_rep_id: rep.sales_rep_id,
        sales_rep_name: rep.sales_rep_name,
        total_orders,
        total_revenue: rep.total_revenue,
        total_quantity_sold: rep.total_quantity_sold,
        average_order_value: total_orders > 0 ? rep.total_revenue / total_orders : 0,
        sales_orders_count,
        on_demand_orders_count
      })
    })
    
    return result.sort((a, b) => b.total_revenue - a.total_revenue)
  }, [rawSalesData])

  const aggregatedProductData = useMemo((): ProductPerformance[] => {
    const productMap = new Map<string, ProductPerformance>()
    
    rawSalesData.forEach(item => {
      const existing = productMap.get(item.product_id) || {
        product_id: item.product_id,
        product_name: item.product_name,
        unit_type: item.unit_type,
        total_quantity_sold: 0,
        total_revenue: 0,
        total_orders: 0,
        average_price: 0
      }
      
      existing.total_quantity_sold += item.quantity
      existing.total_revenue += item.total_amount
      existing.total_orders++
      existing.average_price = existing.total_quantity_sold > 0 ? existing.total_revenue / existing.total_quantity_sold : 0
      
      productMap.set(item.product_id, existing)
    })
    
    // Sort by total revenue descending and return top 100
    return Array.from(productMap.values())
      .sort((a, b) => b.total_revenue - a.total_revenue)
      .slice(0, 100)
  }, [rawSalesData])

  const aggregatedCustomerData = useMemo((): CustomerPurchaseData[] => {
    const customerMap = new Map<string, CustomerPurchaseData & { repPurchases: Map<string, { name: string, amount: number }> }>()
    
    rawSalesData.forEach(item => {
      const existing = customerMap.get(item.customer_id) || {
        customer_id: item.customer_id,
        customer_name: item.customer_name,
        customer_code: item.customer_code,
        total_orders: 0,
        total_revenue: 0,
        total_quantity_purchased: 0,
        last_order_date: item.order_date,
        primary_sales_rep_id: '',
        primary_sales_rep_name: '',
        repPurchases: new Map()
      }
      
      existing.total_orders++
      existing.total_revenue += item.total_amount
      existing.total_quantity_purchased += item.quantity
      
      if (new Date(item.order_date) > new Date(existing.last_order_date)) {
        existing.last_order_date = item.order_date
      }
      
      const repData = existing.repPurchases.get(item.sales_rep_id) || { name: item.sales_rep_name, amount: 0 }
      repData.amount += item.total_amount
      existing.repPurchases.set(item.sales_rep_id, repData)
      
      customerMap.set(item.customer_id, existing)
    })
    
    const result: CustomerPurchaseData[] = []
    customerMap.forEach(customer => {
      let primaryRep = { id: '', name: '', amount: 0 }
      customer.repPurchases.forEach((repData, repId) => {
        if (repData.amount > primaryRep.amount) {
          primaryRep = { id: repId, name: repData.name, amount: repData.amount }
        }
      })
      
      result.push({
        customer_id: customer.customer_id,
        customer_name: customer.customer_name,
        customer_code: customer.customer_code,
        total_orders: customer.total_orders,
        total_revenue: customer.total_revenue,
        total_quantity_purchased: customer.total_quantity_purchased,
        last_order_date: customer.last_order_date,
        primary_sales_rep_id: primaryRep.id,
        primary_sales_rep_name: primaryRep.name
      })
    })
    
    return result.sort((a, b) => b.total_revenue - a.total_revenue)
  }, [rawSalesData])

  const aggregatedDailyData = useMemo((): DailySalesData[] => {
    const dailyMap = new Map<string, DailySalesData>()
    
    rawSalesData.forEach(item => {
      const date = new Date(item.order_date).toISOString().split('T')[0]
      const existing = dailyMap.get(date) || {
        date,
        total_revenue: 0,
        sales_orders_revenue: 0,
        on_demand_orders_revenue: 0,
        total_orders: 0,
        sales_orders_count: 0,
        on_demand_orders_count: 0
      }
      
      existing.total_revenue += item.total_amount
      existing.total_orders++
      
      if (item.order_type === 'sales_order') {
        existing.sales_orders_revenue += item.total_amount
        existing.sales_orders_count++
      } else {
        existing.on_demand_orders_revenue += item.total_amount
        existing.on_demand_orders_count++
      }
      
      dailyMap.set(date, existing)
    })
    
    return Array.from(dailyMap.values()).sort((a, b) => 
      new Date(a.date).getTime() - new Date(b.date).getTime()
    )
  }, [rawSalesData])

  const summaryStats = useMemo(() => {
    const totalRevenue = rawSalesData.reduce((sum, item) => sum + item.total_amount, 0)
    const uniqueOrders = new Set(rawSalesData.map(item => item.order_id)).size
    const totalQuantity = rawSalesData.reduce((sum, item) => sum + item.quantity, 0)
    const uniqueCustomers = new Set(rawSalesData.map(item => item.customer_id)).size
    const avgOrderValue = uniqueOrders > 0 ? totalRevenue / uniqueOrders : 0
    
    const salesOrdersRevenue = rawSalesData
      .filter(item => item.order_type === 'sales_order')
      .reduce((sum, item) => sum + item.total_amount, 0)
    
    const onDemandRevenue = rawSalesData
      .filter(item => item.order_type === 'on_demand_order')
      .reduce((sum, item) => sum + item.total_amount, 0)
    
    return {
      totalRevenue,
      totalOrders: uniqueOrders,
      totalQuantity,
      uniqueCustomers,
      avgOrderValue,
      salesOrdersRevenue,
      onDemandRevenue,
      topSalesRep: aggregatedSalesRepData[0] || null,
      topProduct: aggregatedProductData[0] || null
    }
  }, [rawSalesData, aggregatedSalesRepData, aggregatedProductData])

  const handleQuickDateChange = (quick: 'today' | 'this_week' | 'this_month' | 'custom') => {
    const today = new Date()
    let start = new Date()
    let end = new Date()
    
    switch (quick) {
      case 'today':
        start = today
        break
      case 'this_week':
        start.setDate(today.getDate() - 7)
        break
      case 'this_month':
        start.setDate(today.getDate() - 30)
        break
      case 'custom':
        return setFilters({ ...filters, quickDateFilter: 'custom' })
    }
    
    setFilters({
      ...filters,
      quickDateFilter: quick,
      dateRange: {
        start: start.toISOString().split('T')[0],
        end: end.toISOString().split('T')[0]
      }
    })
  }

  const handleCustomDateChange = (start: string, end: string) => {
    setFilters({
      ...filters,
      quickDateFilter: 'custom',
      dateRange: { start, end }
    })
  }

  const handleSalesRepToggle = (repId: string) => {
    const newIds = filters.salesRepIds.includes(repId)
      ? filters.salesRepIds.filter(id => id !== repId)
      : [...filters.salesRepIds, repId]
    
    setFilters({ ...filters, salesRepIds: newIds })
  }

  const handleProductToggle = (productId: string) => {
    const newIds = filters.productIds.includes(productId)
      ? filters.productIds.filter(id => id !== productId)
      : [...filters.productIds, productId]
    
    setFilters({ ...filters, productIds: newIds })
  }

  const handleCustomerToggle = (customerId: string) => {
    const newIds = filters.customerIds.includes(customerId)
      ? filters.customerIds.filter(id => id !== customerId)
      : [...filters.customerIds, customerId]
    
    setFilters({ ...filters, customerIds: newIds })
  }

  const handleClearFilters = () => {
    setFilters({
      salesRepIds: [],
      productIds: [],
      customerIds: [],
      dateRange: {
        start: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        end: new Date().toISOString().split('T')[0]
      },
      orderType: 'both',
      quickDateFilter: 'this_month'
    })
  }

  const exportToCSV = () => {
    const transactionHeaders = [
      'Order ID',
      'Order Type',
      'Date',
      'Sales Rep',
      'Customer',
      'Customer Code',
      'Product',
      'Quantity',
      'Unit',
      'Price',
      'Total Amount',
      'Payment Method',
      'Payment Status'
    ]
    
    const transactionRows = rawSalesData.map(item => [
      item.order_display_id,
      item.order_type === 'sales_order' ? 'Sales Order' : 'On-Demand Order',
      formatDate(item.order_date),
      item.sales_rep_name,
      item.customer_name,
      item.customer_code,
      item.product_name,
      item.quantity,
      item.unit_type,
      item.price.toFixed(2),
      item.total_amount.toFixed(2),
      item.payment_method || 'N/A',
      item.payment_status || 'N/A'
    ])
    
    const repHeaders = [
      'Sales Rep',
      'Total Orders',
      'Sales Orders',
      'On-Demand Orders',
      'Total Revenue',
      'Total Quantity Sold',
      'Average Order Value'
    ]
    
    const repRows = aggregatedSalesRepData.map(rep => [
      rep.sales_rep_name,
      rep.total_orders,
      rep.sales_orders_count,
      rep.on_demand_orders_count,
      rep.total_revenue.toFixed(2),
      rep.total_quantity_sold.toFixed(2),
      rep.average_order_value.toFixed(2)
    ])
    
    const productHeaders = [
      'Rank',
      'Product',
      'Unit Type',
      'Total Quantity Sold',
      'Total Revenue',
      'Total Orders',
      'Average Price'
    ]
    
    const productRows = aggregatedProductData.map((product, index) => [
      index + 1,
      product.product_name,
      product.unit_type,
      product.total_quantity_sold.toFixed(2),
      product.total_revenue.toFixed(2),
      product.total_orders,
      product.average_price.toFixed(2)
    ])
    
    const csvContent = [
      '=== SALES REPORT ===',
      `Generated: ${new Date().toLocaleString()}`,
      `Date Range: ${filters.dateRange.start} to ${filters.dateRange.end}`,
      `Order Type: ${filters.orderType}`,
      '',
      '=== SUMMARY ===',
      `Total Revenue,${summaryStats.totalRevenue.toFixed(2)}`,
      `Total Orders,${summaryStats.totalOrders}`,
      `Unique Customers,${summaryStats.uniqueCustomers}`,
      `Average Order Value,${summaryStats.avgOrderValue.toFixed(2)}`,
      '',
      '=== SALES REP PERFORMANCE ===',
      repHeaders.join(','),
      ...repRows.map(row => row.join(',')),
      '',
      '=== PRODUCT PERFORMANCE ===',
      productHeaders.join(','),
      ...productRows.map(row => row.join(',')),
      '',
      '=== DETAILED TRANSACTIONS ===',
      transactionHeaders.join(','),
      ...transactionRows.map(row => row.join(','))
    ].join('\n')
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `enhanced_sales_report_${filters.dateRange.start}_to_${filters.dateRange.end}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const salesRepChartData = useMemo(() => {
    const top10Reps = aggregatedSalesRepData.slice(0, 10)
    
    return {
      labels: top10Reps.map(rep => rep.sales_rep_name),
      datasets: [
        {
          label: 'Total Revenue',
          data: top10Reps.map(rep => rep.total_revenue),
          backgroundColor: 'rgba(220, 38, 38, 0.8)',
          borderColor: 'rgba(220, 38, 38, 1)',
          borderWidth: 1
        }
      ]
    }
  }, [aggregatedSalesRepData])

  const productChartData = useMemo(() => {
    const top10Products = aggregatedProductData.slice(0, 10)
    
    return {
      labels: top10Products.map(p => p.product_name),
      datasets: [
        {
          label: 'Total Revenue',
          data: top10Products.map(p => p.total_revenue),
          backgroundColor: 'rgba(59, 130, 246, 0.8)',
          borderColor: 'rgba(59, 130, 246, 1)',
          borderWidth: 1
        }
      ]
    }
  }, [aggregatedProductData])

  const dailyTrendChartData = useMemo(() => {
    return {
      labels: aggregatedDailyData.map(day => formatDate(day.date)),
      datasets: [
        {
          label: 'Total Revenue',
          data: aggregatedDailyData.map(day => day.total_revenue),
          fill: true,
          backgroundColor: 'rgba(220, 38, 38, 0.2)',
          borderColor: 'rgba(220, 38, 38, 1)',
          tension: 0.4
        }
      ]
    }
  }, [aggregatedDailyData])

  const orderTypeChartData = useMemo(() => {
    return {
      labels: ['Sales Orders', 'On-Demand Orders'],
      datasets: [
        {
          data: [
            summaryStats.salesOrdersRevenue,
            summaryStats.onDemandRevenue
          ],
          backgroundColor: [
            'rgba(220, 38, 38, 0.8)',
            'rgba(59, 130, 246, 0.8)'
          ],
          borderColor: [
            'rgba(220, 38, 38, 1)',
            'rgba(59, 130, 246, 1)'
          ],
          borderWidth: 1
        }
      ]
    }
  }, [summaryStats])

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top' as const,
      },
      tooltip: {
        callbacks: {
          label: function(context: any) {
            let label = context.dataset.label || ''
            if (label) {
              label += ': '
            }
            label += formatCurrency(context.parsed.y || context.parsed)
            return label
          }
        }
      }
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          callback: function(value: any) {
            return formatCurrency(value)
          }
        }
      }
    }
  }

  useEffect(() => {
    fetchFilterOptions()
  }, [])

  useEffect(() => {
    fetchAllSalesData()
  }, [filters])

  const filteredSalesReps = availableSalesReps.filter(rep => 
    rep.username?.toLowerCase().includes(salesRepSearch.toLowerCase()) ||
    rep.first_name?.toLowerCase().includes(salesRepSearch.toLowerCase()) ||
    rep.last_name?.toLowerCase().includes(salesRepSearch.toLowerCase())
  )

  const filteredProducts = availableProducts.filter(product => 
    product.name?.toLowerCase().includes(productSearch.toLowerCase()) ||
    product.product_id?.toLowerCase().includes(productSearch.toLowerCase())
  )

  const filteredCustomers = availableCustomers.filter(customer => 
    customer.name?.toLowerCase().includes(customerSearch.toLowerCase()) ||
    customer.customer_display_id?.toLowerCase().includes(customerSearch.toLowerCase())
  )

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900">Sales Reports</h1>
        <div className="flex space-x-2">
          <button
            onClick={() => setShowFilters(!showFilters)}
            className="inline-flex items-center px-4 py-2 border border-gray-300 rounded-md shadow-sm text-sm font-medium text-gray-700 bg-white hover:bg-gray-50"
          >
            <Filter className="h-4 w-4 mr-2" />
            {showFilters ? 'Hide Filters' : 'Show Filters'}
          </button>
          <button
            onClick={exportToCSV}
            disabled={rawSalesData.length === 0}
            className="inline-flex items-center px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50"
          >
            <Download className="h-4 w-4 mr-2" />
            Export CSV
          </button>
        </div>
      </div>

      {showFilters && (
        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-lg font-medium text-gray-900">Filters</h2>
            <button
              onClick={handleClearFilters}
              className="text-sm text-red-600 hover:text-red-800"
            >
              Clear All
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Date Range</label>
              <div className="flex space-x-2 mb-2">
                <button
                  onClick={() => handleQuickDateChange('today')}
                  className={`px-3 py-1 text-sm rounded-md ${
                    filters.quickDateFilter === 'today' 
                      ? 'bg-red-600 text-white' 
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  Today
                </button>
                <button
                  onClick={() => handleQuickDateChange('this_week')}
                  className={`px-3 py-1 text-sm rounded-md ${
                    filters.quickDateFilter === 'this_week' 
                      ? 'bg-red-600 text-white' 
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  Last 7 Days
                </button>
                <button
                  onClick={() => handleQuickDateChange('this_month')}
                  className={`px-3 py-1 text-sm rounded-md ${
                    filters.quickDateFilter === 'this_month' 
                      ? 'bg-red-600 text-white' 
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  Last 30 Days
                </button>
              </div>
              <div className="flex space-x-2">
                <input
                  type="date"
                  value={filters.dateRange.start}
                  onChange={(e) => handleCustomDateChange(e.target.value, filters.dateRange.end)}
                  className="block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 text-sm"
                />
                <span className="self-center">-</span>
                <input
                  type="date"
                  value={filters.dateRange.end}
                  onChange={(e) => handleCustomDateChange(filters.dateRange.start, e.target.value)}
                  className="block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Order Type</label>
              <select
                value={filters.orderType}
                onChange={(e) => setFilters({ ...filters, orderType: e.target.value as any })}
                className="block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 text-sm"
              >
                <option value="both">Both Types</option>
                <option value="sales_orders">Sales Orders Only</option>
                <option value="on_demand_orders">On-Demand Orders Only</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Sales Reps</label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search sales reps..."
                  value={salesRepSearch}
                  onChange={(e) => setSalesRepSearch(e.target.value)}
                  className="block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 text-sm mb-2"
                />
                <div className="max-h-40 overflow-y-auto border border-gray-200 rounded-md p-2">
                  {filteredSalesReps.map(rep => (
                    <label key={rep.id} className="flex items-center space-x-2 py-1">
                      <input
                        type="checkbox"
                        checked={filters.salesRepIds.includes(rep.id)}
                        onChange={() => handleSalesRepToggle(rep.id)}
                        className="rounded border-gray-300 text-red-600 focus:ring-red-500"
                      />
                      <span className="text-sm">
                        {rep.first_name} {rep.last_name} ({rep.username})
                      </span>
                    </label>
                  ))}
                  {filteredSalesReps.length === 0 && (
                    <p className="text-sm text-gray-500 text-center py-2">No sales reps found</p>
                  )}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Products</label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search products..."
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  className="block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 text-sm mb-2"
                />
                <div className="max-h-40 overflow-y-auto border border-gray-200 rounded-md p-2">
                  {filteredProducts.map(product => (
                    <label key={product.id} className="flex items-center space-x-2 py-1">
                      <input
                        type="checkbox"
                        checked={filters.productIds.includes(product.id)}
                        onChange={() => handleProductToggle(product.id)}
                        className="rounded border-gray-300 text-red-600 focus:ring-red-500"
                      />
                      <span className="text-sm">{product.name}</span>
                    </label>
                  ))}
                  {filteredProducts.length === 0 && (
                    <p className="text-sm text-gray-500 text-center py-2">No products found</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isDataFromCache && (
        <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4">
          <div className="flex">
            <div className="flex-shrink-0">
              <RefreshCw className="h-5 w-5 text-yellow-400" />
            </div>
            <div className="ml-3">
              <p className="text-sm text-yellow-700">
                You are viewing cached data. Connect to the internet for live updates.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg shadow p-6">
          <div className="flex items-center">
            <div className="flex-shrink-0 bg-red-100 rounded-md p-3">
              <DollarSign className="h-6 w-6 text-red-600" />
            </div>
            <div className="ml-4">
              <p className="text-sm font-medium text-gray-500">Total Revenue</p>
              <p className="text-2xl font-semibold text-gray-900">{formatCurrency(summaryStats.totalRevenue)}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-6">
          <div className="flex items-center">
            <div className="flex-shrink-0 bg-blue-100 rounded-md p-3">
              <ShoppingCart className="h-6 w-6 text-blue-600" />
            </div>
            <div className="ml-4">
              <p className="text-sm font-medium text-gray-500">Total Orders</p>
              <p className="text-2xl font-semibold text-gray-900">{summaryStats.totalOrders}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-6">
          <div className="flex items-center">
            <div className="flex-shrink-0 bg-green-100 rounded-md p-3">
              <Users className="h-6 w-6 text-green-600" />
            </div>
            <div className="ml-4">
              <p className="text-sm font-medium text-gray-500">Unique Customers</p>
              <p className="text-2xl font-semibold text-gray-900">{summaryStats.uniqueCustomers}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-6">
          <div className="flex items-center">
            <div className="flex-shrink-0 bg-purple-100 rounded-md p-3">
              <Package className="h-6 w-6 text-purple-600" />
            </div>
            <div className="ml-4">
              <p className="text-sm font-medium text-gray-500">Avg Order Value</p>
              <p className="text-2xl font-semibold text-gray-900">{formatCurrency(summaryStats.avgOrderValue)}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <div className="border-b border-gray-200 mb-4">
          <nav className="-mb-px flex space-x-8">
            <button
              onClick={() => setActiveChartTab('salesRep')}
              className={`py-2 px-1 border-b-2 font-medium text-sm ${
                activeChartTab === 'salesRep'
                  ? 'border-red-500 text-red-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              Sales Rep Performance
            </button>
            <button
              onClick={() => setActiveChartTab('product')}
              className={`py-2 px-1 border-b-2 font-medium text-sm ${
                activeChartTab === 'product'
                  ? 'border-red-500 text-red-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              Product Performance
            </button>
            <button
              onClick={() => setActiveChartTab('trend')}
              className={`py-2 px-1 border-b-2 font-medium text-sm ${
                activeChartTab === 'trend'
                  ? 'border-red-500 text-red-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              Daily Trend
            </button>
            <button
              onClick={() => setActiveChartTab('orderType')}
              className={`py-2 px-1 border-b-2 font-medium text-sm ${
                activeChartTab === 'orderType'
                  ? 'border-red-500 text-red-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              Order Type Distribution
            </button>
          </nav>
        </div>

        <div className="h-80">
          {activeChartTab === 'salesRep' && (
            <Bar data={salesRepChartData} options={chartOptions} />
          )}
          {activeChartTab === 'product' && (
            <Bar data={productChartData} options={chartOptions} />
          )}
          {activeChartTab === 'trend' && (
            <Line data={dailyTrendChartData} options={chartOptions} />
          )}
          {activeChartTab === 'orderType' && (
            <Pie data={orderTypeChartData} options={chartOptions} />
          )}
        </div>
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h3 className="text-lg font-medium text-gray-900">Sales Rep Performance</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Sales Rep</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Total Orders</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Sales Orders</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">On-Demand</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Total Revenue</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Quantity Sold</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Avg Order Value</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {aggregatedSalesRepData.map((rep) => (
                <tr key={rep.sales_rep_id}>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{rep.sales_rep_name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{rep.total_orders}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{rep.sales_orders_count}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{rep.on_demand_orders_count}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatCurrency(rep.total_revenue)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{rep.total_quantity_sold.toFixed(2)} {WEIGHT_UNIT}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatCurrency(rep.average_order_value)}</td>
                </tr>
              ))}
              {aggregatedSalesRepData.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-4 text-center text-sm text-gray-500">
                    No sales rep data available
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h3 className="text-lg font-medium text-gray-900">Product Performance</h3>
          <p className="text-sm text-gray-500 mt-1">Top 100 products ranked by revenue</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Rank</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Product</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Unit</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Quantity Sold</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Total Revenue</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Orders</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Avg Price</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {aggregatedProductData.map((product, index) => (
                <tr key={product.product_id}>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">#{index + 1}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{product.product_name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{product.unit_type}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{product.total_quantity_sold.toFixed(2)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatCurrency(product.total_revenue)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{product.total_orders}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatCurrency(product.average_price)}</td>
                </tr>
              ))}
              {aggregatedProductData.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-4 text-center text-sm text-gray-500">
                    No product data available
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h3 className="text-lg font-medium text-gray-900">Customer Purchase Summary</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Customer</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Code</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Orders</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Total Revenue</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Quantity</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Last Order</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Primary Sales Rep</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {aggregatedCustomerData.slice(0, 20).map((customer) => (
                <tr key={customer.customer_id}>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{customer.customer_name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{customer.customer_code}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{customer.total_orders}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatCurrency(customer.total_revenue)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{customer.total_quantity_purchased.toFixed(2)} {WEIGHT_UNIT}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDate(customer.last_order_date)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{customer.primary_sales_rep_name}</td>
                </tr>
              ))}
              {aggregatedCustomerData.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-4 text-center text-sm text-gray-500">
                    No customer data available
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h3 className="text-lg font-medium text-gray-900">Detailed Transactions</h3>
          <p className="text-sm text-gray-500 mt-1">Showing last 100 transactions</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Order ID</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Type</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Sales Rep</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Customer</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Product</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Qty</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Price</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Total</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Payment</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {rawSalesData.slice(0, 100).map((item, index) => (
                <tr key={`${item.order_id}-${index}`}>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{item.order_display_id}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    {item.order_type === 'sales_order' ? 'Sales' : 'On-Demand'}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDate(item.order_date)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{item.sales_rep_name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{item.customer_name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{item.product_name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{item.quantity.toFixed(2)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatCurrency(item.price)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatCurrency(item.total_amount)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{item.payment_method || 'N/A'}</td>
                </tr>
              ))}
              {rawSalesData.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-6 py-4 text-center text-sm text-gray-500">
                    No transaction data available
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {loading && (
        <div className="fixed inset-0 bg-gray-500 bg-opacity-75 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6">
            <div className="flex items-center space-x-3">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-red-600"></div>
              <p className="text-gray-700">Loading sales data...</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}